import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homeOpenMatches } from '../src/pages/opportunities.ts';

const match = (roundId, scheduledKickoffAt, status = 'open', prediction = null) => ({
  roundId, scheduledKickoffAt, status, prediction,
});

test('homepage selects at most three unpredicted open matches in kickoff order', () => {
  const matches = [
    match(4, 400),
    match(3, 300),
    match(2, 200),
    match(1, 100),
    match(5, 50, 'closed'),
    match(6, 25, 'open', { homeGoals: 1, awayGoals: 0 }),
  ];
  assert.deepEqual(homeOpenMatches(matches).map(row => row.roundId), [1, 2, 3]);
  assert.deepEqual(homeOpenMatches(matches, 2).map(row => row.roundId), [1, 2]);
  assert.deepEqual(homeOpenMatches(matches, 0), []);
  assert.deepEqual(matches.map(row => row.roundId), [4, 3, 2, 1, 5, 6]);
});
