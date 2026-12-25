import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';
const cards = readFileSync(new URL('../data/questions/diversity-sample-v2.jsonl', import.meta.url), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
const trusted = new Set(['fifa.com','the-afc.com','theifab.com','uefa.com']);
test('second diversity batch contains 50 valid unique official-source questions', () => {
  assert.equal(cards.length, 50);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 25);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 25);
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 25);
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 20);
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 5);
  assert.ok(cards.every(q => trusted.has(new URL(q.source).hostname.replace(/^www\./, ''))));
  assert.ok(cards.every(q => q.options.length === 4 && new Set(q.options).size === 4));
  assert.ok(cards.every(q => ['A','B','C','D'].includes(q.correctOption)));
  assert.ok(cards.every(q => !/women|futsal|زنان|فوتسال/i.test(JSON.stringify(q))));
});
