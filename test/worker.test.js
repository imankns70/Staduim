import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { neonConfig } from '@neondatabase/serverless';
import { createDatabase } from '../worker/database.js';
import { competitionPolicy, normalizeFixtures, persistFixtures, trackMissingFixtures } from '../worker/fixtures.js';
import { createWorker } from '../worker/index.js';
import { refreshQuestions, scheduledCards } from '../worker/questionBank.js';
import { publishCards, validateBatch } from '../tgcloud/lib/questionBank.js';
import { bankStats, reviewQuestion, listQuestions } from '../tgcloud/lib/questions.js';
import { runScheduled } from '../worker/jobs.js';
import { regulationScore } from '../worker/settleFixtures.js';
import { withLease } from '../worker/lease.js';
import { publishChampionships, publishEveningMatch } from '../worker/publication.js';
import { evaluateShadow } from '../worker/shadow.js';
import { telegramBot } from '../worker/telegram.js';
import { tehranDayStart, DAY } from '../tgcloud/lib/tehranTime.js';

const testUrl = 'postgresql://test:test@local-test.neon.tech/stadium';
const env = { DATABASE_URL: testUrl, TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_CHANNEL_ID: '-10010',
  TELEGRAM_WEBHOOK_SECRET: 'test-webhook-secret' };
const worker = createWorker();
const policy = competitionPolicy('{"6":{"region":"iran_football","regulationOnly":true}}');

function initData(id = 10, time = Date.now(), token = env.TELEGRAM_BOT_TOKEN) {
  const values = { auth_date: String(Math.floor(time / 1000)), user: JSON.stringify({ id, first_name: 'Test' }) };
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const data = Object.entries(values).map(([key, value]) => key + '=' + value).join('\n');
  return new URLSearchParams({ ...values, hash: createHmac('sha256', secret).update(data).digest('hex') }).toString();
}

function api(endpoint, payload, signed = initData()) {
  return worker.fetch(new Request('https://localhost/api/' + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': signed },
    body: JSON.stringify(payload),
  }), env);
}

function fixture(id, kickoff, status, goals) {
  return { id, startOnUtc: new Date(kickoff).toISOString(), status, isLive: status === 2, goals,
    host: { id: 21, name: 'Home' }, guest: { id: 22, name: 'Away' } };
}

async function databaseFor(t, clock) {
  const pg = new PGlite();
  const folder = new URL('../database/neon/', import.meta.url);
  await pg.exec('CREATE ROLE stadium_app');
  for (const filename of (await readdir(folder)).filter(f => f.endsWith('.sql')).sort()) {
    const text = await readFile(new URL(filename, folder), 'utf8');
    // Match the migration runner's statement boundaries, including the grant blocks.
    await pg.transaction(async tx => {
      for (const sql of text.split(/;[ \t]*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean)) await tx.query(sql);
    });
  }
  const previous = neonConfig.fetchFunction;
  neonConfig.fetchFunction = async (_url, init) => {
    const body = JSON.parse(init.body);
    const execute = async (engine, { query, params }) => {
      if (clock) query = query.replaceAll('clock_timestamp()', 'to_timestamp(' + clock() + ' / 1000.0)');
      const result = await engine.query(query, params, { rowMode: 'array' });
      return {
        fields: result.fields,
        rows: result.rows.map(row => row.map(value => value === null ? null :
          typeof value === 'boolean' ? value ? 't' : 'f' : String(value))),
        rowCount: result.affectedRows ?? result.rows.length,
      };
    };
    try {
      if (!body.queries) return Response.json(await execute(pg, body));
      return Response.json(await pg.transaction(async tx => {
        const results = [];
        for (const query of body.queries) results.push(await execute(tx, query));
        return { results };
      }));
    } catch (error) {
      return Response.json({ message: error.message, code: error.code }, { status: 400 });
    }
  };
  t.after(async () => { neonConfig.fetchFunction = previous; await pg.close(); });
  return createDatabase(testUrl);
}

test('football directory, live-only cups, batched season calendars and account favorites work without admin', async t => {
  const now = Date.parse('2026-12-22T10:00:00+03:30');
  t.mock.timers.enable({ apis: ['Date'], now });
  const db = await databaseFor(t, () => now);
  await db.run('GRANT SELECT, INSERT, UPDATE ON users TO stadium_app');
  await db.run('SET ROLE stadium_app');
  const config = { ...env, VARZESH3_DISCOVERY: 'true' };
  const logo = 'https://match-cdn.varzesh3.ir/football-league/sample.png';
  const league = id => ({ link: '/football/league/' + id + '/test', name: 'League ' + id, logo });
  const groups = [
    { name: 'فوتبال باشگاهی', countries: [
      { name: 'ایران', leagues: [league(1)] }, { name: 'انگلیس', leagues: [league(2)] },
      { name: 'ژاپن', leagues: [league(3), league(4)] },
    ] },
    { name: 'فوتبال ملی', leagues: [league(5), { ...league(6), logo: 'https://example.invalid/test.png' }] },
    { name: 'والیبال', leagues: [league(9)] },
  ];
  let reads = 0;
  const seasons = [];
  const app = createWorker({ fetchImpl: async url => {
    if (url.endsWith('/v1.0/leagues')) { reads++; return Response.json(groups); }
    if (url.endsWith('/today')) return Response.json([{ id: 99, title: 'Cup - Final', sport: 1, logo,
      dates: [{ matches: [fixture(99, now + 3600000, 1)] }] }]);
    const id = Number(url.split('/leagues/')[1].split('/')[0]);
    if (url.endsWith('/archive')) {
      seasons.push(id);
      return Response.json({ seasons: [{ id: 24, status: 2 }] });
    }
    const game = { ...fixture(id, now + DAY, 1), time: '14:00' };
    game.host.name = 'Team ' + id;
    game.host.id = id + 100;
    return Response.json({ hasMore: false, items: [{ dates: [{ date: '1405/10/02', matches: [game] }] }] });
  } });
  const calendar = async (actor = 10) => (await app.fetch(new Request('https://localhost/api/predictions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': initData(actor) },
    body: JSON.stringify({ action: 'calendar' }),
  }), config)).json();
  await calendar();
  assert.equal(seasons.length, 5);
  const data = await calendar();
  assert.equal(reads, 1);
  assert.equal(data.matches.length, 7);
  assert.equal(seasons.includes(9), false);
  assert.equal(data.matches.find(row => row.leagueId === 6).leagueLogo, null);
  assert.equal(data.matches.find(row => row.leagueId === 99).leagueName, 'Cup');
  assert.equal(data.matches.find(row => row.leagueId === 5).leagueCategory, 'فوتبال ملی');
  const japan = data.matches.find(row => row.leagueId === 3);
  assert.deepEqual([japan.leagueCountry, japan.leagueLogo, japan.status], ['ژاپن', logo, 'open']);
  const favorite = (key, enabled) => api('predictions', { action: 'favorite', key, enabled, roundId: japan.roundId });
  assert.equal((await favorite('league:99', true)).status, 400);
  for (const key of [japan.leagueKey, japan.homeKey, japan.homeKey]) {
    assert.equal((await favorite(key, true)).status, 200);
  }
  assert.deepEqual((await calendar()).favorites.sort(), ['league:3', 'team:103']);
  assert.deepEqual((await calendar(11)).favorites, []);
  await favorite(japan.homeKey, false);
  assert.deepEqual((await calendar()).favorites, ['league:3']);
  assert.equal((await api('predictions', { action: 'submit', roundId: japan.roundId, homeGoals: 0, awayGoals: 0 })).status, 200);
});

test('midweek first visit opens today before cron and automatic results update lifetime ranks', async t => {
  let now = Date.parse('2026-12-23T14:00:00+03:30');
  t.mock.timers.enable({ apis: ['Date'], now });
  const db = await databaseFor(t, () => now);
  // Base tables predate the grants in the prediction migrations.
  await db.run('GRANT SELECT, INSERT, UPDATE ON users, score_ledger, daily_contests, final_submissions, answers, contest_items, contest_item_voids, question_versions, questions TO stadium_app');
  await db.run('GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO stadium_app');
  await db.run('SET ROLE stadium_app');
  const config = { ...env, VARZESH3_COMPETITIONS: JSON.stringify(Object.fromEntries(policy)) };
  const kickoff = now + 3600000;
  let games = [fixture(1, kickoff, 0), fixture(2, kickoff, 1), fixture(3, now, 1),
    fixture(4, kickoff, 2), fixture(5, kickoff + DAY, 1), fixture(6, kickoff + 1, 1)];
  let calls = 0;
  let previousDayAvailable = true;
  const feed = async url => {
    if (url.endsWith('/archive')) return Response.json({ seasons: [] });
    calls++;
    if (url.endsWith('/-1') && !previousDayAvailable) return new Response(null, { status: 503 });
    const matches = url.endsWith('/-1') ? games.filter(game => game.id === 1)
      : tehranDayStart(now) === tehranDayStart(kickoff) ? games : games.filter(game => game.id !== 1);
    return Response.json([{ sport: 1, id: 6, dates: [{ matches }] }]);
  };
  const app = createWorker({ fetchImpl: feed });
  const schedule = async () => (await (await app.fetch(new Request('https://localhost/api/predictions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': initData() },
    body: JSON.stringify({ action: 'schedule', day: tehranDayStart(now) }),
  }), config)).json()).matches;
  const [matches, concurrent] = await Promise.all([schedule(), schedule()]);
  assert.deepEqual(concurrent, matches);
  assert.deepEqual(matches.map(m => m.status), ['open', 'open']);
  assert.deepEqual(await schedule(), matches);
  assert.equal(calls, 1);
  const roundId = matches[0].roundId;
  for (const [user, homeGoals] of [[10, 2], [11, 1]]) {
    const response = await api('predictions', { action: 'submit', roundId, homeGoals, awayGoals: 0 }, initData(user));
    assert.equal(response.status, 200, await response.clone().text());
  }
  const advance = async home => {
    now += 300000;
    t.mock.timers.setTime(now);
    games = [fixture(1, kickoff, 7, { host: home, guest: 0 }), games.at(-1)];
    await runScheduled(db, {}, config, { cron: '*/5 * * * *', scheduledTime: now }, feed);
  };
  const ranking = async () => (await api('leaderboard', { action: 'championship' })).json();
  now = kickoff + 7200000;
  await advance(2);
  assert.equal((await ranking()).myTotal, 0);
  await advance(2);
  assert.equal((await ranking()).myTotal, 30);
  assert.equal((await ranking()).myRank, 1);
  await advance(2);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_results')).n, 1);
  const personal = async input => (await api('predictions', input, initData(10))).json();
  assert.equal((await personal({ action: 'unread' })).points, 30);
  const [{ receipt, revision }] = (await personal({ action: 'history', filter: 'unread' })).matches;
  await personal({ action: 'mark_viewed', results: [{ receipt, revision }] });
  assert.equal((await personal({ action: 'unread' })).total, 0);
  now = tehranDayStart(kickoff) + DAY;
  await advance(1);
  assert.equal((await ranking()).myTotal, 30);
  previousDayAvailable = false;
  await advance(1);
  previousDayAvailable = true;
  await advance(1);
  assert.equal((await ranking()).myTotal, 30);
  await advance(1);
  assert.equal((await ranking()).myTotal, 10);
  assert.equal((await ranking()).myRank, 2);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM score_ledger WHERE voided = 0')).n, 2);
});

test('season API pagination stores 30 Tehran dates and the server opens only seven, rolling at midnight', async t => {
  const day = Date.parse('2026-12-22T00:00:00+03:30');
  let now = day + 18 * 3600000;
  t.mock.timers.enable({ apis: ['Date'], now });
  const db = await databaseFor(t, () => now);
  const config = { ...env, VARZESH3_COMPETITIONS: JSON.stringify(Object.fromEntries(policy)) };
  const group = (date, id, time = '15:00') => ({ date, matches: [{
    id, time, status: 0, statusTitle: '', isLive: false,
    host: { id: 0, name: 'Home', link: '/football/team/21/home', logo: 'https://match-cdn.varzesh3.ir/football-team/home.png' },
    guest: { id: 0, name: 'Away', logo: 'https://example.invalid/football-team/away.png' },
  }] });
  let pages = 0;
  const feed = async url => {
    if (url.endsWith('/-1')) {
      return Response.json([{ sport: 1, id: 6, dates: [{ matches: [
        fixture(1, day + 81000000, 7, { host: 2, guest: 1 }),
      ] }] }]);
    }
    if (url.endsWith('/today')) {
      const live = now >= day + DAY;
      return Response.json([{ sport: 1, id: 6, dates: [{ matches: [
        live ? fixture(2, day + DAY + 54000000, 2, { host: 2, guest: 1 }) : fixture(1, day + 81000000, 1),
      ] }] }]);
    }
    if (url.endsWith('/archive')) return Response.json({ seasons: [{ id: 90, status: 2, link: '/football/league/6/example' }] });
    pages++;
    const first = url.endsWith('?skip=0');
    return Response.json({ hasMore: first, _links: first ? [{ rel: 'next', href: url.replace('skip=0', 'skip=3') }] : [],
      items: [{ round: 'Week 1', dates: first
        ? [group('1405/10/02', 2), group('1405/10/07', 7, '23:59'), group('1405/10/08', 8, '00:00')]
        : [group('1405/10/30', 30), group('1405/11/01', 31)] }] });
  };
  const app = createWorker({ fetchImpl: feed });
  const calendar = async () => (await (await app.fetch(new Request('https://localhost/api/predictions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': initData() },
    body: JSON.stringify({ action: 'calendar' }),
  }), config)).json()).matches;
  const matches = await calendar();
  assert.equal(matches[1].homeLogo, 'https://match-cdn.varzesh3.ir/football-team/home.png');
  assert.equal(matches[1].awayLogo, null);
  assert.deepEqual(matches.map(m => m.scheduledKickoffAt), [day + 81000000, day + DAY + 54000000, day + 7 * DAY - 60000]);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_matches')).n, 5);
  const { round_id } = await db.get('SELECT round_id FROM prediction_rounds JOIN prediction_matches USING (match_id) WHERE provider_fixture_id = 8');
  const submit = roundId => api('predictions', { action: 'submit', roundId, homeGoals: 2, awayGoals: 1 });
  assert.equal((await submit(round_id)).status, 400);
  assert.equal((await submit(matches[0].roundId)).status, 200);
  assert.equal((await submit(matches[1].roundId)).status, 200);
  now += 300000;
  t.mock.timers.setTime(now);
  assert.deepEqual((await calendar()).map(m => m.status), ['submitted', 'submitted', 'open']);
  assert.equal(pages, 2);
  now = day + DAY;
  t.mock.timers.setTime(now);
  assert.equal((await submit(round_id)).status, 200);
  const updated = await calendar();
  const live = updated.find(row => row.roundId === matches[1].roundId);
  assert.deepEqual([live.status, live.scoreHome, live.scoreAway, live.prediction.homeGoals], ['in_play', 2, 1, 2]);
  assert.equal(live.homeLogo, matches[1].homeLogo);
  assert.equal(updated.find(row => row.roundId === round_id).status, 'submitted');
  now += 300000;
  t.mock.timers.setTime(now);
  await runScheduled(db, {}, config, { cron: '*/5 * * * *', scheduledTime: now }, feed);
  const previous = (await calendar()).find(row => row.roundId === matches[0].roundId);
  assert.deepEqual([previous.scoreHome, previous.scoreAway, previous.points], [2, 1, 30]);
});

test('calendar cron refreshes after six hours and distinguishes a failed league from removed fixtures', async t => {
  const day = Date.parse('2026-12-22T00:00:00+03:30');
  let now = day + 60000;
  t.mock.timers.enable({ apis: ['Date'], now });
  const db = await databaseFor(t, () => now);
  const config = { ...env, VARZESH3_COMPETITIONS: JSON.stringify(Object.fromEntries(policy)) };
  let calls = 0;
  let mode = 'normal';
  const feed = async url => {
    if (url.endsWith('/today')) return Response.json([{ sport: 1, id: 6,
      dates: [{ matches: [fixture(123, day + 72000000, 1)] }] }]);
    if (url.endsWith('/archive')) return Response.json({ seasons: [{ id: 90, status: 2 }] });
    calls++;
    if (mode === 'offline') return new Response(null, { status: 503 });
    const match = { ...fixture(987, day + DAY, 1), time: '18:00' };
    if (mode === 'postponed') match.statusTitle = 'به تعویق افتاد';
    if (mode === 'rescheduled') match.time = '20:30';
    return Response.json({ hasMore: false, items: [{ dates: [{ date: '1405/10/02',
      matches: mode === 'removed' ? [] : [match] }] }] });
  };
  const tick = async minutes => {
    now += minutes * 60000;
    t.mock.timers.setTime(now);
    await runScheduled(db, {}, config, { cron: '* * * * *', scheduledTime: now }, feed);
    return db.get(`SELECT m.fixture_state, r.round_id, r.deadline_at FROM prediction_matches m
      JOIN prediction_rounds r USING (match_id) WHERE m.provider_fixture_id = 987`);
  };
  const original = await tick(0);
  assert.equal(original.fixture_state, 'scheduled');
  assert.deepEqual(await tick(5), original);
  assert.equal(calls, 1);
  mode = 'offline';
  assert.deepEqual(await tick(355), original);
  assert.equal(calls, 2);
  mode = 'removed';
  assert.equal((await tick(15)).fixture_state, 'held');
  mode = 'postponed';
  assert.equal((await tick(360)).fixture_state, 'postponed');
  mode = 'rescheduled';
  assert.deepEqual(await tick(360), { ...original, deadline_at: day + DAY + 1230 * 60000 });
});

test('cup scoring keeps stoppage time and rejects incomplete goal history', () => {
  const match = { id: 42, home_goals: 2, away_goals: 1 };
  const events = [
    { matchId: 42, scope: 2, time: '20', matchResult: { host: 1, guest: 0 } },
    { matchId: 42, scope: 3, time: '90+7', matchResult: { host: 1, guest: 1 } },
    { matchId: 42, scope: 4, time: '100', matchResult: { host: 2, guest: 1 } },
  ];
  assert.deepEqual(regulationScore(events, match), { homeGoals: 1, awayGoals: 1 });
  assert.equal(regulationScore(events.slice(1), match), null);
  assert.equal(regulationScore(events.slice(0, 2), match), null);
});

test('Worker preserves auth, deduplicates membership, publishes once and keeps shadow scores separate', async t => {
  const db = await databaseFor(t);
  const now = Date.now();
  assert.equal((await api('player', { action: 'profile' }, initData(10, now, 'wrong'))).status, 401);
  assert.equal((await api('player', { action: 'profile' }, initData(10, now - 90000000))).status, 401);
  const profile = await api('player', { action: 'profile' });
  assert.equal(profile.status, 200);
  assert.equal(profile.headers.get('Cache-Control'), 'no-store');
  assert.equal((await api('adminPredictions', { action: 'fixtures' })).status, 403);
  await db.run('UPDATE users SET is_admin = 1 WHERE user_id = 10');
  await db.run("INSERT INTO channel_invite_links (user_id, channel_id, url) VALUES (10, -10010, 'test-invite')");
  const webhook = (secret, member) => worker.fetch(new Request('https://localhost/telegram/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: 501, chat_member: { chat: { id: -10010, type: 'channel' },
      old_chat_member: { status: 'left' }, new_chat_member: { status: 'member', user: { id: member } },
      date: Math.floor(now / 1000), invite_link: { invite_link: 'test-invite' },
    } }),
  }), env);
  assert.equal((await webhook('wrong', 11)).status, 401);
  assert.equal((await webhook(env.TELEGRAM_WEBHOOK_SECRET, 11)).status, 200);
  assert.equal((await webhook(env.TELEGRAM_WEBHOOK_SECRET, 12)).status, 200);
  assert.deepEqual(await db.all('SELECT member_id, inviter_id FROM channel_acquisitions'), [{ member_id: 11, inviter_id: 10 }]);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM worker_telegram_updates')).n, 1);

  const kickoff = Math.min(now + 600000, tehranDayStart(now) + DAY - 1);
  const normalized = (status, goals, id = 100) => normalizeFixtures([
    { sport: 1, id: 6, dates: [{ matches: [fixture(id, kickoff, status, goals)] }] },
  ], policy);
  const store = (rows, time) => withLease(db, 'fixture-test', lease => persistFixtures(db, rows, time, lease));
  await store(normalized(1), now);
  await store(normalized(1), now);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_matches')).n, 1);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_rounds')).n, 1);
  const { match_id } = await db.get('SELECT match_id FROM prediction_matches');
  const publish = await api('adminPredictions', { action: 'publish_fixture', matchId: match_id });
  assert.equal(publish.status, 200, await publish.clone().text());
  const { roundId } = await publish.json();
  const accepted = await api('predictions', { action: 'submit', roundId, homeGoals: 1, awayGoals: 0 });
  assert.equal(accepted.status, 200, await accepted.clone().text());
  const receipt = (await accepted.json()).receipt;

  await store(normalized(2), now + 1);
  await store(normalized(1), now);
  assert.equal((await db.get('SELECT fixture_state FROM prediction_matches')).fixture_state, 'in_play');
  const late = await api('predictions', { action: 'submit', roundId, homeGoals: 1, awayGoals: 0 }, initData(11));
  assert.equal(late.status, 400);
  const repeat = await api('predictions', { action: 'submit', roundId, homeGoals: 1, awayGoals: 0 });
  assert.equal((await repeat.json()).receipt, receipt);

  // Stage a real loss of coverage, then track the published match through the per-ID events API.
  await store(normalized(1, null, 200), now + 2);
  await withLease(db, 'followup-test', lease => trackMissingFixtures(db, lease, async url => {
    assert.match(url, /\/100\/events$/);
    return Response.json([{ matchId: 100 }]);
  }));
  assert.equal((await db.get('SELECT detail_evidence FROM worker_fixture_observations WHERE match_id = :match',
    { ':match': match_id })).detail_evidence, 'events_without_verified_final');

  const evaluate = () => withLease(db, 'shadow-test', lease => evaluateShadow(db, policy, lease));
  await store(normalized(7, { host: 1, guest: 0 }), now + 3);
  await evaluate();
  assert.equal((await db.get('SELECT reason FROM worker_shadow_reviews')).reason, 'awaiting_second_observation');
  await store(normalized(7, { host: 1, guest: 0 }), now + 300003);
  await evaluate();
  assert.equal((await db.get('SELECT proposed_score FROM worker_shadow_scores')).proposed_score, 30);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_results')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM score_ledger')).n, 0);
  await store(normalized(7, { guest: 0 }), now + 300004);
  await evaluate();
  assert.deepEqual(await db.get('SELECT reason, home_goals, away_goals FROM worker_shadow_reviews'),
    { reason: 'missing_final_score', home_goals: 1, away_goals: 0 });
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM worker_shadow_scores')).n, 0);

  const settle = result => api('adminPredictions', { action: 'settle', result });
  const result = { action: 'confirm_result', roundId, revision: 1, homeGoals: 1, awayGoals: 0,
    actualKickoffAt: Date.now(), source: 'https://example.test/match' };
  const manual = await settle(result);
  assert.equal(manual.status, 200, await manual.clone().text());
  assert.equal((await (await settle(result)).json()).alreadyRecorded, true);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM score_ledger')).n, 1);
  const corrected = await settle({ ...result, revision: 2, homeGoals: 0, awayGoals: 1, reason: 'Official correction' });
  assert.equal(corrected.status, 200, await corrected.clone().text());
  assert.deepEqual(await db.all('SELECT raw_score, voided FROM score_ledger ORDER BY event_key'),
    [{ raw_score: 30, voided: 1 }, { raw_score: 0, voided: 0 }]);
});

test('Cron leases fence expired owners, and channel publication sends once in Tehran window', async t => {
  const db = await databaseFor(t);
  let executions = 0;
  let oldLease;
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const first = withLease(db, 'concurrent', async lease => { oldLease = lease; executions++; entered(); await wait; });
  await ready;
  try {
    assert.equal(await withLease(db, 'concurrent', () => { executions++; }), false);
  } finally { release(); }
  assert.equal(await first, true);
  assert.equal(executions, 1);
  await withLease(db, 'concurrent', async () => {
    await persistFixtures(db, normalizeFixtures([{ sport: 1, id: 6, dates: [{ matches: [
      fixture(777, Date.now() + 600000, 1),
    ] }] }], policy), Date.now(), oldLease);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_matches')).n, 0);
  });

  const time = Date.parse('2026-12-19T05:45:00Z');
  await db.run("INSERT INTO users (user_id,display_name,created_at,updated_at) VALUES (11,'باران',1,1)");
  await db.run("INSERT INTO daily_contests (contest_id,contest_date,created_by,created_at,updated_at) VALUES (1,1,11,1,1)");
  for (const day of [tehranDayStart(time) - DAY, tehranDayStart(time)]) {
    await db.run(`INSERT INTO quiz_runs (user_id,contest_id,contest_date,request_key,started_at,deadline_at,finished_at,score)
      VALUES (11,1,:day,:key,:day,:day,:day,100)`, { ':day': day, ':key': String(day) });
  }
  const messages = [];
  const bot = telegramBot('test-token', async (_url, request) => {
    if (_url.endsWith('/getMe')) return Response.json({ ok: true, result: { username: 'entry_bot', has_main_web_app: true } });
    messages.push(request.body);
    return Response.json({ ok: true, result: { message_id: 187 } });
  });
  const publish = () => withLease(db, 'publication-test', lease =>
    publishChampionships(db, bot, -10010, time, lease, { now: () => time }));
  await publish();
  await publish();
  assert.equal(messages.length, 1);
  assert.equal((await db.get('SELECT status, telegram_message_id FROM daily_channel_publications')).telegram_message_id, 187);
  await runScheduled(db, bot, env, { cron: '* * * * *', scheduledTime: time - 60000 });
  assert.equal(messages.length, 1);

  const tomorrow = time + 86400000;
  await withLease(db, 'publication-test', lease => publishChampionships(db, bot, -10010, tomorrow, lease, {
    now: () => tomorrow,
    image: async html => {
      assert.match(html, /dir="rtl"/);
      return new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], { type: 'image/png' });
    },
  }));
  assert.equal(messages.length, 2);
  assert.match(JSON.parse(messages[0]).text, /جدول کل استادیوم/);
  assert.ok(messages[1] instanceof FormData);
  assert.equal(messages[1].get('photo').type, 'image/png');
  assert.match(messages[1].get('caption'), /باران/);
  const markup = JSON.parse(messages[1].get('reply_markup'));
  assert.deepEqual(JSON.parse(messages[0]).reply_markup, markup);
  assert.deepEqual(markup.inline_keyboard[0][0], { text: '⚽ نتیجه و رتبهٔ من', style: 'success', url: 'https://t.me/entry_bot?startapp=results' });

  const after = tomorrow + DAY;
  let current = after;
  const attempts = [];
  const rejected = async () => {
    attempts.push('photo');
    if (attempts.length === 1) throw Object.assign(new Error('429'), { retryAfterMs: 120000 });
    throw new Error('lost acknowledgement');
  };
  const publishAfter = (at, image, sendPhoto = rejected) => withLease(db, 'publication-test', lease =>
    publishChampionships(db, { ...bot, sendPhoto }, -10010, at, lease, { now: () => current, image }));
  const png = async () => new Blob([Uint8Array.of(137,80,78,71,13,10,26,10)], { type: 'image/png' });
  await db.run("INSERT INTO quiz_runs (user_id,contest_id,contest_date,request_key,started_at,deadline_at,finished_at,score) VALUES (11,1,:day,'next',:day,:day,:day,100)",
    { ':day': tehranDayStart(tomorrow) });
  await publishAfter(after - 60000, png);
  assert.deepEqual(attempts, []);
  await publishAfter(after, png);
  await publishAfter(after, png);
  assert.deepEqual(attempts, ['photo']);
  current += 120000;
  await assert.rejects(publishAfter(current, png), /lost acknowledgement/);
  await publishAfter(current, png);
  assert.deepEqual(attempts, ['photo','photo']);
  assert.equal(messages.length, 2);
  current += DAY;
  await db.run("INSERT INTO quiz_runs (user_id,contest_id,contest_date,request_key,started_at,deadline_at,finished_at,score) VALUES (11,1,:day,'fallback',:day,:day,:day,100)",
    { ':day': tehranDayStart(after) });
  await publishAfter(current, async () => { throw new Error('render failed'); });
  await publishAfter(current, png);
  assert.equal(messages.length, 3);
  assert.match(JSON.parse(messages.at(-1)).text, /باران/);
  assert.equal(attempts.length, 2);

  await db.run(`INSERT INTO quiz_runs (user_id,contest_id,contest_date,request_key,started_at,deadline_at)
    VALUES (11,1,1,'expired',1,2)`);
  await runScheduled(db,bot,{}, { cron:'* * * * *', scheduledTime:time });
  const expired = await db.get("SELECT finished_at,score FROM quiz_runs WHERE request_key='expired'");
  assert.deepEqual(expired, { finished_at: 2, score: 0 });

  const kickoff = Date.now() + 1800000;
  let requests = 0;
  await runScheduled(db, bot, env, { cron: '*/5 * * * *', scheduledTime: Date.now() }, async () => {
    requests++;
    return Response.json([{ sport: 1, id: 6, dates: [{ matches: [fixture(101, kickoff, 1)] }] }]);
  });
  assert.equal(requests, 1);
  assert.equal((await db.get('SELECT provider_fixture_id FROM prediction_matches')).provider_fixture_id, 101);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM score_ledger')).n, 0);
});

test('private bot commands, referral notifications and opt-in reminders are deduplicated', async t => {
  const db = await databaseFor(t);
  const sent = [], answered = [];
  const bot = {
    sendMessage: async payload => sent.push(payload),
    answerCallbackQuery: async payload => answered.push(payload),
    createChatInviteLink: async () => ({ invite_link:'https://t.me/+example' }),
  };
  const app = createWorker({ bot: () => bot, database: () => db });
  const config = { ...env, MINI_APP_URL:'https://app.example/', TELEGRAM_BOT_USERNAME:'test_bot' };
  const post = async (update_id, update) => {
    const response = await app.fetch(new Request('https://localhost/telegram/webhook', {
      method:'POST', headers:{ 'Content-Type':'application/json', 'X-Telegram-Bot-Api-Secret-Token':env.TELEGRAM_WEBHOOK_SECRET },
      body:JSON.stringify({update_id,...update}),
    }), config);
    assert.equal(response.status,200,await response.text());
  };
  const from = {id:21, first_name:'test'};
  const chat = {id:21,type:'private'};
  const message = (id,text) => post(id,{message:{from,chat,text}});
  const callback = (id,data) => post(id,{callback_query:{from,message:{chat},id:String(id),data}});
  const tick = scheduledTime => runScheduled(db,bot,config,{cron:'* * * * *',scheduledTime});
  await post(1,{message:{from,chat:{type:'group',id:-2},text:'/score'}});
  await message(2,'/start');
  await message(2,'/start');
  assert.equal(sent.length,1);
  assert.equal(sent[0].reply_markup.inline_keyboard[0][0].web_app.url,config.MINI_APP_URL);
  await message(3,'/invite@test_bot');
  assert.match(sent.at(-1).text,/t\.me/);
  const evening = tehranDayStart() + DAY + 20*3600000;
  await tick(evening);
  assert.equal(sent.length,2);
  const join = { chat_member:{ chat:{id:-10010,type:'channel'}, old_chat_member:{status:'left'},
    new_chat_member:{status:'member',user:{id:22}}, date:Math.floor((Date.now()+3000)/1000),
    invite_link:{invite_link:'https://t.me/+example'} } };
  await post(4,join);
  await post(4,join);
  await tick(evening);
  await tick(evening);
  assert.equal(sent.length,3);
  assert.match(sent.at(-1).text,/۱۰ امتیاز/);
  await message(5,'/score');
  assert.match(sent.at(-1).text,/امتیاز کل/);
  await message(6,'/remind');
  assert.match(sent.at(-1).text,/خاموش/);
  await callback(7,'remind_on');
  assert.equal(answered.length,1);
  await tick(evening);
  await tick(evening+60000);
  assert.equal(sent.length,7);
  assert.match(sent.at(-1).text,/هنوز مسابقه/);
  await callback(8,'remind_off');
  await tick(evening+DAY);
  assert.equal(sent.length,8);
  await db.run('INSERT INTO users (user_id,created_at,updated_at) VALUES (22,1,1)');
  for (let i=0;i<3;i++) {
    const day = tehranDayStart(evening)+i*DAY;
    const contest = await db.get(`INSERT INTO daily_contests (contest_date,category,created_by,created_at,updated_at)
      VALUES (:day,'iran_football',0,1,1) RETURNING contest_id`, { ':day':day });
    for (const user of [21,22]) {
      await db.run(`INSERT INTO quiz_runs (user_id,contest_id,contest_date,request_key,started_at,deadline_at,finished_at,score)
        VALUES (:user,:contest,:day,:key,:day,:end,:end,20)`, {
        ':user':user, ':day':day, ':contest':contest.contest_id, ':end':day+90000, ':key':'day-'+i,
      });
    }
  }
  await callback(9,'remind_on');
  await tick(evening+2*DAY);
  await tick(evening+2*DAY);
  assert.equal(sent.length,10);
  assert.match(sent.at(-1).text,/۲۵ امتیاز/);
  await message(10,'/stop');
  await callback(9,'remind_on');
  await tick(evening+3*DAY);
  assert.equal(sent.length,11);
  assert.equal((await db.get('SELECT active_since FROM worker_bot_chats')).active_since,null);
  await message(11,'/start');
  assert.equal((await db.get('SELECT remind_since FROM worker_bot_chats')).remind_since,null);
  await callback(12,'remind_on');
  const send = bot.sendMessage;
  let attempts = 0;
  bot.sendMessage = async payload => {
    attempts++;
    if (attempts === 1) throw Object.assign(new Error('Rate limit'), {retryAfterMs:90000});
    if (attempts === 3) throw Object.assign(new Error('Blocked'), {telegramCode:403});
    return send(payload);
  };
  await tick(evening+4*DAY);
  await tick(evening+4*DAY+60000);
  assert.equal(attempts,1);
  await tick(evening+4*DAY+120000);
  assert.equal(attempts,2);
  assert.match(sent.at(-1).text,/هنوز مسابقه/);
  await tick(evening+5*DAY);
  await tick(evening+6*DAY);
  assert.equal(attempts,3);
  assert.equal((await db.get('SELECT active_since FROM worker_bot_chats')).active_since,null);
});

test('untitled future fixtures without scores open until kickoff, unknown states stay held', () => {
  const kickoff = Date.UTC(2026,11,22,10,30);
  const data = [{ sport:1, id:6, dates:[{matches:[fixture(300,kickoff,0)]}] }];
  const [pending] = normalizeFixtures(data,policy,kickoff-1);
  assert.equal(pending.state,'scheduled');
  assert.equal(pending.issue,null);
  assert.equal(pending.region,'iran_football');
  assert.equal(normalizeFixtures(data,policy,kickoff)[0].issue,'unknown_provider_state');
  data[0].dates[0].matches[0].status = 99;
  assert.equal(normalizeFixtures(data,policy,kickoff-1)[0].issue,'unknown_provider_state');
});

test('bank has 100 populated templates and 600 days of unused match facts', async () => {
  const file = await readFile(new URL('../data/questions/bank.jsonl', import.meta.url), 'utf8');
  const bank = file.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(bank.length, 10000);
  assert.equal(new Set(bank.map(q => q.template)).size, 100);
  for (const category of ['iran_football', 'europe_football']) {
    const rows = bank.filter(q => q.category === category);
    assert.deepEqual(['easy','medium','hard'].map(level => rows.filter(q => q.difficulty === level).length), [2000,2000,1000]);
  }
  const extra = Array.from({length:600}, (_,i) => scheduledCards(Date.UTC(2026,0,1+i))).flat();
  assert.equal(extra.length, 2400);
  validateBatch([...bank,...extra]);
  assert.throws(() => validateBatch([bank[0],bank[0]]));
  assert.throws(() => validateBatch([{ ...bank[0], options:Array(4).fill('تکراری') }]));
  assert.throws(() => validateBatch([{ ...bank[0], key:undefined }]));
});

test('automatic publication is repeatable and respects disabled questions and corrections', async t => {
  const db = await databaseFor(t);
  const now = Date.parse('2026-12-19T03:10:00+03:30');
  for (const scheduledTime of [now, now+1800000]) {
    await runScheduled(db, {}, env, { cron:'* * * * *', scheduledTime });
    assert.equal((await bankStats(db)).generated, 4);
  }
  const copy = { ...scheduledCards(now)[0], key:'other:provider' };
  assert.equal(await publishCards(db,[copy]),0);
  assert.equal((await bankStats(db)).total,4);
  const [first] = await listQuestions(db);
  await reviewQuestion(db,first.question_id,first.version_id,'rejected');
  assert.equal(await publishCards(db,scheduledCards(now)),0);
  assert.equal((await bankStats(db)).generated,3);
  const observe = (time,host) => withLease(db,'feed',lease => persistFixtures(db,
    normalizeFixtures([{ sport:1,id:6,title:'لیگ برتر ایران',dates:[{matches:[
      fixture(320,now-21600000,7,{host,guest:1}),
    ]}] }],policy), time,lease));
  const refresh = time => withLease(db,'question_bank',lease => refreshQuestions(db,policy,time,lease));
  await observe(now-1200000,2);
  await refresh(now);
  assert.equal((await bankStats(db)).generated,3);
  await observe(now,2);
  await refresh(now);
  assert.equal((await bankStats(db)).generated,4);
  await observe(now+60000,3);
  await refresh(now+60000);
  assert.equal((await bankStats(db)).generated,3);
  await observe(now+1260000,3);
  await refresh(now+1260000);
  assert.equal((await bankStats(db)).generated,4);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM question_versions')).n,6);
});

test('Worker readiness checks that the application role can read the release schema', async t => {
  const db = await databaseFor(t);
  const request = new Request('https://localhost/readyz');
  await db.run('SET ROLE stadium_app');
  const success = await worker.fetch(request, env);
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { ok: true });

  await db.run('RESET ROLE');
  await db.run('REVOKE SELECT ON evening_channel_publications FROM stadium_app');
  await db.run('SET ROLE stadium_app');
  const failure = await worker.fetch(request, env);
  assert.equal(failure.status, 503);
  assert.deepEqual(await failure.json(), { ok: false });
});

test('channel settings and publication through Worker under stadium_app', async t => {
  const db = await databaseFor(t);
  await db.run('INSERT INTO users (user_id,is_admin,created_at,updated_at) VALUES (10,1,1,1)');
  await db.run('GRANT SELECT ON users TO stadium_app');
  await db.run('SET ROLE stadium_app');
  const calls = [];
  const channelWorker = createWorker({ bot: () => ({
    getMe: async () => ({ username: 'test_bot', has_main_web_app: true }),
    sendPhoto: async input => { calls.push(input); return { message_id: 37 }; },
    pinChatMessage: async input => calls.push(input),
  }) });
  const request = async (action, data = {}) => (await channelWorker.fetch(new Request('https://localhost/api/invites', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': initData() },
    body: JSON.stringify({ ...data, action }),
  }), env)).json();
  const draft = await request('channel_settings');
  const saved = await request('save_channel', { ...draft, banner: 'https://example.org/banner.png' });
  assert.equal(saved.revision, 1);
  assert.equal((await request('publish_channel', saved)).status, 'pinned');
  assert.equal(calls[0].reply_markup.inline_keyboard[0][0].style, 'success');
  assert.deepEqual(calls[1], { chat_id: -10010, message_id: 37 });
});

test('monthly prizes persist through the Worker using the application role', async t => {
  const db = await databaseFor(t);
  await db.run('INSERT INTO users (user_id,is_admin,created_at,updated_at) VALUES (10,1,1,1)');
  await db.run('GRANT SELECT ON users TO stadium_app');
  await db.run('SET ROLE stadium_app');
  const settings = await (await api('leaderboard', { action: 'prize_settings' })).json();
  assert.equal(settings.amount, 0);
  const input = { action: 'save_prize', start: settings.start, revision: 0, amount: 1000000, winners: 4 };
  const saved = await (await api('leaderboard', input)).json();
  assert.equal(saved.amount, input.amount);
  const disabled = await (await api('leaderboard', { ...input, revision: saved.revision, amount: 0, winners: 0 })).json();
  assert.equal(disabled.amount, 0);
});

test('Worker finalizes and records a private prize receipt under stadium_app', async t => {
  const db = await databaseFor(t);
  await db.run('INSERT INTO users (user_id,is_admin,created_at,updated_at) VALUES (10,1,1,1),(22,0,1,1)');
  const { previous: start } = await (await api('leaderboard', { action: 'prize_settings' })).json();
  await db.run(`INSERT INTO monthly_prizes (month_start, amount, winners, revision, updated_by, updated_at)
    VALUES (:start, 100000, 1, 1, 10, :start)`, { ':start': start });
  await db.run(`INSERT INTO score_ledger (user_id,source,event_type,raw_score,counted_score,period_start,
    period_end,effective_at,created_at) VALUES (22,'invite','joined',10,0,:start,:end,:start,:start)`,
    { ':start': start, ':end': start + 1 });
  await db.run('GRANT SELECT, INSERT, UPDATE ON users, score_ledger, daily_contests, final_submissions, answers, contest_items, contest_item_voids, question_versions, questions TO stadium_app');
  await db.run('GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO stadium_app');
  await db.run('SET ROLE stadium_app');
  const request = async (action, args) => (await api('leaderboard', { action, start, ...args })).json();
  const report = await request('prize_report');
  assert.ok(report.preview, JSON.stringify(report));
  const final = await request('finalize_prize', { preview: report.preview });
  assert.ok(final.finalizedAt, JSON.stringify(final));
  const card = { action: 'save_account', kind: 'card', value: '4111111111111111' };
  assert.equal((await (await api('player', card, initData(22))).json()).code, 'BANK_UNAVAILABLE');
  env.PAYOUT_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  t.after(() => { delete env.PAYOUT_KEY; });
  const accounts = await (await api('player', card, initData(22))).json();
  assert.deepEqual(accounts, [{ kind: 'card', lastFour: '1111' }]);
  const [destination] = await request('winner_accounts', { userId: 22 });
  assert.equal(destination.value, card.value);
  const paid = await request('record_payment', { userId: 22, trackingCode: '007', version: destination.version });
  assert.equal(paid.recipients[0].destinationLastFour, '1111');
  assert.equal(paid.recipients[0].trackingCode, '007');
  const profile = await (await api('player', { action: 'profile' }, initData(22))).json();
  assert.equal(profile.prizes[0].trackingCode, '007');
});

test('evening cron publishes once after eight hours and rechecks status, delivery and the exact match link', async t => {
  const now = Date.parse('2026-12-20T18:00:00+03:30');
  t.mock.timers.enable({ apis: ['Date'], now });
  const db = await databaseFor(t, () => now);
  const day = tehranDayStart(now);
  const add = async (id, at) => {
    const kickoff = at + 7200000;
    await db.run(`INSERT INTO prediction_matches (match_id, home_team, away_team, scheduled_kickoff_at)
      VALUES (:id,'رئال مادرید','بارسلونا',:kickoff)`, { ':id': id, ':kickoff': kickoff });
    await db.run(`INSERT INTO prediction_rounds (round_id,match_id,status,scheduled_kickoff_at,deadline_at,published_at,week_start)
      VALUES (:id,:id,'published',:kickoff,:kickoff,:pub,1)`, { ':id': id, ':kickoff': kickoff, ':pub': at - 60000 });
  };
  await add(1,now);
  const messages = [];
  const bot = {
    getMe: async () => ({ has_main_web_app:true, username:'test_bot' }),
    sendMessage: async input => { messages.push(input); return { message_id: 23 }; },
  };
  const tick = time => {
    t.mock.timers.setTime(time);
    return runScheduled(db, bot, env, { cron:'* * * * *', scheduledTime:time });
  };
  await db.run(`INSERT INTO daily_channel_publications(tehran_day,target_minute,status,created_at,sent_at)
    VALUES (:day,15,'sent',1,:sent)`, { ':day':day, ':sent':now-8*3600000+1 });
  await tick(now-60000);
  await tick(now);
  assert.equal(messages.length,0);
  await tick(now+300000);
  await tick(now+600000);
  assert.equal(messages.length,1);
  assert.match(messages[0].text, /ال‌کلاسیکو/);
  assert.equal(messages[0].reply_markup.inline_keyboard[0][0].url,'https://t.me/test_bot?startapp=match_1');
  assert.equal((await db.get('SELECT telegram_message_id FROM evening_channel_publications')).telegram_message_id,23);

  const next = now + DAY;
  await add(2,next);
  const send = async (time, client) => withLease(db,'evening_match',lease =>
    publishEveningMatch(db,client,-10010,time,lease,{now:()=>time}));
  await send(next,{ ...bot, getMe:async () => {
    await db.run("UPDATE prediction_matches SET scheduled_kickoff_at = scheduled_kickoff_at + 60000 WHERE match_id = 2");
    return bot.getMe();
  }});
  assert.equal(messages.length,1);
  await db.run("UPDATE prediction_matches SET scheduled_kickoff_at = scheduled_kickoff_at - 60000 WHERE match_id = 2");
  const reject = { ...bot, sendMessage: async () => { throw Object.assign(new Error('429'), { retryAfterMs:600000 }); } };
  await send(next,reject);
  await send(next+300000,bot);
  assert.equal(messages.length,1);
  const uncertain = { ...bot, sendMessage: async () => { throw new Error('lost receipt'); } };
  await assert.rejects(send(next+600000,uncertain), /lost receipt/);
  await send(next+900000,bot);
  assert.equal(messages.length,1);
  assert.equal((await db.get('SELECT status FROM evening_channel_publications WHERE round_id = 2')).status,'sending');
  await add(3,next+DAY);
  await db.run(`INSERT INTO channel_digest_settings(channel_id, revision, target_minute, options)
    VALUES (-10010,1,15,'{"evening":false}')`);
  await send(next+DAY,bot);
  assert.equal(messages.length,1);
});
