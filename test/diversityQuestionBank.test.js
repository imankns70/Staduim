import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';

const files = [
  new URL('../data/questions/diversity-sample-v1.jsonl', import.meta.url),
  new URL('../data/questions/diversity-sample-v1-part2.jsonl', import.meta.url),
];
const cards = files.flatMap(file => readFileSync(file, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line)));
const trustedHosts = new Set(['fifa.com', 'inside.fifa.com', 'the-afc.com', 'assets.the-afc.com', 'uefa.com', 'theifab.com']);

test('diversity pilot contains 100 valid, unique, source-backed questions', () => {
  assert.equal(cards.length, 100);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 49);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 51);
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 50);
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 40);
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 10);
  assert.ok(cards.every(q => !q.template.startsWith('pair-')));
  assert.equal(cards.filter(q => q.template.startsWith('club-')).length, 21);
  assert.equal(cards.filter(q => q.template.startsWith('tournament-')).length, 13);
  assert.ok(cards.every(q => trustedHosts.has(new URL(q.source).hostname.replace(/^www\./, ''))));
  assert.ok(cards.filter(q => /علی دایی/.test(q.questionText) || /علی دایی/.test(q.explanation)).length <= 4);
  assert.ok(cards.every(q => !/نتیجه.*(رویارویی|بازی).*گذشته/.test(q.questionText)));
});
