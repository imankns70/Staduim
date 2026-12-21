import { tehranWeekStart } from '../tgcloud/lib/tehranTime.js';
import { databaseClock, ownsLease } from './lease.js';

export const fixtureFeed = 'https://web-api.varzesh3.ir/v2.0/livescore/today';
const eventsBase = 'https://web-api.varzesh3.ir/v2.0/livescore/football/matches/';
const positiveId = value => Number.isSafeInteger(value) && value > 0;
const goal = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

export function competitionPolicy(value = '{}') {
  let policies;
  try { policies = JSON.parse(value); } catch { throw new Error('Invalid competition policy JSON'); }
  if (!policies || Array.isArray(policies) || typeof policies !== 'object') throw new Error('Invalid competition policy');
  return new Map(Object.entries(policies).map(([id, policy]) => {
    if (!/^[1-9]\d*$/.test(id) || !positiveId(Number(id)) ||
        !['iran_football', 'europe_football'].includes(policy?.region) ||
        typeof policy.regulationOnly !== 'boolean') throw new Error('Invalid competition policy');
    return [Number(id), policy];
  }));
}

export function normalizeFixtures(payload, policies) {
  if (!Array.isArray(payload) || payload.length === 0) throw new Error('Invalid fixture feed');
  const fixtures = new Map();
  for (const league of payload) {
    if (!Number.isSafeInteger(league?.sport)) throw new Error('Invalid fixture sport');
    if (league.sport !== 1) continue;
    if (!positiveId(league.id) || !Array.isArray(league.dates)) throw new Error('Invalid fixture competition');
    for (const date of league.dates) {
      if (!Array.isArray(date?.matches)) throw new Error('Invalid fixture date group');
      for (const match of date.matches) {
        const { id, host, guest, status, isLive, startOnUtc, goals } = match ?? {};
        if (!positiveId(id) || !positiveId(host?.id) || !positiveId(guest?.id) || host.id === guest.id ||
            typeof host.name !== 'string' || !host.name.trim() || typeof guest.name !== 'string' || !guest.name.trim() ||
            !Number.isSafeInteger(status) || typeof isLive !== 'boolean') throw new Error('Invalid football fixture');
        const timestamp = typeof startOnUtc === 'string' && startOnUtc.endsWith('Z') ? Date.parse(startOnUtc) : NaN;
        const kickoff = Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : null;
        const state = status === 7 && !isLive ? 'finished' : isLive ? 'in_play' :
          status === 1 && kickoff !== null ? 'scheduled' : 'held';
        const fixture = {
          id, home_id: host.id, away_id: guest.id, competition_id: league.id,
          home: host.name.trim(), away: guest.name.trim(),
          issue: state === 'finished' && (goal(goals?.host) === null || goal(goals?.guest) === null)
            ? 'missing_final_score' : state === 'held' ? 'unknown_provider_state' : null,
          competition: typeof league.title === 'string' && league.title.trim() ? league.title.trim() : String(league.id),
          region: policies.get(league.id)?.region ?? null,
          provider_status: String(status), state, started: state === 'in_play' || state === 'finished',
          kickoff, week: kickoff === null ? null : tehranWeekStart(kickoff),
          home_goals: state === 'finished' ? goal(goals?.host) : null,
          away_goals: state === 'finished' ? goal(goals?.guest) : null,
        };
        if (fixtures.has(id) && JSON.stringify(fixtures.get(id)) !== JSON.stringify(fixture)) {
          throw new Error('Conflicting fixture identity');
        }
        fixtures.set(id, fixture);
      }
    }
  }
  if (!fixtures.size) throw new Error('Empty football feed');
  return [...fixtures.values()];
}

const feedRows = `input AS (
  SELECT * FROM jsonb_to_recordset(CAST(:payload AS JSONB)) AS f(
    id BIGINT, home_id BIGINT, away_id BIGINT, competition_id BIGINT, home TEXT, away TEXT,
    issue TEXT, competition TEXT, region TEXT, provider_status TEXT, state TEXT, started BOOLEAN, kickoff BIGINT, week BIGINT,
    home_goals BIGINT, away_goals BIGINT
  )
)`;

export async function persistFixtures(db, fixtures, startedAt, lease) {
  const bindings = { ...lease, ':payload': JSON.stringify(fixtures), ':observed': startedAt, ':source': fixtureFeed };
  await db.transaction([
    {
      sql: `WITH ` + feedRows + `
        UPDATE worker_fixture_observations o SET issue = 'provider_identity_changed'
        FROM prediction_matches m JOIN input f ON m.provider_fixture_id = f.id
        WHERE o.match_id = m.match_id AND m.provider = 'varzesh3' AND o.last_seen_at < :observed
          AND (o.home_id, o.away_id, o.competition_id) <> (f.home_id, f.away_id, f.competition_id)
          AND ` + ownsLease,
      bindings,
    },
    {
      sql: `WITH ` + feedRows + `, stored AS (
        INSERT INTO prediction_matches AS m (provider, provider_fixture_id, competition, home_team, away_team,
          region, scheduled_kickoff_at, fixture_state, provider_status, has_started, provider_observed_at, schedule_source)
        SELECT 'varzesh3', f.id, f.competition, f.home, f.away, f.region, f.kickoff, f.state,
          f.provider_status, f.started, :observed, :source FROM input f
        WHERE ` + ownsLease + ` AND NOT EXISTS (
          SELECT 1 FROM prediction_matches existing JOIN worker_fixture_observations o ON o.match_id = existing.match_id
          WHERE existing.provider = 'varzesh3' AND existing.provider_fixture_id = f.id
            AND (o.home_id, o.away_id, o.competition_id) <> (f.home_id, f.away_id, f.competition_id)
        )
        ORDER BY f.id
        ON CONFLICT (provider, provider_fixture_id) DO UPDATE SET
          home_team = EXCLUDED.home_team, away_team = EXCLUDED.away_team, competition = EXCLUDED.competition,
          region = COALESCE(m.region, EXCLUDED.region),
          scheduled_kickoff_at = CASE WHEN NOT m.has_started AND m.actual_kickoff_at IS NULL
              AND EXCLUDED.fixture_state = 'scheduled' THEN EXCLUDED.scheduled_kickoff_at
            ELSE COALESCE(m.scheduled_kickoff_at, EXCLUDED.scheduled_kickoff_at) END,
          fixture_state = CASE
            WHEN m.fixture_state = 'finished' THEN 'finished'
            WHEN m.has_started AND EXCLUDED.fixture_state = 'scheduled' THEN 'held'
            ELSE EXCLUDED.fixture_state END,
          provider_status = EXCLUDED.provider_status, has_started = m.has_started OR EXCLUDED.has_started,
          provider_observed_at = EXCLUDED.provider_observed_at
        WHERE m.provider_observed_at < :observed AND m.fixture_state NOT IN ('canceled', 'postponed')
        RETURNING m.match_id, m.provider_fixture_id
      )
      INSERT INTO worker_fixture_observations AS o (match_id, home_id, away_id, competition_id, home_goals,
        away_goals, candidate_since, last_seen_at, issue)
      SELECT s.match_id, f.home_id, f.away_id, f.competition_id, f.home_goals, f.away_goals,
        :observed, :observed, f.issue
      FROM stored s JOIN input f ON f.id = s.provider_fixture_id
      ON CONFLICT (match_id) DO UPDATE SET
        candidate_since = CASE WHEN o.missing_since IS NOT NULL OR o.issue IS NOT NULL OR EXCLUDED.issue IS NOT NULL OR
          (o.home_goals, o.away_goals) IS DISTINCT FROM (EXCLUDED.home_goals, EXCLUDED.away_goals)
          THEN EXCLUDED.candidate_since ELSE o.candidate_since END,
        home_goals = CASE WHEN EXCLUDED.issue IS NOT NULL THEN o.home_goals ELSE EXCLUDED.home_goals END,
        away_goals = CASE WHEN EXCLUDED.issue IS NOT NULL THEN o.away_goals ELSE EXCLUDED.away_goals END,
        last_seen_at = EXCLUDED.last_seen_at, missing_since = NULL, issue = EXCLUDED.issue`,
      bindings,
    },
    {
      sql: `WITH ` + feedRows + `
        UPDATE prediction_rounds r SET scheduled_kickoff_at = m.scheduled_kickoff_at,
          deadline_at = CASE WHEN r.deadline_at = r.scheduled_kickoff_at THEN m.scheduled_kickoff_at
            ELSE LEAST(r.deadline_at, m.scheduled_kickoff_at) END, week_start = f.week
        FROM prediction_matches m JOIN input f ON f.id = m.provider_fixture_id
        WHERE r.match_id = m.match_id AND m.provider = 'varzesh3' AND m.provider_observed_at = :observed
          AND m.fixture_state = 'scheduled' AND r.status = 'published'
          AND m.scheduled_kickoff_at IS DISTINCT FROM r.scheduled_kickoff_at
          AND r.published_at < m.scheduled_kickoff_at AND ` + ownsLease,
      bindings,
    },
    {
      sql: `WITH ` + feedRows + `
        UPDATE worker_fixture_observations o SET missing_since = COALESCE(o.missing_since, :observed)
        FROM prediction_matches m WHERE o.match_id = m.match_id AND o.last_seen_at < :observed
          AND o.missing_since IS NULL
          AND NOT EXISTS (SELECT 1 FROM input f WHERE f.id = m.provider_fixture_id)
          AND EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id AND r.status = 'published')
          AND ` + ownsLease,
      bindings,
    },
    {
      sql: `UPDATE prediction_matches m SET fixture_state = 'held'
        FROM worker_fixture_observations o WHERE m.match_id = o.match_id
          AND (o.missing_since = :observed OR o.issue = 'provider_identity_changed')
          AND m.fixture_state = 'scheduled' AND ` + ownsLease,
      bindings,
    },
  ]);
}

export async function syncFixtures(db, policies, lease, fetchImpl = fetch, now = Date.now) {
  const observation = await db.get('SELECT ' + databaseClock + ' AS observed_at WHERE ' + ownsLease, lease);
  if (!observation) return;
  const response = await fetchImpl(fixtureFeed, { cache: 'no-store', signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!response.ok) {
    const error = new Error('Fixture feed request failed');
    const retry = response.headers.get('Retry-After');
    if (retry) {
      const ms = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now();
      if (Number.isFinite(ms) && ms > 0) error.retryAfterMs = ms;
    }
    throw error;
  }
  const fixtures = normalizeFixtures(await response.json(), policies);
  await persistFixtures(db, fixtures, observation.observed_at, lease);
}

export async function trackMissingFixtures(db, lease, fetchImpl = fetch) {
  const due = await db.all(`SELECT o.match_id, o.last_seen_at, m.provider_fixture_id
    FROM worker_fixture_observations o JOIN prediction_matches m ON m.match_id = o.match_id
    WHERE (o.missing_since IS NOT NULL OR o.last_seen_at < ` + databaseClock + ` - 900000)
      AND o.next_detail_at <= ` + databaseClock + `
      AND EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id AND r.status = 'published')
    ORDER BY o.next_detail_at, o.match_id LIMIT 4`);
  await Promise.all(due.map(async row => {
    let evidence = 'detail_unavailable';
    let delay = 3600000;
    try {
      const response = await fetchImpl(eventsBase + row.provider_fixture_id + '/events',
        { signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (response.ok) {
        const events = await response.json();
        if (Array.isArray(events) && events.every(event => event?.matchId === row.provider_fixture_id)) {
          // The events API has not been validated as a standalone final-result source.
          evidence = events.length ? 'events_without_verified_final' : 'no_events';
        }
      } else if (response.status === 429) {
        const header = response.headers.get('Retry-After') ?? '';
        const retryMs = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
        if (Number.isSafeInteger(retryMs)) delay = Math.max(delay, retryMs);
      }
    } catch { /* Leave the case pending and try again later. */ }
    await db.run(`UPDATE worker_fixture_observations SET detail_evidence = :evidence,
      detail_checked_at = ` + databaseClock + `, next_detail_at = ` + databaseClock + ` + :delay
      WHERE match_id = :match AND last_seen_at = :seen AND ` + ownsLease,
    { ...lease, ':match': row.match_id, ':evidence': evidence, ':delay': delay, ':seen': row.last_seen_at });
  }));
}
