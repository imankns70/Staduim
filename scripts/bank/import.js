import { readFile } from 'node:fs/promises';
import { createNeonDatabase } from '../../tgcloud/lib/neon.js';
import { publishCards } from '../../tgcloud/lib/questionBank.js';

const path = process.argv[2] || new URL('../../data/questions/bank.jsonl',import.meta.url);
const body = (await readFile(path,'utf8')).trim();
const cards = body.startsWith('[') ? JSON.parse(body) : body.split(/\r?\n/).map(line=>JSON.parse(line));
if (!Array.isArray(cards) || !cards.length) throw Error('Empty question bank');
const url = process.env.DATABASE_URL;
if (!url) throw Error('Set DATABASE_URL for the intended Neon database');

const generation = process.env.QUESTION_BANK_GENERATION || 'rebuild-2026-12';
const strictNew = process.env.QUESTION_BANK_STRICT === '1';
const requireMetadata = strictNew || process.env.QUESTION_BANK_REQUIRE_METADATA === '1';
const db = createNeonDatabase(fetch,()=>url);
const changed = await publishCards(db,cards,Date.now(),{
  generation, strictNew, requireMetadata, batchSize: 200,
});
console.log('Published versions:',changed,'of',cards.length);
console.log('Generation:',generation,'Strict additive import:',strictNew);
