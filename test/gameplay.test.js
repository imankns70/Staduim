import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyStars, nextQuestion, outcomes, selectedOutcome } from '../src/pages/gameplay.ts';

test('daily record and round stars reflect the score and never accumulate replays', () => {
  assert.deepEqual([0, 20, 40, 60, 80, 100].map(dailyStars), [0, 1, 2, 3, 4, 5]);
  assert.equal(dailyStars(60), 3);
});

test('resume or advance to an unanswered question, including skipped questions and short rounds', () => {
  const items = [{ itemId: 12 }, { itemId: 8 }, { itemId: 7 }];
  const answers = { 8: 'A' };
  assert.equal(nextQuestion(items, answers).next, 0);
  assert.equal(nextQuestion(items, answers, 0).next, 2);
  assert.equal(nextQuestion(items, answers, 2).next, 0);
  assert.deepEqual(nextQuestion(items, { ...answers, 7: 'D' }, 0), { complete: false, next: undefined });
  assert.deepEqual(nextQuestion(items.slice(1, 2), answers), { complete: true, next: undefined });
});

test('outcomes require goals for both teams and follow changes to the exact score', () => {
  assert.equal(selectedOutcome({ home: '', away: '0' }), undefined);
  for (const outcome of outcomes) assert.equal(selectedOutcome(outcome), outcome);
  assert.equal(selectedOutcome({ home: '3', away: '1' }), outcomes[0]);
  assert.equal(selectedOutcome({ home: '2', away: '2' }), outcomes[1]);
  assert.equal(selectedOutcome({ home: '1', away: '2' }), outcomes[2]);
});
