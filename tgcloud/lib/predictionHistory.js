import { RequestError, requireId } from './auth.js';
import { predictionOnTime, predictionScore } from './predictionResults.js';
import { PREDICTION_POINTS } from './scoring.js';

const pageSize = 20;
const joins = `FROM predictions p
  JOIN prediction_rounds r ON r.round_id = p.round_id
  JOIN prediction_matches m ON m.match_id = r.match_id
  LEFT JOIN prediction_results v ON v.round_id = r.round_id AND v.revision = (
    SELECT MAX(latest.revision) FROM prediction_results latest WHERE latest.round_id = r.round_id
  )
  LEFT JOIN prediction_result_views seen ON seen.prediction_id = p.prediction_id AND seen.revision = v.revision
  WHERE p.user_id = :user AND r.status <> 'draft'`;
const unread = 'v.revision IS NOT NULL AND seen.prediction_id IS NULL';
const points = `CASE WHEN v.outcome = 'confirmed' AND (${predictionOnTime}) THEN ${predictionScore}
  WHEN v.revision IS NOT NULL THEN 0 END`;

export async function unreadSummary(db, userId) {
  return db.get(`SELECT COUNT(*) AS total, COALESCE(SUM(points), 0) AS points,
    COUNT(CASE WHEN points = ${PREDICTION_POINTS.exact} THEN 1 END) AS exact,
    COUNT(CASE WHEN points = ${PREDICTION_POINTS.correctOutcome} THEN 1 END) AS "correctOutcome",
    COUNT(CASE WHEN points = 0 AND eligible = 1 THEN 1 END) AS incorrect
    FROM (SELECT ${points} AS points,
      CASE WHEN v.outcome = 'confirmed' AND (${predictionOnTime}) THEN 1 ELSE 0 END AS eligible
      ${joins} AND ${unread}) results`, { ':user': userId });
}

export async function history(db, userId, { filter = 'all', page = 0 }) {
  const filters = { all: '1 = 1', pending: "v.revision IS NULL AND r.status <> 'voided'",
    finished: "(v.revision IS NOT NULL OR r.status = 'voided')", unread };
  if (typeof filter !== 'string' || !Object.hasOwn(filters, filter) ||
      !Number.isSafeInteger(page) || page < 0 || page > 1000000) {
    throw new RequestError('INVALID_INPUT', 'Invalid history filter or page');
  }
  const rows = await db.all(`SELECT p.prediction_id AS receipt, p.home_goals AS "homeGoals",
    p.away_goals AS "awayGoals", m.home_team AS "homeTeam", m.away_team AS "awayTeam",
    m.home_logo AS "homeLogo", m.away_logo AS "awayLogo", m.competition,
    m.scheduled_kickoff_at AS "scheduledKickoffAt", m.fixture_state AS "fixtureState",
    COALESCE(v.outcome, CASE WHEN r.status = 'voided' THEN 'voided' ELSE 'pending' END) AS status,
    v.revision, v.reason, v.home_goals AS "scoreHome", v.away_goals AS "scoreAway",
    CASE WHEN ${unread} THEN 1 ELSE 0 END AS unread,
    CASE WHEN v.outcome = 'confirmed' AND NOT (${predictionOnTime}) THEN 1 ELSE 0 END AS late,
    ${points} AS points
    ${joins} AND ${filters[filter]}
    ORDER BY COALESCE(v.recorded_at, p.submitted_at) DESC, p.prediction_id DESC
    LIMIT ${pageSize + 1} OFFSET :offset`, { ':user': userId, ':offset': page * pageSize });
  return { matches: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function markViewed(db, userId, results) {
  if (!Array.isArray(results) || !results.length || results.length > pageSize) {
    throw new RequestError('INVALID_INPUT', 'Invalid results');
  }
  const bindings = { ':user': userId };
  const pairs = results.map((item, i) => {
    bindings[':id' + i] = requireId(item?.receipt);
    bindings[':rev' + i] = requireId(item?.revision);
    return `(p.prediction_id = :id${i} AND v.revision = :rev${i})`;
  });
  await db.run(`INSERT INTO prediction_result_views (prediction_id, revision)
    SELECT p.prediction_id, v.revision FROM predictions p
    JOIN prediction_results v ON v.round_id = p.round_id
    WHERE p.user_id = :user AND (${pairs.join(' OR ')})
    ON CONFLICT DO NOTHING`, bindings);
  return { ok: true };
}
