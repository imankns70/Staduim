import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPerfectStreak, perfectStreakFromRecent } from '../tgcloud/lib/dailyQuizAttempts.js';

test('perfect streak counts only consecutive perfect contests from the newest result', () => {
  assert.equal(perfectStreakFromRecent([
    { bestScore: 100 }, { bestScore: '100' }, { bestScore: 100 }, { bestScore: 100 }, { bestScore: 100 },
  ]), 5);
  assert.equal(perfectStreakFromRecent([
    { bestScore: 100 }, { bestScore: 100 }, { bestScore: 80 }, { bestScore: 100 }, { bestScore: 100 },
  ]), 2);
  assert.equal(perfectStreakFromRecent([{ bestScore: 80 }, { bestScore: 100 }]), 0);
  assert.equal(perfectStreakFromRecent([]), 0);
});

test('perfect streak reads distinct completed contests and resets after a hard challenge', async () => {
  let query;
  let bindings;
  const db = {
    async all(sql, values) {
      query = sql;
      bindings = values;
      return [{ contestId: 7, bestScore: 100 }, { contestId: 6, bestScore: 100 }];
    },
  };
  assert.equal(await getPerfectStreak(db, 21, 8), 2);
  assert.equal(bindings[':user'], 21);
  assert.equal(bindings[':before'], 8);
  assert.match(query, /GROUP BY r\.contest_id/);
  assert.match(query, /MIN\(r\.finished_at\)/);
  assert.match(query, /quiz_hard_challenges/);
  assert.match(query, /request_key NOT LIKE 'legacy:%'/);
});
