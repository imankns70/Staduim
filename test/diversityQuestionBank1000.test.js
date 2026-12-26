import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';

const readCards = name => readFileSync(new URL('../data/questions/' + name, import.meta.url), 'utf8')
  .trim().split(/\r?\n/).map(line => JSON.parse(line));
const batch01 = readCards('diversity-1000-batch-01.jsonl');
const batch02 = readCards('diversity-1000-batch-02.jsonl');
const priorPaths = ['diversity-sample-all-250.jsonl'];
const priorCards = priorPaths.flatMap(readCards);
const trusted = new Set(['fifa.com', 'the-afc.com', 'assets.the-afc.com', 'theifab.com', 'uefa.com', 'documents.uefa.com']);
const normalize = value => value.normalize('NFKC').replaceAll('ي', 'ی').replaceAll('ك', 'ک').replace(/[\s\u200c]/g, '').toLowerCase();

function assertBatch(cards) {
  assert.equal(cards.length, 100);
  assert.doesNotThrow(() => validateBatch(cards));
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 50);
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 50);
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 50);
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 40);
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 10);
  assert.equal(new Set(cards.map(q => q.key)).size, cards.length);
  assert.equal(new Set(cards.map(q => normalize(q.questionText))).size, cards.length);
  assert.ok(cards.every(q => trusted.has(new URL(q.source).hostname.replace(/^www\./, ''))));
  assert.ok(cards.every(q => q.options.length === 4 && new Set(q.options.map(normalize)).size === 4));
  assert.ok(cards.every(q => ['A', 'B', 'C', 'D'].includes(q.correctOption)));
  assert.ok(cards.every(q => !/women|futsal|فوتبال\s+زنان|فوتسال/i.test(JSON.stringify(q))));
}

test("both 100-question segments contain valid men's football questions only", () => {
  assertBatch(batch01);
  assertBatch(batch02);
  const historicalMatchDetailKeys = new Set([
    'ir-pas-garousi-goal',
    'ir-asian-cup-1972-final-opponent',
    'ir-asian-cup-1976-final-score',
    'ir-esteghlal-1970-final-opponent',
    'ir-esteghlal-1991-final-opponent',
    'ir-sepahan-2007-final-opponent',
    'eu-euro-2000-golden-goal',
    'eu-euro-1996-final-opponent',
    'eu-euro-1996-golden-goal'
  ]);
  assert.ok([...batch01, ...batch02].every(q => !historicalMatchDetailKeys.has(q.key)));
  assert.ok([...batch01, ...batch02].every(q => !/با چه نتیجه|فینال.*برابر کدام|حریف.*فینال|گل قهرمانی.*فینال|گل طلایی.*فینال/.test(q.questionText)));

  const priorKeys = new Set(priorCards.map(q => q.key));
  const priorPrompts = new Set(priorCards.map(q => normalize(q.questionText)));
  const batch01Keys = new Set(batch01.map(q => q.key));
  const batch01Prompts = new Set(batch01.map(q => normalize(q.questionText)));

  assert.ok(batch01.every(q => !priorKeys.has(q.key) && !priorPrompts.has(normalize(q.questionText))));
  assert.ok(batch02.every(q => !priorKeys.has(q.key) && !priorPrompts.has(normalize(q.questionText))));
  assert.ok(batch02.every(q => !batch01Keys.has(q.key) && !batch01Prompts.has(normalize(q.questionText))));
});
