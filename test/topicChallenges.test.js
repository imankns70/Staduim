import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { setDatabase } from '../scripts/localEndpointSdk.js';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { DAY, WEEK } from '../tgcloud/lib/tehranTime.js';

const hook = registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'sdk' || specifier === '../lib/storage.js'
      ? { url: new URL('../scripts/localEndpointSdk.js', import.meta.url).href, shortCircuit: true }
      : next(specifier, context);
  },
});
const [{ default: topicChallenges }, { default: adminTopics }, { default: leaderboard }] = await Promise.all([
  import('../tgcloud/endpoints/topicChallenges.js'),
  import('../tgcloud/endpoints/adminTopicChallenges.js'),
  import('../tgcloud/endpoints/leaderboard.js'),
]);
hook.deregister();

const dayStart = Date.parse('2026-12-12T00:00:00+03:30');
const deadline = dayStart + DAY;
const user = { initData: { user: { id: 21 } } };
const admin = { initData: { user: { id: 11 } } };
const secondPlayer = { initData: { user: { id: 22 } } };
const answer = { action: 'submit_answer', itemId: 1, selectedOption: 'A' };
const submit = (itemId, selectedOption = 'A', player = user) =>
  topicChallenges({ ...answer, itemId, selectedOption }, player);
const errorCode = code => error => error.parameters?.code === code;
const result = challengeId => topicChallenges({ action: 'get_result', challengeId }, user);
const today = (player = user) => topicChallenges({ action: 'get_today' }, player);
const weekly = (player = user, weekStart) => leaderboard({ action: 'weekly', weekStart }, player);
const voidItem = (itemId, reason, actor = admin) => adminTopics({ action: 'void_item', itemId, reason }, actor);

function addVersion(db, { item, version = item, correct = 'A', number = 1, day = dayStart }) {
  return db.run(`INSERT INTO question_versions
    (version_id, question_id, question_text, option_a, option_b, option_c, option_d, correct_option,
     explanation, source, version_number, created_at)
    VALUES (:version, :item, 'Question', 'One', 'Two', 'Three', 'Four', :correct, 'Explanation',
      'https://example.test', :number, :day)`,
    { ':item': item, ':version': version, ':correct': correct, ':number': number, ':day': day });
}

async function addBankQuestion(db, {
  item, category = 'iran_football', difficulty = 'easy', status = 'approved', day = dayStart,
}) {
  await db.run(`INSERT INTO questions
    (question_id, category, difficulty, status, approved_version_id, created_by, created_at, updated_at)
    VALUES (:item, :category, :difficulty, :status, :item, 11, :day, :day)`,
    { ':item': item, ':day': day, ':category': category, ':difficulty': difficulty, ':status': status });
  await addVersion(db, { item, day });
}

async function addChallenge(db, {
  id = 1, day = dayStart, category = 'iran_football', firstItem = 1, difficulty = 'easy', status = 'published',
} = {}) {
  const score = { easy: 10, medium: 15, hard: 20 }[difficulty];
  await db.run(`INSERT INTO topic_challenges
    (challenge_id, challenge_date, category, status, created_by, created_at, updated_at, published_at)
    VALUES (:challenge, :day, :category, :status, 11, :day, :day, :published)`,
    { ':challenge': id, ':day': day, ':category': category, ':status': status,
      ':published': status === 'published' ? day : null });
  for (let position = 1; position <= 6; position++) {
    const item = firstItem + position - 1;
    await addBankQuestion(db, { item, day, category, difficulty });
    if (status === 'published') {
      await db.run(`INSERT INTO topic_challenge_items (item_id, challenge_id, question_id, version_id, position, score_value)
        VALUES (:item, :challenge, :item, :item, :position, :score)`,
        { ':item': item, ':challenge': id, ':position': position, ':score': score });
    }
  }
}

async function openChallenge(t, { interceptInsert, interceptEvent, challenge, bankOnly = false } = {}) {
  const { db, sqlite } = await openPhaseOneSqlite();
  t.after(() => sqlite.close());
  t.mock.timers.enable({ apis: ['Date'], now: deadline - 1 });
  if (!bankOnly) await addChallenge(db, challenge);
  await db.run('INSERT INTO users (user_id, is_admin, created_at, updated_at) VALUES (11, 1, :day, :day)', { ':day': dayStart });
  sqlite.function('clock_ms', () => Date.now());
  setDatabase({
    ...db,
    async transaction(statements) {
      // SQLite serializes writers with BEGIN IMMEDIATE. Use its clock function
      // to run the same deadline and quota predicates under the test clock.
      assert.equal(statements[0].sql, 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      if (statements.some(({ sql }) => sql.startsWith('INSERT INTO topic_attempts'))) {
        assert.match(statements[1].sql, /^SELECT user_id FROM users WHERE user_id=:u FOR UPDATE$/);
      }
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.slice(1).map(({ sql, bindings }) => {
          if (sql.startsWith('INSERT INTO topic_attempts')) {
            const intercepted = interceptInsert?.();
            if (intercepted) return intercepted;
          }
          if (sql.startsWith('INSERT INTO score_ledger')) interceptEvent?.();
          const query = sqlite.prepare(sql
            .replace(/ FOR (UPDATE|SHARE)$/, '')
            .replaceAll('EXTRACT(EPOCH FROM clock_timestamp()) * 1000', 'clock_ms()'));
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

async function assertClosedWithoutWrites(db) {
  await assert.rejects(submit(1), errorCode('CONTEST_CLOSED'));
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_attempts')).count, 0);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM score_ledger')).count, 0);
}

test('topic challenge deadline passing immediately before the attempt insert returns CONTEST_CLOSED', async t => {
  const db = await openChallenge(t, { interceptInsert: () => { t.mock.timers.setTime(deadline); } });

  await assertClosedWithoutWrites(db);
  assert.equal(Date.now(), deadline);
});

test('topic challenge guarded attempt insert affecting zero rows returns CONTEST_CLOSED', async t => {
  const zeroRowInsert = t.mock.fn(() => ({ rowsAffected: 0 }));
  const db = await openChallenge(t, { interceptInsert: zeroRowInsert });

  await assertClosedWithoutWrites(db);
  assert.equal(zeroRowInsert.mock.callCount(), 1);
});

test('a wrong topic answer consumes the fifth attempt and a sixth answer exceeds quota', async t => {
  const db = await openChallenge(t);
  for (const item of [1, 2, 3, 4]) await submit(item);
  const { receipt } = await submit(5, 'B');
  await assert.rejects(submit(6), errorCode('QUOTA_EXCEEDED'));
  const wrong = await db.get('SELECT is_correct, raw_score FROM topic_attempts WHERE attempt_id=:id', { ':id': receipt });
  assert.equal(wrong.is_correct, 0);
  assert.equal(wrong.raw_score, 0);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_attempts')).count, 5);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM score_ledger')).count, 5);
  const otherPlayer = { initData: { user: { id: 22 } } };
  assert.ok((await submit(6, 'A', otherPlayer)).receipt);
});

test('two different topic submissions competing for the last slot accept exactly one answer', async t => {
  const db = await openChallenge(t);
  for (const item of [1, 2, 3, 4]) await submit(item);
  const results = await Promise.allSettled([submit(5), submit(6, 'B')]);
  assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  const winner = results.findIndex(result => result.status === 'fulfilled');
  assert.equal(results[1 - winner].reason.parameters.code, 'QUOTA_EXCEEDED');
  const stored = await db.all('SELECT item_id FROM topic_attempts ORDER BY item_id');
  assert.deepEqual(stored.map(row => row.item_id), [1, 2, 3, 4, winner + 5]);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM score_ledger')).count, 5);
});

test('Iran and Europe have independent topic quotas that reset at Tehran midnight', async t => {
  const db = await openChallenge(t);
  await addChallenge(db, { id: 2, category: 'europe_football', firstItem: 7 });
  await addChallenge(db, { id: 3, day: deadline, firstItem: 13 });
  for (const item of [1, 2, 3, 4, 5]) await submit(item);
  await assert.rejects(submit(6), errorCode('QUOTA_EXCEEDED'));
  for (const item of [7, 8, 9, 10, 11]) await submit(item);
  await assert.rejects(submit(12), errorCode('QUOTA_EXCEEDED'));
  t.mock.timers.setTime(deadline);
  assert.ok((await submit(13)).receipt);
});

test('topic retries preserve the original receipt at quota and after the deadline', async t => {
  const db = await openChallenge(t);
  const first = await submit(1);
  for (const item of [2, 3, 4, 5]) await submit(item);
  const duplicate = { receipt: first.receipt, duplicate: true };
  assert.deepEqual(await submit(1), duplicate);
  await assert.rejects(submit(1, 'B'), { code: 'OPTION_CHANGED' });
  t.mock.timers.setTime(deadline);
  assert.deepEqual(await submit(1), duplicate);
  await assert.rejects(submit(1, 'B'), { code: 'OPTION_CHANGED' });
  await assert.rejects(submit(6), errorCode('CONTEST_CLOSED'));
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_attempts')).count, 5);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM score_ledger')).count, 5);
});

test('concurrent identical topic submissions share the last attempt and its receipt', async t => {
  const db = await openChallenge(t);
  for (const item of [1, 2, 3, 4]) await submit(item);
  const results = await Promise.all([submit(5), submit(5)]);
  assert.equal(results[0].receipt, results[1].receipt);
  assert.equal(results.filter(result => result.duplicate).length, 1);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_attempts')).count, 5);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM score_ledger')).count, 5);
});

test('publication fixes question versions and difficulty points and hides all scoring until close', async t => {
  const db = await openChallenge(t, { challenge: { status: 'draft', difficulty: 'medium' } });
  const items = [1, 2].map(position => ({
    questionId: position, versionId: position, position, scoreValue: 99,
  }));
  await adminTopics({ action: 'set_items', challengeId: 1, items }, admin);
  await adminTopics({ action: 'publish', challengeId: 1 }, admin);
  await addVersion(db, { item: 1, version: 99, correct: 'B', number: 2 });
  await db.run("UPDATE questions SET difficulty = 'hard', approved_version_id = 99 WHERE question_id = 1");
  await adminTopics({ action: 'publish', challengeId: 1 }, admin);
  await assert.rejects(adminTopics({ action: 'set_items', challengeId: 1, items }, admin), errorCode('INVALID_INPUT'));

  const right = await submit(1);
  const wrong = await submit(2, 'B');
  assert.deepEqual(right, { receipt: right.receipt, isCorrect: null, points: null });
  const open = await result(1);
  assert.equal(open.closed, false);
  assert.equal(open.dailyRaw, 0);
  assert.equal(open.dailyCounted, 0);
  assert.ok(open.attempts.every(attempt =>
    attempt.correctOption === null && attempt.isCorrect === null && attempt.rawScore === null));
  assert.equal((await weekly()).myTotal, 0);
  assert.deepEqual((await weekly()).leaderboard, []);

  t.mock.timers.setTime(deadline);
  const closed = await result(1);
  assert.equal(closed.closed, true);
  assert.deepEqual(closed.attempts, [
    { attemptId: right.receipt, voided: false, correctOption: 'A', isCorrect: true, rawScore: 15 },
    { attemptId: wrong.receipt, voided: false, correctOption: 'A', isCorrect: false, rawScore: 0 },
  ]);
  assert.equal((await weekly()).myScores.topic_challenge, 15);
});

test('topic score totals are uncapped while each category retains its five-answer daily quota', async t => {
  const db = await openChallenge(t, { challenge: { difficulty: 'medium' } });
  await addChallenge(db, { id: 2, category: 'europe_football', firstItem: 7, difficulty: 'hard' });
  await submit(1);
  await submit(7);
  t.mock.timers.setTime(deadline);
  const firstDay = await result(1);
  assert.deepEqual([firstDay.dailyRaw, firstDay.dailyCounted], [35, 35]);

  const dailyContributions = [firstDay.dailyCounted];
  for (const [index, difficulty] of ['easy', 'hard', 'hard', 'medium'].entries()) {
    const day = deadline + index * DAY;
    const id = 3 + index;
    const firstItem = 13 + index * 6;
    await addChallenge(db, { id, day, firstItem, difficulty });
    await submit(firstItem);
    if (index === 2) {
      await addChallenge(db, { id: 7, day, category: 'europe_football', firstItem: 37, difficulty: 'hard' });
      for (const item of [firstItem + 1, firstItem + 2, firstItem + 3, firstItem + 4, 37]) await submit(item);
    }
    t.mock.timers.setTime(day + DAY);
    const dayResult = await result(id);
    if (index === 2) assert.equal(dayResult.dailyRaw, 120);
    dailyContributions.push(dayResult.dailyCounted);
  }
  assert.deepEqual(dailyContributions, [35, 10, 20, 120, 15]);
  const standings = await weekly();
  assert.equal(standings.myTotal, 200);
  assert.deepEqual(standings.myScores, { daily_contest: 0, topic_challenge: 200, prediction: 0, invite: 0 });
  assert.deepEqual(standings.leaderboard.map(row => row.score), [200]);
});

test('only an admin with a reason can void an item and its attempt still consumes quota', async t => {
  const db = await openChallenge(t);
  const { receipt } = await submit(1);
  for (const item of [2, 3, 4, 5]) await submit(item);
  await assert.rejects(voidItem(1, 'Wrong wording', user), errorCode('ADMIN_REQUIRED'));
  await assert.rejects(voidItem(1, '  '), errorCode('INVALID_INPUT'));
  await assert.rejects(voidItem(99, 'Wrong wording'), errorCode('NOT_FOUND'));
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_item_voids')).count, 0);

  await voidItem(1, '  Wrong wording  ');
  assert.deepEqual(await submit(1), { receipt, duplicate: true });
  await assert.rejects(submit(1, 'A', secondPlayer), errorCode('ITEM_VOIDED'));
  await assert.rejects(submit(6), errorCode('QUOTA_EXCEEDED'));
  const today = await topicChallenges({ action: 'get_today' }, user);
  assert.equal(today.categories[0].remaining, 0);
  const audit = await db.get('SELECT admin_id, reason, voided_at FROM topic_item_voids WHERE item_id = 1');
  assert.deepEqual({ ...audit }, { admin_id: 11, reason: 'Wrong wording', voided_at: deadline - 1 });
});

test('a later-week void corrects the original day, topic-only rank and profile from the same standings', async t => {
  const db = await openChallenge(t, { challenge: { difficulty: 'medium' } });
  await addChallenge(db, { id: 2, category: 'europe_football', firstItem: 7, difficulty: 'hard' });
  await submit(1);
  const { receipt } = await submit(7);
  await submit(1, 'A', secondPlayer);
  await db.run(`INSERT INTO daily_contests (contest_id, contest_date, status, created_by, created_at, updated_at)
    VALUES (1, :day, 'closed', 11, :day, :day)`, { ':day': dayStart });
  await db.run(`INSERT INTO final_submissions (submission_id, user_id, contest_id, submitted_at)
    VALUES (1, 22, 1, :day)`, { ':day': dayStart });
  await db.run(`INSERT INTO score_ledger (user_id, contest_id, source, event_type, event_key, raw_score,
    counted_score, period_start, period_end, effective_at, created_at, submission_id)
    VALUES (22, 1, 'daily_contest', 'submission', 'daily:1', 3, 3, :day, :deadline, :day, :day, 1)`,
    { ':day': dayStart, ':deadline': deadline });

  t.mock.timers.setTime(dayStart + WEEK);
  const before = await weekly(user, dayStart);
  assert.equal(before.myTotal, 35);
  assert.equal(before.myRank, 1);
  const secondStanding = await weekly(secondPlayer, dayStart);
  assert.equal(secondStanding.myTotal, 18);
  assert.deepEqual(secondStanding.myScores, { daily_contest: 3, topic_challenge: 15, prediction: 0, invite: 0 });
  await voidItem(7, 'Question was ambiguous');
  t.mock.timers.setTime(dayStart + WEEK + DAY);
  await voidItem(7, 'Repeated request');
  const corrected = await result(2);
  assert.deepEqual([corrected.dailyRaw, corrected.dailyCounted], [15, 15]);
  assert.deepEqual(corrected.attempts, [
    { attemptId: receipt, voided: true, correctOption: 'A', isCorrect: true, rawScore: 0 },
  ]);
  assert.deepEqual(await submit(7), { receipt, duplicate: true });
  const ledger = await db.get('SELECT * FROM score_ledger WHERE event_key = :key', { ':key': `topic:${receipt}` });
  assert.equal(ledger.voided, 1);
  assert.equal(ledger.void_reason, 'Question was ambiguous');
  assert.equal(ledger.voided_at, dayStart + WEEK);
  assert.equal(ledger.period_start, dayStart);
  assert.equal((await weekly()).myTotal, 0);

  const after = await weekly(user, dayStart);
  assert.equal(after.myScores.topic_challenge, 15);
  assert.equal(after.myTotal, 15);
  assert.equal(after.myRank, 2);
  assert.equal(after.leaderboard.find(row => row.isMine).score, after.myTotal);

  const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null, ws: false } });
  t.after(() => server.close());
  const { ProfilePage } = await server.ssrLoadModule('/src/pages/ProfilePage.tsx');
  const profile = renderToStaticMarkup(createElement(ProfilePage, {
    profileData: { user: { user_id: 21, display_name: null } }, leaderboardData: after, pending: false, error: '',
  }));
  assert.match(profile, /سهم چالش موضوعی در این هفته 15/);
  assert.match(profile, /مجموع امتیاز هفته 15 · رتبه 2/);
});

test('a retry repairs an interrupted topic score event once in the original period, including after a void', async t => {
  let interrupt = true;
  const db = await openChallenge(t, {
    interceptEvent() { if (interrupt) throw new Error('Interrupted score event'); },
  });
  await assert.rejects(submit(1), /Interrupted score event/);
  await assert.rejects(submit(2), /Interrupted score event/);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_attempts')).count, 2);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM score_ledger')).count, 0);
  await voidItem(2, 'Invalid question');
  t.mock.timers.setTime(dayStart + WEEK);
  interrupt = false;
  const receipts = await Promise.all([submit(1), submit(1), submit(2)]);
  assert.ok(receipts.every(item => item.duplicate));
  assert.equal(receipts[0].receipt, receipts[1].receipt);
  const events = await db.all('SELECT event_key, period_start, period_end, effective_at, voided FROM score_ledger ORDER BY event_key');
  assert.deepEqual(events.map(event => ({ ...event })), [0, 1].map((voided, index) => ({
    event_key: `topic:${receipts[index === 0 ? 0 : 2].receipt}`,
    period_start: dayStart, period_end: deadline, effective_at: deadline - 1, voided,
  })));
  assert.equal((await weekly(user, dayStart)).myTotal, 10);
  assert.equal((await weekly()).myTotal, 0);
});

test('an answer racing a void cannot leave credited points', async t => {
  const db = await openChallenge(t);
  const [submitted, voided] = await Promise.allSettled([submit(1), voidItem(1, 'Ambiguous')]);
  assert.equal(voided.status, 'fulfilled');
  if (submitted.status === 'fulfilled') {
    const ledger = await db.get('SELECT voided FROM score_ledger WHERE event_key = :key',
      { ':key': `topic:${submitted.value.receipt}` });
    assert.equal(ledger.voided, 1);
  } else {
    assert.equal(submitted.reason.parameters.code, 'ITEM_VOIDED');
    assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_attempts')).count, 0);
  }
  t.mock.timers.setTime(deadline);
  assert.equal((await weekly()).myTotal, 0);
});

test('first authenticated regular-player access publishes a complete five-question round in each category', async t => {
  const db = await openChallenge(t, { bankOnly: true });
  for (const [index, category] of ['iran_football', 'europe_football'].entries()) {
    for (let offset = 1; offset <= 8; offset++) {
      await addBankQuestion(db, {
        item: index * 10 + offset, category, difficulty: offset % 2 ? 'medium' : 'hard',
        status: offset === 7 ? 'rejected' : offset === 8 ? 'draft' : 'approved',
      });
    }
  }
  await assert.rejects(today({}), errorCode('USER_REQUIRED'));
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_challenges')).count, 0);
  const daily = await today();
  assert.equal(daily.day, dayStart);
  assert.equal((await db.get('SELECT is_admin FROM users WHERE user_id = 21')).is_admin, 0);
  assert.deepEqual(daily.categories.map(round => round.category), ['iran_football', 'europe_football']);
  for (const round of daily.categories) {
    assert.equal(round.status, 'published');
    assert.equal(round.closesAt, deadline);
    assert.equal(round.remaining, 5);
    assert.deepEqual(round.items.map(item => item.position), [1, 2, 3, 4, 5]);
    assert.ok(round.items.every(item => item.questionText && item.optionA && item.optionB && item.optionC &&
      item.optionD && item.receipt === null && !Object.hasOwn(item, 'correctOption')));
    const chosen = await db.all(`SELECT i.question_id, i.version_id, i.score_value, q.category, q.status, q.difficulty
      FROM topic_challenge_items i JOIN questions q ON q.question_id = i.question_id WHERE i.challenge_id = :id`,
    { ':id': round.challengeId });
    assert.equal(new Set(chosen.map(item => item.question_id)).size, 5);
    assert.ok(chosen.every(item => item.category === round.category && item.status === 'approved' &&
      item.version_id === item.question_id && item.score_value === (item.difficulty === 'medium' ? 15 : 20)));
  }
});

test('concurrent publication shares one ordered round across players and reloads', async t => {
  const db = await openChallenge(t, { bankOnly: true });
  for (let item = 1; item <= 8; item++) await addBankQuestion(db, { item });
  const responses = await Promise.all([today(), today(secondPlayer), today(), today(secondPlayer)]);
  assert.equal(new Set(responses.map(daily => daily.categories[0].challengeId)).size, 1);
  assert.ok(responses.every(daily => daily.categories[0].items.length === 5));
  assert.deepEqual(responses, responses.map(() => responses[0]));
  await db.run("UPDATE questions SET status = 'rejected'");
  await addBankQuestion(db, { item: 9 });
  assert.deepEqual(await today(), responses[0]);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_challenges')).count, 1);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_challenge_items')).count, 5);
});

test('empty banks show both unavailable categories and a small bank publishes only eligible questions', async t => {
  const db = await openChallenge(t, { bankOnly: true });
  await addBankQuestion(db, { item: 1, status: 'draft' });
  const empty = await today();
  assert.deepEqual(empty.categories.map(round => [round.status, round.challengeId, round.remaining, round.items]),
    [['unavailable', null, 0, []], ['unavailable', null, 0, []]]);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_challenges')).count, 0);
  await addBankQuestion(db, { item: 2, category: 'europe_football', difficulty: 'hard' });
  await addBankQuestion(db, { item: 3, category: 'europe_football' });
  const daily = await today();
  assert.equal(daily.categories[0].status, 'unavailable');
  assert.equal(daily.categories[1].status, 'published');
  assert.equal(daily.categories[1].remaining, 2);
  assert.equal(daily.categories[1].items.length, 2);
});

test('automatic publication replaces unused draft staging and keeps the existing round identity', async t => {
  const db = await openChallenge(t, { challenge: { status: 'draft' } });
  await adminTopics({ action: 'set_items', challengeId: 1, items: [{ questionId: 1, versionId: 1, position: 1 }] }, admin);
  await db.run("UPDATE questions SET status = 'rejected' WHERE question_id = 1");
  const [iran] = (await today()).categories;
  assert.equal(iran.challengeId, 1);
  assert.equal(iran.status, 'published');
  assert.equal(iran.items.length, 5);
  assert.equal((await db.get('SELECT COUNT(*) AS count FROM topic_challenge_items WHERE question_id = 1')).count, 0);
});

test('a one-question bank awards one attempt and event per day with independent retry receipts', async t => {
  const db = await openChallenge(t, { bankOnly: true });
  await addBankQuestion(db, { item: 1, difficulty: 'medium' });
  const [first] = (await today()).categories;
  const firstItem = first.items[0].itemId;
  const { receipt: firstReceipt } = await submit(firstItem);
  assert.deepEqual(await submit(firstItem), { receipt: firstReceipt, duplicate: true });
  await assert.rejects(submit(firstItem, 'B'), { code: 'OPTION_CHANGED' });
  t.mock.timers.setTime(deadline);
  const [second] = (await today()).categories;
  const secondItem = second.items[0].itemId;
  const { receipt: secondReceipt } = await submit(secondItem);
  assert.notEqual(first.challengeId, second.challengeId);
  assert.notEqual(firstReceipt, secondReceipt);
  assert.deepEqual(await submit(firstItem), { receipt: firstReceipt, duplicate: true });
  assert.deepEqual(await submit(secondItem), { receipt: secondReceipt, duplicate: true });
  await assert.rejects(submit(secondItem, 'B'), { code: 'OPTION_CHANGED' });
  const attempts = await db.all('SELECT challenge_id, question_id, raw_score FROM topic_attempts ORDER BY attempt_id');
  assert.deepEqual(attempts.map(row => ({ ...row })), [first, second].map(round => ({
    challenge_id: round.challengeId, question_id: 1, raw_score: 15,
  })));
  const events = await db.all("SELECT event_key, period_start, raw_score FROM score_ledger WHERE source = 'topic_challenge' ORDER BY period_start");
  assert.deepEqual(events.map(row => ({ ...row })), [firstReceipt, secondReceipt].map((receipt, index) => ({
    event_key: `topic:${receipt}`, period_start: dayStart + DAY * index, raw_score: 15,
  })));
  t.mock.timers.setTime(deadline + DAY);
  assert.equal((await weekly()).myScores.topic_challenge, 30);
});

test('players reload their own progress and reopen closed topic results with answers, voids, and totals', async t => {
  const db = await openChallenge(t, { bankOnly: true });
  await addBankQuestion(db, { item: 1, difficulty: 'hard' });
  await addBankQuestion(db, { item: 2, category: 'europe_football' });
  const [iran, europe] = (await today()).categories;
  const { receipt } = await submit(iran.items[0].itemId);
  await submit(europe.items[0].itemId);
  await voidItem(europe.items[0].itemId, 'Ambiguous');
  const reloaded = (await today()).categories[0];
  assert.equal(reloaded.items[0].receipt, receipt);
  assert.equal(reloaded.items[0].selectedOption, 'A');
  assert.equal(reloaded.remaining, 0);
  assert.equal((await today(secondPlayer)).categories[0].items[0].receipt, null);
  assert.equal((await result(iran.challengeId)).items.length, 0);

  t.mock.timers.setTime(deadline);
  const [nextIran, nextEurope] = (await today()).categories;
  assert.deepEqual(nextIran.latestResult, { challengeId: iran.challengeId, day: dayStart });
  assert.deepEqual(nextEurope.latestResult, { challengeId: europe.challengeId, day: dayStart });
  const closed = await result(nextIran.latestResult.challengeId);
  assert.equal(closed.closed, true);
  assert.equal(closed.items[0].correctOption, 'A');
  assert.equal(closed.items[0].rawScore, 20);
  assert.equal(closed.dailyRaw, 20);
  assert.equal(closed.dailyCounted, 20);
  const voided = await result(nextEurope.latestResult.challengeId);
  assert.equal(voided.items[0].voided, true);
  assert.equal(voided.items[0].rawScore, 0);
});
