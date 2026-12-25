import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';

const files = [
  new URL('../data/questions/diversity-sample-v1.jsonl', import.meta.url),
  new URL('../data/questions/diversity-sample-v1-part2.jsonl', import.meta.url),
];
const cards = files.flatMap(file => readFileSync(file, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line)));

test('diversity pilot contains 100 valid, unique, source-backed questions', () => {
  assert.equal(cards.length, 100);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 51);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 49);
  assert.ok(cards.every(q => !q.template.startsWith('pair-')));
  assert.ok(cards.every(q => /^https:\/\//.test(q.source)));
});
