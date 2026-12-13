// tgcloud/lib/topicChallenges.js
import { DAY, tehranDayStart } from './tehranTime.js';
import { RequestError, requireId } from './auth.js';
import { TOPIC_PILOT, topicDailyScore } from './scoring.js';
import { recordTopicAttempt, topicDailyScores, topicVoidEvents } from './scoreLedger.js';

export { TOPIC_PILOT };
export const CATEGORIES = TOPIC_PILOT.categories;

const readCommitted = { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' };
const lockChallenge = id => ({
  sql: 'SELECT status FROM topic_challenges WHERE challenge_id=:c FOR UPDATE', bindings: { ':c': id },
});
const draftChallenge = "EXISTS (SELECT 1 FROM topic_challenges WHERE challenge_id=:c AND status='draft')";

export async function getOrCreateChallenge(db, date, category, adminId) {
  const row = await db.get('SELECT * FROM topic_challenges WHERE challenge_date = :d AND category = :c', { ':d': date, ':c': category });
  if (row) return row;
  const now = Date.now();
  await db.run(`INSERT INTO topic_challenges (challenge_date, category, status, created_by, created_at, updated_at)
    VALUES (:d,:c,:s,:a,:n,:n) ON CONFLICT (challenge_date, category) DO NOTHING`,
    { ':d': date, ':c': category, ':s': 'draft', ':a': adminId ?? 0, ':n': now });
  return await db.get('SELECT * FROM topic_challenges WHERE challenge_date = :d AND category = :c', { ':d': date, ':c': category });
}

export async function listChallenges(db) {
  return await db.all('SELECT * FROM topic_challenges ORDER BY challenge_date DESC, category');
}

export async function setItems(db, challengeId, items) {
  requireId(challengeId);
  if (!Array.isArray(items) || items.some(item => !item)) throw new RequestError('INVALID_INPUT', 'Choose draft items');
  const statements = items.map(({ questionId, versionId, position }) => ({
    sql: `INSERT INTO topic_challenge_items (challenge_id, question_id, version_id, position, score_value)
      SELECT :c,:q,:v,:p,0 WHERE ${draftChallenge}`,
    bindings: { ':c': challengeId, ':q': requireId(questionId), ':v': requireId(versionId),
      ':p': requireId(position) },
  }));
  const [, challenge] = await db.transaction([readCommitted, lockChallenge(challengeId), ...statements]);
  if (challenge.rows[0]?.status !== 'draft') throw new RequestError('INVALID_INPUT', 'Choose a draft challenge');
}

export async function publishChallenge(db, challengeId) {
  requireId(challengeId);
  const now = Date.now();
  const { easy, medium, hard } = TOPIC_PILOT.pointsByDifficulty;
  const points = { ':c': challengeId, ':easy': easy, ':medium': medium, ':hard': hard };
  const fixedPoints = "CASE q.difficulty WHEN 'easy' THEN :easy WHEN 'medium' THEN :medium WHEN 'hard' THEN :hard ELSE ci.score_value END";
  const [, challenge, , published] = await db.transaction([
    readCommitted,
    lockChallenge(challengeId),
    {
      sql: `UPDATE topic_challenge_items AS ci SET score_value = ${fixedPoints}
        FROM questions q WHERE ci.challenge_id = :c AND q.question_id = ci.question_id AND ${draftChallenge}`,
      bindings: points,
    },
    {
      sql: `UPDATE topic_challenges SET status='published', published_at=:now, updated_at=:now
        WHERE challenge_id=:c AND status='draft'
          AND EXISTS (SELECT 1 FROM topic_challenge_items WHERE challenge_id = :c)
          AND NOT EXISTS (
            SELECT 1 FROM topic_challenge_items ci
            LEFT JOIN questions q ON q.question_id = ci.question_id
            LEFT JOIN question_versions v ON v.version_id = ci.version_id AND v.question_id = ci.question_id
            WHERE ci.challenge_id = :c AND (v.version_id IS NULL OR q.status IS DISTINCT FROM 'approved'
              OR q.approved_version_id IS DISTINCT FROM ci.version_id OR ci.score_value <> ${fixedPoints})
          )`,
      bindings: { ...points, ':now': now },
    },
  ]);
  if (challenge.rows[0]?.status === 'published' || published.rowsAffected) return;
  throw new RequestError('INVALID_INPUT', 'Publish a draft with approved items');
}

export async function voidItem(db, itemId, adminId, reason) {
  // The exclusive lock orders the void against both attempt and event writes.
  const [, item] = await db.transaction([
    readCommitted,
    { sql: 'SELECT item_id FROM topic_challenge_items WHERE item_id=:i FOR UPDATE', bindings: { ':i': itemId } },
    {
      sql: `INSERT INTO topic_item_voids (item_id, admin_id, reason, voided_at)
        SELECT item_id, :admin, :reason, CAST(EXTRACT(EPOCH FROM clock_timestamp()) * 1000 AS BIGINT)
        FROM topic_challenge_items WHERE item_id = :i
        ON CONFLICT (item_id) DO NOTHING`,
      bindings: { ':i': itemId, ':admin': adminId, ':reason': reason },
    },
    topicVoidEvents(itemId),
  ]);
  if (!item.rows.length) throw new RequestError('NOT_FOUND', 'Challenge item not found');
}

async function publishFromBank(db, day, category, now) {
  const scope = { ':day': day, ':category': category };
  const approved = `FROM questions q
    JOIN question_versions v ON v.version_id = q.approved_version_id AND v.question_id = q.question_id
    WHERE q.category = :category AND q.status = 'approved'`;
  const draft = `SELECT challenge_id FROM topic_challenges
    WHERE challenge_date = :day AND category = :category AND status = 'draft'`;
  const unusedDraft = `SELECT c.challenge_id FROM (${draft}) c WHERE NOT EXISTS (
    SELECT 1 FROM topic_challenge_items i
    WHERE i.challenge_id = c.challenge_id AND (
      EXISTS (SELECT 1 FROM topic_attempts a WHERE a.item_id = i.item_id)
      OR EXISTS (SELECT 1 FROM topic_item_voids iv WHERE iv.item_id = i.item_id)
    )
  )`;
  const { easy, medium, hard } = TOPIC_PILOT.pointsByDifficulty;
  await db.transaction([
    readCommitted,
    {
      sql: `INSERT INTO topic_challenges (challenge_date, category, status, created_by, created_at, updated_at)
        SELECT :day, :category, 'draft', 0, :now, :now WHERE EXISTS (SELECT 1 ${approved})
        ON CONFLICT (challenge_date, category) DO NOTHING`,
      bindings: { ...scope, ':now': now },
    },
    { sql: `${draft} FOR UPDATE`, bindings: scope },
    // Older admin workflows could leave staged items. Keep any item history
    // intact, and lock draft items before checking for a concurrent void.
    {
      sql: `SELECT item_id FROM topic_challenge_items
        WHERE challenge_id IN (${draft}) ORDER BY item_id FOR UPDATE`,
      bindings: scope,
    },
    {
      sql: `DELETE FROM topic_challenge_items
        WHERE challenge_id IN (${unusedDraft})`,
      bindings: scope,
    },
    {
      sql: `WITH candidates AS (
        SELECT q.question_id, v.version_id, ROW_NUMBER() OVER (ORDER BY RANDOM()) AS position,
          CASE q.difficulty
            WHEN 'easy' THEN CAST(:easy AS BIGINT)
            WHEN 'medium' THEN CAST(:medium AS BIGINT)
            WHEN 'hard' THEN CAST(:hard AS BIGINT)
          END AS points
        ${approved}
      )
      INSERT INTO topic_challenge_items (challenge_id, question_id, version_id, position, score_value)
      SELECT c.challenge_id, q.question_id, q.version_id, q.position, q.points
      FROM (${unusedDraft}) c CROSS JOIN candidates q
      WHERE q.position <= :limit
        AND NOT EXISTS (SELECT 1 FROM topic_challenge_items i WHERE i.challenge_id = c.challenge_id)`,
      bindings: { ...scope, ':easy': easy, ':medium': medium, ':hard': hard, ':limit': TOPIC_PILOT.quotaPerCategoryPerDay },
    },
    {
      sql: `UPDATE topic_challenges SET status = 'published', published_at = :now, updated_at = :now
        WHERE challenge_id IN (${unusedDraft})
          AND EXISTS (SELECT 1 FROM topic_challenge_items i WHERE i.challenge_id = topic_challenges.challenge_id)`,
      bindings: { ...scope, ':now': now },
    },
  ]);
}

async function getRoundItems(db, userId, challengeId, reveal) {
  const rows = await db.all(
    `SELECT i.item_id AS "itemId", i.position, v.question_text AS "questionText",
      v.option_a AS "optionA", v.option_b AS "optionB", v.option_c AS "optionC", v.option_d AS "optionD",
      a.attempt_id AS receipt, a.selected_option AS "selectedOption", iv.item_id IS NOT NULL AS voided
      ${reveal ? `, v.correct_option AS "correctOption", a.is_correct AS "isCorrect",
        CASE WHEN iv.item_id IS NOT NULL THEN 0 ELSE a.raw_score END AS "rawScore"` : ''}
    FROM topic_challenge_items i
    JOIN question_versions v ON v.version_id = i.version_id
    LEFT JOIN topic_attempts a ON a.user_id = :u AND a.challenge_id = i.challenge_id AND a.question_id = i.question_id
    LEFT JOIN topic_item_voids iv ON iv.item_id = i.item_id
    WHERE i.challenge_id = :c ORDER BY i.position`,
    { ':u': userId, ':c': challengeId },
  );
  return rows.map(item => ({ ...item, voided: !!item.voided,
    ...(reveal ? { isCorrect: item.isCorrect === null ? null : !!item.isCorrect } : {}) }));
}

export async function getToday(db, userId, now = Date.now()) {
  const day = tehranDayStart(now);
  const listRounds = () => db.all(
    `SELECT challenge_id, category, status, closed_at FROM topic_challenges
      WHERE challenge_date = :day AND status IN ('published','closed')`,
    { ':day': day },
  );
  let rounds = await listRounds();
  const missing = CATEGORIES.filter(category => !rounds.some(round => round.category === category));
  if (missing.length) {
    for (const category of missing) await publishFromBank(db, day, category, now);
    rounds = await listRounds();
  }
  const closed = await db.all(
    `SELECT category, "challengeId", day FROM (
      SELECT c.category, c.challenge_id AS "challengeId", c.challenge_date AS day,
        ROW_NUMBER() OVER (PARTITION BY c.category ORDER BY c.challenge_date DESC) AS recency
      FROM topic_challenges c
      WHERE (c.status = 'closed' OR (c.status = 'published' AND c.challenge_date + :day <= :now))
        AND EXISTS (SELECT 1 FROM topic_attempts a WHERE a.challenge_id = c.challenge_id AND a.user_id = :u)
    ) history WHERE recency = 1`,
    { ':day': DAY, ':now': now, ':u': userId },
  );
  const categories = await Promise.all(CATEGORIES.map(async category => {
    const round = rounds.find(round => round.category === category);
    const previous = closed.find(round => round.category === category);
    const latestResult = previous ? { challengeId: previous.challengeId, day: previous.day } : null;
    if (!round) return { category, status: 'unavailable', challengeId: null, closesAt: null, remaining: 0, items: [], latestResult };
    const items = await getRoundItems(db, userId, round.challenge_id, false);
    const used = items.filter(item => item.receipt !== null).length;
    const unanswered = items.filter(item => item.receipt === null && !item.voided).length;
    return {
      category, status: round.status, challengeId: round.challenge_id, closesAt: round.closed_at ?? day + DAY,
      remaining: round.status === 'closed' ? 0 : Math.max(0, Math.min(unanswered, TOPIC_PILOT.quotaPerCategoryPerDay - used)),
      items, latestResult,
    };
  }));
  return { day, categories };
}

async function retryReceipt(db, attempt, selectedOption) {
  if (attempt.selected_option !== selectedOption) {
    const err = new Error('Changed option rejected');
    err.code = 'OPTION_CHANGED';
    throw err;
  }
  await recordTopicAttempt(db, attempt.item_id, attempt.attempt_id);
  return { receipt: attempt.attempt_id, duplicate: true };
}

export async function submitAnswer(db, userId, itemId, selectedOption) {
  const item = await db.get('SELECT * FROM topic_challenge_items WHERE item_id = :i', { ':i': itemId });
  if (!item) throw new Error('ITEM_NOT_FOUND');
  const now = Date.now();
  // check existing attempt first
  const existing = await db.get(`SELECT * FROM topic_attempts
    WHERE user_id = :u AND challenge_id = :c AND question_id = :q`,
  { ':u': userId, ':c': item.challenge_id, ':q': item.question_id });
  if (existing) return retryReceipt(db, existing, selectedOption);
  // deadline enforcement
  const ch = await db.get('SELECT * FROM topic_challenges WHERE challenge_id = :c', { ':c': item.challenge_id });
  const dayStart = tehranDayStart();
  const dayEnd = dayStart + DAY;
  if (!ch || ch.status !== 'published' || ch.challenge_date !== dayStart || now < dayStart || now >= dayEnd) {
    throw new RequestError('CONTEST_CLOSED', 'Challenge closed');
  }
  const quota = TOPIC_PILOT.quotaPerCategoryPerDay;
  const scope = { ':u': userId, ':c': item.challenge_id, ':i': itemId, ':q': item.question_id,
    ':d': dayStart, ':deadline': dayEnd };
  const challengeOpen = `EXISTS (
    SELECT 1 FROM topic_challenges WHERE challenge_id=:c AND status='published' AND challenge_date=:d
      AND EXTRACT(EPOCH FROM clock_timestamp()) * 1000 < :deadline
  )`;
  const itemVoided = 'EXISTS (SELECT 1 FROM topic_item_voids WHERE item_id = :i)';
  // Each challenge ID identifies one category and Tehran day.
  const attemptsUsed = `SELECT COUNT(*) AS used FROM topic_attempts WHERE user_id=:u AND challenge_id=:c`;
  // Take the player's lock in a separate statement so the insert sees attempts
  // committed by the previous lock holder in its Read Committed snapshot.
  const [, , , result, state] = await db.transaction([
    readCommitted,
    { sql: 'SELECT user_id FROM users WHERE user_id=:u FOR UPDATE', bindings: { ':u': userId } },
    { sql: 'SELECT item_id FROM topic_challenge_items WHERE item_id=:i FOR SHARE', bindings: { ':i': itemId } },
    {
      sql: `INSERT INTO topic_attempts
        (user_id, question_id, challenge_id, item_id, selected_option, is_correct, raw_score, counted_score, created_at)
        SELECT :u, i.question_id, i.challenge_id, i.item_id, :s,
          CASE WHEN v.correct_option = :s THEN 1 ELSE 0 END,
          CASE WHEN v.correct_option = :s THEN i.score_value ELSE 0 END, 0, :n
        FROM topic_challenge_items i JOIN question_versions v ON v.version_id = i.version_id AND v.question_id = i.question_id
        WHERE i.item_id = :i AND ${challengeOpen} AND NOT ${itemVoided} AND (${attemptsUsed}) < :quota
        ON CONFLICT (user_id, challenge_id, question_id) DO NOTHING
        RETURNING attempt_id`,
      bindings: { ':u': userId, ':c': item.challenge_id, ':i': itemId, ':d': dayStart,
        ':deadline': dayEnd, ':s': selectedOption, ':n': now, ':quota': quota },
    },
    {
      sql: `SELECT quota.used, ${challengeOpen} AS is_open, ${itemVoided} AS is_voided,
          a.attempt_id, a.item_id, a.selected_option
        FROM (${attemptsUsed}) AS quota
        LEFT JOIN topic_attempts a ON a.user_id=:u AND a.challenge_id=:c AND a.question_id=:q`,
      bindings: scope,
    },
  ]);
  if (!result.rowsAffected) {
    const outcome = state.rows[0];
    if (outcome.attempt_id !== null) return retryReceipt(db, outcome, selectedOption);
    if (outcome.is_open) {
      if (outcome.is_voided) throw new RequestError('ITEM_VOIDED', 'Challenge item is voided');
      if (outcome.used >= quota) throw new RequestError('QUOTA_EXCEEDED', 'Daily challenge quota reached');
    }
    throw new RequestError('CONTEST_CLOSED', 'Challenge closed');
  }
  const { attempt_id: attemptId } = result.rows[0];
  await recordTopicAttempt(db, itemId, attemptId);
  return { receipt: attemptId, isCorrect: null, points: null };
}

export async function getResult(db, userId, challengeId) {
  const now = Date.now();
  const ch = await db.get('SELECT * FROM topic_challenges WHERE challenge_id = :c', { ':c': challengeId });
  if (!ch || ch.status === 'draft') throw new RequestError('NOT_FOUND', 'Challenge not found');
  const closed = ch.status === 'closed' || now >= ch.challenge_date + DAY;
  const attempts = await db.all(
    `SELECT a.attempt_id, a.is_correct, a.raw_score, iv.voided_at, v.correct_option
     FROM topic_attempts a LEFT JOIN topic_challenge_items i ON i.item_id = a.item_id
     LEFT JOIN question_versions v ON v.version_id = i.version_id
     LEFT JOIN topic_item_voids iv ON iv.item_id = a.item_id
     WHERE a.user_id = :u AND a.challenge_id = :c ORDER BY a.attempt_id`,
    { ':u': userId, ':c': challengeId },
  );
  const [scores] = closed ? await topicDailyScores(db, ch.challenge_date, ch.challenge_date + DAY, now, userId) : [];
  const { dailyRaw, dailyCounted } = scores ?? topicDailyScore(0);
  return {
    challengeId, category: ch.category, day: ch.challenge_date, closed, dailyRaw, dailyCounted,
    items: closed ? await getRoundItems(db, userId, challengeId, true) : [],
    attempts: attempts.map(a => ({
      attemptId: a.attempt_id, voided: a.voided_at !== null,
      correctOption: closed ? a.correct_option : null,
      isCorrect: closed ? !!a.is_correct : null,
      rawScore: closed ? (a.voided_at === null ? a.raw_score : 0) : null,
    })),
  };
}
