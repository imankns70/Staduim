import assert from 'node:assert/strict';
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
  export const kv = { get: async () => -10012345 };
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

const startQuiz = (round, actor = user) => player({ action: 'quiz_start', contestId: round.contest.contestId }, actor);
const finish = (contestId, actor = user) => player({ action: 'quiz_finish', contestId }, actor);
const save = (contestId, itemId, option, actor = user) => player({ action: 'quiz_save', contestId, itemId, option }, actor);
async function answer(round, actor) {
  const state = await startQuiz(round, actor);
  const contestId = state.attempt.contestId;
  for (const { itemId } of state.categories.find(item => item.contest?.contestId === contestId).items) {
    await save(contestId, itemId, 'A', actor);
  }
  return finish(contestId, actor);
}

test('daily quiz locks a shared draw and deadline across sessions and restores edited answers on reload', async t => {
  const db = await open(t);
  for (const difficulty of ['easy', 'easy', 'easy', 'medium', 'medium', 'hard', 'hard']) {
    await seedQuestion(db, 'iran_football', difficulty);
  }
  await seedQuestion(db, 'europe_football', 'medium');
  const [first, second] = await Promise.all([daily(user), daily(referee)]);
  assert.deepEqual(first, second);
  const [iran, europe] = first.categories;
  assert.equal(iran.questionCount, 5);
  assert.equal(europe.questionCount, 1);
  assert.deepEqual([iran.items, europe.items], [[], []]);
  assert.equal(await db.get('SELECT COUNT(*) AS count FROM daily_contests').then(row => row.count), 2);
  const [left, right] = await Promise.all([startQuiz(iran), startQuiz(europe)]);
  assert.deepEqual(left.attempt, right.attempt);
  const { contestId, startedAt, deadlineAt } = left.attempt;
  assert.equal(contestId, iran.contest.contestId);
  assert.equal(deadlineAt - startedAt, 150_000);
  assert.deepEqual(queued, [['finalizeDailyQuiz', { userId: 21 }, { at: Math.ceil(deadlineAt / 1000) }]]);
  assert.deepEqual(left.categories[0].items.map(item => item.scoreValue).sort((a, b) => a - b), [10, 10, 15, 15, 20]);
  assert.deepEqual(left.categories[1].items, []);
  const itemId = left.categories[0].items[2].itemId;
  await save(contestId, itemId, 'B');
  await save(contestId, itemId, 'A');
  t.mock.timers.setTime(startedAt + 5_000);
  const reload = await startQuiz(europe);
  assert.equal(reload.attempt.deadlineAt, deadlineAt);
  assert.deepEqual(reload.attempt.answers, { [itemId]: 'A' });
  const created = (await finish(contestId)).submission;
  await expireQuiz();
  assert.equal((await board(user)).myScores.daily_contest, 0);
  assert.equal((await db.get("SELECT COUNT(*) AS count FROM score_ledger WHERE source = 'daily_contest'")).count, 1);
  await assert.rejects(player({ action: 'get_result', contestId }, user), errorCode('CONTEST_OPEN'));
  await assert.rejects(save(contestId, itemId, 'B'), errorCode('CONTEST_CLOSED'));
  assert.deepEqual((await finish(contestId)).submission, created);
  t.mock.timers.setTime(start + DAY);
  assert.equal((await daily(user)).latestResultContestId, contestId);
  const result = await player({ action: 'get_result', contestId }, user);
  assert.equal(result.items[0].explanation, 'Reason');
  assert.equal(result.items[0].source, 'https://example.test');
  assert.equal(result.items.filter(item => item.userAnswer !== null).length, 1);
});

test('the quiz sweep finalizes abandoned and empty attempts at the deadline and a racing finish stays idempotent', async t => {
  const db = await open(t);
  await seedQuestion(db, 'iran_football', 'medium');
  const round = (await daily(user)).categories[0];
  t.mock.timers.setTime(start + DAY - 25_000);
  const { attempt, categories } = await startQuiz(round);
  await startQuiz(round, referee);
  const itemId = categories[0].items[0].itemId;
  assert.equal(attempt.deadlineAt, start + DAY);
  t.mock.timers.setTime(attempt.deadlineAt - 1);
  await save(attempt.contestId, itemId, 'A');
  t.mock.timers.setTime(attempt.deadlineAt);
  await assert.rejects(save(attempt.contestId, itemId, 'B'), errorCode('CONTEST_CLOSED'));
  await Promise.all([expireQuiz(), finish(attempt.contestId)]);
  await expireQuiz();
  const submissions = await db.all('SELECT user_id, submitted_at, answers_json FROM final_submissions ORDER BY user_id');
  assert.deepEqual(submissions.map(row => ({ ...row })), [
    { user_id: 21, submitted_at: attempt.deadlineAt, answers_json: JSON.stringify({ [itemId]: 'A' }) },
    { user_id: 22, submitted_at: attempt.deadlineAt, answers_json: '{}' },
  ]);
  assert.deepEqual((await db.all('SELECT raw_score FROM score_ledger ORDER BY user_id')).map(row => row.raw_score), [15, 0]);
  assert.equal((await player({ action: 'get_result', contestId: attempt.contestId }, referee)).totalScore, 0);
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
  await seedQuestion(db, 'iran_football', 'hard');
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

test('championship uses Solar Hijri months and preserves weekly and lifetime totals', async t => {
  const db = await open(t);
  await seedQuestion(db, 'iran_football', 'hard');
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
  await seedQuestion(db, 'iran_football', 'hard');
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
  assert.equal((await board(user)).myTotal, 10);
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

test('archived topic points cannot affect any current or historical leaderboard or lifetime total', async t => {
  const db = await open(t);
  await getOrCreateUser(db, 21);
  await db.run(`INSERT INTO topic_challenges (challenge_id, challenge_date, category, status, created_by, created_at, updated_at)
    VALUES (1, :day, 'iran_football', 'closed', 21, :day, :day)`, { ':day': start });
  await db.run(`INSERT INTO topic_attempts (attempt_id, user_id, question_id, challenge_id, item_id, raw_score, created_at)
    VALUES (1, 21, 1, 1, 1, 20, :day)`, { ':day': start });
  await db.run(`INSERT INTO score_ledger (user_id, source, event_type, event_key, raw_score, counted_score,
    period_start, period_end, effective_at, created_at)
    VALUES (21, 'topic_challenge', 'answer', 'topic:1', 20, 20, :day, :end, :day, :day)`,
    { ':day': start, ':end': start + DAY });
  const month = (await board(user, 'monthly')).start;
  t.mock.timers.setTime(start + 40 * DAY);
  for (const data of [await board(user, 'weekly', start), await board(user, 'monthly', month),
    await board(user, 'lifetime'), await standings({ action: 'weekly', weekStart: start }, user)]) {
    assert.equal(data.myTotal, 0);
    assert.equal(data.myRank, null);
    assert.deepEqual(data.leaderboard, []);
    assert.deepEqual(data.myScores, { daily_contest: 0, prediction: 0, invite: 0 });
  }
  assert.equal((await db.get("SELECT raw_score FROM score_ledger WHERE event_key = 'topic:1'")).raw_score, 20);
});
