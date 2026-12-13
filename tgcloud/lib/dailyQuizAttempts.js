import { RequestError, requireId } from './auth.js';
import { options } from './questions.js';
import { DAY } from './tehranTime.js';

export const QUIZ_DURATION_SECONDS = 150;
const clock = `WITH clock AS MATERIALIZED (
  SELECT CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS current_ms
)`;
const isolation = { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' };
const lockUser = userId => ({
  sql: 'SELECT user_id FROM users WHERE user_id = :user FOR UPDATE', bindings: { ':user': userId },
});

export async function startDailyQuiz(db, userId, contestId) {
  requireId(contestId);
  const bindings = { ':user': userId, ':contest': contestId, ':day': DAY, ':duration': QUIZ_DURATION_SECONDS * 1000 };
  const [, , inserted] = await db.transaction([
    isolation,
    lockUser(userId),
    {
      sql: `${clock}
        INSERT INTO daily_quiz_attempts (user_id, contest_date, contest_id, started_at, deadline_at)
        SELECT :user, c.contest_date, c.contest_id, clock.current_ms,
          LEAST(clock.current_ms + :duration, c.contest_date + :day)
        FROM daily_contests c CROSS JOIN clock
        WHERE c.contest_id = :contest AND c.category <> 'legacy' AND c.status = 'published'
          AND c.contest_date <= clock.current_ms AND clock.current_ms < c.contest_date + :day
          AND c.published_at <= clock.current_ms
          AND EXISTS (SELECT 1 FROM contest_items i WHERE i.contest_id = c.contest_id)
          AND NOT EXISTS (SELECT 1 FROM final_submissions s WHERE s.user_id = :user AND s.contest_date = c.contest_date)
        ON CONFLICT (user_id, contest_date) DO NOTHING RETURNING deadline_at`,
      bindings,
    },
  ]);
  return inserted.rows[0]?.deadline_at ?? null;
}

export async function saveDailyQuizAnswer(db, userId, { contestId, itemId, option }) {
  requireId(contestId);
  requireId(itemId);
  if (!options.includes(option)) throw new RequestError('INVALID_INPUT', 'Choose a valid answer');
  const scope = { ':user': userId, ':contest': contestId };
  const [, , updated] = await db.transaction([
    isolation,
    {
      sql: 'SELECT user_id FROM daily_quiz_attempts WHERE user_id = :user AND contest_id = :contest FOR UPDATE',
      bindings: scope,
    },
    {
      sql: `${clock}
        UPDATE daily_quiz_attempts AS a SET answers_json = CAST(
          CAST(a.answers_json AS JSONB) || jsonb_build_object(CAST(CAST(:item AS BIGINT) AS TEXT), CAST(:option AS TEXT)) AS TEXT)
        FROM clock
        WHERE a.user_id = :user AND a.contest_id = :contest AND a.finalized_at IS NULL
          AND clock.current_ms < a.deadline_at
          AND EXISTS (SELECT 1 FROM contest_items i WHERE i.contest_id = a.contest_id AND i.item_id = :item)`,
      bindings: { ...scope, ':item': itemId, ':option': option },
    },
  ]);
  if (!updated.rowsAffected) throw new RequestError('CONTEST_CLOSED', 'Answer was not saved');
  return { itemId, option };
}

export async function finalizeDailyQuizzes(db, userId = null, contestId = null) {
  const early = contestId !== null;
  const scope = early ? 'a.user_id = :user AND a.contest_id = :contest' :
    userId !== null ? 'a.user_id = :user' : 'TRUE';
  const bindings = early ? { ':user': userId, ':contest': contestId } : userId !== null ? { ':user': userId } : {};
  const results = await db.transaction([
    isolation,
    ...(early ? [{
      sql: `SELECT a.user_id FROM daily_quiz_attempts a WHERE ${scope} FOR UPDATE`, bindings,
    }] : []),
    {
      sql: `${clock}
        UPDATE daily_quiz_attempts AS a SET finalized_at = LEAST(clock.current_ms, a.deadline_at)
        FROM clock WHERE ${scope} AND a.finalized_at IS NULL
        ${early ? '' : 'AND a.deadline_at <= clock.current_ms'}`,
      bindings,
    },
    {
      sql: `INSERT INTO final_submissions (user_id, contest_id, contest_date, submitted_at, answers_json)
        SELECT a.user_id, a.contest_id, a.contest_date, a.finalized_at, a.answers_json
        FROM daily_quiz_attempts a WHERE ${scope} AND a.finalized_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM final_submissions s WHERE s.user_id = a.user_id AND s.contest_date = a.contest_date)
        ON CONFLICT DO NOTHING`,
      bindings,
    },
  ]);
  return results.at(-1).rowsAffected;
}

export async function readDailyQuizAttempt(db, userId, day) {
  const row = await db.get(`${clock}
    SELECT a.contest_id AS "contestId", a.started_at AS "startedAt", a.deadline_at AS "deadlineAt",
      a.answers_json, clock.current_ms AS "serverNow"
    FROM daily_quiz_attempts a CROSS JOIN clock
    WHERE a.user_id = :user AND a.contest_date = :day AND a.finalized_at IS NULL`,
  { ':user': userId, ':day': day });
  if (!row) return null;
  const { answers_json, ...attempt } = row;
  return { ...attempt, answers: JSON.parse(answers_json) };
}
