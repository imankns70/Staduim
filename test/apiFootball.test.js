import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiFootballAudit, collectApiFootball } from '../tgcloud/lib/apiFootball.js';

const now = Date.parse('2026-12-13T12:00:00Z');
const league = (id, name, seasons) => ({ league: { id, name }, seasons });
const current = [{ year: 2026, current: true, coverage: { fixtures: { events: true } } }];

test('API-Football audit checks all four competitions and reports missing seasons, kickoff times and regulation scores', async () => {
  const iran = [league(290, 'Persian Gulf Pro League', current), league(999, 'Hazfi Cup', [{ year: 2025, current: false }])];
  const premier = league(39, 'Premier League', current);
  const champions = league(2, 'UEFA Champions League', current);
  const row = (id, short, at, goals = null) => ({
    fixture: { id, status: { short, elapsed: short === '1H' ? 3 : null },
      timestamp: at == null ? null : at / 1000, date: at == null ? null : new Date(at).toISOString(),
      periods: { first: short === '1H' ? at / 1000 : null } },
    league: { id: 290 },
    teams: { home: { name: 'Team A' }, away: { name: 'Team B' } },
    score: { fulltime: goals },
  });
  const sample = [row(100, 'NS', now + 86_400_000), row(101, 'TBD', null),
    row(102, 'FT', now - 86_400_000), row(103, '1H', now - 180_000), row(104, 'FT', now - 7_200_000, { home: 2, away: 0 })];
  const requested = [];
  const fakeFetch = async (target, init) => {
    assert.equal(init.headers['x-apisports-key'], 'fixture-test-key');
    const url = new URL(target);
    assert.equal(url.hostname, 'v3.football.api-sports.io');
    assert.ok(!target.includes('fixture-test-key'));
    requested.push(url);
    const id = Number(url.searchParams.get('id'));
    const response = url.pathname === '/leagues' ? (id === 39 ? [premier] : id === 2 ? [champions] : iran)
      : Number(url.searchParams.get('league')) === 290 ? sample : [];
    return { ok: true, json: async () => ({ response, errors: [], paging: { total: 1 } }) };
  };
  const audit = apiFootballAudit(await collectApiFootball(fakeFetch, 'fixture-test-key', {}, now), now);
  assert.equal(audit.competitions.length, 4);
  const pgpl = audit.competitions.find(item => item.competition === 'persian_gulf_pro_league');
  assert.equal(pgpl.upcoming, 1);
  assert.equal(pgpl.finals, 2);
  assert.equal(pgpl.finalsMissingRegulationScore, 1);
  assert.deepEqual(pgpl.inPlay.map(item => [item.id, item.status, item.elapsed]), [[103, '1H', 3]]);
  assert.deepEqual(pgpl.finalSample.map(item => [item.id, item.homeGoals, item.awayGoals]), [[104, 2, 0], [102, null, null]]);
  assert.ok(audit.gaps.some(gap => gap.competition === 'hazfi_cup' && gap.issue === 'current_season_missing'));
  assert.ok(audit.gaps.some(gap => gap.fixtureId === 101 && gap.issue === 'kickoff_unconfirmed'));
  assert.equal(requested.filter(url => url.pathname === '/fixtures').length, 3);
});
