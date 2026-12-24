import { teamReason } from './eveningTeams.js';
import { accepting, closesAt } from './predictions.js';
import { predictionOnTime } from './predictionResults.js';
import { DAY, tehranDayStart } from './tehranTime.js';

const minute = 60000;
export const eveningStart = day => day + 18 * 60 * minute;
export const eveningEnd = day => eveningStart(day) + 60 * minute;
const time = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fa = n => n.toLocaleString('fa-IR');

// Reuse the submission predicate. Recheck it inside the atomic send claim as well.
export const eligibleEveningMatch = `FROM prediction_rounds r JOIN prediction_matches m ON m.match_id = r.match_id
  LEFT JOIN worker_fixture_observations o ON o.match_id = m.match_id
  CROSS JOIN (SELECT CAST(:now AS BIGINT) AS current_ms) clock
  WHERE ${accepting} AND m.scheduled_kickoff_at < :tomorrow AND ${closesAt} >= :minimum
    AND m.actual_kickoff_at IS NULL AND o.issue IS NULL AND o.missing_since IS NULL
    AND (m.provider IS NULL OR (m.provider = 'varzesh3' AND o.match_id IS NOT NULL AND m.provider_observed_at >= :fresh))
    AND NOT EXISTS (SELECT 1 FROM prediction_results v WHERE v.round_id = r.round_id)`;

export function matchWindow(now) {
  const day = tehranDayStart(now);
  return { ':now': now, ':tomorrow': day + DAY, ':fresh': now - 15 * minute,
    ':minimum': Math.max(now, eveningStart(day)) + 45 * minute };
}

async function medianVotes(db, day, now) {
  const history = await db.all(`WITH counts AS (SELECT COUNT(*) AS votes FROM prediction_rounds r
    JOIN prediction_matches m ON m.match_id = r.match_id
    JOIN predictions p ON p.round_id = r.round_id
    JOIN prediction_results v ON v.round_id = r.round_id AND v.revision =
      (SELECT MAX(n.revision) FROM prediction_results n WHERE n.round_id = r.round_id)
    WHERE m.scheduled_kickoff_at >= :from AND m.scheduled_kickoff_at < :day
      AND v.outcome = 'confirmed' AND v.recorded_at <= :now AND ${predictionOnTime}
    GROUP BY r.round_id
  ), ordered AS (
    SELECT votes, ROW_NUMBER() OVER (ORDER BY votes) AS pos, COUNT(*) OVER () AS total FROM counts
  ) SELECT votes FROM ordered WHERE pos BETWEEN (total + 1) / 2 AND (total + 2) / 2`,
  { ':from': day - 14 * DAY, ':day': day, ':now': now });
  return history.length ? (history[0].votes + history.at(-1).votes) / 2 : 0;
}

function shares(counts, total) {
  // Largest remainders keep rounded percentages at exactly 100.
  const values = counts.map(n => Math.floor(n * 100 / total));
  const order = counts.map((n, i) => ({ i, remainder: n * 100 % total })).sort((a,b) => b.remainder - a.remainder);
  for (const { i } of order.slice(0, 100 - values.reduce((a,b) => a+b, 0))) values[i]++;
  return values.map(value => fa(value) + '٪');
}

function invitation(row) {
  const { home, away, kickoff, deadline, votes, derby, wins, draws } = row;
  const lines = [
    derby ? '⚽ امشب ' + derby + ' داریم!' : row.national ? '⚽ امشب بازی ملی داریم!' : '⚽ امشب چند چند می‌شه؟',
    home + ' و ' + away + '، ساعت ' + time.format(kickoff) + ' به وقت تهران',
  ];
  if (votes >= 10) {
    const [one, draw, two] = shares([wins, draws, votes - wins - draws], votes);
    lines.push('', 'تا الان ' + fa(votes) + ' نفر پیش‌بینی کردن.',
      'برد ' + home + '  ' + one, 'مساوی  ' + draw, 'برد ' + away + '  ' + two);
    const awayWins = votes - wins - draws;
    if (draws > Math.max(wins, awayWins)) {
      lines.push('', 'تا اینجا بیشتر از همه مساوی زدن. تو هم فکر می‌کنی امشب برنده نداریم؟');
    } else if (Math.abs(wins - awayWins) * 100 <= votes * 5) {
      lines.push('', 'پیش‌بینی‌ها خیلی نزدیکه. تو چند چند می‌زنی؟');
    } else if (Math.max(wins, awayWins) * 3 >= votes * 2) {
      lines.push('', 'اکثراً برد ' + (wins > awayWins ? home : away) + ' رو زدن. تو هم باهاشون موافقی؟');
    } else {
      lines.push('', 'نتیجه رو چند چند می‌بینی؟');
    }
  } else {
    lines.push('', derby ? 'بیا قبل از سوت شروع بگو چند چند تموم می‌شه!' : 'تو روی برد کدوم تیم حساب می‌کنی؟ یا مساوی می‌زنی؟');
  }
  if (deadline < kickoff) lines.push('پیش‌بینی تا ساعت ' + time.format(deadline) + ' بازه.');
  return lines.join('\n');
}

export async function eveningMatch(db, now) {
  const day = tehranDayStart(now);
  if (now >= eveningEnd(day)) return null;
  const rows = await db.all(`WITH candidates AS (
    SELECT r.round_id, m.home_team AS home, m.away_team AS away, o.home_id, o.away_id, o.competition_id, m.competition,
      m.scheduled_kickoff_at AS kickoff, ${closesAt} AS deadline ${eligibleEveningMatch}
  ) SELECT c.round_id AS "roundId", c.home, c.away, c.kickoff, c.deadline, l.country, c.competition, l.name AS league,
    (SELECT COUNT(DISTINCT f.user_id) FROM prediction_favorites f WHERE f.favorite_key IN
      ('team:' || c.home_id, 'team:' || c.away_id, 'name:' || TRIM(c.home), 'name:' || TRIM(c.away))) AS fans,
    COUNT(p.prediction_id) AS votes,
    COUNT(CASE WHEN p.home_goals > p.away_goals THEN 1 END) AS wins,
    COUNT(CASE WHEN p.home_goals = p.away_goals THEN 1 END) AS draws
    FROM candidates c LEFT JOIN prediction_leagues l ON l.league_id = c.competition_id
    LEFT JOIN predictions p ON p.round_id = c.round_id AND p.submitted_at <= :now
    GROUP BY c.round_id, c.home, c.away, c.home_id, c.away_id, c.kickoff, c.deadline, l.country, c.competition, l.name
    ORDER BY votes DESC, fans DESC, c.kickoff, c.round_id`, matchWindow(now));
  if (!rows.length) return null;
  let median;
  for (const row of rows) {
    if ([row.home, row.away].some(name => !name.trim() || name.length > 70 || /[\p{Cc}\u2028-\u202e\u2066-\u2069@/:]/u.test(name))) continue;
    const team = teamReason(row);
    let reason = team.reason;
    if (!reason) {
      if (row.votes < 5 || (row.votes < 10 && row.fans < 10)) continue;
      median ??= await medianVotes(db, day, now);
      const threshold = Math.max(10, median * 2);
      if (row.votes >= threshold) reason = fa(row.votes) + ' پیش‌بینی، حد نصاب ' + fa(threshold);
      else if (row.fans >= 10 && row.votes >= Math.max(5, median))
        reason = fa(row.fans) + ' دنبال‌کنندهٔ یکتا برای دو تیم و ' + fa(row.votes) + ' پیش‌بینی';
      else continue;
    }
    return { roundId: row.roundId, home: row.home, away: row.away, kickoff: row.kickoff,
      deadline: row.deadline, reason, text: invitation({ ...row, ...team }) };
  }
  return null;
}
