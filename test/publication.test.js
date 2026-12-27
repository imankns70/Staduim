import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { buildDigest, personalDay } from '../tgcloud/lib/digestData.js';
import { publicName } from '../tgcloud/lib/digestCopy.js';
import { digestPoster } from '../tgcloud/lib/digestPoster.js';
import { digestSettings } from '../tgcloud/lib/digestSettings.js';
import invites from '../tgcloud/lib/application/invites.js';
import { DAY, tehranDayStart, tehranSolarMonthStart } from '../tgcloud/lib/tehranTime.js';
import retired from '../tgcloud/tasks/publishDailyChampionships.js';

const now = Date.parse('2026-12-20T09:15:00+03:30');
const day = tehranDayStart(now), yesterday = day - DAY;
async function setup(t) {
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  sqlite.exec(`INSERT INTO users (user_id,display_name,is_admin,created_at,updated_at) VALUES
    (1,'باران',1,1,1),(2,'شهاب',0,1,1),(3,'رها',0,1,1);
    INSERT INTO daily_contests (contest_id,contest_date,created_by,created_at,updated_at) VALUES (1,1,1,1,1)`);
  const settings = await digestSettings(db, -10);
  const run = (user, score, start = yesterday, key = String(start)) => sqlite.prepare(`
    INSERT INTO quiz_runs (user_id, contest_date, contest_id, request_key, started_at, deadline_at, finished_at, score)
    VALUES (?,?,1,?,?,?,?,?)`).run(user,start,key,start,start+90000,start+20000,score);
  return { db, sqlite, settings, run };
}

test('Telegram Serverless has no enabled cron, publishing task or deploy script', async () => {
  const load = async path => JSON.parse(await readFile(new URL('../' + path, import.meta.url), 'utf8'));
  const config = await load('tgcloud.jsonc');
  assert.ok(Object.values(config.schedules).every(s => s.enabled === false));
  assert.equal(config.static, undefined);
  assert.equal((await load('package.json')).scripts['deploy:tgcloud'], undefined);
  assert.deepEqual(await retired(), { status: 'disabled' });
});

test('quiet days, personal best, ties, name rotation, and no identifying data in the digest', async t => {
  const { db, settings, run, sqlite } = await setup(t);
  assert.equal(await buildDigest(db, now, settings), null);
  run(1,100); run(1,100,yesterday,'repeat'); run(2,100); run(3,100); run(1,80,day);
  const result = await buildDigest(db, now, settings);
  assert.match(result.caption, /۳ نفر/);
  assert.deepEqual(result.featured, ['باران','شهاب']);
  assert.deepEqual(result.positions.map(r => [r.rank,r.score,r.total]), [[1,180,1],[2,100,2]]);
  assert.doesNotMatch(JSON.stringify(result), /user_id|userId|username|request_key/);
  assert.equal((await personalDay(db,1,now)).best, 100);
  sqlite.prepare("INSERT INTO daily_channel_publications(tehran_day,target_minute,status,snapshot,created_at) VALUES (?,15,'sent',?,?)")
    .run(yesterday, JSON.stringify(result), yesterday);
  const next = await buildDigest(db, now, settings);
  assert.equal(next.featured[0], 'رها');
  assert.equal(await buildDigest(db, now, { ...settings, quiz: false }), null);
  assert.equal(publicName('https://bad.example'), '');
  assert.equal(publicName('@test'), '');
  assert.doesNotMatch(digestPoster({ ...result, title: '<script>&' }), /<script>/);
});

test('an exact prediction excludes late entries and uses the latest confirmed revision', async t => {
  const { db, settings, sqlite } = await setup(t);
  const kickoff = yesterday + 3600000;
  sqlite.exec(`INSERT INTO prediction_matches (match_id,home_team,away_team,scheduled_kickoff_at,actual_kickoff_at)
      VALUES (1,'آذر','موج',${kickoff},${kickoff - 10});
    INSERT INTO prediction_rounds (round_id,match_id,status,scheduled_kickoff_at,deadline_at,week_start)
      VALUES (1,1,'closed',${kickoff},${kickoff},1);
    INSERT INTO predictions(user_id,round_id,home_goals,away_goals,submitted_at) VALUES
      (1,1,3,2,${kickoff-100}),(2,1,3,2,${kickoff-10}),(3,1,1,0,${kickoff-20});
    INSERT INTO prediction_results(round_id,revision,outcome,home_goals,away_goals,recorded_at,counts_for_week,source_url)
      VALUES (1,1,'confirmed',3,2,${kickoff+100},1,'test');`);
  const result = await buildDigest(db, now, settings);
  assert.deepEqual(result.featured, ['باران']);
  assert.match(result.caption, /۲ نفر/);
  assert.deepEqual(await personalDay(db,1,now), { games:1, exact:1, points:30, best:null, day:yesterday });
  assert.equal((await personalDay(db,2,now)).games,0);
  assert.equal((await personalDay(db,3,now)).points,10);
  sqlite.exec(`INSERT INTO prediction_results(round_id,revision,outcome,home_goals,away_goals,recorded_at,counts_for_week,source_url)
      VALUES (1,2,'confirmed',1,0,${kickoff+200},1,'test')`);
  assert.deepEqual((await buildDigest(db, now, settings)).featured, ['رها']);
  sqlite.exec(`INSERT INTO prediction_results(round_id,revision,outcome,recorded_at,counts_for_week,reason)
      VALUES (1,3,'voided',${kickoff+300},0,'test')`);
  assert.equal(await buildDigest(db, now, settings), null);
});

test('Saturday recap and confirmed winners replace the normal post and omit amounts', async t => {
  const { db, settings, run, sqlite } = await setup(t);
  for (let i=1; i<=7; i++) run(1,100,yesterday-i*DAY);
  const weekly = await buildDigest(db, now-DAY, settings);
  assert.match(weekly.board, /جدول کل/);
  assert.match(weekly.caption, /هفت روز/);
  const month = tehranSolarMonthStart(tehranSolarMonthStart(now)-1);
  sqlite.exec(`INSERT INTO monthly_prizes VALUES (${month},987654,1,1,1,1);
    INSERT INTO prize_finals VALUES (${month},${yesterday},1,0);
    INSERT INTO prize_awards VALUES ('test',${month},1,'نام قطعی',1,140,987654)`);
  const final = await buildDigest(db, now, settings);
  // Settlement keeps its historical alias, but the channel poster must use the live profile name.
  assert.equal(final.positions[0].alias, 'باران');
  assert.match(digestPoster(final), /باران/);
  assert.doesNotMatch(digestPoster(final), /نام قطعی/);
  assert.doesNotMatch(JSON.stringify(final), /987654|۹۸۷|award_id/);

  // The same finalized poster must fall back to the Telegram username when no nickname exists.
  sqlite.exec("UPDATE users SET display_name = NULL, username = 'baran_player' WHERE user_id = 1");
  const usernameFinal = await buildDigest(db, now, settings);
  assert.equal(usernameFinal.positions[0].alias, '@baran_player');
  assert.match(digestPoster(usernameFinal), /@baran_player/);
  assert.doesNotMatch(digestPoster(usernameFinal), /نام قطعی/);
});

test('admin can preview without sending, change schedule once, and disable publication', async t => {
  t.mock.timers.enable({ apis:['Date'], now });
  const { db, run, settings } = await setup(t);
  run(1,100);
  const call = (action, data, id=1) => invites(db, { ...data, action }, { initData:{user:{id}} }, { channelId:-10 });
  for (const action of ['preview_digest', 'save_digest', 'digest_settings'])
    await assert.rejects(call(action,settings,2), { code:'ADMIN_REQUIRED' });
  assert.match((await call('preview_digest',settings)).poster, /^<svg/);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM daily_channel_publications')).n,0);
  await assert.rejects(call('save_digest',{...settings, minute:60}), { code:'INVALID_INPUT' });
  assert.equal((await call('save_digest',{...settings,minute:19,enabled:false})).enabled,false);
  await assert.rejects(call('save_digest',settings),{code:'CHANNEL_CHANGED'});
  assert.equal((await digestSettings(db,-10)).minute,19);
});

test('10,000 full scores stay on one shared podium row with a bounded caption', async t => {
  const { db, settings, sqlite } = await setup(t);
  sqlite.exec(`WITH RECURSIVE ids(n) AS (SELECT 4 UNION ALL SELECT n + 1 FROM ids WHERE n < 10000)
    INSERT INTO users (user_id,display_name,created_at,updated_at)
      SELECT n,'بازیکن ' || n,1,1 FROM ids;
    INSERT INTO quiz_runs (user_id, contest_date, contest_id, request_key, started_at, deadline_at, finished_at, score)
      SELECT user_id,${yesterday},1,'mass',1,2,2,100 FROM users`);
  const summary = await buildDigest(db, now, settings);
  assert.equal(summary.positions.length, 1);
  assert.equal(summary.positions[0].total, 10000);
  assert.match(summary.positions[0].alias, /۹٬۹۹۸/);
  assert.equal(summary.featured.length, 2);
  assert.ok(summary.caption.length < 1024);
});

test('a comeback and a monthly climb are derived from completed attempts and closed days', async t => {
  const { db, settings, run } = await setup(t);
  run(1,80, yesterday-DAY);
  run(2,20, yesterday-DAY);
  run(2,60); run(2,100,yesterday,'win');
  run(1,100,day);
  const summary = await buildDigest(db, now, settings);
  assert.match(summary.caption,/شهاب دور اول ۳ تا/);
  assert.match(summary.caption,/دور دوم/);
  assert.match(summary.caption,/رتبهٔ ۲.*رتبهٔ ۱/);
  assert.equal(summary.positions[0].alias,'باران');
});
