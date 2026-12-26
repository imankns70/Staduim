import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { promptKey, validateBatch } from '../tgcloud/lib/questionBank.js';

const names = [
  'diversity-sample-v1.jsonl',
  'diversity-sample-v1-part2.jsonl',
  'diversity-sample-v2.jsonl',
  'diversity-sample-v3.jsonl',
];
const read = name => readFileSync(new URL('../data/questions/' + name, import.meta.url), 'utf8')
  .trim().split(/\\r?\\n/).map(line => JSON.parse(line));
const batches = names.map(read);
const cards = batches[3];
const trusted = new Set(['fifa.com', 'inside.fifa.com', 'the-afc.com', 'theifab.com', 'uefa.com']);

test('third diversity batch contains 50 valid, balanced, official-source questions', () => {
  assert.equal(cards.length, 50);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 25);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 25);
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 25);
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 20);
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 5);
  assert.ok(cards.every(q => trusted.has(new URL(q.source).hostname.replace(/^www\\./, ''))));
  assert.ok(cards.every(q => !/\\b(?:women|futsal)\\b|(?:^|[\\s،؛])(?:زنان|فوتسال)(?:$|[\\s،؛])/i.test(JSON.stringify(q))));
  assert.ok(cards.every(q => !/نتیجه.*(رویارویی|بازی).*گذشته/.test(q.questionText)));
});

test('all four diversity batches have unique keys and normalized question texts', () => {
  const all = batches.flat();
  assert.equal(all.length, 200);
  assert.equal(new Set(all.map(q => q.key)).size, all.length);
  assert.equal(new Set(all.map(q => promptKey(q.questionText))).size, all.length);
});
