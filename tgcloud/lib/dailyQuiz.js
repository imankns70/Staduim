import { contestSummary, getDaySubmission, getItems } from './contests.js';
import { DAY, tehranDayStart } from './tehranTime.js';
import { finalizeDailyQuizzes, readDailyQuizAttempt } from './dailyQuizAttempts.js';

const categories = ['iran_football', 'europe_football'];
const bank = `FROM questions q JOIN question_versions v ON v.version_id = q.approved_version_id
  AND v.question_id = q.question_id WHERE q.status = 'approved' AND q.category = :category`;
const draft = "SELECT contest_id FROM daily_contests WHERE contest_date = :day AND category = :category AND status = 'draft'";

async function publishFromBank(db, day, category, now) {
  const scope = { ':day': day, ':category': category };
  await db.transaction([
    { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' },
    {
      sql: `INSERT INTO daily_contests (contest_date, category, status, created_by, created_at, updated_at)
        SELECT :day, :category, 'draft', 0, :now, :now WHERE EXISTS (SELECT 1 ${bank})
        ON CONFLICT (contest_date, category) DO NOTHING`,
      bindings: { ...scope, ':now': now },
    },
    { sql: draft + ' FOR UPDATE', bindings: scope },
    {
      sql: `WITH ranked AS (
        SELECT q.question_id, v.version_id, q.difficulty,
          CASE q.difficulty WHEN 'easy' THEN 10 WHEN 'medium' THEN 15 ELSE 20 END AS points,
          ROW_NUMBER() OVER (PARTITION BY q.difficulty ORDER BY RANDOM()) AS difficulty_position
        ${bank}
      ), selected AS (
        SELECT * FROM ranked ORDER BY
          CASE WHEN difficulty_position <= CASE difficulty WHEN 'hard' THEN 1 ELSE 2 END THEN 0 ELSE 1 END,
          RANDOM() LIMIT 5
      )
      INSERT INTO contest_items (contest_id, question_id, version_id, position, score_value, category)
      SELECT c.contest_id, q.question_id, q.version_id, ROW_NUMBER() OVER (ORDER BY RANDOM()), q.points, :category
      FROM (${draft}) c CROSS JOIN selected q
      WHERE NOT EXISTS (SELECT 1 FROM contest_items i WHERE i.contest_id = c.contest_id)`,
      bindings: scope,
    },
    {
      sql: `UPDATE daily_contests SET status = 'published',
        published_at = CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT), updated_at = :now
        WHERE contest_id IN (${draft})
          AND EXISTS (SELECT 1 FROM contest_items i WHERE i.contest_id = daily_contests.contest_id)`,
      bindings: { ...scope, ':now': now },
    },
  ]);
}

export async function dailyQuizToday(db, userId, now = Date.now()) {
  const day = tehranDayStart(now);
  await finalizeDailyQuizzes(db, userId);
  const readRounds = () => db.all(`SELECT c.*, (SELECT COUNT(*) FROM contest_items i WHERE i.contest_id = c.contest_id)
    AS question_count FROM daily_contests c WHERE contest_date = :day
    AND category <> 'legacy' AND status IN ('published', 'closed')`, { ':day': day });
  let rounds = await readRounds();
  const missing = categories.filter(category => !rounds.some(round => round.category === category));
  if (missing.length) {
    for (const category of missing) await publishFromBank(db, day, category, now);
    rounds = await readRounds();
  }
  let attempt = await readDailyQuizAttempt(db, userId, day);
  if (attempt && attempt.serverNow >= attempt.deadlineAt) {
    await finalizeDailyQuizzes(db, userId);
    attempt = null;
  }
  const submission = attempt ? null : await getDaySubmission(db, userId, day);
  const finished = await db.get(`SELECT c.contest_id FROM final_submissions s
    JOIN daily_contests c ON c.contest_id = s.contest_id WHERE s.user_id = :user AND s.is_void = 0
      AND c.status IN ('closed', 'published') AND c.contest_date + :day <= :now
    ORDER BY c.contest_date DESC LIMIT 1`, { ':user': userId, ':day': DAY, ':now': now });
  return {
    day, attempt, latestResultContestId: finished?.contest_id ?? null,
    submission: submission ? { submissionId: submission.submission_id, submittedAt: submission.submitted_at } : null,
    categories: await Promise.all(categories.map(async category => {
      const round = rounds.find(row => row.category === category);
      return {
        category, contest: round ? contestSummary(round) : null,
        questionCount: round?.question_count ?? 0,
        items: attempt && round?.contest_id === attempt.contestId ? await getItems(db, round.contest_id) : [],
      };
    })),
  };
}
