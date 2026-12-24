import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setDatabase } from '../scripts/localEndpointSdk.js';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { publishPredictionRound } from '../tgcloud/lib/predictions.js';
import { DAY, WEEK } from '../tgcloud/lib/tehranTime.js';

const hook = registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'sdk' || specifier === '../lib/storage.js'
      ? { url: new URL('../scripts/localEndpointSdk.js', import.meta.url).href, shortCircuit: true }
      : next(specifier, context);
  },
});
const [{ default: predictions }, { default: leaderboard }, { default: settle }] = await Promise.all([
  import('../tgcloud/endpoints/predictions.js'),
  import('../tgcloud/endpoints/leaderboard.js'),
  import('../tgcloud/tasks/settlePrediction.js'),
]);
hook.deregister();

const saturday = Date.parse('2026-12-12T00:00:00+03:30');
const now = saturday - 120_000;
const kickoff = saturday - 30_000;
const deadline = kickoff - 10_000;
const first = { initData: { user: { id: 21 } } };
const second = { initData: { user: { id: 22 } } };
const errorCode = code => error => error.parameters?.code === code;
const list = (player = first) => predictions({ action: 'list' }, player);
const submit = (roundId, homeGoals, awayGoals, player = first) =>
  predictions({ action: 'submit', roundId, homeGoals, awayGoals }, player);
const getResult = (roundId, player = first) => predictions({ action: 'get_result', roundId }, player);
const originalWeek = (player = first) => leaderboard({ action: 'weekly', weekStart: saturday - WEEK }, player);
const resultSource = 'https://example.test/official-result';
const confirm = (roundId, overrides = {}) => settle({ action: 'confirm_result', roundId, revision: 1,
  homeGoals: 2, awayGoals: 1, source: resultSource, ...overrides });

async function openFixtures(t, beforeInsert) {
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  t.mock.timers.enable({ apis: ['Date'], now });
  sqlite.function('prediction_clock_ms', () => Date.now());
  const localSql = sql => sql
    .replace('CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT)', 'prediction_clock_ms()')
    .replace(/ FOR (?:UPDATE|SHARE(?: OF m)?)$/, '');
  setDatabase({
    ...db,
    all: (sql, bindings) => db.all(localSql(sql), bindings),
    async transaction([isolation, ...statements]) {
      assert.equal(isolation.sql, 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(({ sql, bindings }) => {
          if (sql.includes('INSERT INTO predictions')) beforeInsert?.();
          const query = sqlite.prepare(localSql(sql));
          if (!query.columns().length) return { rows: [], rowsAffected: query.run(bindings).changes };
          const rows = query.all(bindings);
          return { rows, rowsAffected: rows.length };
        });
        sqlite.exec('COMMIT');
        return [null, ...results];
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  });
  return db;
}

async function addMatch(db, scheduledKickoffAt = kickoff) {
  const { match_id } = await db.get(
    `INSERT INTO prediction_matches (home_team, away_team, scheduled_kickoff_at)
     VALUES ('Home', 'Away', :kickoff) RETURNING match_id`,
    { ':kickoff': scheduledKickoffAt },
  );
  return match_id;
}

async function addRound(db, scheduledKickoffAt = kickoff, deadlineAt = deadline) {
  const matchId = await addMatch(db, scheduledKickoffAt);
  const { roundId } = await publishPredictionRound(db, matchId, deadlineAt);
  return { matchId, roundId };
}

async function predictionCount(db) {
  return (await db.get('SELECT COUNT(*) AS count FROM predictions')).count;
}

test('personal history isolates receipts and tracks each displayed result revision once', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  const other = await addRound(db);
  const history = filter => predictions({ action: 'history', filter }, first);
  const unread = (actor = first) => predictions({ action: 'unread' }, actor);
  await submit(roundId, 2, 1);
  await submit(roundId, 0, 0, second);
  await submit(other.roundId, 1, 2);
  assert.equal((await history('pending')).matches.length, 2);
  assert.equal((await unread()).total, 0);
  t.mock.timers.setTime(saturday + 1);
  await confirm(roundId);
  assert.deepEqual({ ...await unread() }, { total: 1, points: 30, exact: 1, correctOutcome: 0, incorrect: 0 });
  assert.equal((await unread(second)).incorrect, 1);
  const [{ receipt, revision, points }] = (await history('finished')).matches;
  assert.equal(points, 30);
  assert.equal((await history('pending')).matches.length, 1);
  const mark = actor => predictions({ action: 'mark_viewed', results: [{ receipt, revision }] }, actor);
  await mark(second);
  assert.equal((await unread()).total, 1);
  await mark(first);
  await mark(first);
  assert.equal((await unread()).total, 0);
  assert.equal((await unread(second)).total, 1);
  await confirm(roundId, { revision: 2, homeGoals: 3, reason: 'Correction' });
  await mark(first);
  assert.equal((await unread()).correctOutcome, 1);
  assert.equal((await history('unread')).matches[0].points, 10);
  await settle({ action: 'void_round', roundId: other.roundId, revision: 1, reason: 'Cancelled' });
  assert.equal((await unread()).total, 2);
  assert.equal((await unread()).incorrect, 0);
  await assert.rejects(history('invalid'), errorCode('INVALID_INPUT'));
  await assert.rejects(unread({}), errorCode('USER_REQUIRED'));
});

test('prediction list and submit require Telegram-verified identity', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  for (const action of ['list', 'submit']) {
    await assert.rejects(predictions({ action, roundId, homeGoals: 2, awayGoals: 1, userId: 21 }, {}),
      errorCode('USER_REQUIRED'));
  }
  assert.equal(await predictionCount(db), 0);

  await predictions({ action: 'submit', roundId, homeGoals: 2, awayGoals: 1, userId: 22 }, first);
  assert.equal((await db.get('SELECT user_id FROM predictions')).user_id, 21);
});

test('prediction submission rejects invalid home and away goal counts', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  for (const invalid of [-1, 1.5, '2', null, undefined, true, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(submit(roundId, invalid, 0), errorCode('INVALID_INPUT'));
    await assert.rejects(submit(roundId, 0, invalid), errorCode('INVALID_INPUT'));
  }
  assert.equal(await predictionCount(db), 0);
});

test('prediction list shows only open rounds and the requesting player’s prediction', async t => {
  const db = await openFixtures(t);
  const open = await addRound(db);
  const draft = await addRound(db);
  const voided = await addRound(db);
  const future = await addRound(db);
  const expired = await addRound(db, kickoff, now + 1);
  await db.run("UPDATE prediction_rounds SET status = 'draft', published_at = NULL WHERE round_id = :round",
    { ':round': draft.roundId });
  await db.run("UPDATE prediction_rounds SET status = 'voided' WHERE round_id = :round", { ':round': voided.roundId });
  await db.run('UPDATE prediction_rounds SET published_at = :time WHERE round_id = :round',
    { ':round': future.roundId, ':time': now + 2 });
  t.mock.timers.setTime(now + 1);
  const placed = await submit(open.roundId, 2, 1, first);
  assert.deepEqual((await list(first)).matches, [{
    roundId: open.roundId, matchId: open.matchId, homeTeam: 'Home', awayTeam: 'Away',
    scheduledKickoffAt: kickoff, deadlineAt: deadline, closesAt: deadline, weekStart: saturday - WEEK, competition: null,
    prediction: { receipt: placed.receipt, homeGoals: 2, awayGoals: 1, submittedAt: now + 1 },
  }]);
  assert.equal((await predictions({ action: 'list', userId: 21 }, second)).matches[0].prediction, null);
  for (const round of [draft, voided, future, expired]) {
    await assert.rejects(submit(round.roundId, 0, 0, second), errorCode('CONTEST_CLOSED'));
  }
  assert.equal(await predictionCount(db), 1);
});

test('prediction is accepted one millisecond before its deadline', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  t.mock.timers.setTime(deadline - 1);
  const receipt = await submit(roundId, 0, 0);
  assert.deepEqual(receipt, {
    receipt: receipt.receipt, roundId, homeGoals: 0, awayGoals: 0, submittedAt: deadline - 1,
    weekStart: saturday - WEEK, alreadySubmitted: false,
  });
  assert.ok(Number.isSafeInteger(receipt.receipt) && receipt.receipt > 0);
  assert.equal(await predictionCount(db), 1);
});

test('prediction is rejected at the exact deadline in the database write', async t => {
  const db = await openFixtures(t, () => { t.mock.timers.setTime(deadline); });
  const { roundId } = await addRound(db);
  t.mock.timers.setTime(deadline - 1);
  await assert.rejects(submit(roundId, 1, 2), errorCode('CONTEST_CLOSED'));
  assert.equal(Date.now(), deadline);
  assert.equal(await predictionCount(db), 0);
  assert.deepEqual((await list()).matches, []);
});

test('an earlier actual kickoff shortens both the listing and the submission window', async t => {
  const db = await openFixtures(t);
  const { roundId, matchId } = await addRound(db);
  const actual = deadline - 5_000;
  await db.run('UPDATE prediction_matches SET actual_kickoff_at = :actual WHERE match_id = :match',
    { ':actual': actual, ':match': matchId });
  t.mock.timers.setTime(actual - 1);
  assert.equal((await list()).matches[0].closesAt, actual);
  assert.equal((await submit(roundId, 3, 0, first)).submittedAt, actual - 1);
  t.mock.timers.setTime(actual);
  await assert.rejects(submit(roundId, 1, 1, second), errorCode('CONTEST_CLOSED'));
  assert.deepEqual((await list()).matches, []);
  assert.equal(await predictionCount(db), 1);
});

test('concurrent different predictions save exactly one score and reject the other', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  const results = await Promise.allSettled([submit(roundId, 2, 1), submit(roundId, 1, 2)]);
  assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  const saved = results.find(result => result.status === 'fulfilled').value;
  assert.equal(results.find(result => result.status === 'rejected').reason.parameters?.code, 'ALREADY_SUBMITTED');
  const row = await db.get('SELECT prediction_id, home_goals, away_goals FROM predictions');
  assert.deepEqual([row.prediction_id, row.home_goals, row.away_goals], [saved.receipt, saved.homeGoals, saved.awayGoals]);
  assert.equal(await predictionCount(db), 1);
});

test('identical prediction retries return the original receipt before and after the deadline', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  const receipt = await submit(roundId, 2, 1);
  const duplicate = { ...receipt, alreadySubmitted: true };
  assert.deepEqual(await submit(roundId, 2, 1), duplicate);
  await assert.rejects(submit(roundId, 2, 2), errorCode('ALREADY_SUBMITTED'));
  t.mock.timers.setTime(deadline);
  assert.deepEqual(await submit(roundId, 2, 1), duplicate);
  await assert.rejects(submit(roundId, 1, 1), errorCode('ALREADY_SUBMITTED'));
  assert.equal(await predictionCount(db), 1);
});

test('publication rejects a prediction deadline after scheduled kickoff and allows equality', async t => {
  const db = await openFixtures(t);
  const matchId = await addMatch(db);
  await assert.rejects(publishPredictionRound(db, matchId, kickoff + 1), { code: 'INVALID_INPUT' });
  await publishPredictionRound(db, matchId, kickoff);
  assert.equal((await list()).matches[0].closesAt, kickoff);
  await assert.rejects(db.run('UPDATE prediction_rounds SET deadline_at = :time', { ':time': kickoff + 1 }),
    /CHECK constraint failed/);
});

test('prediction scoring week is pinned to scheduled kickoff across Tehran Saturday midnight', async t => {
  const db = await openFixtures(t);
  const friday = await addRound(db);
  const saturdayRound = await addRound(db, saturday + 60_000, saturday + 30_000);
  const before = (await list()).matches;
  assert.deepEqual(before.map(match => [match.roundId, match.weekStart]), [
    [friday.roundId, saturday - WEEK], [saturdayRound.roundId, saturday],
  ]);
  const receipt = await submit(friday.roundId, 1, 0);
  await db.run('UPDATE prediction_matches SET scheduled_kickoff_at = :time WHERE match_id = :match',
    { ':time': saturday + 60_000, ':match': friday.matchId });
  t.mock.timers.setTime(saturday);
  assert.deepEqual(await submit(friday.roundId, 1, 0), { ...receipt, alreadySubmitted: true });
  assert.equal(receipt.weekStart, saturday - WEEK);
  assert.equal((await list()).matches[0].weekStart, saturday);
  const stored = await db.get('SELECT week_start, scheduled_kickoff_at FROM prediction_rounds WHERE round_id = :round',
    { ':round': friday.roundId });
  assert.deepEqual({ ...stored }, { week_start: saturday - WEEK, scheduled_kickoff_at: kickoff });
});

test('a confirmed result awards 30, 10 and zero in the original Tehran week', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  const third = { initData: { user: { id: 23 } } };
  await submit(roundId, 2, 1, first);
  await submit(roundId, 3, 1, second);
  await submit(roundId, 1, 1, third);
  assert.equal((await getResult(roundId)).status, 'pending');
  assert.equal((await getResult(roundId)).points, null);
  await assert.rejects(getResult(roundId, {}), errorCode('USER_REQUIRED'));
  await assert.rejects(confirm(roundId), { code: 'INVALID_INPUT' });
  t.mock.timers.setTime(saturday + 1);
  assert.equal((await confirm(roundId)).countsForWeek, true);
  assert.equal((await confirm(roundId)).alreadyRecorded, true);
  await assert.rejects(confirm(roundId, { homeGoals: 3 }), { code: 'ALREADY_SUBMITTED' });
  for (const [player, points] of [[first, 30], [second, 10], [third, 0]]) {
    const result = await getResult(roundId, player);
    assert.equal(result.status, 'confirmed');
    assert.equal(result.points, points);
    assert.equal((await originalWeek(player)).myScores.prediction, points);
  }
  const other = await getResult(roundId, { initData: { user: { id: 24 } } });
  assert.equal(other.prediction, null);
  assert.equal(other.points, null);
  assert.equal((await leaderboard({ action: 'weekly' }, first)).myTotal, 0);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM score_ledger WHERE source = 'prediction'")).n, 3);
});

test('prediction scores accumulate without a weekly cap and corrections remove prior events', async t => {
  const db = await openFixtures(t);
  const rounds = [];
  for (const goals of [2, 2, 3]) {
    const { roundId } = await addRound(db);
    rounds.push(roundId);
    await submit(roundId, goals, 1);
  }
  t.mock.timers.setTime(saturday + 1000);
  for (const roundId of rounds) await confirm(roundId);
  const uncapped = await originalWeek();
  assert.equal(uncapped.myTotal, 70);
  assert.equal(uncapped.myScores.prediction, 70);
  assert.deepEqual(uncapped.leaderboard.map(row => row.score), [70]);

  t.mock.timers.setTime(saturday + DAY + 1000);
  const revision = { revision: 2, homeGoals: 3, awayGoals: 1, reason: 'Official correction' };
  await assert.rejects(confirm(rounds[0], { ...revision, reason: '' }), { code: 'INVALID_INPUT' });
  await assert.rejects(confirm(rounds[0], { ...revision, revision: 3 }), { code: 'INVALID_INPUT' });
  await confirm(rounds[0], revision);
  assert.equal((await getResult(rounds[0])).points, 10);
  assert.equal((await originalWeek()).myTotal, 50);
  assert.equal((await confirm(rounds[0])).alreadyRecorded, true);
  const voidRequest = { action: 'void_round', roundId: rounds[1], revision: 2, reason: 'Match abandoned' };
  await settle(voidRequest);
  assert.equal((await settle(voidRequest)).alreadyRecorded, true);
  assert.equal((await getResult(rounds[1])).status, 'voided');
  assert.equal((await getResult(rounds[1])).points, 0);
  assert.equal((await originalWeek()).myTotal, 20);
  await assert.rejects(confirm(rounds[1], { revision: 3, reason: 'The voided fixture gets a new round' }), { code: 'INVALID_INPUT' });
  const active = await db.all('SELECT raw_score FROM score_ledger WHERE voided = 0 ORDER BY ledger_id');
  assert.deepEqual(active.map(row => row.raw_score), [10, 10]);
});

test('a first result at the confirmation cutoff is visible with zero leaderboard points', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  await submit(roundId, 2, 1);
  t.mock.timers.setTime(saturday + DAY);
  assert.equal((await getResult(roundId)).status, 'expired');
  assert.equal((await confirm(roundId)).countsForWeek, false);
  const result = await getResult(roundId);
  assert.equal(result.result.homeGoals, 2);
  assert.equal(result.points, 0);
  assert.equal((await originalWeek()).myTotal, 0);
});

test('a learned earlier kickoff removes a late prediction from scoring', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  const actualKickoffAt = deadline - 5000;
  t.mock.timers.setTime(actualKickoffAt - 1);
  await submit(roundId, 2, 1, first);
  t.mock.timers.setTime(actualKickoffAt);
  await submit(roundId, 2, 1, second);
  t.mock.timers.setTime(saturday + 1000);
  await confirm(roundId, { actualKickoffAt });
  assert.equal((await getResult(roundId, first)).points, 30);
  assert.equal((await getResult(roundId, second)).points, 0);
  assert.equal((await originalWeek(second)).myTotal, 0);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM score_ledger WHERE source = 'prediction'")).n, 1);
});

test('concurrent confirmation retries award a correct draw direction only once', async t => {
  const db = await openFixtures(t);
  const { roundId } = await addRound(db);
  await submit(roundId, 0, 0);
  t.mock.timers.setTime(saturday + 1000);
  const draw = { homeGoals: 1, awayGoals: 1 };
  const confirmations = await Promise.all([confirm(roundId, draw), confirm(roundId, draw)]);
  assert.deepEqual(confirmations.map(result => result.alreadyRecorded).sort(), [false, true]);
  assert.equal((await getResult(roundId)).points, 10);
  assert.equal((await originalWeek()).myTotal, 10);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM prediction_results')).n, 1);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM score_ledger WHERE source = 'prediction'")).n, 1);
});
