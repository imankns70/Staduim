import { DAY } from './tehranTime.js';

export const API_FOOTBALL = 'api-football';
export const API_FOOTBALL_KEY = 'stadium:api-football-key';
export const API_FOOTBALL_APPROVED = 'stadium:api-football-approved';
export const API_FOOTBALL_SOURCE = 'https://www.api-football.com/';

const targets = [
  { key: 'persian_gulf_pro_league', name: 'Persian Gulf Pro League', region: 'iran_football', country: 'Iran' },
  { key: 'hazfi_cup', name: 'Hazfi Cup', region: 'iran_football', country: 'Iran' },
  { key: 'premier_league', name: 'Premier League', region: 'europe_football', id: 39 },
  { key: 'champions_league', name: 'UEFA Champions League', region: 'europe_football', id: 2 },
];
export const API_FOOTBALL_COMPETITIONS = targets.map(target => target.key);

const live = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE']);
const finished = new Set(['FT', 'AET', 'PEN']);
const interrupted = new Set(['SUSP', 'INT', 'ABD']);
const utcDate = value => new Date(value).toISOString().slice(0, 10);
const nonNegative = value => Number.isSafeInteger(value) && value >= 0;
const positive = value => Number.isSafeInteger(value) && value > 0;

export function normalizeApiFootballFixture(row, competition) {
  const { fixture, teams, score, league } = row ?? {};
  const status = fixture?.status?.short;
  const timestamp = fixture?.timestamp * 1000;
  const kickoff = positive(timestamp) && timestamp === Date.parse(fixture?.date) ? timestamp : null;
  const home = typeof teams?.home?.name === 'string' ? teams.home.name.trim() : '';
  const away = typeof teams?.away?.name === 'string' ? teams.away.name.trim() : '';
  if (!positive(fixture?.id) || typeof status !== 'string' || league?.id !== competition.id ||
      !home || !away || home === away) return null;
  const state = finished.has(status) ? 'finished' : live.has(status) ? 'in_play' :
    status === 'PST' ? 'postponed' : status === 'CANC' ? 'canceled' :
    status === 'NS' && kickoff !== null ? 'scheduled' : ['TBD', 'NS'].includes(status) ? 'unconfirmed' : 'held';
  const regulation = score?.fulltime;
  const hasScore = state === 'finished' && nonNegative(regulation?.home) && nonNegative(regulation?.away);
  return {
    id: fixture.id, competition: competition.key, region: competition.region, home, away, kickoff, status, state,
    started: live.has(status) || finished.has(status) || interrupted.has(status),
    homeGoals: hasScore ? regulation.home : null, awayGoals: hasScore ? regulation.away : null,
    // Keep this value in the audit for comparison only. API-Football samples can mirror the scheduled kickoff.
    reportedFirstPeriod: positive(fixture.periods?.first) ? fixture.periods.first * 1000 : null,
    elapsed: nonNegative(fixture.status.elapsed) ? fixture.status.elapsed : null,
  };
}

export async function collectApiFootball(fetch, key, { from, to, fixtureIds = [], trackedIds = [] } = {}, now = Date.now()) {
  if (typeof key !== 'string' || !key.trim()) throw new Error('API-Football key is missing from server configuration');
  if (!Array.isArray(fixtureIds) || fixtureIds.some(id => !positive(id))) throw new Error('Invalid API-Football fixture IDs');
  from ??= utcDate(now - 14 * DAY);
  to ??= utcDate(now + 14 * DAY);
  const fromMs = Date.parse(from + 'T00:00:00Z');
  const toMs = Date.parse(to + 'T00:00:00Z');
  if (![fromMs, toMs].every(Number.isFinite) || from !== utcDate(fromMs) || to !== utcDate(toMs) ||
      toMs < fromMs || toMs - fromMs > 60 * DAY) throw new Error('Choose a UTC date range of up to 61 days');

  async function get(resource, params) {
    const query = Object.entries(params).map(([field, value]) => field + '=' + encodeURIComponent(value)).join('&');
    const response = await fetch('https://v3.football.api-sports.io/' + resource + '?' + query, {
      headers: { 'x-apisports-key': key.trim() },
    });
    if (!response.ok) throw new Error('API-Football HTTP ' + response.status);
    const { response: rows, paging, errors } = await response.json();
    if (!Array.isArray(rows) || (errors && Object.keys(errors).length) || paging?.total > 1) {
      throw new Error('API-Football returned an API error or an incomplete page');
    }
    return rows;
  }

  const gaps = [];
  const fixtures = new Map();
  const leagues = [];
  const catalogs = await Promise.allSettled([get('leagues', { country: 'Iran' }),
    get('leagues', { id: 39 }), get('leagues', { id: 2 })]);
  for (const target of targets) {
    const catalog = catalogs[target.country === 'Iran' ? 0 : target.id === 39 ? 1 : 2];
    if (catalog.status === 'rejected') {
      gaps.push({ competition: target.key, issue: 'league_request_failed' });
      continue;
    }
    const match = catalog.value.find(row =>
      row.league?.name === target.name && (target.id == null || row.league.id === target.id));
    const season = match?.seasons?.find(row => row.current === true);
    if (!positive(match?.league?.id)) {
      gaps.push({ competition: target.key, issue: 'league_missing' });
      continue;
    }
    const competition = { ...target, id: match.league.id, season: season?.year ?? null,
      events: season?.coverage?.fixtures?.events ?? null };
    leagues.push(competition);
    if (!positive(competition.season)) gaps.push({ competition: target.key, issue: 'current_season_missing' });
  }

  function accept(rows, competition) {
    for (const row of rows) {
      const owner = competition ?? leagues.find(league => league.id === row.league?.id);
      if (!owner) continue;
      const fixture = normalizeApiFootballFixture(row, owner);
      if (fixture) {
        fixtures.set(fixture.id, { ...fixture, seenAt: Date.now() });
        if (fixture.kickoff === null) gaps.push({ competition: owner.key, issue: 'kickoff_unconfirmed', fixtureId: fixture.id });
      } else {
        gaps.push({ competition: owner.key, issue: 'invalid_fixture', fixtureId: row.fixture?.id ?? null });
      }
    }
  }
  if (fixtureIds.length === 0) {
    await Promise.all(leagues.filter(league => league.season !== null).map(async competition => {
      try {
        accept(await get('fixtures', { league: competition.id, season: competition.season, from, to }), competition);
      } catch {
        gaps.push({ competition: competition.key, issue: 'fixtures_request_failed' });
      }
    }));
  }
  const ids = [...new Set([...fixtureIds, ...trackedIds])].filter(id => !fixtures.has(id));
  for (let i = 0; i < ids.length; i += 20) {
    try {
      accept(await get('fixtures', { ids: ids.slice(i, i + 20).join('-') }));
    } catch {
      gaps.push({ issue: 'fixture_ids_request_failed', fixtureIds: ids.slice(i, i + 20) });
    }
  }
  for (const id of ids) {
    if (!fixtures.has(id)) gaps.push({ issue: 'fixture_missing', fixtureId: id });
  }
  return { fixtures: [...fixtures.values()], leagues, gaps, from, to, observedAt: Date.now(), targeted: fixtureIds.length > 0 };
}

export function apiFootballAudit(snapshot, now = Date.now()) {
  const { fixtures, leagues, gaps, from, to, observedAt, targeted } = snapshot;
  return {
    from, to, observedAt,
    competitions: leagues.map(({ key, id, season, events }) => {
      const rows = fixtures.filter(fixture => fixture.competition === key);
      const upcoming = rows.filter(fixture => fixture.state === 'scheduled' && fixture.kickoff > now)
        .sort((a, b) => a.kickoff - b.kickoff);
      const finals = rows.filter(fixture => fixture.state === 'finished').sort((a, b) => b.kickoff - a.kickoff);
      const inPlay = rows.filter(fixture => fixture.state === 'in_play');
      return {
        competition: key, id, season, events, upcoming: upcoming.length, finals: finals.length,
        finalsMissingRegulationScore: finals.filter(fixture => fixture.homeGoals === null).length,
        upcomingSample: upcoming.slice(0, 3), finalSample: finals.slice(0, 3), inPlay,
      };
    }),
    ...(targeted ? { fixtures } : {}),
    gaps,
  };
}
