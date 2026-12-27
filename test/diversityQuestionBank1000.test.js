import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';

const dataDir = new URL('../data/questions/', import.meta.url);
const readCards = name => readFileSync(new URL(name, dataDir), 'utf8')
  .trim().split('\n').map(line => JSON.parse(line.replaceAll('\r', '')));
const batchFiles = readdirSync(dataDir)
  .filter(name => name.startsWith('diversity-1000-batch-') && name.endsWith('.jsonl'))
  .sort();
const batches = batchFiles.map(name => ({ name, cards: readCards(name) }));
const priorCards = readCards('diversity-sample-all-250.jsonl');
const trusted = new Set(['fifa.com', 'the-afc.com', 'assets.the-afc.com', 'theifab.com', 'uefa.com', 'documents.uefa.com']);
const normalize = value => value.normalize('NFKC').replaceAll('ي', 'ی').replaceAll('ك', 'ک')
  .replaceAll(' ', '').replaceAll('\t', '').replaceAll('\n', '').replaceAll('\u200c', '').toLowerCase();
const prohibitedKeys = new Set([
  'ir-pas-garousi-goal', 'ir-asian-cup-1972-final-opponent', 'ir-asian-cup-1976-final-score',
  'ir-esteghlal-1970-final-opponent', 'ir-esteghlal-1991-final-opponent', 'ir-sepahan-2007-final-opponent',
  'eu-euro-2000-golden-goal', 'eu-euro-1996-final-opponent', 'eu-euro-1996-golden-goal', 'eu-euro-1960-extra-time'
]);

function assertBatch(cards, name) {
  assert.equal(cards.length, 100, name + ' must contain exactly 100 questions');
  assert.doesNotThrow(() => validateBatch(cards), name + ' must pass runtime bank validation');
  assert.equal(cards.filter(q => q.category === 'iran_football').length, 50, name + ' Iran distribution');
  assert.equal(cards.filter(q => q.category === 'europe_football').length, 50, name + ' Europe distribution');
  assert.equal(cards.filter(q => q.difficulty === 'easy').length, 50, name + ' easy distribution');
  assert.equal(cards.filter(q => q.difficulty === 'medium').length, 40, name + ' medium distribution');
  assert.equal(cards.filter(q => q.difficulty === 'hard').length, 10, name + ' hard distribution');
  assert.equal(new Set(cards.map(q => q.key)).size, cards.length, name + ' unique keys');
  assert.equal(new Set(cards.map(q => normalize(q.questionText))).size, cards.length, name + ' unique prompts');
  assert.ok(cards.every(q => q.source.startsWith('https://')), name + ' HTTPS sources');
  assert.ok(cards.every(q => trusted.has(new URL(q.source).hostname.replace('www.', ''))), name + ' trusted sources');
  assert.ok(cards.every(q => q.options.length === 4 && new Set(q.options.map(normalize)).size === 4), name + ' distinct options');
  assert.ok(cards.every(q => ['A', 'B', 'C', 'D'].includes(q.correctOption)), name + ' valid answer key');
  assert.ok(cards.every(q => !['women', 'futsal', 'فوتبال زنان', 'فوتسال'].some(term => JSON.stringify(q).toLowerCase().includes(term))), name + ' excludes women and futsal');
  assert.ok(cards.every(q => !prohibitedKeys.has(q.key)), name + ' excludes prohibited historical final prompts');
  assert.ok(cards.every(q => !(q.questionText.includes('فینال') && (q.questionText.includes('با چه نتیجه') || q.questionText.includes('گل طلایی') || q.questionText.includes('گل قهرمانی')))), name + ' excludes historical final-result and decisive-goal prompts');
}

test('all available 100-question segments contain valid, distinct men’s football questions', () => {
  assert.ok(batches.length >= 2, 'at least the first two segments must exist');
  const allKeys = new Set();
  const allPrompts = new Set();
  const priorKeys = new Set(priorCards.map(q => q.key));
  const priorPrompts = new Set(priorCards.map(q => normalize(q.questionText)));

  for (const { name, cards } of batches) {
    assertBatch(cards, name);
    for (const q of cards) {
      const prompt = normalize(q.questionText);
      assert.ok(!priorKeys.has(q.key), name + ' key collides with pilot: ' + q.key);
      assert.ok(!priorPrompts.has(prompt), name + ' prompt collides with pilot: ' + q.key);
      assert.ok(!allKeys.has(q.key), 'cross-batch key collision: ' + q.key);
      assert.ok(!allPrompts.has(prompt), 'cross-batch prompt collision: ' + q.key);
      allKeys.add(q.key);
      allPrompts.add(prompt);
    }
  }
});
