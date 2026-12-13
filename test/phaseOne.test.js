import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { setDatabase } from '../scripts/localEndpointSdk.js';
import { DAY, tehranDayStart, tehranWeekStart } from '../tgcloud/lib/tehranTime.js';
import { dailyWeeklyScore } from '../tgcloud/lib/scoring.js';

const hook = registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'sdk' || specifier === '../lib/storage.js'
      ? { url: new URL('../scripts/localEndpointSdk.js', import.meta.url).href, shortCircuit: true }
      : next(specifier, context);
  },
});
const [{ default: player }, { default: adminQuestions }, { default: adminContest },
  { default: leaderboard }, { default: provisionAdmin }] = await Promise.all([
  import('../tgcloud/endpoints/player.js'), import('../tgcloud/endpoints/adminQuestions.js'),
  import('../tgcloud/endpoints/adminContest.js'), import('../tgcloud/endpoints/leaderboard.js'),
  import('../tgcloud/tasks/provisionAdmin.js'),
]);
hook.deregister();

const admin = { initData: { user: { id: 11 } } };
const first = { initData: { user: { id: 21, first_name: 'نام خصوصی' } } };
const second = { initData: { user: { id: 22 } } };
const saturday = Date.parse('2026-12-11T20:30:00Z');
const errorCode = code => error => error.parameters?.code === code;

async function bank() {
  const ids = [];
  for (const difficulty of ['easy', 'easy', 'medium', 'medium', 'hard']) {
    const { questionId } = await adminQuestions({ action: 'create', category: 'iran_football', difficulty }, admin);
    const { versionId } = await adminQuestions({
      action: 'add_version', questionId, questionText: `Question ${questionId}`,
      optionA: 'One', optionB: 'Two', optionC: 'Three', optionD: 'Four',
      correctOption: 'A', explanation: 'Example explanation', source: 'https://example.test/question',
    }, admin);
    await adminQuestions({ action: 'update', questionId, versionId, status: 'approved' }, admin);
    ids.push(questionId);
  }
  return ids;
}

async function publish(date, ids) {
  const { contestId } = await adminContest({ action: 'create', contestDate: date }, admin);
  await adminContest({ action: 'add_items', contestId, items: ids.map((questionId, i) => ({ questionId, position: i + 1 })) }, admin);
  await adminContest({ action: 'publish', contestId }, admin);
  return contestId;
}

test('Tehran changes weeks on Saturday and weekly scores use four rounds', () => {
  assert.equal(tehranWeekStart(saturday - 1), saturday - 7 * DAY);
  assert.equal(tehranWeekStart(saturday), saturday);
  assert.equal(tehranDayStart(saturday - 1), saturday - DAY);
  assert.equal(dailyWeeklyScore([70, 55, 60, 35, 70, 50]), 255);
  assert.equal(dailyWeeklyScore([70, 70, 70, 70, 70, 70, 70]), 280);
});

test('phase one endpoints publish, accept one submission, hide open results and repair interrupted settlement', async t => {
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  t.mock.timers.enable({ apis: ['Date'], now: saturday + 1 });
  setDatabase(db);
  await provisionAdmin({ userId: 11 });
  await assert.rejects(adminQuestions({ action: 'list', isAdmin: true }, first), errorCode('ADMIN_REQUIRED'));
  await assert.rejects(player({ action: 'get_today', userId: 11 }, {}), errorCode('USER_REQUIRED'));

  const ids = await bank();
  const contestId = await publish(saturday + DAY, ids);
  assert.equal((await player({ action: 'get_today' }, first)).contest, null);
  t.mock.timers.setTime(saturday + DAY + 1);
  const today = await player({ action: 'get_today' }, first);
  assert.equal(today.contest.contestId, contestId);
  assert.equal(today.contest.closesAt, saturday + 2 * DAY);
  assert.equal(today.items.length, 5);
  assert.ok(today.items.every(item => Number.isSafeInteger(item.itemId) && !('correctOption' in item)));
  const [easy1, easy2, mid1, mid2, hard] = today.items.map(item => item.itemId);
  const request = { action: 'submit', contestId, answers: { [easy1]: 'A', [easy2]: 'A', [mid1]: 'A', [hard]: 'A' } };
  await assert.rejects(player({ ...request, answers: {} }, first), errorCode('INVALID_INPUT'));
  await assert.rejects(player({ ...request, answers: { [mid2]: 'E' } }, first), errorCode('INVALID_INPUT'));
  const [left, right] = await Promise.all([player(request, first), player(request, first)]);
  assert.equal(left.submissionId, right.submissionId);
  assert.notEqual(left.alreadySubmitted, right.alreadySubmitted);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM final_submissions')).count, 1);
  assert.equal('totalScore' in left, false);
  assert.equal('totalScore' in (await player({ action: 'get_today' }, first)).submission, false);
  await assert.rejects(player({ ...request, answers: { [easy1]: 'B' } }, first), errorCode('ALREADY_SUBMITTED'));
  await assert.rejects(player({ action: 'get_result', contestId }, first), errorCode('CONTEST_OPEN'));
  assert.equal((await leaderboard({ action: 'weekly' }, first)).myRank, null);

  t.mock.timers.setTime(saturday + 2 * DAY);
  await assert.rejects(player(request, second), errorCode('CONTEST_CLOSED'));
  await assert.rejects(player({ action: 'get_result', contestId }, second), errorCode('NO_SUBMISSION'));
  setDatabase({
    ...db,
    async run(sql, bindings) {
      if (sql.includes('INSERT INTO score_ledger')) throw new Error('Simulated settlement interruption');
      return db.run(sql, bindings);
    },
  });
  await assert.rejects(player({ action: 'get_result', contestId }, first), /settlement interruption/);
  setDatabase(db);
  assert.equal((await leaderboard({ action: 'weekly' }, first)).myTotal, 55);
  const result = await player({ action: 'get_result', contestId }, first);
  assert.equal(result.totalScore, 55);
  assert.equal(result.maxScore, 70);
  const change = { action: 'void_question', contestId, itemId: mid1, reason: 'Unclear question' };
  await adminContest(change, admin);
  await adminContest(change, admin);
  const corrected = await player({ action: 'get_result', contestId }, first);
  assert.equal(corrected.totalScore, 40);
  assert.equal(corrected.maxScore, 55);
  assert.equal(corrected.items[2].correctOption, null);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM score_ledger')).count, 2);
  assert.equal((await leaderboard({ action: 'weekly' }, first)).myTotal, 40);
  assert.equal((await player({ action: 'get_today' }, first)).latestResultContestId, contestId);
  await player({ action: 'set_alias', alias: 'گلزن' }, first);
  assert.deepEqual((await leaderboard({ action: 'weekly' }, second)).leaderboard, [
    { place: 1, rank: 1, alias: 'گلزن', score: 40, isMine: false },
  ]);
});

test('weekly endpoint counts the best four settled rounds', async t => {
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  t.mock.timers.enable({ apis: ['Date'], now: saturday + 1 });
  setDatabase(db);
  await provisionAdmin({ userId: 11 });
  const ids = await bank();
  const choices = [[0, 1, 2, 3, 4], [0, 1, 2, 4], null, [1, 2, 3, 4], [0, 1, 2], [0, 1, 2, 3, 4], [0, 1, 2, 3]];
  for (const [index, round] of choices.entries()) {
    if (!round) continue;
    const day = saturday + index * DAY;
    t.mock.timers.setTime(day + 1);
    const contestId = await publish(day, ids);
    const { items } = await player({ action: 'get_today' }, first);
    const answers = Object.fromEntries(round.map(i => [items[i].itemId, 'A']));
    await player({ action: 'submit', contestId, answers }, first);
  }
  t.mock.timers.setTime(saturday + 7 * DAY);
  const lastWeek = await leaderboard({ action: 'weekly', weekStart: saturday }, first);
  assert.equal(lastWeek.myTotal, 255);
  assert.equal(lastWeek.myScores.daily_contest, 255);
  assert.equal((await leaderboard({ action: 'weekly' }, first)).myTotal, 0);
});
