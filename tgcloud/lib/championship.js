import { RequestError } from './auth.js';
import { displayNameSql } from './displayName.js';
import { monthlyPrize, allocatePrize } from './monthlyPrizes.js';
import { reconcileInviteRewards } from './invites.js';
import { predictionOnTime, predictionScore } from './predictionResults.js';
import { reconcileClosedSubmissions } from './scoreLedger.js';
import { contestResultsVisible } from './contests.js';
import { DAY, WEEK, tehranWeekStart, tehranSolarMonthStart, tehranSolarMonthEnd } from './tehranTime.js';

export async function championship(db, userId, { period = 'lifetime', start: requested, offset = 0 } = {}, now = Date.now(), prizeReport = false) {
  const week = tehranWeekStart(now);
  const currentStart = period === 'monthly' ? tehranSolarMonthStart(now) : week;
  const lifetime = period === 'lifetime';
  const start = lifetime ? 0 : requested ?? currentStart;
  if (!Number.isSafeInteger(offset) || offset < 0 || !['weekly', 'monthly', 'lifetime'].includes(period) ||
      (!lifetime && (!Number.isSafeInteger(start) || start < 0 || start > currentStart ||
        (period === 'weekly' ? tehranWeekStart(start) !== start : tehranSolarMonthStart(start) !== start)))) {
    throw new RequestError('INVALID_INPUT', 'Choose a Tehran scoring period');
  }
  const end = lifetime ? now + 1 : period === 'monthly' ? tehranSolarMonthEnd(start) : start + WEEK;
  await reconcileClosedSubmissions(db, start, end, now);
  await reconcileInviteRewards(db, start, end, now);
  const totals = await db.all(
    `${championshipActivity}
     SELECT a.user_id AS "userId", ${displayNameSql()} AS alias,
       SUM(CASE WHEN a.source = 'daily_contest' THEN a.points ELSE 0 END) AS daily,
       SUM(CASE WHEN a.source = 'prediction' THEN a.points ELSE 0 END) AS prediction,
       SUM(CASE WHEN a.source = 'invite' THEN a.points ELSE 0 END) AS invite,
       SUM(CASE WHEN a.earned >= :week THEN a.points ELSE 0 END) AS progress, SUM(a.points) AS score
     FROM activity a JOIN users u ON u.user_id = a.user_id
     GROUP BY a.user_id, u.user_id, u.display_name, u.username, u.first_name, u.last_name HAVING SUM(a.points) > 0 ORDER BY score DESC, a.user_id`,
    { ':start': start, ':end': end, ':now': now, ':day': DAY, ':week': week },
  );
  const myScores = { daily_contest: 0, prediction: 0, invite: 0 };
  const before = [...new Set(totals.map(row => row.score - row.progress).filter(score => score > 0))].sort((a,b) => b - a);
  const oldRanks = new Map(before.map((score, i) => [score, i + 1]));
  let myRank = null;
  let myWeek = 0;
  let myChange = null;
  let gap = null;
  let higher = null;
  let myTotal = 0;
  let rank = 0;
  let previous;
  const leaderboard = totals.map((row, index) => {
    if (row.score !== previous) {
      higher = previous;
      rank++;
    }
    previous = row.score;
    const isMine = row.userId === userId;
    const oldRank = oldRanks.get(row.score - row.progress);
    const change = oldRank ? oldRank - rank : null;
    if (isMine) {
      myRank = rank;
      myWeek = row.progress;
      myChange = change;
      gap = higher == null ? null : higher - row.score;
      myTotal = row.score;
      myScores.daily_contest = row.daily;
      myScores.prediction = row.prediction;
      myScores.invite = row.invite;
    }
    return { place: index + 1, rank, alias: row.alias || 'بازیکن', score: row.score, isMine, weekPoints: row.progress, change };
  });
  const previousStart = lifetime ? null : period === 'weekly' ? start - WEEK : tehranSolarMonthStart(start - DAY);
  // Past standings can still change. Only the settlement report presents past cash awards.
  const prize = period === 'monthly' && (prizeReport || start === currentStart)
    ? allocatePrize(await monthlyPrize(db, start), leaderboard) : undefined;
  if (prizeReport) {
    const recipients = leaderboard.filter(row => row.prize > 0).map(row => ({
      userId: totals[row.place - 1].userId, alias: row.alias, rank: row.rank, score: row.score, amount: row.prize,
    }));
    return { recipients, unallocated: prize.unallocated };
  }
  return { period, start, end, previousStart, prize, leaderboard: leaderboard.slice(offset, offset + 10), hasMore: totals.length > offset + 10, myRank, myTotal, myScores, myWeek, myChange, gap };
}

// Channel summaries and player standings must count the same events.
export const championshipActivity = `WITH activity AS (
       SELECT sl.user_id, 'daily_contest' AS source, sl.raw_score AS points, c.contest_date AS earned
       FROM score_ledger sl JOIN daily_contests c ON c.contest_id = sl.contest_id
       JOIN final_submissions s ON s.submission_id = sl.submission_id
       WHERE sl.source = 'daily_contest' AND sl.voided = 0 AND s.is_void = 0
         AND c.contest_date >= :start AND c.contest_date < :end
         AND NOT EXISTS (SELECT 1 FROM quiz_runs imported WHERE imported.user_id = s.user_id
           AND imported.request_key = 'legacy:' || s.contest_id)
         AND ${contestResultsVisible}
       UNION ALL
       SELECT user_id, 'daily_contest', MAX(score), contest_date
       FROM quiz_runs WHERE finished_at <= :now AND contest_date >= :start AND contest_date < :end
       GROUP BY user_id, contest_date
       UNION ALL
       SELECT p.user_id, 'prediction', ${predictionScore}, m.scheduled_kickoff_at
       FROM predictions p JOIN prediction_rounds r ON r.round_id = p.round_id
       JOIN prediction_matches m ON m.match_id = r.match_id
       JOIN prediction_results v ON v.round_id = r.round_id AND v.revision = (
         SELECT MAX(newer.revision) FROM prediction_results newer WHERE newer.round_id = r.round_id
       )
       WHERE v.outcome = 'confirmed' AND v.recorded_at <= :now AND ${predictionOnTime}
         AND m.scheduled_kickoff_at >= :start AND m.scheduled_kickoff_at < :end
       UNION ALL
       SELECT user_id, 'invite', raw_score, effective_at FROM score_ledger
       WHERE source = 'invite' AND voided = 0 AND effective_at >= :start AND effective_at < :end AND effective_at <= :now
     )`;
