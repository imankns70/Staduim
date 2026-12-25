import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';

const cards = readFileSync(new URL('../data/questions/diversity-1000-batch-01.jsonl', import.meta.url), 'utf8')
  .trim().split(/\r?\n/).map(line => JSON.parse(line));
const trusted = new Set(['fifa.com', 'the-afc.com', 'assets.the-afc.com', 'theifab.com', 'uefa.com']);
const normalize = value => value.normalize('NFKC').replaceAll('ي', 'ی').replaceAll('ك', 'ک').replace(/[\s\u200c]/g, '').toLowerCase();

test("first 1000-bank segment contains valid men's football questions only", () => {
  assert.equal(cards.length, 100);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 50);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 50);
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 50);
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 40);
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 10);
  assert.equal(new Set(cards.map(q => q.key)).size, cards.length);
  assert.equal(new Set(cards.map(q => normalize(q.questionText))).size, cards.length);

  const priorPaths = ['diversity-sample-v1.jsonl', 'diversity-sample-v1-part2.jsonl', 'diversity-sample-v2.jsonl'];
  const priorCards = priorPaths.flatMap(path => readFileSync(new URL('../data/questions/' + path, import.meta.url), 'utf8')
    .trim().split(/\r?\n/).map(line => JSON.parse(line)));
  const priorKeys = new Set(priorCards.map(q => q.key));
  const priorPrompts = new Set(priorCards.map(q => normalize(q.questionText)));
  assert.ok(cards.every(q => !priorKeys.has(q.key) && !priorPrompts.has(normalize(q.questionText))));

  assert.ok(cards.every(q => trusted.has(new URL(q.source).hostname.replace(/^www\./, ''))));
  assert.ok(cards.every(q => q.options.length === 4 && new Set(q.options).size === 4));
  assert.ok(cards.every(q => ['A', 'B', 'C', 'D'].includes(q.correctOption)));
  assert.ok(cards.every(q => !/women|futsal|فوتبال\s+زنان|فوتسال/i.test(JSON.stringify(q))));
});
