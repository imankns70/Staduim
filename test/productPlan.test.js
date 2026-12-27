import assert from 'node:assert/strict';
import { opportunities } from '../src/pages/opportunities.ts';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setDatabase } from '../scripts/localEndpointSdk.js';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { DAY, WEEK, tehranWeekStart, tehranSolarMonthEnd } from '../tgcloud/lib/tehranTime.js';
import { getOrCreateUser } from '../tgcloud/lib/db.js';
import { importApiFootballFixture } from '../tgcloud/lib/fixtureSync.js';
import { normalizeApiFootballFixture } from '../tgcloud/lib/apiFootball.js';

const adapter = new URL('../scripts/localEndpointSdk.js', import.meta.url).href;
const mockSdk = 'data:text/javascript,' + encodeURIComponent(`
  export { EndpointError } from ${JSON.stringify(adapter)};
  const key = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  export const kv = { get: async name => name === 'stadium:payout-key' ? key : -10012345 };
  export const queued = [];
  export const tasks = { enqueue: async (...args) => { queued.push(args); } };
  export const api = { createChatInviteLink: async ({ name }) => ({ invite_link: 'https://t.me/+' + name.split(' ')[1] }),
    revokeChatInviteLink: async () => {} };
`);
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'sdk') return { url: mockSdk, shortCircuit: true };
    if (specifier === '../lib/storage.js') return { url: adapter, shortCircuit: true };
    return next(specifier, context);
  },
});
const [{ default: player }, { default: standings }, { default: predictions }, { default: invites },
  { default: chatMember }, { default: manageMatch }, { default: settle }, { default: expireQuiz }] = await Promise.all([
  import('../tgcloud/endpoints/player.js'), import('../tgcloud/endpoints/leaderboard.js'),
  import('../tgcloud/endpoints/predictions.js'), import('../tgcloud/endpoints/invites.js'),
  import('../tgcloud/handlers/chat_member.js'), import('../tgcloud/tasks/managePredictionMatch.js'),
  import('../tgcloud/tasks/settlePrediction.js'),
  import('../tgcloud/tasks/finalizeDailyQuiz.js'),
]);
hook.deregister();
const { queued } = await import(mockSdk);

const start = Date.parse('2026-12-05T00:00:00+03:30');
const ctx = id => ({ initData: { user: { id } } });
const user = ctx(21);
const referee = ctx(22);
const channelId = -10012345;
const errorCode = code => error => error.parameters?.code === code;
const daily = actor => player({ action: 'daily_quiz' }, actor);
const board = (actor, period = 'weekly', periodStart) =>
  standings({ action: 'championship', period, start: periodStart }, actor);
const vote = (roundId, homeGoals, awayGoals, actor = user) =>
  predictions({ action: 'submit', roundId, homeGoals, awayGoals }, actor);

async function open(t) {
  queued.length = 0;
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  t.mock.timers.enable({ apis: ['Date'], now: start + 60_000 });
  sqlite.function('clock_ms', () => Date.now());
  const sqlLocal = sql => sql
    .replace(/CAST\(FLOOR\(EXTRACT\(EPOCH FROM clock_timestamp\(\)\) \* 1000\) AS BIGINT\)/g, 'clock_ms()')
    .replace(/ FOR (?:UPDATE|SHARE(?: OF m)?)$/, '')
    .replace('CAST(a.answers_json AS JSONB) || jsonb_build_object(CAST(CAST(:item AS BIGINT) AS TEXT), CAST(:option AS TEXT))',
      'json_patch(a.answers_json, json_object(CAST(CAST(:item AS INTEGER) AS TEXT), CAST(:option AS TEXT)))');
  const statement = sql => {
    const prepared = sqlite.prepare(sqlLocal(sql));
    prepared.setAllowUnknownNamedParameters(true);
    return prepared;
  };
  const adapted = {
    ...db,
    async get(sql, bindings = {}) { return statement(sql).get(bindings); },
    async all(sql, bindings = {}) { return statement(sql).all(bindings); },
    async transaction([isolation, ...queries]) {
      assert.equal(isolation.sql, 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = queries.map(({ sql, bindings = {} }) => {
          const query = statement(sql);
          const values = Object.fromEntries(Object.entries(bindings).map(([key, value]) =>
            [key, typeof value === 'boolean' ? Number(value) : value]));
          if (!query.columns().length) return { rows: [], rowsAffected: query.run(values).changes };
          const rows = query.all(values);
          return { rows, rowsAffected: rows.length };
        });
        sqlite.exec('COMMIT');
        return [null, ...results];
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  setDatabase(adapted);
  return adapted;
}

async function seedQuestion(db, category, difficulty) {
  const { question_id: id } = await db.get(
    `INSERT INTO questions (category, difficulty, status, created_by, created_at, updated_at)
     VALUES (:category, :difficulty, 'approved', 1, :now, :now) RETURNING question_id`,
    { ':category': category, ':difficulty': difficulty, ':now': start },
  );
  const { version_id: version } = await db.get(
    `INSERT INTO question_versions (question_id, question_text, option_a, option_b, option_c, option_d,
      correct_option, explanation, source, version_number, created_at)
      VALUES (:id, 'Football question', 'One', 'Two', 'Three', 'Four', 'A', 'Reason', 'https://example.test', 1, :now)
      RETURNING version_id`,
    { ':id': id, ':now': start },
  );
  await db.run('UPDATE questions SET approved_version_id = :version WHERE question_id = :id', { ':id': id, ':version': version });
}

const startQuiz = (round, actor = user, requestKey = crypto.randomUUID()) =>
  player({ action: 'quiz_start', contestId: round.contest.contestId, requestKey }, actor);
const finish = (runId, actor = user) => player({ action: 'quiz_finish', runId }, actor);
const save = (runId, itemId, option, actor = user) => player({ action: 'quiz_save', runId, itemId, option }, actor);
const correct = item => ['A', 'B', 'C', 'D'].find(k => item['option' + k] === 'One');
async function answer(round, actor, target = 100) {
  const state = await startQuiz(round, actor);
  const { runId, contestId } = state.attempt;
  const items = state.categories.find(item => item.contest?.contestId === contestId).items;
  for (const item of items.slice(0, target / 20)) {
    const feedback = await save(runId, item.itemId, correct(item), actor);
    assert.equal(feedback.scoreAwarded, 20);
  }
  return finish(runId, actor);
}

test('private draws, locked answers, stable reloads, replay and one daily best across categories', async t => {
  const db = await open(t);
  for (const category of ['iran_football','europe_football']) {
    for (const level of ['easy','easy','medium','medium','hard']) await seedQuestion(db, category, level);
  }
  const [iran, europe] = (await daily(user)).categories;
  const [left, right] = await Promise.all([startQuiz(iran), startQuiz(europe)]);
  assert.deepEqual(left.attempt, right.attempt);
  const { runId, startedAt, deadlineAt } = left.attempt;
  assert.equal(deadlineAt - startedAt, 90_000);
  assert.deepEqual(queued, [], 'quiz expiry belongs to the Worker sweep');
  const [item] = left.categories[0].items;
  assert.equal(item.correctOption, undefined);
  assert.deepEqual(left.categories[0].items.map(q => q.difficulty).sort(), ['easy','easy','hard','medium','medium']);
  assert.ok(left.categories[0].items.every(q => q.scoreValue === 20));
  const other = await startQuiz(iran, referee);
  assert.notEqual(other.categories[0].items[0].itemId, item.itemId);
  await assert.rejects(save(runId, item.itemId, 'A', referee));
  const wrong = correct(item) === 'A' ? 'B' : 'A';
  const feedback = await save(runId, item.itemId, wrong);
  assert.equal(feedback.isCorrect, false);
  assert.equal(feedback.correctOption, correct(item));
  assert.deepEqual(await save(runId, item.itemId, wrong), feedback);
  await assert.rejects(save(runId, item.itemId, correct(item)), errorCode('CONTEST_CLOSED'));
  const reload = await daily(user);
  assert.deepEqual(reload.categories[0].items[0], feedback);
  const result = await finish(runId);
  assert.equal(result.totalScore, 0);
  assert.deepEqual(await finish(runId), result);
  const scores = [40, 60, 20, 60, 80, 100, 40, 100, 100];
  for (const [i, target] of scores.entries()) {
    const next = await answer(i % 2 ? europe : iran, user, target);
    assert.equal(next.totalScore, target);
    assert.equal(next.maxScore, 100);
    assert.equal(next.dailyScore, [40,60,60,60,80,100,100,100,100][i]);
    assert.equal(next.added, [40,20,0,0,20,20,0,0,0][i]);
    assert.equal((await daily(user)).dailyScore, next.dailyScore);
    assert.equal((await board(user,'lifetime')).myTotal, next.dailyScore);
  }
  assert.deepEqual(await finish(runId), result);
  t.mock.timers.setTime(start + DAY + 120_000);
  const tomorrow = await daily(user);
  assert.equal(tomorrow.dailyScore, 0);
  const replay = await answer(tomorrow.categories[0], user, 40);
  assert.equal(replay.added, 40);
  assert.equal((await board(user, 'lifetime')).myTotal, 140);
});

test('unseen questions precede repeats and delayed requests cannot close a new round', async t => {
  const db = await open(t);
  for (let i = 0; i < 10; i++) await seedQuestion(db, 'iran_football', 'medium');
  const [round] = (await daily(user)).categories;
  const first = await startQuiz(round, user, 'attempt-1');
  const { runId } = first.attempt;
  for (const item of first.categories[0].items) await save(runId, item.itemId, correct(item));
  assert.equal((await finish(runId)).totalScore, 100);
  assert.equal((await startQuiz(round, user, 'attempt-1')).attempt, null);
  const second = await startQuiz(round, user, 'attempt-2');
  await finish(runId);
  assert.equal((await daily(user)).attempt.runId, second.attempt.runId);
  assert.equal((await db.get('SELECT COUNT(DISTINCT question_id) AS n FROM quiz_cards')).n, 10);
  await assert.rejects(player({ action: 'quiz_result', runId }, referee), errorCode('NO_SUBMISSION'));
  t.mock.timers.setTime(second.attempt.deadlineAt);
  await assert.rejects(save(second.attempt.runId, second.categories[0].items[0].itemId, 'A'), errorCode('CONTEST_CLOSED'));
});

test('the quiz sweep finalizes answered and empty rounds once at Tehran midnight', async t => {
  const db = await open(t);
  await seedQuestion(db, 'iran_football', 'medium');
  t.mock.timers.setTime(start + DAY - 5000);
  const [round] = (await daily(user)).categories;
  const { attempt, categories } = await startQuiz(round);
  const peer = await startQuiz(round, referee);
  const item = categories[0].items[0];
  assert.equal(attempt.deadlineAt, start + DAY);
  t.mock.timers.setTime(attempt.deadlineAt - 1);
  await save(attempt.runId, item.itemId, correct(item));
  t.mock.timers.setTime(attempt.deadlineAt);
  await Promise.all([expireQuiz(), finish(attempt.runId)]);
  await expireQuiz();
  assert.equal((await finish(attempt.runId)).totalScore, 20);
  assert.equal((await finish(peer.attempt.runId, referee)).totalScore, 0);
  assert.equal((await daily(user)).dailyScore, 0);
  assert.equal((await board(user,'lifetime')).myTotal, 20);
});

test('today counts the two quiz categories once and only offers open, unplayed predictions', async t => {
  const db = await open(t);
  const today = async actor => {
    const quiz = await daily(actor);
    const { matches } = await predictions({ action: 'schedule', day: quiz.day, region: 'all' }, actor);
    return opportunities(quiz, matches);
  };
  assert.equal((await today(user)).total, 0);
  await seedQuestion(db, 'iran_football', 'easy');
  await seedQuestion(db, 'europe_football', 'medium');
  for (const [index, delay] of [120_000, 180_000, 240_000, DAY + 120_000].entries()) {
    await manageMatch({ action: 'publish', fixtureKey: 'today-' + index, homeTeam: 'Team ' + index, awayTeam: 'Away',
      region: index ? 'europe_football' : 'iran_football', scheduledKickoffAt: start + delay, source: 'https://example.test/game' });
  }
  const initial = await today(user);
  assert.equal(initial.total, 4);
  assert.equal(initial.done, 0);
  assert.equal(initial.playable, true);
  const [first, , last] = initial.open;
  await answer((await daily(user)).categories[0], user);
  await vote(first.roundId, 1, 0);
  assert.equal((await today(user)).done, 2);
  assert.equal((await today(referee)).done, 0);
  t.mock.timers.setTime(start + 190_000);
  const later = await today(user);
  assert.equal(later.total, 3);
  assert.equal(later.done, 2);
  assert.equal(later.playable, false);
  assert.equal(later.open[0].roundId, last.roundId);
  await vote(last.roundId, 0, 0);
  assert.equal((await today(user)).done, 3);
  t.mock.timers.setTime(start + DAY);
  const tomorrow = await today(user);
  assert.equal(tomorrow.done, 0);
  assert.equal(tomorrow.total, 2);
});

test('prediction schedule filters Tehran day and region and a late kickoff report corrects the review and ranking', async t => {
  const db = await open(t);
  const fixtures = [];
  for (const [index, region] of ['iran_football', 'europe_football', 'europe_football', 'iran_football'].entries()) {
    const kickoff = start + 120_000 + 1000 * index;
    const input = { action: 'publish', fixtureKey: 'fixture-' + index, homeTeam: 'Home ' + index, awayTeam: 'Away',
      region, scheduledKickoffAt: kickoff, source: 'https://example.test/schedule' };
    const match = await manageMatch(input);
    assert.deepEqual(await manageMatch(input), match);
    fixtures.push({ ...match, kickoff });
  }
  const scheduled = (region, day = start, actor = user) => predictions({ action: 'schedule', day, region }, actor);
  assert.deepEqual((await scheduled('iran_football')).matches.map(row => row.roundId), [fixtures[0].roundId, fixtures[3].roundId]);
  assert.deepEqual((await scheduled('all', start + DAY)).matches, []);
  for (const fixture of fixtures) await vote(fixture.roundId, 2, 1);
  assert.ok((await scheduled('all')).matches.every(row => row.status === 'submitted' && row.prediction));
  assert.ok((await scheduled('all', start, referee)).matches.every(row => row.prediction === null));
  t.mock.timers.setTime(start + WEEK + 2 * DAY);
  for (const fixture of fixtures) await settle({ action: 'confirm_result', roundId: fixture.roundId, revision: 1,
    homeGoals: 2, awayGoals: 1, source: 'https://example.test/result' });
  assert.equal((await board(user, 'weekly', start)).myScores.prediction, 120);
  await manageMatch({ action: 'record_kickoff', matchId: fixtures[0].matchId, actualKickoffAt: start + 60_000 });
  const review = await predictions({ action: 'review', roundId: fixtures[0].roundId }, user);
  assert.equal(review.points, 0);
  assert.equal(review.pointsReason, 'late');
  assert.equal((await board(user, 'weekly', start)).myScores.prediction, 90);
  assert.ok((await scheduled('all')).matches.every(row => row.status === 'closed'));
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM predictions')).count, 4);
});

test('fixture imports preserve receipts through postponement, close on live status, and settle regulation scores once', async t => {
  const db = await open(t);
  const target = { key: 'hazfi_cup', id: 999, region: 'iran_football' };
  const kickoff = start + 180_000;
  const rescheduled = kickoff + 120_000;
  const ingest = async (short, at = kickoff, home = null, away = null) => {
    const raw = {
      fixture: { id: 807, date: at === null ? null : new Date(at).toISOString(),
        timestamp: at === null ? null : at / 1000, status: { short },
        periods: { first: at === null ? null : at / 1000 } },
      teams: { home: { name: 'Home' }, away: { name: 'Away' } }, league: { id: target.id },
      goals: { home: 3, away: 2 },
      score: { fulltime: { home, away }, extratime: { home: 3, away: 2 }, penalty: { home: 5, away: 4 } },
    };
    const fixture = normalizeApiFootballFixture(raw, target);
    return importApiFootballFixture(db, fixture, Date.now(), true);
  };
  const schedule = async (actor = user) =>
    (await predictions({ action: 'schedule', day: start, region: 'iran_football' }, actor)).matches[0];
  const openCount = async () => (await predictions({ action: 'list' }, user)).matches.length;
  const ranking = async (actor = user) => (await board(actor, 'weekly', start)).myScores.prediction;
  await ingest('NS');
  const { roundId } = await schedule();
  const receipt = (await vote(roundId, 1, 1)).receipt;
  await ingest('NS');
  assert.equal((await schedule()).prediction.receipt, receipt);
  await ingest('PST', rescheduled);
  assert.equal((await schedule()).status, 'postponed');
  assert.equal((await schedule()).prediction.receipt, receipt);
  await ingest('NS');
  assert.equal((await schedule()).status, 'postponed');
  assert.equal(await openCount(), 0);
  await ingest('NS', rescheduled);
  assert.equal((await schedule()).status, 'submitted');
  assert.equal((await schedule()).roundId, roundId);
  const actual = rescheduled - 20_000;
  t.mock.timers.setTime(actual);
  await vote(roundId, 1, 1, referee);
  t.mock.timers.setTime(actual + 1_000);
  await ingest('1H', rescheduled);
  assert.equal((await schedule()).status, 'in_play');
  assert.equal(await openCount(), 0);
  assert.equal((await db.get('SELECT actual_kickoff_at FROM prediction_matches')).actual_kickoff_at, null);
  await assert.rejects(vote(roundId, 3, 2, ctx(23)), errorCode('CONTEST_CLOSED'));
  t.mock.timers.setTime(rescheduled + 120 * 60_000);
  await ingest('PEN', rescheduled, 1, 1);
  assert.equal(await ranking(), 30);
  assert.equal(await ranking(referee), 30);
  const { match_id } = await db.get('SELECT match_id FROM prediction_matches');
  await manageMatch({ action: 'record_kickoff', matchId: match_id, actualKickoffAt: actual });
  assert.equal(await ranking(referee), 0);
  await ingest('PEN', rescheduled, 1, 1);
  await ingest('PEN', rescheduled, 1, 1);
  assert.equal(await ranking(), 30);
  assert.equal(await ranking(referee), 0);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM prediction_results')).count, 2);
  assert.equal((await db.get("SELECT COUNT(*) AS count FROM score_ledger WHERE voided = 0 AND source = 'prediction'")).count, 1);
  await ingest('PEN', rescheduled, 2, 2);
  await ingest('PEN', rescheduled, 2, 2);
  assert.equal(await ranking(), 10);
  await ingest('CANC', null);
  await ingest('CANC', null);
  assert.equal((await schedule()).status, 'canceled');
  assert.equal((await schedule()).prediction.receipt, receipt);
  assert.equal(await ranking(), 0);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM prediction_results')).count, 4);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM prediction_matches')).count, 1);
});

test('staged fixtures remain private and an imported prediction is rejected exactly at kickoff', async t => {
  const db = await open(t);
  const kickoff = start + 180_000;
  const fixture = { id: 123, competition: 'premier_league', home: 'Home', away: 'Away', kickoff,
    region: 'europe_football', state: 'scheduled', status: 'NS', started: false, homeGoals: null, awayGoals: null };
  await importApiFootballFixture(db, fixture, Date.now());
  assert.deepEqual((await predictions({ action: 'list' }, user)).matches, []);
  await importApiFootballFixture(db, fixture, Date.now(), true);
  const [{ roundId }] = (await predictions({ action: 'list' }, user)).matches;
  t.mock.timers.setTime(kickoff);
  await assert.rejects(vote(roundId, 0, 0), errorCode('CONTEST_CLOSED'));
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM prediction_matches')).count, 1);
});

test('Telegram channel joins award each referral milestone once and sponsor totals exclude unrelated members', async t => {
  const db = await open(t);
  await seedQuestion(db, 'iran_football', 'medium');
  const admin = ctx(11);
  await getOrCreateUser(db, 11);
  await db.run('UPDATE users SET is_admin = 1 WHERE user_id = 11');
  await assert.rejects(invites({ action: 'report' }, user), errorCode('ADMIN_REQUIRED'));
  const { url } = await invites({ action: 'get_link' }, user);
  assert.equal((await invites({ action: 'get_link' }, user)).url, url);
  const event = (id, link, from = 'left', to = 'member') => ({
    chat: { id: channelId, type: 'channel' }, date: Date.now() / 1000,
    old_chat_member: { status: from }, new_chat_member: { status: to, user: { id } },
    ...(link ? { invite_link: { invite_link: link } } : {}),
  });
  assert.equal(await chatMember(event(22, url)), true);
  assert.equal(await chatMember(event(22, url)), false);
  assert.equal(await chatMember(event(23)), true);
  assert.equal(await chatMember(event(23, url)), false);
  await chatMember(event(21, url));
  for (let day = 0; day < 3; day++) {
    t.mock.timers.setTime(start + day * DAY + 120_000);
    await answer((await daily(referee)).categories[0], referee);
    if (day < 2) assert.equal((await board(user)).myScores.invite, 10);
  }
  const counts = { verifiedMembers: 1, membersWhoPlayed: 1, membersWhoPlayedThreeDays: 1 };
  assert.deepEqual({ ...await invites({ action: 'report' }, admin) }, counts);
  const progress = await invites({ action: 'get_progress' }, user);
  for (const [name, count] of Object.entries(counts)) assert.equal(progress[name], count);
  assert.equal((await board(user)).myScores.invite, 35);
  assert.equal((await board(user, 'lifetime')).myTotal, 35);
  assert.equal((await db.get("SELECT COUNT(*) AS count FROM score_ledger WHERE source = 'invite'")).count, 2);

  // A third valid milestone proves there is no weekly invite-score ceiling.
  await db.run(`INSERT INTO score_ledger
    (user_id, source, event_type, event_key, raw_score, counted_score, period_start, period_end,
     effective_at, law_version, created_at)
    VALUES (21, 'invite', 'joined', 'invite:joined:999', 35, 0, :start, :end, :time, 1, :time)`,
    { ':start': start, ':end': start + WEEK, ':time': start + 5 * 60_000 });
  const uncapped = await board(user);
  assert.equal(uncapped.myScores.invite, 70);
  assert.equal(uncapped.myTotal, 70);
  assert.equal((await board(user, 'lifetime')).myTotal, 70);
});

test('monthly invite slots protect both milestones and renew without erasing lifetime scores', async t => {
  const db = await open(t);
  await seedQuestion(db, 'iran_football', 'medium');
  const { url } = await invites({ action: 'get_link' }, user);
  const join = (id, time = Date.now()) => chatMember({
    chat: { id: channelId, type: 'channel' }, date: time / 1000, invite_link: { invite_link: url },
    old_chat_member: { status: 'left' }, new_chat_member: { status: 'member', user: { id } },
  });
  for (let id = 30; id < 40; id++) await join(id);
  assert.equal((await board(user, 'monthly')).myTotal, 100);
  await join(22, start); // Delayed update must not displace an already rewarded member.
  const progress = () => invites({ action: 'get_progress' }, user);
  assert.deepEqual((await progress()).quota, { used: 10, limit: 10 });
  assert.equal((await progress()).verifiedMembers, 11);
  const next = tehranSolarMonthEnd(start);
  t.mock.timers.setTime(next);
  assert.equal((await board(user, 'monthly')).myTotal, 0);
  assert.equal((await board(user, 'lifetime')).myTotal, 100);
  assert.equal((await progress()).quota.used, 0);
  await join(40);
  for (let day = 0; day < 3; day++) {
    t.mock.timers.setTime(next + day * DAY + 120_000);
    for (const actor of [referee, ctx(30)]) await answer((await daily(actor)).categories[0], actor);
  }
  assert.equal((await board(user, 'monthly')).myTotal, 37);
  assert.equal((await board(user, 'lifetime')).myTotal, 137);
  assert.equal((await progress()).quota.used, 1);
});


test('monthly invite participation rewards count distinct Tehran days for each of the three eligible months only', async t => {
  const db = await open(t);
  for (const category of ['iran_football', 'europe_football']) {
    await seedQuestion(db, category, 'medium');
  }
  const member = ctx(22);
  const { url } = await invites({ action: 'get_link' }, user);
  await chatMember({
    chat: { id: channelId, type: 'channel' }, date: Date.now() / 1000,
    old_chat_member: { status: 'left' }, new_chat_member: { status: 'member', user: { id: 22 } },
    invite_link: { invite_link: url },
  });

  const firstEligibleMonth = tehranSolarMonthEnd(start);
  const play = async (at, bothCategories = false) => {
    t.mock.timers.setTime(at + 120_000);
    const categories = (await daily(member)).categories;
    await answer(categories[0], member);
    if (bothCategories) await answer(categories[1], member);
    await invites({ action: 'get_progress' }, user);
  };
  const inviteAwards = async () => {
    const result = await db.get(
      "SELECT COUNT(*) AS count, COALESCE(SUM(raw_score), 0) AS points FROM score_ledger WHERE user_id = 21 AND source = 'invite' AND event_type = 'active_month'"
    );
    return { count: result.count, points: result.points };
  };

  // Two category plays on one Tehran day are still only one active day.
  await play(firstEligibleMonth, true);
  assert.equal((await inviteAwards()).count, 0);
  await play(firstEligibleMonth + DAY);
  assert.deepEqual(await inviteAwards(), { count: 1, points: 2 });
  assert.equal((await board(user, 'monthly')).myScores.invite, 2);
  await invites({ action: 'get_progress' }, user);
  await invites({ action: 'get_progress' }, user);
  assert.deepEqual(await inviteAwards(), { count: 1, points: 2 });

  // The second and third Solar months after joining each earn one separate award.
  const secondEligibleMonth = tehranSolarMonthEnd(firstEligibleMonth);
  await play(secondEligibleMonth);
  assert.equal((await inviteAwards()).count, 1);
  await play(secondEligibleMonth + DAY);
  assert.deepEqual(await inviteAwards(), { count: 2, points: 4 });

  const thirdEligibleMonth = tehranSolarMonthEnd(secondEligibleMonth);
  await play(thirdEligibleMonth);
  await play(thirdEligibleMonth + DAY);
  assert.deepEqual(await inviteAwards(), { count: 3, points: 6 });
  assert.equal((await board(user, 'lifetime')).myTotal, 41);

  // Activity in the fourth month is not eligible for this invitation.
  const fourthMonth = tehranSolarMonthEnd(thirdEligibleMonth);
  await play(fourthMonth);
  await play(fourthMonth + DAY);
  assert.deepEqual(await inviteAwards(), { count: 3, points: 6 });
  assert.equal((await board(user, 'lifetime')).myTotal, 16);
});

test('prizes are admin-only, revision checked and independent across Tehran months', async t => {
  const db = await open(t);
  await getOrCreateUser(db, 11);
  await db.run('UPDATE users SET is_admin = 1 WHERE user_id = 11');
  const admin = ctx(11);
  const settings = month => standings({ action: 'prize_settings', start: month }, admin);
  const save = (month, amount, winners) => standings({ action: 'save_prize', start: month.start,
    revision: month.revision, amount, winners }, admin);
  for (const action of ['prize_settings', 'save_prize', 'prize_report']) {
    await assert.rejects(standings({ action }, user), errorCode('ADMIN_REQUIRED'));
  }
  const current = await settings();
  assert.equal(current.amount, 0);
  assert.equal(current.winners, 0);
  assert.equal((await board(user, 'monthly')).prize.amount, 0);
  for (const [amount, winners] of [[1,0], [0,1], [-1,1], [2,3], [2.5,1], ['100',2], [100,1.5]]) {
    await assert.rejects(save(current, amount, winners), errorCode('INVALID_INPUT'));
  }
  await assert.rejects(settings(current.start + 1), errorCode('INVALID_INPUT'));
  await assert.rejects(save(await settings(current.previous), 10, 2), errorCode('INVALID_INPUT'));
  const future = await settings(current.next);
  await save(future, 3000, 3);
  assert.equal((await board(user, 'monthly')).prize.amount, 0);
  const active = await save(current, 1000, 2);
  assert.deepEqual(await save(current, 1000, 2), active);
  await assert.rejects(save(current, 500, 1), errorCode('PRIZE_CHANGED'));
  assert.equal((await board(user, 'monthly')).prize.share, 500);
  await save(active, 0, 0);
  assert.equal((await settings()).amount, 0);
  t.mock.timers.setTime(current.next);
  assert.equal((await board(user, 'monthly')).prize.share, 1000);
  assert.equal((await settings(future.next)).amount, 0);
});

test('monthly awards split tied cutoff across pages and restrict recipient IDs to admin', async t => {
  const db = await open(t);
  for (let id = 11; id <= 22; id++) {
    await getOrCreateUser(db, id);
    await db.run(`INSERT INTO score_ledger (user_id, source, event_type, raw_score, counted_score,
      period_start, period_end, effective_at, created_at) VALUES (:id,'invite','joined',:points,0,:day,:end,:day,:day)`,
      { ':id': id, ':points': id < 20 ? 30 : 10, ':day': start, ':end': start + 1 });
  }
  await db.run('UPDATE users SET is_admin = 1 WHERE user_id = 11');
  const admin = ctx(11);
  const month = await standings({ action: 'prize_settings' }, admin);
  await standings({ action: 'save_prize', start: month.start, revision: 0, amount: 1001, winners: 10 }, admin);
  const first = await board(user, 'monthly');
  assert.equal(first.prize.mine, 33);
  assert.equal(first.prize.cutoff, 10);
  assert.equal(first.leaderboard[0].prize, 100);
  assert.equal(first.leaderboard[9].prize, 33);
  const last = await standings({ action: 'championship', period: 'monthly', offset: 10, prizeReport: true }, user);
  assert.deepEqual(last.leaderboard.map(row => row.prize), [33, 33]);
  assert.equal(last.leaderboard[0].userId, undefined);
  assert.equal(last.recipients, undefined);
  assert.equal((await board(user, 'lifetime')).prize, undefined);
  t.mock.timers.setTime(month.next);
  const report = await standings({ action: 'prize_report', start: month.start }, admin);
  assert.equal(report.recipients.length, 12);
  assert.equal(report.recipients.at(-1).userId, 22);
  assert.equal(report.unallocated, 2);
  assert.equal(report.recipients.reduce((sum, row) => sum + row.amount, 0), 999);
});

test('closed prizes freeze reviewed results, isolate receipts and reject payment replacement', async t => {
  const db = await open(t);
  const admin = ctx(11);
  for (const id of [11, 21, 22]) await getOrCreateUser(db, id);
  await db.run('UPDATE users SET is_admin = 1 WHERE user_id = 11');
  const month = await standings({ action: 'prize_settings' }, admin);
  const command = (action, args = {}, actor = admin) => standings({ action, start: month.start, ...args }, actor);
  await command('save_prize', { revision: 0, amount: 1200000, winners: 1 });
  await db.run(`INSERT INTO score_ledger (user_id, source, event_type, raw_score, counted_score, period_start,
    period_end, effective_at, created_at) VALUES (21,'invite','joined',10,0,:start,:end,:start,:start)`,
    { ':start': start, ':end': start + 1 });
  const { preview } = await command('prize_report');
  const payment = { userId: 21, trackingCode: '00123-AB' };
  await assert.rejects(command('finalize_prize', { preview }), errorCode('INVALID_INPUT'));
  t.mock.timers.setTime(month.next);
  for (const action of ['finalize_prize', 'record_payment']) {
    await assert.rejects(command(action, { ...payment, preview }, user), errorCode('ADMIN_REQUIRED'));
  }
  await assert.rejects(command('record_payment', payment), errorCode('INVALID_INPUT'));
  await db.run('UPDATE score_ledger SET raw_score = 20');
  await assert.rejects(command('finalize_prize', { preview }), errorCode('PRIZE_STALE'));
  const review = await command('prize_report');
  const finalize = () => command('finalize_prize', { preview: review.preview });
  const [first, second] = await Promise.all([finalize(), finalize()]);
  assert.deepEqual(first, second);
  assert.equal(first.finalizedAt, month.next);
  await db.run('UPDATE score_ledger SET raw_score = 0');
  assert.deepEqual(await command('prize_report'), first);
  assert.equal(first.recipients[0].score, 20);
  const profile = async actor => (await player({ action: 'profile', userId: 21 }, actor)).prizes;
  assert.equal((await profile(user))[0].recordedAt, null);
  await assert.rejects(command('record_payment', { ...payment, userId: 22 }), errorCode('INVALID_INPUT'));
  await assert.rejects(command('record_payment', { ...payment, trackingCode: ' ' }), errorCode('INVALID_TRACKING'));
  const receipt = await command('record_payment', payment);
  t.mock.timers.setTime(month.next + DAY);
  assert.deepEqual(await command('record_payment', payment), receipt);
  await assert.rejects(command('record_payment', { ...payment, trackingCode: 'changed' }), errorCode('ALREADY_PAID'));
  assert.deepEqual(await profile(referee), []);
  const prizes = await profile(user);
  assert.equal(prizes.length, 1);
  assert.equal(prizes[0].amount, 1200000);
  assert.equal(prizes[0].trackingCode, payment.trackingCode);
  assert.equal(prizes[0].recordedAt, month.next);
  assert.deepEqual((await player({ action: 'set_alias', alias: 'new' }, user)).prizes, prizes);
  assert.equal(JSON.stringify(await board(user, 'monthly', month.start)).includes(payment.trackingCode), false);
});

test('private payout accounts validate, encrypt and restrict access to unpaid final awards', async t => {
  const db = await open(t);
  const admin = ctx(11);
  await getOrCreateUser(db, 11);
  await db.run('UPDATE users SET is_admin = 1 WHERE user_id = 11');
  const { previous: month } = await standings({ action: 'prize_settings' }, admin);
  const request = (action, args = {}, actor = admin) => standings({ action, start: month, userId: 21, ...args }, actor);
  const save = (kind, value) => player({ action: 'save_account', kind, value, userId: 22 }, user);
  await assert.rejects(save('card', '4111111111111112'), errorCode('INVALID_CARD'));
  await assert.rejects(save('sheba', 'IR00' + '1'.repeat(22)), errorCode('INVALID_SHEBA'));
  const body = '1'.repeat(22);
  const sheba = 'IR' + String(98n - BigInt(body + '182700') % 97n).padStart(2, '0') + body;
  await save('sheba', sheba.slice(2));
  const masked = await save('card', '۴۱۱۱-۱۱۱۱ ۱۱۱۱ ۱۱۱۱');
  assert.deepEqual(masked.map(row => row.lastFour), ['1111', '1111']);
  assert.deepEqual((await player({ action: 'profile' }, referee)).accounts, []);
  const raw = JSON.stringify(await db.all('SELECT * FROM payout_accounts'));
  assert.ok(!raw.includes(sheba) && !raw.includes('4111111111111111'));
  assert.deepEqual(await request('winner_accounts'), []);
  await db.run(`INSERT INTO monthly_prizes VALUES (:m, 1000, 1, 1, 11, :m)`, { ':m': month });
  await db.run(`INSERT INTO prize_finals VALUES (:m, :m, 11, 0)`, { ':m': month });
  await db.run(`INSERT INTO prize_awards VALUES ('test', :m, 21, 'test', 1, 10, 1000)`, { ':m': month });
  await assert.rejects(request('winner_accounts', {}, referee), errorCode('ADMIN_REQUIRED'));
  const [iban, card] = await request('winner_accounts');
  assert.equal(iban.value, sheba);
  assert.equal(card.value, '4111111111111111');
  const profile = () => player({ action: 'profile' }, user);
  assert.equal(JSON.stringify(await profile()).includes(sheba), false);
  assert.equal(JSON.stringify(await request('prize_report')).includes(sheba), false);
  await save('card', '5555555555554444');
  await assert.rejects(request('record_payment', { version: card.version, trackingCode: '007' }), errorCode('ACCOUNT_CHANGED'));
  await request('record_payment', { version: iban.version, trackingCode: '007' });
  assert.deepEqual(await request('winner_accounts'), []);
  await player({ action: 'remove_account', kind: 'sheba' }, user);
  const data = await profile();
  assert.equal(data.accounts.length, 1);
  assert.equal(data.accounts[0].lastFour, '4444');
  assert.equal(data.prizes[0].destinationKind, 'sheba');
  assert.equal(data.prizes[0].destinationLastFour, '1111');
});

test('championship uses Solar Hijri months and preserves weekly and lifetime totals', async t => {
  const db = await open(t);
  await seedQuestion(db, 'iran_football', 'medium');
  const month = (await board(user, 'monthly')).start;
  for (const offset of [0, 1, 2, 3, 4, 5, 6, 7, 14, 21, 28]) {
    t.mock.timers.setTime(month + offset * DAY + 120_000);
    await answer((await daily(user)).categories[0], user);
  }
  const monthEnd = tehranSolarMonthEnd(month);
  t.mock.timers.setTime(monthEnd);
  // This month begins on Sunday, leaving six scored days in its first Tehran week.
  assert.equal((await board(user, 'weekly', tehranWeekStart(month))).myTotal, 120);
  assert.equal((await board(user, 'monthly', month)).myTotal, 220);
  assert.equal((await board(user, 'monthly')).myTotal, 0);
  assert.equal((await board(user, 'lifetime')).myTotal, 220);
});

test('weekly and Solar Hijri championships combine all three sources only when visible', async t => {
  const db = await open(t);
  await seedQuestion(db, 'iran_football', 'medium');
  await answer((await daily(user)).categories[0], user);
  const { url } = await invites({ action: 'get_link' }, user);
  await chatMember({
    chat: { id: channelId, type: 'channel' }, date: Date.now() / 1000,
    old_chat_member: { status: 'left' }, new_chat_member: { status: 'member', user: { id: 22 } },
    invite_link: { invite_link: url },
  });
  const { roundId } = await manageMatch({ action: 'publish', fixtureKey: 'combined-test',
    homeTeam: 'Home', awayTeam: 'Away', region: 'iran_football',
    scheduledKickoffAt: start + 120_000, source: 'https://example.test/match' });
  await vote(roundId, 2, 1);
  assert.equal((await board(user)).myTotal, 30);
  t.mock.timers.setTime(start + DAY);
  await settle({ action: 'confirm_result', roundId, revision: 1,
    homeGoals: 2, awayGoals: 1, source: 'https://example.test/result' });
  for (const period of ['weekly', 'monthly']) {
    const data = await board(user, period);
    assert.deepEqual(data.myScores, { daily_contest: 20, prediction: 30, invite: 10 });
    assert.equal(data.myTotal, 60);
    assert.equal(data.leaderboard[0].score, 60);
    assert.equal(data.myRank, 1);
    const previous = await board(user, period, data.previousStart);
    assert.equal(previous.end, data.start);
    assert.equal(previous.myTotal, 0);
  }
  assert.equal((await board(user, 'lifetime')).myTotal, 60);
});

test('the ten displayed players share tied ranks and a player below ten still sees their own score', async t => {
  const db = await open(t);
  for (let id = 11; id <= 21; id++) {
    await getOrCreateUser(db, id);
    const points = id === 11 ? 100 : (22 - id) * 10;
    await db.run(`INSERT INTO score_ledger (user_id, source, event_type, raw_score, counted_score,
      period_start, period_end, effective_at, created_at) VALUES (:id,'invite','joined',:points,0,:day,:end,:day,:day)`,
      { ':id': id, ':points': points, ':day': start, ':end': start + WEEK });
  }
  for (const period of ['weekly', 'monthly']) {
    const data = await board(user, period);
    assert.equal(data.leaderboard.length, 10);
    assert.deepEqual(data.leaderboard.slice(0, 3).map(row => row.rank), [1, 1, 2]);
    assert.equal(data.myRank, 10);
    assert.equal(data.myTotal, 10);
    assert.equal(data.leaderboard.some(row => row.isMine), false);
  }
});

test('lifetime standings compare dense ranks since Saturday and allow paging', async t => {
  const db = await open(t);
  for (let id = 21; id < 33; id++) {
    await getOrCreateUser(db, id);
    for (const [at, points] of [[start - DAY, id * 10], [start, id === 21 ? 150 : 5]]) {
      await db.run(`INSERT INTO score_ledger (user_id, source, event_type, raw_score, counted_score,
        period_start, period_end, effective_at, created_at) VALUES (:id,'invite','joined',:points,0,:day,:end,:day,:day)`,
      { ':id': id, ':points': points, ':day': at, ':end': at + 1 });
    }
  }
  const first = await board(user, 'lifetime');
  assert.equal(first.myRank, 1);
  assert.equal(first.myTotal, 360);
  assert.equal(first.myChange, 11);
  assert.equal(first.myWeek, 150);
  assert.equal(first.hasMore, true);
  assert.equal(first.leaderboard[1].change, -1);
  assert.equal((await board(referee, 'lifetime')).gap, 10);
  const last = await standings({ action: 'championship', period: 'lifetime', offset: 10 }, user);
  assert.deepEqual(last.leaderboard.map(row => row.rank), [11,12]);
  assert.equal(last.hasMore, false);
});
