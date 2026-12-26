import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { promptKey, validateBatch } from '../tgcloud/lib/questionBank.js';

const names = [
  'diversity-sample-v1.jsonl',
  'diversity-sample-v1-part2.jsonl',
  'diversity-sample-v2.jsonl',
  'diversity-sample-v3.jsonl',
  'diversity-sample-v4.jsonl',
];
const batches = names.map(name => readFileSync(new URL('../data/questions/' + name, import.meta.url), 'utf8')
  .trim().split(/\r?\n/).map(line => JSON.parse(line)));
const cards = batches[4];
const all = batches.flat();
const trusted = new Set(['www.fifa.com','www.the-afc.com','www.uefa.com','theifab.com','www.theifab.com']);

test('fourth diversity batch contains 50 valid, balanced, official-source questions', () => {
  assert.equal(cards.length, 50);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 25);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 25);
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 25);
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 20);
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 5);
  assert.ok(cards.every(q => trusted.has(new URL(q.source).hostname)));
  assert.ok(cards.every(q => !/women|futsal|زنان|فوتسال/i.test(JSON.stringify(q))));
  assert.ok(cards.every(q => !/نتیجه.*(رویارویی|بازی).*گذشته/.test(q.questionText)));
});

test('all five diversity files contain 250 unique question keys and normalized prompts', () => {
  assert.equal(all.length, 250);
  assert.equal(new Set(all.map(q => q.key)).size, 250);
  assert.equal(new Set(all.map(q => promptKey(q.questionText))).size, 250);
  const excludedHistoricalResultKeys = new Set(['iran-history-worldcup-biggest-win', 'europe-history-spain-euro-biggest-win', 'iran-taj-winning-goal-moeini', 'iran-asian-cup-1976-scorer', 'iran-asian-cup-1972-winner']);
  assert.ok(all.every(q => !excludedHistoricalResultKeys.has(q.key)));
});


test('the consolidated 250-question file exactly matches the five source batches', () => {
  const consolidated = readFileSync(new URL('../data/questions/diversity-sample-all-250.jsonl', import.meta.url), 'utf8')
    .trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.equal(consolidated.length, 250);
  assert.deepEqual(consolidated.map(q => q.key), all.map(q => q.key));
  assert.equal(new Set(consolidated.map(q => q.key)).size, 250);
  assert.equal(new Set(consolidated.map(q => promptKey(q.questionText))).size, 250);
  assert.doesNotThrow(() => validateBatch(consolidated));
});
