import { RequestError } from './auth.js';
import { dailyWeeklyScore, topicWeeklyScore } from './scoring.js';
import { predictionWeeklyScores, reconcileClosedSubmissions, topicDailyScores } from './scoreLedger.js';
import { reconcileInviteRewards } from './invites.js';
import { contestResultsVisible } from './contests.js';
import { DAY, WEEK, tehranWeekStart } from './tehranTime.js';

export async function weeklyLeaderboard(db, userId, requestedWeek, now = Date.now()) {
  const currentWeek = tehranWeekStart(now);
  const start = requestedWeek ?? currentWeek;
  if (!Number.isSafeInteger(start) || start < 0 || start > currentWeek || tehranWeekStart(start) !== start) {
    throw new RequestError('INVALID_INPUT', 'Choose a valid Tehran week');
  }
  const end = start + WEEK;
  await reconcileClosedSubmissions(db, start, end, now);
  await reconcileInviteRewards(db, start, end, now);
  const dailyRows = await db.all(
    `SELECT sl.user_id AS "userId", u.display_name AS alias, c.contest_date AS "roundDay", SUM(sl.raw_score) AS score
     FROM score_ledger sl JOIN daily_contests c ON c.contest_id = sl.contest_id
     JOIN users u ON u.user_id = sl.user_id
     JOIN final_submissions s ON s.submission_id = sl.submission_id
     WHERE sl.source = 'daily_contest' AND sl.event_key IS NOT NULL AND sl.voided = 0 AND s.is_void = 0
       AND c.contest_date >= :start AND c.contest_date < :end
       AND ${contestResultsVisible}
     GROUP BY sl.user_id, u.display_name, c.contest_date`,
    { ':start': start, ':end': end, ':now': now, ':day': DAY },
  );
  const topicRows = await topicDailyScores(db, start, end, now);
  const predictionRows = await predictionWeeklyScores(db, start);
  const inviteRows = await db.all(
    `SELECT sl.user_id AS "userId", u.display_name AS alias, SUM(sl.raw_score) AS points
     FROM score_ledger sl JOIN users u ON u.user_id = sl.user_id
     WHERE sl.source = 'invite' AND sl.voided = 0
       AND sl.effective_at >= :start AND sl.effective_at < :end AND sl.effective_at <= :now
     GROUP BY sl.user_id, u.display_name`,
    { ':start': start, ':end': end, ':now': now },
  );
  const byPlayer = new Map();
  const player = ({ userId: id, alias }) => {
    if (!byPlayer.has(id)) byPlayer.set(id, {
      id, alias, rounds: [], topicDays: [], predictionPoints: 0, invitePoints: 0,
    });
    return byPlayer.get(id);
  };
  for (const row of dailyRows) player(row).rounds.push(row.score);
  for (const row of topicRows) player(row).topicDays.push(row.dailyCounted);
  for (const row of predictionRows) player(row).predictionPoints = row.points;
  for (const row of inviteRows) player(row).invitePoints = row.points;
  const entries = [...byPlayer.values()].map(entry => {
    const daily = dailyWeeklyScore(entry.rounds);
    const topic = topicWeeklyScore(entry.topicDays);
    const prediction = entry.predictionPoints;
    const invite = entry.invitePoints;
    return { id: entry.id, alias: entry.alias, daily, topic, prediction, invite,
      score: daily + topic + prediction + invite };
  }).sort((a, b) => b.score - a.score || a.id - b.id);
  let rank = 0;
  let previous;
  let myRank = null;
  let myTotal = 0;
  const myScores = { daily_contest: 0, topic_challenge: 0, prediction: 0, invite: 0 };
  const leaderboard = entries.map((entry, index) => {
    if (entry.score !== previous) rank += 1;
    previous = entry.score;
    const row = {
      place: index + 1, rank, alias: entry.alias || 'بازیکن',
      score: entry.score, isMine: entry.id === userId,
    };
    if (row.isMine) {
      myRank = rank;
      myTotal = entry.score;
      myScores.daily_contest = entry.daily;
      myScores.topic_challenge = entry.topic;
      myScores.prediction = entry.prediction;
      myScores.invite = entry.invite;
    }
    return row;
  });
  return { leaderboard: leaderboard.slice(0, 50), myRank, myTotal, myScores };
}
