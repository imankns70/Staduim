import { RequestError } from './auth.js';
import { reconcileInviteRewards } from './invites.js';
import { predictionOnTime, predictionScore } from './predictionResults.js';
import { reconcileClosedSubmissions } from './scoreLedger.js';
import { contestResultsVisible } from './contests.js';
import { DAY, WEEK, tehranWeekStart } from './tehranTime.js';

const FOUR_WEEKS = 4 * WEEK;
const MONTH_ANCHOR = Date.parse('2024-01-06T00:00:00+03:30');
const monthStart = week => week - ((week - MONTH_ANCHOR) % FOUR_WEEKS + FOUR_WEEKS) % FOUR_WEEKS;

export async function championship(db, userId, { period = 'weekly', start: requested } = {}, now = Date.now()) {
  const week = tehranWeekStart(now);
  const currentStart = period === 'monthly' ? monthStart(week) : week;
  const lifetime = period === 'lifetime';
  const start = lifetime ? 0 : requested ?? currentStart;
  if (!['weekly', 'monthly', 'lifetime'].includes(period) ||
      (!lifetime && (!Number.isSafeInteger(start) || start < 0 || start > currentStart ||
        tehranWeekStart(start) !== start || (period === 'monthly' && monthStart(start) !== start)))) {
    throw new RequestError('INVALID_INPUT', 'Choose a Tehran scoring period');
  }
  const end = lifetime ? now + 1 : start + (period === 'monthly' ? FOUR_WEEKS : WEEK);
  await reconcileClosedSubmissions(db, start, end, now);
  await reconcileInviteRewards(db, start, end, now);
  const totals = await db.all(
    `WITH activity AS (
       SELECT sl.user_id, 'daily_contest' AS source, sl.raw_score AS points
       FROM score_ledger sl JOIN daily_contests c ON c.contest_id = sl.contest_id
       JOIN final_submissions s ON s.submission_id = sl.submission_id
       WHERE sl.source = 'daily_contest' AND sl.voided = 0 AND s.is_void = 0
         AND c.contest_date >= :start AND c.contest_date < :end
         AND ${contestResultsVisible}
       UNION ALL
       SELECT a.user_id, 'topic_challenge', sl.raw_score
       FROM topic_attempts a JOIN topic_challenges c ON c.challenge_id = a.challenge_id
       JOIN score_ledger sl ON sl.event_key = 'topic:' || a.attempt_id AND sl.user_id = a.user_id
       LEFT JOIN topic_item_voids iv ON iv.item_id = a.item_id
       WHERE sl.source = 'topic_challenge' AND sl.voided = 0 AND iv.item_id IS NULL
         AND c.challenge_date >= :start AND c.challenge_date < :end
         AND (c.status = 'closed' OR (c.status = 'published' AND c.challenge_date + :day <= :now))
       UNION ALL
       SELECT p.user_id, 'prediction', ${predictionScore}
       FROM predictions p JOIN prediction_rounds r ON r.round_id = p.round_id
       JOIN prediction_matches m ON m.match_id = r.match_id
       JOIN prediction_results v ON v.round_id = r.round_id AND v.revision = (
         SELECT MAX(newer.revision) FROM prediction_results newer WHERE newer.round_id = r.round_id
       )
       WHERE v.outcome = 'confirmed' AND v.recorded_at <= :now AND ${predictionOnTime}
         AND r.week_start >= :start AND r.week_start < :end
       UNION ALL
       SELECT user_id, 'invite', raw_score FROM score_ledger
       WHERE source = 'invite' AND voided = 0 AND effective_at >= :start AND effective_at < :end AND effective_at <= :now
     )
     SELECT a.user_id AS "userId", u.display_name AS alias,
       SUM(CASE WHEN a.source = 'daily_contest' THEN a.points ELSE 0 END) AS daily,
       SUM(CASE WHEN a.source = 'topic_challenge' THEN a.points ELSE 0 END) AS topic,
       SUM(CASE WHEN a.source = 'prediction' THEN a.points ELSE 0 END) AS prediction,
       SUM(CASE WHEN a.source = 'invite' THEN a.points ELSE 0 END) AS invite,
       SUM(a.points) AS score
     FROM activity a JOIN users u ON u.user_id = a.user_id
     WHERE CAST(:focus AS BIGINT) IS NULL OR a.user_id = :focus
     GROUP BY a.user_id, u.display_name HAVING SUM(a.points) > 0 ORDER BY score DESC, a.user_id`,
    { ':start': start, ':end': end, ':now': now, ':day': DAY, ':focus': lifetime ? userId : null },
  );
  const myScores = { daily_contest: 0, topic_challenge: 0, prediction: 0, invite: 0 };
  let myRank = null;
  let myTotal = 0;
  let rank = 0;
  let previous;
  const leaderboard = totals.map((row, index) => {
    if (row.score !== previous) rank++;
    previous = row.score;
    const isMine = row.userId === userId;
    if (isMine) {
      myRank = lifetime ? null : rank;
      myTotal = row.score;
      myScores.daily_contest = row.daily;
      myScores.topic_challenge = row.topic;
      myScores.prediction = row.prediction;
      myScores.invite = row.invite;
    }
    return { place: index + 1, rank, alias: row.alias || 'بازیکن', score: row.score, isMine };
  });
  return { period, start, end, leaderboard: lifetime ? [] : leaderboard.slice(0, 50), myRank, myTotal, myScores };
}
