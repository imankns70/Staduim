import { RequestError, requireId } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import { tehranWeekStart } from '../lib/tehranTime.js';
import { settlePredictionRound } from '../lib/predictionResults.js';

export default async function (input = {}) {
  const db = getDatabase();
  const now = Date.now();
  if (input.action === 'record_kickoff') {
    const matchId = requireId(input.matchId);
    if (!Number.isSafeInteger(input.actualKickoffAt) || input.actualKickoffAt <= 0 || input.actualKickoffAt > now) {
      throw new RequestError('INVALID_INPUT', 'Provide an actual kickoff time');
    }
    const match = await db.get(`UPDATE prediction_matches SET actual_kickoff_at = :actual WHERE match_id = :match
      RETURNING match_id AS "matchId", actual_kickoff_at AS "actualKickoffAt"`,
    { ':match': matchId, ':actual': input.actualKickoffAt });
    if (!match) throw new RequestError('NOT_FOUND', 'Match not found');
    const confirmed = await db.all(`SELECT v.round_id AS "roundId", v.revision, v.home_goals AS "homeGoals",
        v.away_goals AS "awayGoals", v.source_url AS source, v.imported_from AS "importedFrom"
      FROM prediction_results v JOIN prediction_rounds r ON r.round_id = v.round_id
      WHERE r.match_id = :match AND v.outcome = 'confirmed'
        AND v.actual_kickoff_at IS DISTINCT FROM :actual
        AND NOT EXISTS (SELECT 1 FROM prediction_results newer
          WHERE newer.round_id = v.round_id AND newer.revision > v.revision)`,
    { ':match': matchId, ':actual': input.actualKickoffAt });
    for (const { revision, importedFrom, ...result } of confirmed) {
      await settlePredictionRound(db, {
        ...result, action: 'confirm_result', revision: revision + 1, actualKickoffAt: input.actualKickoffAt,
        reason: 'زمان واقعی شروع بازی تأیید شد.',
      }, now, importedFrom ? { provider: importedFrom } : null);
    }
    return match;
  }
  const { action, region, scheduledKickoffAt, deadlineAt = scheduledKickoffAt } = input;
  const [key, home, away, source] = [input.fixtureKey, input.homeTeam, input.awayTeam, input.source]
    .map(value => typeof value === 'string' ? value.trim() : '');
  if (action !== 'publish' || !key || !home || !away || home === away || !/^https?:\/\/[^\s]+$/i.test(source) ||
      !['iran_football', 'europe_football'].includes(region) || !Number.isSafeInteger(deadlineAt) || deadlineAt <= now ||
      !Number.isSafeInteger(scheduledKickoffAt) || !Number.isFinite(new Date(scheduledKickoffAt).getTime()) ||
      deadlineAt > scheduledKickoffAt) throw new RequestError('INVALID_INPUT', 'Provide a future fixture and its source');
  const bindings = { ':key': key, ':home': home, ':away': away, ':region': region, ':kickoff': scheduledKickoffAt,
    ':source': source, ':deadline': deadlineAt, ':week': tehranWeekStart(scheduledKickoffAt) };
  const [, , , , saved] = await db.transaction([
    { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' },
    {
      sql: `INSERT INTO prediction_matches (fixture_key, home_team, away_team, region, scheduled_kickoff_at, schedule_source)
        VALUES (:key, :home, :away, :region, :kickoff, :source) ON CONFLICT (fixture_key) DO NOTHING`,
      bindings,
    },
    { sql: 'SELECT match_id FROM prediction_matches WHERE fixture_key = :key FOR UPDATE', bindings: { ':key': key } },
    {
      sql: `WITH clock AS MATERIALIZED (
          SELECT CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS current_ms
        )
        INSERT INTO prediction_rounds (match_id, status, scheduled_kickoff_at, deadline_at, week_start, published_at)
        SELECT m.match_id, 'published', m.scheduled_kickoff_at, :deadline, :week, clock.current_ms
        FROM prediction_matches m CROSS JOIN clock
        WHERE m.fixture_key = :key AND m.actual_kickoff_at IS NULL AND :deadline > clock.current_ms
          AND m.home_team = :home AND m.away_team = :away AND m.region = :region
          AND m.scheduled_kickoff_at = :kickoff AND m.schedule_source = :source
          AND NOT EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id)`,
      bindings,
    },
    {
      sql: `SELECT m.match_id AS "matchId", r.round_id AS "roundId", r.status
        FROM prediction_matches m JOIN prediction_rounds r ON r.match_id = m.match_id
        WHERE m.fixture_key = :key AND m.home_team = :home AND m.away_team = :away AND m.region = :region
          AND r.scheduled_kickoff_at = :kickoff AND r.deadline_at = :deadline AND m.schedule_source = :source`,
      bindings,
    },
  ]);
  if (!saved.rows.length) throw new RequestError('ALREADY_SUBMITTED', 'Use a new fixture key for a rescheduled match');
  return saved.rows[0];
}
