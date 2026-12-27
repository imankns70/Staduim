import { validateCard } from './questionFactory.js';

const topicFamilies = new Set([
  'players', 'coaches', 'clubs', 'national_teams', 'tournaments', 'football_history', 'football_laws',
]);

export function promptKey(text) {
  return text.normalize('NFKC').replaceAll('ي','ی').replaceAll('ك','ک').replace(/[\s\u200c]/g,'').toLowerCase();
}

export function validateBatch(cards, { requireMetadata = false } = {}) {
  const keys = new Set(), prompts = new Set(), facts = new Set();
  for (const q of cards) {
    validateCard(q);
    const prompt = promptKey(q.questionText);
    if (keys.has(q.key) || prompts.has(prompt)) throw Error('Duplicate question '+q.key);
    keys.add(q.key);
    prompts.add(prompt);

    const hasMetadata = q.factKey !== undefined || q.topicFamily !== undefined || q.topicTags !== undefined;
    if (requireMetadata || hasMetadata) {
      if (typeof q.factKey !== 'string' || !/^[a-z0-9][a-z0-9:_-]{2,159}$/.test(q.factKey) ||
          !topicFamilies.has(q.topicFamily) || !Array.isArray(q.topicTags) ||
          q.topicTags.length < 1 || q.topicTags.length > 8 ||
          q.topicTags.some(tag => typeof tag !== 'string' || !/^[a-z0-9_-]{2,40}$/.test(tag)) ||
          facts.has(q.factKey)) {
        throw Error('Invalid topic metadata '+q.key);
      }
      facts.add(q.factKey);
    }
  }
}

function normalizeOptions(value) {
  if (!value) return {};
  if (Object.hasOwn(value, 'sql') || Object.hasOwn(value, 'bindings')) return { guard: value };
  return value;
}

// A whole package is installed in one transaction. The temporary CHECK guard
// makes a partial key/version/metadata match abort the entire package.
async function installBatch(db, cards, now, options) {
  const guard = options.guard;
  const allowed = guard?.sql ?? 'TRUE';
  const strictNew = options.strictNew === true;
  const generation = options.generation ?? 'local-seed';
  const batchKey = cards[0].key + '|' + cards[cards.length - 1].key + '|' + cards.length;
  const bindings = { ':now': now, ...guard?.bindings };
  const rows = cards.map((q,i) => {
    const values = [
      q.key, q.template, promptKey(q.questionText), q.category, q.difficulty, q.questionText,
      ...q.options, q.correctOption, q.explanation, q.source,
      q.factKey ?? null, q.topicFamily ?? null, JSON.stringify(q.topicTags ?? []), generation,
    ];
    return '('+values.map((value,j)=>{
      const key = ':p'+i+'_'+j;
      bindings[key] = value;
      return key;
    }).join(',')+')';
  });
  const input = 'WITH incoming(k, tpl, prompt, cat, level_name, body, a, b, c, d, answer, detail, url, fact_key, topic_family, topic_tags, generation) AS (VALUES '+rows.join(',')+') ';
  const validationBindings = { ...bindings, ':expected': cards.length, ':batchKey': batchKey };
  delete validationBindings[':now'];
  const conflict = strictNew
    ? 'ON CONFLICT (bank_key) DO NOTHING'
    : `ON CONFLICT (bank_key) DO UPDATE SET bank_prompt = excluded.bank_prompt,
        bank_template = excluded.bank_template, difficulty = excluded.difficulty
      WHERE questions.status IN ('draft', 'approved') AND questions.category = excluded.category`;
  const versionCondition = strictNew
    ? 'old.version_id IS NULL'
    : `(old.version_id IS NULL OR
        (old.question_text,old.option_a,old.option_b,old.option_c,old.option_d,old.correct_option,old.explanation,old.source)
        <> (i.body,i.a,i.b,i.c,i.d,i.answer,i.detail,i.url))`;

  const results = await db.transaction([
    { sql: `CREATE TEMP TABLE IF NOT EXISTS question_bank_import_guard (
        batch_key TEXT PRIMARY KEY, valid INTEGER NOT NULL CHECK (valid = 1)
      )` },
    { sql: 'DELETE FROM question_bank_import_guard WHERE batch_key = :batchKey', bindings: { ':batchKey': batchKey } },
    { sql: input+`INSERT INTO questions (bank_key, bank_template, bank_prompt, category, difficulty, created_by, created_at, updated_at, status)
      SELECT k,tpl,prompt,cat,level_name,0,:now,:now,'draft' FROM incoming WHERE ${allowed}
        AND NOT EXISTS (SELECT 1 FROM questions other WHERE other.bank_prompt = incoming.prompt AND other.bank_key <> incoming.k)
      ${conflict}`, bindings },
    { sql: input+`INSERT INTO question_versions (question_id, question_text, option_a, option_b, option_c, option_d,
        correct_option, explanation, source, version_number, created_at)
      SELECT q.question_id, i.body, i.a, i.b, i.c, i.d, i.answer, i.detail, i.url,
        COALESCE(old.version_number,0)+1, :now
      FROM incoming i JOIN questions q ON q.bank_key = i.k AND q.category = i.cat AND q.bank_prompt = i.prompt
      LEFT JOIN question_versions old ON old.version_id = (
        SELECT version_id FROM question_versions WHERE question_id = q.question_id ORDER BY version_number DESC LIMIT 1)
      WHERE ${allowed} AND q.status IN ('draft', 'approved') AND ${versionCondition}`, bindings },
    { sql: input+`UPDATE questions AS q SET status = 'approved', updated_at = :now,
        approved_version_id = (SELECT version_id FROM question_versions WHERE question_id = q.question_id ORDER BY version_number DESC LIMIT 1)
      WHERE ${allowed} AND EXISTS (SELECT 1 FROM incoming WHERE k = q.bank_key AND cat = q.category AND prompt = q.bank_prompt)
        AND q.status IN ('draft', 'approved') AND (q.status <> 'approved' OR q.approved_version_id IS DISTINCT FROM
          (SELECT version_id FROM question_versions WHERE question_id = q.question_id ORDER BY version_number DESC LIMIT 1))`, bindings },
    { sql: input+`INSERT INTO question_bank_metadata
        (question_id, generation, topic_family, fact_key, topic_tags, created_at)
      SELECT q.question_id, i.generation, i.topic_family, i.fact_key, i.topic_tags, :now
      FROM incoming i JOIN questions q ON q.bank_key = i.k AND q.category = i.cat AND q.bank_prompt = i.prompt
      WHERE i.fact_key IS NOT NULL AND i.topic_family IS NOT NULL AND q.status = 'approved'
      ON CONFLICT (question_id) DO NOTHING`, bindings },
    { sql: input+`INSERT INTO question_bank_import_guard (batch_key, valid)
      SELECT :batchKey, CASE WHEN COUNT(*) IN (0, :expected) THEN 1 ELSE 0 END
      FROM incoming i
      JOIN questions q ON q.bank_key = i.k AND q.category = i.cat AND q.bank_prompt = i.prompt
      JOIN question_versions v ON v.version_id = q.approved_version_id AND v.question_id = q.question_id
      WHERE q.status = 'approved'
        AND (v.question_text,v.option_a,v.option_b,v.option_c,v.option_d,v.correct_option,v.explanation,v.source)
          = (i.body,i.a,i.b,i.c,i.d,i.answer,i.detail,i.url)
        AND (i.fact_key IS NULL OR EXISTS (
          SELECT 1 FROM question_bank_metadata m WHERE m.question_id = q.question_id
            AND m.fact_key = i.fact_key AND m.topic_family = i.topic_family
            AND m.topic_tags = i.topic_tags AND m.generation = i.generation
        ))
      ON CONFLICT (batch_key) DO UPDATE SET valid = excluded.valid`, bindings: validationBindings },
    { sql: 'DELETE FROM question_bank_import_guard WHERE batch_key = :batchKey', bindings: { ':batchKey': batchKey } },
  ]);
  return results[3].rowsAffected;
}

export async function publishCards(db, cards, now = Date.now(), inputOptions) {
  const options = normalizeOptions(inputOptions);
  validateBatch(cards, { requireMetadata: options.requireMetadata === true });
  const batchSize = options.batchSize ?? 200;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 200) {
    throw Error('Invalid question batch size');
  }
  let changed = 0;
  for (let i=0;i<cards.length;i+=batchSize) {
    changed += await installBatch(db,cards.slice(i,i+batchSize),now,options);
  }
  return changed;
}
