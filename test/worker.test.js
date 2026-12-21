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
import { withLease } from '../worker/lease.js';
import { publishChampionships } from '../worker/publication.js';
import { evaluateShadow } from '../worker/shadow.js';
import { telegramBot } from '../worker/telegram.js';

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

async function databaseFor(t) {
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

test('Worker preserves auth, deduplicates membership, stages fixtures and writes only shadow scores', async t => {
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

  const kickoff = now + 600000;
  const normalized = (status, goals, id = 100) => normalizeFixtures([
    { sport: 1, id: 6, dates: [{ matches: [fixture(id, kickoff, status, goals)] }] },
  ], policy);
  const store = (rows, time) => withLease(db, 'fixture-test', lease => persistFixtures(db, rows, time, lease));
  await store(normalized(1), now);
  await store(normalized(1), now);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_matches')).n, 1);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_rounds')).n, 0);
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

  const time = Date.parse('2026-12-19T05:30:00Z');
  const messages = [];
  const bot = telegramBot('test-token', async (_url, request) => {
    messages.push(request.body);
    return Response.json({ ok: true, result: { message_id: 187 } });
  });
  const publish = () => withLease(db, 'publication-test', lease =>
    publishChampionships(db, bot, -10010, time, lease, { now: () => time, random: () => 0 }));
  await publish();
  await publish();
  assert.equal(messages.length, 1);
  assert.equal((await db.get('SELECT status, telegram_message_id FROM daily_channel_publications')).telegram_message_id, 187);
  await runScheduled(db, bot, env, { cron: '* * * * *', scheduledTime: time - 60000 });
  assert.equal(messages.length, 1);

  const tomorrow = time + 86400000;
  await withLease(db, 'publication-test', lease => publishChampionships(db, bot, -10010, tomorrow, lease, {
    now: () => tomorrow, random: () => 0,
    image: async html => {
      assert.match(html, /dir="rtl"/);
      return new Blob([Uint8Array.of(137, 80, 78, 71)], { type: 'image/png' });
    },
  }));
  assert.equal(messages.length, 3);
  assert.match(JSON.parse(messages[1]).text, /جدول کل استادیوم/);
  assert.match(JSON.parse(messages[1]).text, /امتیاز این هفته/);
  assert.ok(messages[2] instanceof FormData);
  assert.equal(messages[2].get('photo').type, 'image/png');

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
