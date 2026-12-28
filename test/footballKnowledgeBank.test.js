import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { validateBatch } from '../tgcloud/lib/questionBank.js';

const directory = new URL('../data/questions/', import.meta.url);
const files = readdirSync(directory).filter(name => /^football-knowledge-v\d+\.jsonl$/.test(name)).sort();
const cards = files.flatMap(name => readFileSync(new URL(name, directory), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line)));

test('football knowledge bank contains unique, valid, sourced cards', () => {
  assert.ok(cards.length >= 300);
  assert.ok(cards.length <= 500);
  validateBatch(cards);
  assert.ok(cards.every(card => card.category === 'football_knowledge'));
  assert.ok(cards.every(card => !card.template.startsWith('pair-')));
  assert.ok(cards.every(card => /^https:\/\//.test(card.source)));
});

test('football knowledge bank stays within the approved subject quotas', () => {
  const count = (...prefixes) => cards.filter(card => prefixes.includes(card.key.split(':')[2])).length;
  assert.ok(count('law') <= 200);
  assert.ok(count('worldcup') <= 150);
  assert.ok(count('clubs') <= 100);
  assert.ok(count('record', 'records') <= 50);
});
