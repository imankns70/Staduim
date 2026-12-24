import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { eveningMatch } from '../tgcloud/lib/eveningMatch.js';
import invites from '../tgcloud/lib/application/invites.js';
import { DAY, tehranDayStart } from '../tgcloud/lib/tehranTime.js';

const now = Date.parse('2026-12-20T18:00:00+03:30');
const minute = 60000;

async function setup(t) {
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  sqlite.exec(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n < 100)
    INSERT INTO users(user_id,is_admin,created_at,updated_at) SELECT n,n=1,1,1 FROM ids`);
  function add(id, votes, home = 'آذر', away = 'موج', start = now + 120 * minute, deadline = start) {
    sqlite.prepare('INSERT INTO prediction_matches(match_id,home_team,away_team,scheduled_kickoff_at) VALUES (?,?,?,?)')
      .run(id,home,away,start);
    sqlite.prepare(`INSERT INTO prediction_rounds(round_id,match_id,status,scheduled_kickoff_at,deadline_at,published_at,week_start)
      VALUES (?,?,'published',?,?,?,1)`).run(id,id,start,deadline,start-DAY);
    sqlite.prepare(`INSERT INTO predictions(user_id,round_id,home_goals,away_goals,submitted_at)
      SELECT user_id,?,user_id%3,1,? FROM users WHERE user_id<=?`).run(id,start-DAY+10,votes);
    if (start < now) sqlite.prepare(`INSERT INTO prediction_results
      (round_id,revision,outcome,home_goals,away_goals,recorded_at,counts_for_week,source_url)
      VALUES (?,1,'confirmed',1,1,?,1,'test')`).run(id,start+1);
  }
  return { db, sqlite, add };
}

test('evening median excludes voided results and older games, and only the most popular candidate wins', async t => {
  const { db, sqlite, add } = await setup(t);
  add(1,6,'الف','ب',now-DAY);
  add(2,10,'پ','ت',now-2*DAY);
  add(3,90,'ث','ج',now-15*DAY);
  add(4,70,'چ','ح',now-3*DAY);
  sqlite.exec(`INSERT INTO prediction_results(round_id,revision,outcome,recorded_at,counts_for_week,reason)
    VALUES (4,2,'voided',${now-1},0,'test')`);
  add(5,15);
  assert.equal(await eveningMatch(db,now),null);
  add(6,16);
  assert.equal((await eveningMatch(db,now)).roundId,6);
  add(7,33,'لاله','گل');
  const winner = await eveningMatch(db,now);
  assert.equal(winner.roundId,7);
  assert.match(winner.reason,/حد نصاب ۱۶/);
  assert.match(winner.text,/۳۴٪/);
  assert.equal(winner.text.match(/۳۳٪/g).length,2);
  assert.doesNotMatch(JSON.stringify(winner),/user_id|username|display_name/);
});

test('both teams followed by one user count once for matches without a featured team', async t => {
  const { db, sqlite, add } = await setup(t);
  add(1,5,'استقلال خوزستان','ملوان');
  sqlite.exec(`INSERT INTO worker_fixture_observations(match_id,home_id,away_id,competition_id) VALUES(1,20,30,1);
    INSERT INTO prediction_favorites SELECT user_id,'team:20' FROM users WHERE user_id<10;
    INSERT INTO prediction_favorites SELECT user_id,'team:30' FROM users WHERE user_id<10`);
  assert.equal(await eveningMatch(db,now),null);
  sqlite.exec("INSERT INTO prediction_favorites VALUES(10,'name:ملوان')");
  const selected = await eveningMatch(db,now);
  assert.match(selected.reason,/۱۰ دنبال‌کننده/);
  assert.doesNotMatch(selected.text,/٪/);
});

test('evening eligibility respects freshness, open status, date, minimum lead and admin-only preview', async t => {
  t.mock.timers.enable({ apis:['Date'],now });
  const { db, sqlite, add } = await setup(t);
  add(1,0,'پرسپولیس','استقلال تهران',now+120*minute,now+45*minute);
  add(2,35,'بعد','فردا',tehranDayStart(now)+DAY);
  const call = id => invites(db,{action:'preview_evening',channelId:-10,revision:0},
    {initData:{user:{id}}},{channelId:-10});
  await assert.rejects(call(2),{code:'ADMIN_REQUIRED'});
  assert.equal((await call(1)).reason,'دربی تهران');
  assert.match((await call(1)).text,/۱۸:۴۵/);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM evening_channel_publications')).n,0);
  assert.equal(await eveningMatch(db,now+1),null);
  for (const state of ['unconfirmed','canceled','held','postponed','in_play','finished']) {
    sqlite.prepare('UPDATE prediction_matches SET fixture_state=? WHERE match_id=1').run(state);
    assert.equal(await eveningMatch(db,now),null);
  }
  sqlite.exec(`UPDATE prediction_matches SET fixture_state='scheduled',provider='varzesh3',provider_fixture_id=7,
      provider_observed_at=${now-16*minute} WHERE match_id=1;
    INSERT INTO worker_fixture_observations(match_id,home_id,away_id,competition_id) VALUES(1,20,30,1)`);
  assert.equal(await eveningMatch(db,now),null);
  sqlite.exec(`UPDATE prediction_matches SET provider_observed_at=${now} WHERE match_id=1`);
  assert.equal((await eveningMatch(db,now)).roundId,1);
  sqlite.exec('UPDATE worker_fixture_observations SET missing_since=1');
  assert.equal(await eveningMatch(db,now),null);
  assert.equal(await eveningMatch(db,now+60*minute),null);
});

test('all featured clubs and national sides qualify on either side without votes', async t => {
  const { db, sqlite, add } = await setup(t);
  add(1,0);
  const rename = sqlite.prepare('UPDATE prediction_matches SET home_team=?, away_team=? WHERE match_id=1');
  const teams = [
    ['استقلال تهران','Esteghlal'], ['پرسپولیس','Persepolis'], ['تراکتور تبریز','Tractor'], ['سپاهان','Sepahan'],
    ['رئال مادرید','Real Madrid'], ['بارسلونا','FC Barcelona'], ['منچستریونایتد','Man Utd'],
    ['آرسنال','Arsenal'], ['لیورپول','Liverpool'], ['چلسی','Chelsea'], ['تاتنهام','Tottenham Hotspur'],
    ['بایرن مونیخ','Bayern München'], ['دورتموند','Borussia Dortmund'], ['اتلتیکو','Atlético Madrid'],
    ['پی اس جی پاریس','Paris Saint-Germain'], ['الهلال','Al Hilal'], ['النصر','Al Nassr'],
    ['ال اتحاد','Al-Ittihad'], ['ال اهلی','Al-Ahli'],
    ['تیم ملی ایران','IR Iran'], ['انگلستان','England'], ['فرانسه','France'], ['آلمان','Germany'],
    ['اسپانیا','Spain'], ['ایتالیا','Italy'], ['پرتغال','Portugal'], ['هلند','Netherlands'], ['بلژیک','Belgium'],
    ['کرواسی','Croatia'], ['دانمارک','Denmark'], ['سوئیس','Switzerland'], ['ترکیه','Türkiye'],
  ];
  for (const [home, away] of teams) {
    rename.run(home,'مهمان');
    const first = await eveningMatch(db,now);
    assert.ok(first,home);
    assert.doesNotMatch(first.text,/٪/);
    rename.run('میزبان',away);
    assert.equal((await eveningMatch(db,now))?.reason, first.reason, away);
  }
  rename.run('تراکتور','پاری‌سن‌ژرمن');
  assert.match((await eveningMatch(db,now)).reason,/تراکتور و پاری سن ژرمن/);
  rename.run('ايران','تیم ملی فوتبال اسپانیا');
  assert.equal((await eveningMatch(db,now)).reason,'تیم ملی ایران و تیم ملی اسپانیا');
  rename.run('بارسلونا','رئال مادرید');
  assert.equal((await eveningMatch(db,now)).reason,'ال‌کلاسیکو');
  rename.run('استقلال خوزستان','پرسپولیس');
  assert.doesNotMatch((await eveningMatch(db,now)).text,/دربی تهران/);
});

test('near names, age groups and foreign clubs with the same name do not qualify automatically', async t => {
  const { db, sqlite, add } = await setup(t);
  add(1,0,'استقلال خوزستان','نیوکاسل یونایتد');
  add(2,0,'ایران زیر ۲۳ سال','آلمان U21');
  add(3,0,'پاریس اف‌سی','بارسلونا ب');
  add(4,0,'الأهلي','الزمالک');
  add(5,0,'ایران','فرانسه');
  sqlite.exec(`INSERT INTO prediction_leagues(league_id,name,category,country,refreshed_at)
      VALUES (1,'لیگ برتر مصر','فوتبال باشگاهی','مصر',1);
    INSERT INTO worker_fixture_observations(match_id,home_id,away_id,competition_id) VALUES(4,10,20,1);
    UPDATE prediction_matches SET competition='جام ملت‌های زیر ۲۳ سال' WHERE match_id=5`);
  assert.equal(await eveningMatch(db,now),null);
  sqlite.exec("UPDATE prediction_leagues SET country='عربستان سعودی', name='لیگ عربستان'");
  assert.equal((await eveningMatch(db,now)).roundId,4);
});

test('the most predicted eligible fixture still wins when several featured teams play', async t => {
  const { db, add } = await setup(t);
  add(1,0,'الاتحاد','تیم محلی');
  add(2,2,'سپاهان','پرسپولیس');
  add(3,8,'مهمان','تیم ملی ایران');
  const selected = await eveningMatch(db,now);
  assert.equal(selected.roundId,3);
  assert.equal(selected.reason,'تیم ملی ایران');
});
