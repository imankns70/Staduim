import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPhaseOneSqlite } from '../scripts/localSqlite.js';
import { publishCards } from '../tgcloud/lib/questionBank.js';

const sample = (overrides = {}) => ({
  key: 'rb26-ir-player-sample',
  template: 'player-international-debut',
  category: 'iran_football',
  difficulty: 'easy',
  questionText: 'این بازیکن نخستین بازی ملی خود را در چه سالی انجام داد؟',
  options: ['۲۰۱۰', '۲۰۱۱', '۲۰۱۲', '۲۰۱۳'],
  correctOption: 'A',
  explanation: 'منبع رسمی سال ۲۰۱۰ را ثبت کرده است.',
  source: 'https://www.the-afc.com/en/',
  factKey: 'player:sample:international_debut_year',
  topicFamily: 'players',
  topicTags: ['players', 'iran_national_team', 'international_debut'],
  ...overrides,
});

test('strict bank import stores topic metadata and is safely idempotent', async () => {
  const { sqlite, db } = await openPhaseOneSqlite();
  try {
    const cards = [sample()];
    const options = { generation: 'rebuild-2026-12', strictNew: true, requireMetadata: true };
    assert.equal(await publishCards(db, cards, 1000, options), 1);

    const row = await db.get(`
      SELECT q.status, qv.version_number, m.generation, m.topic_family, m.fact_key, m.topic_tags
      FROM questions q
      JOIN question_versions qv ON qv.version_id = q.approved_version_id
      JOIN question_bank_metadata m ON m.question_id = q.question_id
      WHERE q.bank_key = :key
    `, { ':key': cards[0].key });
    assert.equal(row.status, 'approved');
    assert.equal(row.version_number, 1);
    assert.equal(row.generation, 'rebuild-2026-12');
    assert.equal(row.topic_family, 'players');
    assert.equal(row.fact_key, cards[0].factKey);
    assert.deepEqual(JSON.parse(row.topic_tags), cards[0].topicTags);

    assert.equal(await publishCards(db, cards, 2000, options), 0);
    assert.equal(await db.get('SELECT COUNT(*) AS total FROM question_versions').then(x => x.total), 1);
  } finally {
    sqlite.close();
  }
});

test('strict bank import rolls back the complete batch when a key would overwrite a question', async () => {
  const { sqlite, db } = await openPhaseOneSqlite();
  try {
    const options = { generation: 'rebuild-2026-12', strictNew: true, requireMetadata: true };
    const original = sample();
    await publishCards(db, [original], 1000, options);
    const changed = sample({
      questionText: 'این بازیکن نخستین گل ملی خود را در چه سالی زد؟',
      factKey: 'player:sample:first_international_goal_year',
    });
    await assert.rejects(() => publishCards(db, [changed], 2000, options));
    const state = await db.get(`
      SELECT q.status, qv.question_text, COUNT(v.version_id) AS versions
      FROM questions q
      JOIN question_versions qv ON qv.version_id = q.approved_version_id
      JOIN question_versions v ON v.question_id = q.question_id
      WHERE q.bank_key = :key
      GROUP BY q.status, qv.question_text
    `, { ':key': original.key });
    assert.equal(state.status, 'approved');
    assert.equal(state.question_text, original.questionText);
    assert.equal(state.versions, 1);
    assert.equal(await db.get('SELECT COUNT(*) AS total FROM question_bank_metadata').then(x => x.total), 1);
  } finally {
    sqlite.close();
  }
});

test('new batches require a stable fact key and topic family', async () => {
  const { sqlite, db } = await openPhaseOneSqlite();
  try {
    const invalid = sample({ factKey: undefined, topicFamily: undefined });
    await assert.rejects(() => publishCards(db, [invalid], 1000, {
      generation: 'rebuild-2026-12', strictNew: true, requireMetadata: true,
    }), /Invalid topic metadata/);
    assert.equal(await db.get('SELECT COUNT(*) AS total FROM questions').then(x => x.total), 0);
  } finally {
    sqlite.close();
  }
});
