import { RequestError, requireId } from './auth.js';
import { options } from './questions.js';
import { DAY } from './tehranTime.js';
import { questionFamilySql } from './questionSelection.js';

export const QUIZ_DURATION_SECONDS = 90;
export const HARD_CHALLENGE_EXTRA_SECONDS = 20;
const clock = `WITH clock AS MATERIALIZED (
  SELECT CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS current_ms
)`;
const isolation = { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' };

export const bank = `questions q JOIN question_versions v ON v.version_id = q.approved_version_id
  AND v.question_id = q.question_id AND q.status = 'approved'`;

export async function startDailyQuiz(db, userId, contestId, key) {
  requireId(contestId);
  if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(key)) {
    throw new RequestError('INVALID_INPUT', 'Missing quiz request ID');
  }
  await finalizeDailyQuizzes(db, userId);
  const scope = { ':user': userId, ':key': key };
  const [, , inserted] = await db.transaction([
    isolation,
    { sql: 'SELECT user_id FROM users WHERE user_id = :user FOR UPDATE', bindings: { ':user': userId } },
    {
      sql: `${clock}
        INSERT INTO quiz_runs (user_id, contest_date, contest_id, request_key, started_at, deadline_at)
        SELECT :user, c.contest_date, c.contest_id, :key, current_ms,
          LEAST(current_ms + :duration, c.contest_date + :day)
        FROM daily_contests c CROSS JOIN clock
        WHERE c.contest_id = :contest AND c.category <> 'legacy' AND c.status = 'published'
          AND c.contest_date <= current_ms AND current_ms < c.contest_date + :day AND c.published_at <= current_ms
          AND EXISTS (SELECT 1 FROM ${bank} WHERE q.category = c.category)
        ON CONFLICT DO NOTHING RETURNING deadline_at`,
      bindings: { ...scope, ':contest': contestId, ':day': DAY, ':duration': QUIZ_DURATION_SECONDS * 1000 },
    },
    {
      sql: `WITH seen AS (
          SELECT i.question_id, MAX(r.run_id) AS last_seen FROM quiz_cards i JOIN quiz_runs r ON r.run_id = i.run_id
          WHERE r.user_id = :user GROUP BY i.question_id
        ), candidates AS (
          SELECT a.run_id, q.question_id, v.version_id, q.difficulty, q.bank_template,
            COALESCE(s.last_seen, 0) AS last_seen,
            COALESCE(m.topic_family, ${questionFamilySql('q')}) AS family
          FROM ${bank} JOIN daily_contests c ON q.category = c.category JOIN quiz_runs a ON a.contest_id = c.contest_id
          LEFT JOIN question_bank_metadata m ON m.question_id = q.question_id
          LEFT JOIN seen s ON s.question_id = q.question_id
          WHERE a.user_id = :user AND a.request_key = :key AND a.finished_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM quiz_cards i WHERE i.run_id = a.run_id)
            AND (q.bank_template IS NULL OR q.bank_template NOT LIKE 'pair-%')
        ), ranked AS (
          SELECT *, ROW_NUMBER() OVER (
            PARTITION BY family ORDER BY last_seen, RANDOM()
          ) AS family_pos,
          ROW_NUMBER() OVER (
            PARTITION BY difficulty ORDER BY last_seen, RANDOM()
          ) AS difficulty_pos
          FROM candidates
        ), chosen AS (
          SELECT * FROM ranked
          WHERE difficulty <> 'hard' OR difficulty_pos = 1
          ORDER BY
            family_pos,
            CASE difficulty WHEN 'easy' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
            difficulty_pos, last_seen, RANDOM() LIMIT 5
        ), shuffled AS (SELECT *, ROW_NUMBER() OVER (ORDER BY RANDOM()) AS n FROM chosen)
        INSERT INTO quiz_cards (run_id, question_id, version_id, position, points, permutation)
        SELECT run_id, question_id, version_id, n,
          20,
          CAST(CASE n WHEN 1 THEN :a WHEN 2 THEN :b WHEN 3 THEN :c WHEN 4 THEN :d ELSE :e END AS INTEGER)
        FROM shuffled`,
      bindings: { ...scope, ...Object.fromEntries([':a', ':b', ':c', ':d', ':e'].map(k => [k, Math.floor(Math.random() * 24)])) },
    },
  ]);

  // A hard question is a bonus sixth card. It is assigned only once per user
  // and contest, and it never contributes to the normal 100-point quiz score.
  await db.transaction([
    isolation,
    { sql: 'SELECT user_id FROM users WHERE user_id = :user FOR UPDATE', bindings: { ':user': userId } },
    {
      sql: `WITH clock AS MATERIALIZED (
          SELECT CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS current_ms
        ), target AS (
          SELECT r.run_id, r.contest_id, c.category
          FROM quiz_runs r JOIN daily_contests c ON c.contest_id = r.contest_id
          WHERE r.user_id = :user AND r.request_key = :key AND r.finished_at IS NULL
            AND c.category <> 'legacy'
            AND NOT EXISTS (
              SELECT 1 FROM quiz_hard_challenges h
              WHERE h.user_id = r.user_id AND h.contest_id = r.contest_id
            )
            AND (
              SELECT COUNT(*) FROM (
                SELECT recent.contest_id, recent.best_score
                FROM (
                  SELECT x.contest_id, MAX(x.score) AS best_score, MIN(x.finished_at) AS first_finished
                  FROM quiz_runs x JOIN daily_contests dc ON dc.contest_id = x.contest_id
                  WHERE x.user_id = :user AND x.finished_at IS NOT NULL AND x.score IS NOT NULL
                    AND x.request_key NOT LIKE 'legacy:%'
                    AND dc.category <> 'legacy'
                    AND x.contest_id <> r.contest_id
                  GROUP BY x.contest_id
                  HAVING NOT EXISTS (
                    SELECT 1 FROM quiz_hard_challenges h
                    WHERE h.user_id = :user
                  ) OR (
                    MIN(x.finished_at) > (
                      SELECT h.assigned_at FROM quiz_hard_challenges h
                      WHERE h.user_id = :user
                      ORDER BY h.assigned_at DESC, h.challenge_id DESC LIMIT 1
                    )
                    AND x.contest_id <> (
                      SELECT h.contest_id FROM quiz_hard_challenges h
                      WHERE h.user_id = :user
                      ORDER BY h.assigned_at DESC, h.challenge_id DESC LIMIT 1
                    )
                  )
                  ORDER BY first_finished DESC, x.contest_id DESC
                  LIMIT 5
                ) recent
                WHERE recent.best_score = 100
              ) perfect
            ) = 5
        ), candidate AS (
          SELECT q.question_id, v.version_id
          FROM questions q JOIN question_versions v
            ON v.version_id = q.approved_version_id AND v.question_id = q.question_id
          JOIN target t ON t.category = q.category
          WHERE q.status IN ('approved', 'retired')
            AND NOT EXISTS (
              SELECT 1 FROM question_bank_metadata m WHERE m.question_id = q.question_id
            )
            AND (q.bank_template IS NULL OR q.bank_template NOT LIKE 'pair-%')
            AND NOT EXISTS (
              SELECT 1 FROM quiz_hard_challenges h
              WHERE h.user_id = :user AND h.question_id = q.question_id
            )
            AND NOT EXISTS (
              SELECT 1 FROM quiz_cards i
              JOIN quiz_runs seen_run ON seen_run.run_id = i.run_id
              WHERE seen_run.user_id = :user AND i.question_id = q.question_id
            )
          ORDER BY RANDOM()
          LIMIT 1
        ), inserted_card AS (
          INSERT INTO quiz_cards (run_id, question_id, version_id, position, points, permutation)
          SELECT t.run_id, c.question_id, c.version_id, 6, 0, :permutation
          FROM target t CROSS JOIN candidate c
          ON CONFLICT DO NOTHING
          RETURNING item_id, run_id, question_id, version_id
        ), inserted_challenge AS (
          INSERT INTO quiz_hard_challenges (
            user_id, contest_id, run_id, item_id, question_id, version_id, assigned_at
          )
          SELECT :user, t.contest_id, i.run_id, i.item_id, i.question_id, i.version_id, clock.current_ms
          FROM inserted_card i JOIN target t ON t.run_id = i.run_id CROSS JOIN clock
          ON CONFLICT DO NOTHING
          RETURNING run_id
        )
        UPDATE quiz_runs r
        SET deadline_at = LEAST(r.deadline_at + :extra, r.contest_date + :day)
        FROM inserted_challenge h
        WHERE r.run_id = h.run_id`,
      bindings: { ':user': userId, ':key': key, ':permutation': Math.floor(Math.random() * 24),
        ':extra': HARD_CHALLENGE_EXTRA_SECONDS * 1000, ':day': DAY },
    },
  ]);
  return inserted.rows[0]?.deadline_at ?? null;
}

export function perfectStreakFromRecent(rows) {
  let streak = 0;
  for (const row of rows) {
    if (Number(row.bestScore ?? row.best_score) !== 100) break;
    streak++;
  }
  return streak;
}

export async function getPerfectStreak(db, userId, beforeContestId = null) {
  const rows = await db.all(
    `SELECT recent.contest_id AS "contestId", recent.best_score AS "bestScore"
     FROM (
       SELECT r.contest_id, MAX(r.score) AS best_score, MIN(r.finished_at) AS first_finished
       FROM quiz_runs r JOIN daily_contests c ON c.contest_id = r.contest_id
       WHERE r.user_id = :user AND r.finished_at IS NOT NULL AND r.score IS NOT NULL
         AND r.request_key NOT LIKE 'legacy:%' AND c.category <> 'legacy'
         AND (CAST(:before AS BIGINT) IS NULL OR r.contest_id <> :before)
       GROUP BY r.contest_id
       HAVING NOT EXISTS (
         SELECT 1 FROM quiz_hard_challenges h WHERE h.user_id = :user
       ) OR (
         MIN(r.finished_at) > (
           SELECT h.assigned_at FROM quiz_hard_challenges h
           WHERE h.user_id = :user
           ORDER BY h.assigned_at DESC, h.challenge_id DESC LIMIT 1
         )
         AND r.contest_id <> (
           SELECT h.contest_id FROM quiz_hard_challenges h
           WHERE h.user_id = :user
           ORDER BY h.assigned_at DESC, h.challenge_id DESC LIMIT 1
         )
       )
       ORDER BY first_finished DESC, r.contest_id DESC
       LIMIT 5
     ) recent
     ORDER BY recent.first_finished DESC, recent.contest_id DESC`,
    { ':user': userId, ':before': beforeContestId },
  );
  return perfectStreakFromRecent(rows);
}

// A persisted permutation index keeps the four displayed choices stable across reloads.
function displayCard(row, reveal) {
  let index = row.permutation;
  const pool = [...options];
  const order = options.map(() => {
    const n = index % pool.length;
    index = Math.floor(index / pool.length);
    return pool.splice(n, 1)[0];
  });
  const isChallenge = row.challenge_id != null;
  const item = { itemId: row.item_id, position: row.position, scoreValue: row.points,
    category: row.category, questionText: row.question_text, difficulty: isChallenge ? 'hard' : row.difficulty,
    isChallenge };
  options.forEach((key, i) => { item['option' + key] = row['option_' + order[i].toLowerCase()]; });
  if (reveal || row.selected) Object.assign(item, {
    correctOption: options[order.indexOf(row.correct_option)], userAnswer: row.selected,
    voidReason: null, explanation: row.explanation, source: row.source,
    isCorrect: isChallenge ? row.challenge_is_correct === true : !!row.awarded,
    scoreAwarded: isChallenge ? 0 : row.awarded ?? 0,
    challengePoints: isChallenge ? row.challenge_points ?? 0 : 0,
  });
  return item;
}

const cards = `SELECT i.*, q.category, q.difficulty, v.question_text, v.option_a, v.option_b, v.option_c, v.option_d,
  v.correct_option, v.explanation, v.source, h.challenge_id, h.is_correct AS challenge_is_correct,
  h.challenge_points FROM quiz_cards i JOIN question_versions v ON v.version_id = i.version_id
  JOIN questions q ON q.question_id = i.question_id
  LEFT JOIN quiz_hard_challenges h ON h.item_id = i.item_id`;

export async function getCards(db, runId, reveal = false) {
  const rows = await db.all(cards + ' WHERE i.run_id = :run ORDER BY i.position', { ':run': runId });
  return rows.map(row => displayCard(row, reveal));
}

export async function saveDailyQuizAnswer(db, userId, { runId, itemId, option }) {
  requireId(runId);
  requireId(itemId);
  if (!options.includes(option)) throw new RequestError('INVALID_INPUT', 'Choose a valid answer');
  const scope = { ':run': runId, ':user': userId };
  const bindings = { ...scope, ':item': itemId };
  const query = cards + ' JOIN quiz_runs r ON r.run_id = i.run_id WHERE r.user_id = :user AND r.run_id = :run AND i.item_id = :item';
  const row = await db.get(query, bindings);
  if (!row) throw new RequestError('INVALID_INPUT', 'Unknown question');
  const isChallenge = row.challenge_id != null;
  const isCorrect = displayCard(row, true).correctOption === option;
  const awarded = !isChallenge && isCorrect ? row.points : 0;
  const challengePoints = isChallenge && isCorrect ? 1 : 0;
  const [, , , , receipt] = await db.transaction([
    isolation,
    { sql: 'SELECT run_id FROM quiz_runs WHERE user_id = :user AND run_id = :run FOR UPDATE', bindings: scope },
    { sql: `${clock} UPDATE quiz_cards SET selected = :option, awarded = :award
        WHERE item_id = :item AND run_id = :run AND selected IS NULL AND EXISTS (
          SELECT 1 FROM quiz_runs r CROSS JOIN clock WHERE r.run_id = :run AND r.user_id = :user
            AND r.finished_at IS NULL AND current_ms < r.deadline_at)`,
      bindings: { ...bindings, ':option': option, ':award': awarded } },
    { sql: `UPDATE quiz_hard_challenges SET selected_option = :option, is_correct = :correct,
        challenge_points = :challengePoints, answered_at = :now
      WHERE item_id = :item AND user_id = :user AND selected_option IS NULL
        AND EXISTS (SELECT 1 FROM quiz_cards i WHERE i.item_id = :item AND i.run_id = :run AND i.selected = :option)`,
      bindings: { ...bindings, ':option': option, ':correct': isCorrect, ':challengePoints': challengePoints, ':now': Date.now() } },
    { sql: query, bindings },
  ]);
  const saved = receipt.rows[0];
  if (saved?.selected !== option) throw new RequestError('CONTEST_CLOSED', 'Answer locked or time expired');
  return displayCard(saved, true);
}

export async function finalizeDailyQuizzes(db, userId = null, runId = null) {
  const scope = runId !== null ? 'user_id = :user AND run_id = :run' : userId !== null ? 'user_id = :user' : 'TRUE';
  const bindings = runId !== null ? { ':user': userId, ':run': runId } : userId !== null ? { ':user': userId } : {};
  const due = runId === null ? 'AND deadline_at <= (SELECT current_ms FROM clock)' : '';
  const results = await db.transaction([
    isolation,
    // Closing takes the same row lock as saving. Compute the score in the
    // next statement so READ COMMITTED also sees a save that held it first.
    { sql: `${clock} UPDATE quiz_runs SET finished_at = LEAST((SELECT current_ms FROM clock), deadline_at)
        WHERE ${scope} AND finished_at IS NULL ${due}`, bindings },
    { sql: `UPDATE quiz_runs AS r SET score =
        LEAST(100, COALESCE((SELECT SUM(awarded) FROM quiz_cards i WHERE i.run_id = r.run_id), 0))
        WHERE ${scope} AND finished_at IS NOT NULL AND score IS NULL`, bindings },
  ]);
  return results[1].rowsAffected;
}
