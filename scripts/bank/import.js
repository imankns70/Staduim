import { readFile } from 'node:fs/promises';
import { createNeonDatabase } from '../../tgcloud/lib/neon.js';
import { publishCards } from '../../tgcloud/lib/questionBank.js';

const path = process.argv[2] || new URL('../../data/questions/bank.jsonl',import.meta.url);
const body = (await readFile(path,'utf8')).trim();
const cards = body.startsWith('[') ? JSON.parse(body) : body.split(/\r?\n/).map(line=>JSON.parse(line));
if (!Array.isArray(cards) || !cards.length) throw Error('Empty question bank');
const url = process.env.DATABASE_URL;
if (!url) throw Error('Set DATABASE_URL for the intended Neon database');
const db = createNeonDatabase(fetch,()=>url);
console.log('Published versions:',await publishCards(db,cards),'of',cards.length);
