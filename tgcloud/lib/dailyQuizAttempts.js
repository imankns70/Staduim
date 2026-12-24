import { RequestError, requireId } from './auth.js';
import { options } from './questions.js';
import { DAY } from './tehranTime.js';
import { questionFamilySql } from './questionSelection.js';

export const QUIZ_DURATION_SECONDS = 90;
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
            ${questionFamilySql('q')} AS family
          FROM ${bank} JOIN daily_contests c ON q.category = c.category JOIN quiz_runs a ON a.contest_id = c.contest_id
          LEFT JOIN seen s ON s.question_id = q.question_id
          WHERE a.user_id = :user AND a.request_key = :key AND a.finished_at IS NULL
            AND q.bank_template NOT LIKE 'pair-%'
            AND NOT EXISTS (SELECT 1 FROM quiz_cards i WHERE i.run_id = a.run_id)
        ), ranked AS (
          SELECT *, ROW_NUMBER() OVER (
            PARTITION BY family ORDER BY CASE WHEN difficulty = 'hard' THEN 1 ELSE 0 END,
              last_seen, RANDOM()
          ) AS family_pos,
          ROW_NUMBER() OVER (
            PARTITION BY difficulty ORDER BY last_seen, RANDOM()
          ) AS difficulty_pos,
          ROW_NUMBER() OVER (
            PARTITION BY (difficulty = 'hard') ORDER BY last_seen, RANDOM()
          ) AS hard_pos
          FROM candidates
        ), chosen AS (
          SELECT * FROM ranked
          WHERE difficulty <> 'hard' OR hard_pos = 1
          ORDER BY
            family_pos,
            CASE WHEN difficulty = 'hard' THEN 1 ELSE 0 END,
            difficulty_pos, difficulty, last_seen, RANDOM() LIMIT 5
        ), shuffled AS (SELECT *, ROW_NUMBER() OVER (ORDER BY RANDOM()) AS n FROM chosen)
        INSERT INTO quiz_cards (run_id, question_id, version_id, position, points, permutation)
        SELECT run_id, question_id, version_id, n,
          20,
          CAST(CASE n WHEN 1 THEN :a WHEN 2 THEN :b WHEN 3 THEN :c WHEN 4 THEN :d ELSE :e END AS INTEGER)
        FROM shuffled`,
      bindings: { ...scope, ...Object.fromEntries([':a', ':b', ':c', ':d', ':e'].map(k => [k, Math.floor(Math.random() * 24)])) },
    },
  ]);
  return inserted.rows[0]?.deadline_at ?? null;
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
  const item = { itemId: row.item_id, position: row.position, scoreValue: row.points,
    category: row.category, questionText: row.question_text, difficulty: row.difficulty };
  options.forEach((key, i) => { item['option' + key] = row['option_' + order[i].toLowerCase()]; });
  if (reveal || row.selected) Object.assign(item, {
    correctOption: options[order.indexOf(row.correct_option)], userAnswer: row.selected,
    voidReason: null, explanation: row.explanation, source: row.source, isCorrect: !!row.awarded, scoreAwarded: row.awarded ?? 0,
  });
  return item;
}

const cards = `SELECT i.*, q.category, q.difficulty, v.question_text, v.option_a, v.option_b, v.option_c, v.option_d,
  v.correct_option, v.explanation, v.source FROM quiz_cards i JOIN question_versions v ON v.version_id = i.version_id JOIN questions q ON q.question_id = i.question_id`;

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
  const awarded = displayCard(row, true).correctOption === option ? row.points : 0;
  const [, , , receipt] = await db.transaction([
    isolation,
    { sql: 'SELECT run_id FROM quiz_runs WHERE user_id = :user AND run_id = :run FOR UPDATE', bindings: scope },
    { sql: `${clock} UPDATE quiz_cards SET selected = :option, awarded = :award
        WHERE item_id = :item AND run_id = :run AND selected IS NULL AND EXISTS (
          SELECT 1 FROM quiz_runs r CROSS JOIN clock WHERE r.run_id = :run AND r.user_id = :user
            AND r.finished_at IS NULL AND current_ms < r.deadline_at)`,
      bindings: { ...bindings, ':option': option, ':award': awarded } },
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
