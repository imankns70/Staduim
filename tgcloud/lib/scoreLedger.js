import { RequestError } from './auth.js';
import { contestIsClosed, contestResultsVisible, contestSummary, getContest, getItems, getScoringItems } from './contests.js';
import { finalizeDailyQuizzes } from './dailyQuizAttempts.js';
import { topicDailyScore } from './scoring.js';
import { DAY } from './tehranTime.js';

const topicEventKey = "'topic:' || a.attempt_id";

export async function recordTopicAttempt(db, itemId, attemptId, now = Date.now()) {
  await db.transaction([
    { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' },
    { sql: 'SELECT item_id FROM topic_challenge_items WHERE item_id=:i FOR SHARE', bindings: { ':i': itemId } },
    {
      sql: `INSERT INTO score_ledger (user_id, source, event_type, event_key, raw_score, counted_score,
          period_start, period_end, effective_at, law_version, created_at, voided, void_reason, voided_at)
        SELECT a.user_id, 'topic_challenge', 'answer', ${topicEventKey}, a.raw_score, 0,
          c.challenge_date, c.challenge_date + :day, a.created_at, 1, :now,
          CASE WHEN v.item_id IS NULL THEN 0 ELSE 1 END, v.reason, v.voided_at
        FROM topic_attempts a JOIN topic_challenges c ON c.challenge_id = a.challenge_id
        LEFT JOIN topic_item_voids v ON v.item_id = a.item_id
        WHERE a.attempt_id = :attempt
        ON CONFLICT (event_key) DO NOTHING`,
      bindings: { ':attempt': attemptId, ':day': DAY, ':now': now },
    },
  ]);
}

export function topicVoidEvents(itemId) {
  return {
    sql: `UPDATE score_ledger SET voided = 1, void_reason = v.reason, voided_at = v.voided_at
      FROM topic_item_voids v
      WHERE v.item_id = :i AND source = 'topic_challenge' AND event_key IN (
        SELECT ${topicEventKey} FROM topic_attempts a WHERE a.item_id = v.item_id
      )`,
    bindings: { ':i': itemId },
  };
}

export async function topicDailyScores(db, start, end, now, userId = null) {
  const rows = await db.all(
    `SELECT a.user_id AS "userId", u.display_name AS alias, c.challenge_date AS day, SUM(sl.raw_score) AS points
     FROM topic_challenges c JOIN topic_attempts a ON a.challenge_id = c.challenge_id
     JOIN users u ON u.user_id = a.user_id
     JOIN score_ledger sl ON sl.event_key = ${topicEventKey} AND sl.user_id = a.user_id
     LEFT JOIN topic_item_voids v ON v.item_id = a.item_id
     WHERE c.challenge_date >= :start AND c.challenge_date < :end
       AND (c.status = 'closed' OR (c.status = 'published' AND c.challenge_date + :day <= :now))
       AND sl.source = 'topic_challenge' AND sl.voided = 0 AND v.item_id IS NULL AND sl.raw_score > 0
       AND (CAST(:user AS BIGINT) IS NULL OR a.user_id = :user)
     GROUP BY a.user_id, u.display_name, c.challenge_date`,
    { ':start': start, ':end': end, ':now': now, ':day': DAY, ':user': userId },
  );
  return rows.map(({ points, ...row }) => ({ ...row, ...topicDailyScore(points) }));
}

export function predictionWeeklyScores(db, start) {
  return db.all(
    `SELECT sl.user_id AS "userId", u.display_name AS alias, SUM(sl.raw_score) AS points
     FROM score_ledger sl JOIN users u ON u.user_id = sl.user_id
     WHERE sl.source = 'prediction' AND sl.voided = 0 AND sl.period_start = :start AND sl.raw_score > 0
     GROUP BY sl.user_id, u.display_name`,
    { ':start': start },
  );
}

async function addEvent(db, { submission, day, key, type, points, effectiveAt }) {
  await db.run(
    `INSERT INTO score_ledger (user_id, contest_id, source, event_type, event_key, raw_score,
       counted_score, period_start, period_end, effective_at, law_version, submission_id, created_at)
     VALUES (:user, :contest, 'daily_contest', :type, :key, :points,
       :points, :day, :end, :effective, :law, :submission, :now)
     ON CONFLICT (event_key) DO NOTHING`,
    {
      ':user': submission.user_id, ':contest': submission.contest_id, ':type': type, ':key': key,
      ':points': points, ':day': day, ':end': day + DAY, ':effective': effectiveAt,
      ':law': submission.law_version, ':submission': submission.submission_id, ':now': Date.now(),
    },
  );
}

async function settleSubmission(db, submission, items, day) {
  const id = submission.submission_id;
  const selections = submission.answers_json
    ? JSON.parse(submission.answers_json)
    : Object.fromEntries((await db.all(
        'SELECT item_id, selected_option FROM answers WHERE submission_id = :id', { ':id': id },
      )).map(answer => [answer.item_id, answer.selected_option]));
  const results = items.map(item => {
    const userAnswer = selections[item.itemId] ?? null;
    const isCorrect = userAnswer !== null && userAnswer === item.correctOption;
    return { ...item, userAnswer, isCorrect, baseScore: isCorrect ? item.scoreValue : 0 };
  });
  const baseKey = 'daily:' + id;
  if (!(await db.get('SELECT 1 FROM score_ledger WHERE event_key = :key', { ':key': baseKey }))) {
    const bindings = { ':id': id };
    const values = results.map((result, index) => {
      bindings[':item' + index] = result.itemId;
      bindings[':choice' + index] = result.userAnswer;
      bindings[':correct' + index] = result.isCorrect ? 1 : 0;
      bindings[':points' + index] = result.baseScore;
      return `(:id, :item${index}, :choice${index}, :correct${index}, :points${index})`;
    });
    if (values.length) {
      await db.run(
        `INSERT INTO answers (submission_id, item_id, selected_option, is_correct, score_awarded)
         VALUES ${values.join(', ')}
         ON CONFLICT (submission_id, item_id) DO NOTHING`,
        bindings,
      );
    }
    await addEvent(db, {
      submission, day, key: baseKey, type: 'submission',
      points: results.reduce((total, item) => total + item.baseScore, 0), effectiveAt: submission.submitted_at,
    });
  }
  for (const item of results.filter(result => result.voidedAt !== null)) {
    await addEvent(db, {
      submission, day, key: 'void:' + id + ':' + item.itemId, type: 'void_correction',
      points: -item.baseScore, effectiveAt: item.voidedAt,
    });
  }
  return results;
}

export async function contestResult(db, userId, contestId, now = Date.now()) {
  const contest = await getContest(db, contestId);
  if (!contestIsClosed(contest, now)) throw new RequestError('CONTEST_OPEN', 'Results are still private');
  if (contest.category !== 'legacy') await finalizeDailyQuizzes(db, userId);
  const submission = await db.get(
    `SELECT * FROM final_submissions WHERE user_id = :user AND contest_id = :contest AND is_void = 0`,
    { ':user': userId, ':contest': contestId },
  );
  if (!submission) throw new RequestError('NO_SUBMISSION', 'No submission found');
  const scoringItems = await getScoringItems(db, contestId);
  const results = await settleSubmission(db, submission, scoringItems, contest.contest_date);
  const publicItems = await getItems(db, contestId);
  const items = publicItems.map((item, index) => {
    const result = results[index];
    const voided = result.voidedAt !== null;
    return {
      ...item, voidReason: result.voidReason, userAnswer: result.userAnswer,
      correctOption: voided ? null : result.correctOption,
      explanation: voided ? null : result.explanation, source: voided ? null : result.source,
      isCorrect: !voided && result.isCorrect, scoreAwarded: voided ? 0 : result.baseScore,
    };
  });
  return {
    contest: contestSummary(contest), items,
    totalScore: items.reduce((total, item) => total + item.scoreAwarded, 0),
    maxScore: items.reduce((total, item) => total + (item.voidReason ? 0 : item.scoreValue), 0),
  };
}

export async function reconcileClosedSubmissions(db, start, end, now,
  { includeTimed = false, limit = 2147483647, userId = null } = {}) {
  const pending = await db.all(
    `SELECT s.*, c.contest_date FROM final_submissions s
     JOIN daily_contests c ON c.contest_id = s.contest_id
     WHERE s.is_void = 0 AND c.contest_date >= :start AND c.contest_date < :end
       AND (CAST(:user AS BIGINT) IS NULL OR s.user_id = :user)
       AND (${contestResultsVisible} OR (:includeTimed = 1 AND c.category <> 'legacy'))
       AND (
         NOT EXISTS (SELECT 1 FROM score_ledger sl WHERE sl.event_key = 'daily:' || s.submission_id)
         OR EXISTS (
           SELECT 1 FROM contest_item_voids cv JOIN contest_items ci ON ci.item_id = cv.item_id
           WHERE ci.contest_id = c.contest_id AND NOT EXISTS (
             SELECT 1 FROM score_ledger sl WHERE sl.event_key = 'void:' || s.submission_id || ':' || ci.item_id
           )
         )
       )
     ORDER BY s.submission_id LIMIT :limit`,
    { ':start': start, ':end': end, ':now': now, ':day': DAY, ':includeTimed': Number(includeTimed), ':limit': limit, ':user': userId },
  );
  const itemsByContest = new Map();
  for (const submission of pending) {
    const contestId = submission.contest_id;
    if (!itemsByContest.has(contestId)) itemsByContest.set(contestId, await getScoringItems(db, contestId));
    await settleSubmission(db, submission, itemsByContest.get(contestId), submission.contest_date);
  }
}
