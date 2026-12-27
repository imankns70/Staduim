import { contestSummary } from './contests.js';
import { DAY, tehranDayStart } from './tehranTime.js';
import { RequestError, requireId } from './auth.js';
import { bank, finalizeDailyQuizzes, getCards, getPerfectStreak } from './dailyQuizAttempts.js';

const categories = ['iran_football', 'europe_football'];

async function bestScore(db, userId, day, through = null) {
  const row = await db.get(`SELECT COALESCE(MAX(score), 0) AS best FROM quiz_runs
    WHERE user_id = :user AND contest_date = :day AND finished_at IS NOT NULL
      AND (CAST(:through AS BIGINT) IS NULL OR run_id <= :through)`,
    { ':user': userId, ':day': day, ':through': through });
  return row.best;
}

export async function quizResult(db, userId, runId) {
  const run = await db.get('SELECT * FROM quiz_runs WHERE user_id = :user AND run_id = :run AND finished_at IS NOT NULL',
    { ':user': userId, ':run': requireId(runId) });
  if (!run) throw new RequestError('NO_SUBMISSION', 'Round not finished');
  const [items, previous] = await Promise.all([
    getCards(db, runId, true), bestScore(db, userId, run.contest_date, runId - 1),
  ]);
  const dailyScore = Math.max(previous, run.score);
  return {
    contest: { contestDate: run.contest_date, contestId: run.contest_id, closesAt: run.deadline_at },
    items, totalScore: run.score, maxScore: items.reduce((total, item) => total + item.scoreValue, 0),
    dailyScore, added: dailyScore - previous,
    elapsed: Math.ceil((run.finished_at - run.started_at) / 1000),
  };
}

export async function dailyQuizToday(db, userId, now = Date.now()) {
  const day = tehranDayStart(now);
  await finalizeDailyQuizzes(db, userId);
  const scope = { ':user': userId, ':day': day };
  const [rounds, current, latest, dailyScore, perfectStreak] = await Promise.all([
    db.all(`SELECT c.*, (SELECT COUNT(*) FROM ${bank} WHERE q.category = c.category) AS question_count
      FROM daily_contests c WHERE c.contest_date = :day AND c.category <> 'legacy'`, { ':day': day }),
    db.get(`SELECT run_id AS "runId", contest_id AS "contestId", started_at AS "startedAt", deadline_at AS "deadlineAt",
      CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS "serverNow"
      FROM quiz_runs WHERE user_id = :user AND contest_date = :day AND finished_at IS NULL`, scope),
    db.get(`SELECT run_id AS "submissionId", finished_at AS "submittedAt", contest_date
      FROM quiz_runs WHERE user_id = :user AND finished_at IS NOT NULL ORDER BY run_id DESC LIMIT 1`, { ':user': userId }),
    bestScore(db, userId, day),
    getPerfectStreak(db, userId),
  ]);
  const attempt = current ?? null;
  const items = attempt ? await getCards(db, attempt.runId) : [];
  if (attempt) attempt.answers = Object.fromEntries(items.filter(i => i.userAnswer).map(i => [i.itemId, i.userAnswer]));
  return {
    day, attempt, dailyScore, perfectStreak, latestRunId: latest?.submissionId ?? null,
    submission: latest?.contest_date === day ? latest : null,
    categories: await Promise.all(categories.map(async category => {
      let round = rounds.find(row => row.category === category);
      if (!round) {
        const bindings = { ':category': category, ':day': day, ':now': now };
        await db.run(`INSERT INTO daily_contests (contest_date, category, status, created_by, created_at, updated_at, published_at)
          VALUES (:day, :category, 'published', 0, :now, :now, :now) ON CONFLICT (contest_date, category) DO NOTHING`, bindings);
        round = await db.get(`SELECT c.*, (SELECT COUNT(*) FROM ${bank} WHERE q.category = :category) AS question_count
          FROM daily_contests c WHERE c.contest_date = :day AND c.category = :category`, { ':category': category, ':day': day });
      }
      return { category, contest: contestSummary(round), questionCount: Math.min(5, round.question_count),
        items: attempt?.contestId === round.contest_id ? items : [] };
    })),
  };
}
