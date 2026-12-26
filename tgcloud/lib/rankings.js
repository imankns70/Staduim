import { RequestError } from './auth.js';
import { displayNameSql } from './displayName.js';
import { reconcileClosedSubmissions } from './scoreLedger.js';
import { contestResultsVisible } from './contests.js';
import { DAY, WEEK, tehranWeekStart, tehranSolarMonthStart, tehranSolarMonthEnd } from './tehranTime.js';

export async function sourceLeaderboard(db, userId, {
  source, period = 'weekly', start: requested,
} = {}, now = Date.now()) {
  if (!['daily_contest', 'prediction'].includes(source) || !['weekly', 'monthly'].includes(period)) {
    throw new RequestError('INVALID_INPUT', 'Choose a leaderboard source and period');
  }

  const currentStart = period === 'weekly' ? tehranWeekStart(now) : tehranSolarMonthStart(now);
  const start = requested ?? currentStart;
  if (!Number.isSafeInteger(start) || start < 0 || start > currentStart) {
    throw new RequestError('INVALID_INPUT', 'Choose a valid Tehran leaderboard period');
  }
  const validStart = period === 'weekly' ? tehranWeekStart(start) === start : tehranSolarMonthStart(start) === start;
  if (!validStart) throw new RequestError('INVALID_INPUT', 'Choose a valid Tehran leaderboard period');
  const end = period === 'weekly' ? start + WEEK : tehranSolarMonthEnd(start);

  let rows;
  if (source === 'daily_contest') {
    await reconcileClosedSubmissions(db, start, end, now);
    rows = await db.all(
      `SELECT sl.user_id AS "userId", ${displayNameSql()} AS alias, SUM(sl.raw_score) AS score
       FROM score_ledger sl
       JOIN daily_contests c ON c.contest_id = sl.contest_id
       JOIN final_submissions s ON s.submission_id = sl.submission_id
       JOIN users u ON u.user_id = sl.user_id
       WHERE sl.source = 'daily_contest' AND sl.event_key IS NOT NULL AND sl.voided = 0 AND s.is_void = 0
         AND c.contest_date >= :start AND c.contest_date < :end
         AND ${contestResultsVisible}
       GROUP BY sl.user_id, u.user_id, u.display_name, u.username, u.first_name, u.last_name
       HAVING SUM(sl.raw_score) > 0
       ORDER BY score DESC, sl.user_id ASC`,
      { ':start': start, ':end': end, ':now': now, ':day': DAY },
    );
  } else {
    rows = await db.all(
      `SELECT sl.user_id AS "userId", ${displayNameSql()} AS alias, SUM(sl.raw_score) AS score
       FROM score_ledger sl JOIN users u ON u.user_id = sl.user_id
       WHERE sl.source = 'prediction' AND sl.voided = 0 AND sl.raw_score > 0
         AND sl.effective_at >= :start AND sl.effective_at < :end AND sl.effective_at <= :now
       GROUP BY sl.user_id, u.user_id, u.display_name, u.username, u.first_name, u.last_name
       HAVING SUM(sl.raw_score) > 0
       ORDER BY score DESC, sl.user_id ASC`,
      { ':start': start, ':end': end, ':now': now },
    );
  }

  let rank = 0;
  let previousScore;
  const rankedRows = rows.map((row, index) => {
    if (row.score !== previousScore) rank = index + 1;
    previousScore = row.score;
    return {
      place: index + 1, rank, alias: row.alias || 'بازیکن', score: row.score,
      isMine: row.userId === userId, isWinner: rank <= 3,
    };
  });
  const myIndex = userId == null ? -1 : rows.findIndex(row => row.userId === userId);
  return {
    source, period, start, end,
    previousStart: period === 'weekly' ? start - WEEK : tehranSolarMonthStart(start - DAY),
    leaderboard: rankedRows.slice(0, 10),
    myRank: myIndex < 0 ? null : rankedRows[myIndex].rank,
    myTotal: myIndex < 0 ? 0 : rows[myIndex].score,
  };
}
