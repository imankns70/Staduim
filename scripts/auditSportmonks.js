import { DAY } from '../tgcloud/lib/tehranTime.js';

const token = process.env.SPORTMONKS_API_TOKEN?.trim();
if (!token) {
  console.error('Set SPORTMONKS_API_TOKEN in this terminal before running the audit.');
  process.exit(1);
}

const competitions = [
  { competition: 'persian_gulf_pro_league', leagueId: 902, iranianLeague: true },
  { competition: 'premier_league', leagueId: 8 },
  { competition: 'champions_league', leagueId: 2 },
];

const now = Date.now();
const utcDate = timestamp => new Date(timestamp).toISOString().slice(0, 10);
const from = utcDate(now - 42 * DAY);
const to = utcDate(now + 42 * DAY);

async function get(path, params) {
  const url = new URL(`https://api.sportmonks.com/v3/football/${path}`);
  url.search = new URLSearchParams(params);
  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: token, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? 'request_timeout' : 'request_failed');
  }
  if (!response.ok) throw new Error(`http_${response.status}`);
  const payload = await response.json().catch(() => null);
  if (!Array.isArray(payload?.data)) throw new Error('unexpected_response');
  return payload;
}

async function getPages(path, params, pageLimit) {
  const rows = [];
  for (let page = 1; page <= pageLimit; page += 1) {
    const { data, pagination } = await get(path, { ...params, per_page: 50, page });
    rows.push(...data);
    if (!pagination?.has_more) return rows;
  }
  throw new Error('pagination_limit_reached');
}

function safeIssue(error) {
  const code = error.message;
  return /^(http_\d{3}|request_failed|request_timeout|unexpected_response|pagination_limit_reached)$/.test(code)
    ? code : 'unexpected_response';
}

function sampleFixture(fixture) {
  return {
    id: fixture.id,
    name: fixture.name,
    scheduledKickoffUtc: fixture.starting_at_timestamp
      ? new Date(fixture.starting_at_timestamp * 1000).toISOString()
      : null,
    state: fixture.state?.state ?? fixture.state_id,
    scores: fixture.scores?.map(({ description, score }) => ({
      description, side: score?.participant, goals: score?.goals,
    })) ?? [],
  };
}

async function auditCompetition(target, catalog) {
  const { competition } = target;
  const league = catalog.find(row => row.id === target.leagueId) ?? catalog.find(row =>
    target.iranianLeague && row.country?.name === 'Iran' &&
    /^(?:(?:iranian )?persian gulf (?:pro league|cup)|(?:iran|iranian) pro league)$/i.test(row.name));
  if (!league) return { competition, step: 'catalog', issue: 'league_not_in_catalog' };
  const season = league.current_season ?? league.currentseason;
  const report = { competition, leagueId: league.id, leagueName: league.name,
    season: season ? { id: season.id, name: season.name } : null };
  if (!season?.id) return { ...report, step: 'league', issue: 'current_season_missing' };

  try {
    const rows = await getPages(`fixtures/between/${from}/${to}`, {
      filters: `fixtureLeagues:${league.id}`, include: 'state;scores',
    }, 20);
    const fixtures = rows.filter(row => row.league_id === league.id && row.season_id === season.id);

    const upcoming = fixtures.filter(row => row.state_id === 1 && row.starting_at_timestamp * 1000 > now)
      .sort((a, b) => a.starting_at_timestamp - b.starting_at_timestamp);
    const finished = fixtures.filter(row => [5, 7, 8].includes(row.state_id))
      .sort((a, b) => b.starting_at_timestamp - a.starting_at_timestamp);
    return {
      ...report, fixtures: fixtures.length, upcoming: upcoming.length, finished: finished.length,
      upcomingSample: upcoming.slice(0, 3).map(sampleFixture),
      finishedSample: finished.slice(0, 3).map(sampleFixture),
    };
  } catch (error) {
    return { ...report, step: 'fixtures', issue: safeIssue(error) };
  }
}

try {
  const catalog = await getPages('leagues', { include: 'country;currentSeason' }, 100);
  const reports = await Promise.all(competitions.map(target => auditCompetition(target, catalog)));
  console.log(JSON.stringify({ from, to, catalogLeagueCount: catalog.length, competitions: reports }, null, 2));
  if (reports.some(report => report.issue)) process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify({ from, to, step: 'catalog', issue: safeIssue(error) }, null, 2));
  process.exitCode = 1;
}
