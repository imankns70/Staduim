import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyWeeklyScore } from '../tgcloud/lib/scoring.js';

test('weekly public contest score sums every day instead of selecting four best days', () => {
  assert.equal(dailyWeeklyScore([70, 70, 70, 70, 70, 70, 70]), 490);
  assert.equal(dailyWeeklyScore([70, 0, 15, 20, 10, 5, 1]), 121);
});
