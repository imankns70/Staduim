import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';

const cards = readFileSync(new URL('../data/questions/diversity-1000-batch-01.jsonl', import.meta.url), 'utf8')
  .trim().split(/\r?\n/).map(line => JSON.parse(line));
const trusted = new Set(['fifa.com', 'the-afc.com', 'assets.the-afc.com', 'theifab.com', 'uefa.com']);

test("first 1000-bank segment contains valid men's football questions only", () => {
  assert.equal(cards.length, 38);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 20);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 18);
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 17);
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 16);
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 5);
  assert.ok(cards.every(q => trusted.has(new URL(q.source).hostname.replace(/^www\./, ''))));
  assert.ok(cards.every(q => q.options.length === 4 && new Set(q.options).size === 4));
  assert.ok(cards.every(q => ['A', 'B', 'C', 'D'].includes(q.correctOption)));
  assert.ok(cards.every(q => !/\\bwomen\\b|\\bfutsal\\b|فوتبال\\s*زنان|فوتسال/i.test(JSON.stringify(q))));
});
