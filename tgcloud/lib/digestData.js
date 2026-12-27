import { championshipActivity } from './championship.js';
import { predictionOnTime, predictionScore } from './predictionResults.js';
import { DAY, WEEK, tehranDayStart, tehranSolarMonthStart, tehranWeekStart } from './tehranTime.js';
import { composeDigest, publicName } from './digestCopy.js';
import { displayNameSql } from './displayName.js';

// Group the podium in SQL so even a very large tie fits in one row.
function podium(source) {
  return `WITH standings AS (${source}), numbered AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY place ORDER BY user_id) AS seq FROM standings WHERE place <= 3
  ) SELECT place AS rank, score, COUNT(*) AS total,
    MAX(CASE WHEN seq = 1 THEN alias END) AS first_name,
    MAX(CASE WHEN seq = 2 THEN alias END) AS second_name
    FROM numbered GROUP BY place, score ORDER BY place`;
}

async function standings(db, start, now) {
  return db.all(podium(`${championshipActivity}
    SELECT a.user_id, ${displayNameSql()} AS alias, SUM(points) AS score,
      DENSE_RANK() OVER (ORDER BY SUM(points) DESC) AS place
    FROM activity a JOIN users u ON u.user_id = a.user_id
    GROUP BY a.user_id, u.user_id, u.display_name, u.username, u.first_name, u.last_name HAVING SUM(points) > 0`),
  { ':start': start, ':end': now + 1, ':now': now, ':day': DAY });
}

const confirmed = `FROM predictions p JOIN prediction_rounds r ON r.round_id = p.round_id
  JOIN prediction_matches m ON m.match_id = r.match_id
  JOIN prediction_results v ON v.round_id = r.round_id AND v.revision = (
    SELECT MAX(newer.revision) FROM prediction_results newer WHERE newer.round_id = r.round_id)
  WHERE v.outcome = 'confirmed' AND v.recorded_at <= :now AND ${predictionOnTime}
    AND m.scheduled_kickoff_at >= :start AND m.scheduled_kickoff_at < :end`;

export async function personalDay(db, userId, now = Date.now()) {
  const end = tehranDayStart(now);
  const stats = await db.get(`SELECT COUNT(*) AS games, COALESCE(SUM(${predictionScore}), 0) AS points,
    COUNT(CASE WHEN p.home_goals = v.home_goals AND p.away_goals = v.away_goals THEN 1 END) AS exact,
    (SELECT MAX(score) FROM quiz_runs WHERE user_id = :user AND contest_date = :start AND finished_at <= :now) AS best
    ${confirmed} AND p.user_id = :user`, { ':start': end - DAY, ':end': end, ':now': now, ':user': userId });
  return { ...stats, day: end - DAY };
}

function recentOrder(recent) {
  const params = Array.from(recent, (_, i) => ':recent' + i);
  return {
    sql: (params.length ? 'CASE WHEN u.display_name IN (' + params.join(',') + ') THEN 1 ELSE 0 END, ' : '') +
      'CASE WHEN u.display_name IS NULL THEN 1 ELSE 0 END, ',
    bindings: Object.fromEntries(Array.from(recent, (name, i) => [params[i], name])),
  };
}

async function predictions(db, period, recent, recentMatches = new Set()) {
  const order = recentOrder(recent);
  const matchParams = Array.from(recentMatches, (_, i) => ':match' + i);
  const matchFilter = matchParams.length
    ? `AND (home_team || '|' || away_team || '|' || home_goals || '|' || away_goals) NOT IN (${matchParams.join(',')})`
    : '';
  const matchBindings = Object.fromEntries(Array.from(recentMatches, (value, i) => [matchParams[i], value]));
  const rows = await db.all(`WITH entries AS (
      SELECT p.round_id, p.user_id, CASE WHEN p.home_goals = v.home_goals AND p.away_goals = v.away_goals
        THEN 1 ELSE 0 END AS hit, m.home_team, m.away_team, v.home_goals, v.away_goals ${confirmed}
    ), featured AS (
      SELECT round_id, SUM(hit) AS hits, COUNT(*) AS votes FROM entries WHERE 1 = 1 ${matchFilter} GROUP BY round_id HAVING SUM(hit) > 0
      ORDER BY CASE WHEN SUM(hit) * 20 < COUNT(*) THEN 0 ELSE 1 END, COUNT(*) DESC, round_id LIMIT 1
    ), leaders AS (
      SELECT user_id, COUNT(*) AS hits FROM entries WHERE hit = 1 GROUP BY user_id
    ), best AS (
      SELECT l.hits, COUNT(*) OVER () AS tied, ${displayNameSql()} AS alias,
        ROW_NUMBER() OVER (ORDER BY ${order.sql} l.user_id) AS seq
      FROM leaders l JOIN users u ON u.user_id = l.user_id WHERE l.hits = (SELECT MAX(hits) FROM leaders)
    ), winners AS (
      SELECT e.home_team, e.away_team, e.home_goals, e.away_goals, f.hits, f.votes, ${displayNameSql()} AS alias,
        ROW_NUMBER() OVER (ORDER BY ${order.sql} e.user_id) AS seq
      FROM entries e JOIN featured f ON f.round_id = e.round_id JOIN users u ON u.user_id = e.user_id WHERE e.hit = 1
    ) SELECT w.*, b.hits AS top_hits, b.tied, b.alias AS leader
      FROM winners w CROSS JOIN best b WHERE w.seq <= 3 AND b.seq = 1 ORDER BY w.seq`,
  { ...period, ...order.bindings, ...matchBindings });
  if (!rows.length) return null;
  return { ...rows[0], names: rows.map(r => publicName(r.alias)).filter(Boolean),
    matchKey: [rows[0].home_team, rows[0].away_team, rows[0].home_goals, rows[0].away_goals].join('|') };
}

async function quiz(db, period, recent) {
  const order = recentOrder(recent);
  const rows = await db.all(`WITH perfect AS (
    SELECT DISTINCT user_id FROM quiz_runs
    WHERE contest_date >= :start AND contest_date < :end AND finished_at <= :now AND score = 100
  ), candidates AS (
    SELECT p.*, CASE WHEN NOT EXISTS (SELECT 1 FROM quiz_runs q WHERE q.user_id = p.user_id
      AND q.contest_date < :start AND q.score = 100 AND q.finished_at <= :now) THEN 1 ELSE 0 END AS debut,
      CASE WHEN (SELECT COUNT(DISTINCT q.contest_date) FROM quiz_runs q WHERE q.user_id = p.user_id
        AND q.contest_date >= :week AND q.contest_date < :end AND q.score = 100 AND q.finished_at <= :now) = 7
        THEN 1 ELSE 0 END AS streak FROM perfect p
  ) SELECT c.user_id, c.debut, c.streak, ${displayNameSql()} AS alias, COUNT(*) OVER () AS total
    FROM candidates c JOIN users u ON u.user_id = c.user_id
    ORDER BY c.streak DESC, c.debut DESC, ${order.sql} c.user_id LIMIT 3`,
  { ...period, ':week': period[':end'] - WEEK, ...order.bindings });
  if (!rows.length) return null;
  const { total, debut, streak } = rows[0];
  const names = rows.filter(r => r.streak === streak && r.debut === debut)
    .map(r => publicName(r.alias)).filter(Boolean).slice(0, 2);
  let comeback;
  if (!streak && names.length === 1 && publicName(rows[0].alias) && period[':end'] - period[':start'] === DAY) {
    const rounds = await db.get(`WITH attempts AS (
      SELECT score, ROW_NUMBER() OVER (ORDER BY started_at, run_id) AS seq FROM quiz_runs
      WHERE user_id = :user AND contest_date = :start AND finished_at <= :now AND score IS NOT NULL
    ) SELECT MAX(CASE WHEN seq = 1 THEN score END) AS initial,
      MIN(CASE WHEN score = 100 THEN seq END) AS win FROM attempts`,
    { ':user': rows[0].user_id, ':start': period[':start'], ':now': period[':now'] });
    if (rounds.initial >= 20 && rounds.win > 1 && rounds.win <= 5) comeback = rounds;
  }
  return { total, debut, streak, names, comeback };
}

// Compare two closed cutoffs within the same solar month. New entrants have no prior rank.
async function monthlyClimb(db, start, end, now) {
  const month = tehranSolarMonthStart(start);
  if (month === start) return null;
  const row = await db.get(`${championshipActivity}, totals AS (
      SELECT user_id, SUM(points) AS score, SUM(CASE WHEN earned < :cut THEN points ELSE 0 END) AS previous
      FROM activity GROUP BY user_id HAVING SUM(points) > 0
    ), ranked AS (
      SELECT user_id, previous, DENSE_RANK() OVER (ORDER BY previous DESC) AS before_rank,
        DENSE_RANK() OVER (ORDER BY score DESC) AS after_rank FROM totals
    ) SELECT before_rank, after_rank, ${displayNameSql()} AS alias FROM ranked r JOIN users u ON u.user_id = r.user_id
      WHERE previous > 0 AND before_rank > after_rank
      ORDER BY before_rank - after_rank DESC, after_rank, r.user_id LIMIT 1`,
    { ':start': month, ':cut': start, ':end': end, ':now': now, ':day': DAY });
  const name = publicName(row?.alias);
  return name ? { ...row, alias: name } : null;
}

async function finalized(db, day) {
  const result = await db.get(`SELECT MAX(month_start) AS month FROM prize_finals
    WHERE finalized_at >= :from AND finalized_at < :day`, { ':from': day - DAY, ':day': day });
  if (!result?.month) return null;
  // Award aliases are immutable settlement snapshots. Resolve the current public identity
  // for channel output so finalized posters follow the same naming rules as live leaderboards.
  const rows = await db.all(podium(`SELECT a.user_id,
    CASE WHEN u.user_id IS NULL THEN a.alias ELSE ${displayNameSql()} END AS alias,
    a.place_rank AS place, a.score
    FROM prize_awards a LEFT JOIN users u ON u.user_id = a.user_id
    WHERE a.month_start = :month`), { ':month': result.month });
  return rows.length ? { rows, start: result.month } : null;
}

export async function buildDigest(db, now, settings) {
  const day = tehranDayStart(now);
  const final = settings.finals && await finalized(db, day);
  const weekly = !final && settings.weekly && day === tehranWeekStart(day);
  const start = day - (weekly ? WEEK : DAY);
  const period = { ':start': start, ':end': day, ':now': now };
  const recent = new Set();
  const recentMatches = new Set();
  for (const row of await db.all(`SELECT snapshot FROM daily_channel_publications
    WHERE status = 'sent' AND tehran_day >= :week AND tehran_day < :day AND snapshot IS NOT NULL`,
  { ':week': day - WEEK, ':day': day })) {
    const snapshot = JSON.parse(row.snapshot);
    for (const name of snapshot.featured ?? []) recent.add(name);
    for (const key of snapshot.featuredMatches ?? []) recentMatches.add(key);
  }
  const match = !final && settings.predictions && await predictions(db, period, recent, recentMatches);
  const stars = !final && settings.quiz && await quiz(db, period, recent);
  const boardStart = final ? final.start : weekly ? 0 : tehranSolarMonthStart(now);
  const rows = final ? final.rows : await standings(db, boardStart, now);
  const climb = !weekly && !final && (!match || !stars) && await monthlyClimb(db, start, day, now);
  const previous = await db.get(`SELECT snapshot FROM daily_channel_publications
    WHERE status = 'sent' AND snapshot IS NOT NULL ORDER BY tehran_day DESC LIMIT 1`);
  const last = previous && JSON.parse(previous.snapshot);
  return composeDigest({ now, start, boardStart, rows, match, stars, climb, weekly, final: !!final, last });
}
