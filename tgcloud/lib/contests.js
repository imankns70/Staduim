import { RequestError, requireId } from './auth.js';
import { options } from './questions.js';
import { DAY, tehranDayStart } from './tehranTime.js';

const publicItemsQuery = `
  SELECT ci.item_id AS "itemId", ci.position, ci.score_value AS "scoreValue",
    COALESCE(ci.category, q.category) AS category,
    CASE ci.score_value WHEN 10 THEN 'easy' WHEN 15 THEN 'medium' ELSE 'hard' END AS difficulty,
    v.question_text AS "questionText", v.option_a AS "optionA", v.option_b AS "optionB",
    v.option_c AS "optionC", v.option_d AS "optionD", cv.reason AS "voidReason"
  FROM contest_items ci
  JOIN question_versions v ON v.version_id = ci.version_id
  JOIN questions q ON q.question_id = ci.question_id
  LEFT JOIN contest_item_voids cv ON cv.item_id = ci.item_id
  WHERE ci.contest_id = :contestId ORDER BY ci.position`;

export const contestResultsVisible = `(c.status IN ('closed', 'published') AND (
  (c.category = 'legacy' AND c.status = 'closed') OR c.contest_date + :day <= :now
))`;

export async function getContest(db, contestId) {
  requireId(contestId);
  const contest = await db.get('SELECT * FROM daily_contests WHERE contest_id = :id', { ':id': contestId });
  if (!contest) throw new RequestError('NOT_FOUND', 'Contest not found');
  return contest;
}

export function contestSummary(contest) {
  return {
    contestId: contest.contest_id,
    contestDate: contest.contest_date,
    closesAt: contest.closed_at ?? contest.contest_date + DAY,
    status: contest.status,
  };
}

export function contestIsClosed(contest, now) {
  if (contest.category !== 'legacy' && contest.category != null) {
    return contest.status !== 'draft' && now >= contest.contest_date + DAY;
  }
  return contest.status === 'closed' ||
    (contest.status === 'published' && now >= contest.contest_date + DAY);
}

export async function createContest(db, contestDate, adminId, now = Date.now()) {
  if (!Number.isSafeInteger(contestDate) || !Number.isFinite(new Date(contestDate).getTime()) ||
      contestDate < tehranDayStart(now) || contestDate !== tehranDayStart(contestDate)) {
    throw new RequestError('INVALID_INPUT', 'Choose a Tehran contest date');
  }
  await db.run(
    `INSERT INTO daily_contests (contest_date, status, created_by, created_at, updated_at)
     VALUES (:date, 'draft', :adminId, :now, :now) ON CONFLICT (contest_date, category) DO NOTHING`,
    { ':date': contestDate, ':adminId': adminId, ':now': now },
  );
  const row = await db.get("SELECT contest_id FROM daily_contests WHERE contest_date = :date AND category = 'legacy'", { ':date': contestDate });
  return { contestId: row.contest_id };
}

export async function addContestItems(db, contestId, items) {
  const contest = await getContest(db, contestId);
  if (contest.status !== 'draft' || !Array.isArray(items) || items.length !== 5 ||
      items.some((item, index) => !item || !Number.isSafeInteger(item.questionId) ||
        item.questionId <= 0 || item.position !== index + 1) ||
      new Set(items.map(item => item.questionId)).size !== 5) {
    throw new RequestError('INVALID_INPUT', 'Select five distinct questions for a draft');
  }
  const bindings = { ':id': contestId };
  const selection = items.map(({ questionId }, index) => {
    bindings[':question' + index] = questionId;
    return '(CAST(:question' + index + ' AS BIGINT), ' + (index + 1) + ')';
  }).join(', ');
  const result = await db.run(
    `WITH selection(question_id, position) AS (VALUES ${selection}), approved AS (
       SELECT q.question_id, v.version_id, q.category, s.position,
         CASE q.difficulty WHEN 'easy' THEN 10 WHEN 'medium' THEN 15 WHEN 'hard' THEN 20 END AS value
       FROM selection s JOIN questions q ON q.question_id = s.question_id
       JOIN question_versions v ON v.version_id = q.approved_version_id AND v.question_id = q.question_id
       WHERE q.status = 'approved'
     )
     INSERT INTO contest_items (contest_id, question_id, version_id, position, score_value, category)
     SELECT :id, question_id, version_id, position, value, category FROM approved
     WHERE (SELECT status FROM daily_contests WHERE contest_id = :id) = 'draft'
       AND NOT EXISTS (SELECT 1 FROM contest_items WHERE contest_id = :id)
       AND (SELECT COUNT(*) FROM approved WHERE value = 10) = 2
       AND (SELECT COUNT(*) FROM approved WHERE value = 15) = 2
       AND (SELECT COUNT(*) FROM approved WHERE value = 20) = 1`,
    bindings,
  );
  if (result.rowsAffected === 5) return;
  const current = await db.all('SELECT question_id FROM contest_items WHERE contest_id = :id ORDER BY position', { ':id': contestId });
  if (current.length !== 5 || current.some((row, i) => row.question_id !== items[i].questionId)) {
    throw new RequestError('INVALID_INPUT', 'Draft needs two easy, two medium and one hard approved question');
  }
}

export async function publishContest(db, contestId, now = Date.now()) {
  const contest = await getContest(db, contestId);
  if (contest.status === 'published') return;
  const result = await db.run(
    `UPDATE daily_contests SET status = 'published', published_at = :now, updated_at = :now
     WHERE contest_id = :id AND status = 'draft' AND contest_date + :day > :now
       AND (SELECT COUNT(*) FROM contest_items WHERE contest_id = :id) = 5
       AND (SELECT COUNT(*) FROM contest_items WHERE contest_id = :id AND score_value = 10) = 2
       AND (SELECT COUNT(*) FROM contest_items WHERE contest_id = :id AND score_value = 15) = 2
       AND (SELECT COUNT(*) FROM contest_items WHERE contest_id = :id AND score_value = 20) = 1
       AND NOT EXISTS (
         SELECT 1 FROM contest_items ci LEFT JOIN questions q ON q.question_id = ci.question_id
         LEFT JOIN question_versions v ON v.version_id = ci.version_id AND v.question_id = ci.question_id
         WHERE ci.contest_id = :id AND (
           v.version_id IS NULL OR q.status IS DISTINCT FROM 'approved' OR q.approved_version_id IS DISTINCT FROM ci.version_id
         )
       )`,
    { ':id': contestId, ':day': DAY, ':now': now },
  );
  if (!result.rowsAffected) throw new RequestError('INVALID_INPUT', 'Contest is expired or has invalid questions');
}

export async function closeContest(db, contestId, now = Date.now()) {
  const contest = await getContest(db, contestId);
  if (contest.status === 'closed') return;
  const result = await db.run(
    `UPDATE daily_contests SET status = 'closed', closed_at = :now, updated_at = :now
     WHERE contest_id = :id AND status = 'published'
       AND (CASE WHEN category = 'legacy' THEN contest_date ELSE contest_date + :day END) <= :now`,
    { ':id': contestId, ':now': now, ':day': DAY },
  );
  if (!result.rowsAffected) throw new RequestError('CONTEST_CLOSED', 'Contest is not open');
}

export async function listContests(db) {
  const rows = await db.all(
    'SELECT * FROM daily_contests ORDER BY contest_date DESC LIMIT 30',
  );
  return rows.map(row => ({ ...contestSummary(row), category: row.category }));
}

export async function getItems(db, contestId) {
  return db.all(publicItemsQuery, { ':contestId': contestId });
}

export async function getScoringItems(db, contestId) {
  return db.all(
    `SELECT ci.item_id AS "itemId", ci.score_value AS "scoreValue", v.correct_option AS "correctOption",
       v.explanation, v.source, cv.reason AS "voidReason", cv.voided_at AS "voidedAt"
     FROM contest_items ci JOIN question_versions v ON v.version_id = ci.version_id
     LEFT JOIN contest_item_voids cv ON cv.item_id = ci.item_id
     WHERE ci.contest_id = :contestId ORDER BY ci.position`,
    { ':contestId': contestId },
  );
}

function getSubmission(db, userId, contestId) {
  return db.get(
    'SELECT * FROM final_submissions WHERE user_id = :user AND contest_id = :contest AND is_void = 0',
    { ':user': userId, ':contest': contestId },
  );
}

function receipt(row) {
  return { submissionId: row.submission_id, submittedAt: row.submitted_at };
}

export async function todayForPlayer(db, userId, now = Date.now()) {
  const contest = await db.get(
    `SELECT * FROM daily_contests WHERE contest_date = :today AND category = 'legacy'
     AND status = 'published' AND published_at <= :now`,
    { ':today': tehranDayStart(now), ':now': now },
  );
  const finished = await db.get(
    `SELECT c.contest_id FROM final_submissions s JOIN daily_contests c ON c.contest_id = s.contest_id
     WHERE s.user_id = :user AND s.is_void = 0
       AND ${contestResultsVisible}
     ORDER BY c.contest_date DESC LIMIT 1`,
    { ':user': userId, ':day': DAY, ':now': now },
  );
  const latestResultContestId = finished?.contest_id ?? null;
  if (!contest) return { contest: null, items: [], submission: null, latestResultContestId };
  const submission = await getSubmission(db, userId, contest.contest_id);
  return {
    contest: contestSummary(contest),
    items: submission ? [] : await getItems(db, contest.contest_id),
    submission: submission ? receipt(submission) : null,
    latestResultContestId,
  };
}

export async function submitAnswers(db, userId, contestId, answers, clock = Date.now) {
  const contest = await getContest(db, contestId);
  if (contest.category !== 'legacy') throw new RequestError('INVALID_INPUT', 'Start the timed quiz first');
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    throw new RequestError('INVALID_INPUT', 'Answers must be an object');
  }
  const items = await getScoringItems(db, contestId);
  const allowed = new Set(items.map(item => String(item.itemId)));
  const selections = Object.entries(answers);
  if (!selections.length || selections.some(([item, choice]) => !allowed.has(item) || !options.includes(choice))) {
    throw new RequestError('INVALID_INPUT', 'Select at least one valid answer');
  }
  const answersJson = JSON.stringify(Object.fromEntries(selections));
  const now = clock();
  const sql = `WITH clock AS MATERIALIZED (SELECT CAST(:now AS BIGINT) AS current_ms)
     INSERT INTO final_submissions (user_id, contest_id, contest_date, submitted_at, answers_json)
     SELECT :user, c.contest_id, c.contest_date, clock.current_ms, :answers FROM daily_contests c CROSS JOIN clock
       WHERE c.contest_id = :id AND c.status = 'published' AND c.published_at <= clock.current_ms
         AND c.contest_date <= clock.current_ms AND c.contest_date + :day > clock.current_ms
         AND NOT EXISTS (SELECT 1 FROM daily_quiz_attempts a WHERE a.user_id = :user AND a.contest_date = c.contest_date)
     ON CONFLICT DO NOTHING`;
  const [, , result] = await db.transaction([
    { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' },
    { sql: 'SELECT user_id FROM users WHERE user_id = :user FOR UPDATE', bindings: { ':user': userId } },
    { sql, bindings: { ':user': userId, ':id': contestId, ':day': DAY, ':answers': answersJson, ':now': now } },
  ]);
  const saved = await getDaySubmission(db, userId, contest.contest_date);
  if (!saved) throw new RequestError('CONTEST_CLOSED', 'Contest is not accepting submissions');
  const stored = saved.answers_json ? JSON.parse(saved.answers_json) : {};
  if (saved.contest_id !== contestId || Object.keys(stored).length !== selections.length ||
      selections.some(([item, choice]) => stored[item] !== choice)) {
    throw new RequestError('ALREADY_SUBMITTED', 'Different answers are already registered');
  }
  return { ...receipt(saved), alreadySubmitted: !result.rowsAffected };
}

export function getDaySubmission(db, userId, day) {
  return db.get(
    `SELECT s.* FROM final_submissions s JOIN daily_contests c ON c.contest_id = s.contest_id
     WHERE s.user_id = :user AND c.contest_date = :day AND s.is_void = 0`,
    { ':user': userId, ':day': day },
  );
}

export async function voidContestItem(db, contestId, itemId, reason, adminId, now = Date.now()) {
  requireId(contestId);
  requireId(itemId);
  const explanation = typeof reason === 'string' ? reason.trim() : '';
  if (!explanation || explanation.length > 2000) throw new RequestError('INVALID_INPUT', 'Reason required');
  const result = await db.run(
    `INSERT INTO contest_item_voids (item_id, admin_id, reason, voided_at)
     SELECT ci.item_id, :admin, :reason, :now
     FROM contest_items ci JOIN daily_contests c ON c.contest_id = ci.contest_id
     WHERE ci.item_id = :item AND ci.contest_id = :contest AND c.status IN ('published', 'closed')
     ON CONFLICT (item_id) DO NOTHING`,
    { ':admin': adminId, ':reason': explanation, ':now': now, ':item': itemId, ':contest': contestId },
  );
  if (!result.rowsAffected) {
    const existing = await db.get(
      `SELECT cv.item_id FROM contest_item_voids cv JOIN contest_items ci ON ci.item_id = cv.item_id
       WHERE cv.item_id = :item AND ci.contest_id = :contest`,
      { ':item': itemId, ':contest': contestId },
    );
    if (!existing) throw new RequestError('NOT_FOUND', 'Published contest item not found');
  }
}
