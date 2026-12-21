import { validateCard } from './questionFactory.js';

export function promptKey(text) {
  return text.normalize('NFKC').replaceAll('ي','ی').replaceAll('ك','ک').replace(/[\s\u200c]/g,'').toLowerCase();
}

export function validateBatch(cards) {
  const keys = new Set(), prompts = new Set();
  for (const q of cards) {
    validateCard(q);
    const prompt = promptKey(q.questionText);
    if (keys.has(q.key) || prompts.has(prompt)) throw Error('Duplicate question '+q.key);
    keys.add(q.key);
    prompts.add(prompt);
  }
}

// All three statements share a transaction. The new version becomes visible
// only after insertion; existing games keep their original version_id.
async function installBatch(db, cards, now, guard) {
  const bindings = { ':now':now, ...guard?.bindings };
  const allowed = guard?.sql ?? 'TRUE';
  const rows = cards.map((q,i) => {
    const values = [q.key,q.template,promptKey(q.questionText),q.category,q.difficulty,q.questionText,
      ...q.options,q.correctOption,q.explanation,q.source];
    return '('+values.map((value,j)=>{
      const key = ':p'+i+'_'+j;
      bindings[key] = value;
      return key;
    }).join(',')+')';
  });
  const input = 'WITH incoming(k, tpl, prompt, cat, level_name, body, a, b, c, d, answer, detail, url) AS (VALUES '+rows.join(',')+') ';
  const [, versions] = await db.transaction([
    { sql: input+`INSERT INTO questions (bank_key, bank_template, bank_prompt, category, difficulty, created_by, created_at, updated_at, status)
      SELECT k,tpl,prompt,cat,level_name,0,:now,:now,'draft' FROM incoming WHERE ${allowed}
        AND NOT EXISTS (SELECT 1 FROM questions other WHERE other.bank_prompt = incoming.prompt AND other.bank_key <> incoming.k)
      ON CONFLICT (bank_key) DO UPDATE SET bank_prompt = excluded.bank_prompt,
        bank_template = excluded.bank_template, difficulty = excluded.difficulty
      WHERE questions.status <> 'rejected' AND questions.category = excluded.category`, bindings },
    { sql: input+`INSERT INTO question_versions (question_id, question_text, option_a, option_b, option_c, option_d,
        correct_option, explanation, source, version_number, created_at)
      SELECT q.question_id, i.body, i.a, i.b, i.c, i.d, i.answer, i.detail, i.url,
        COALESCE(old.version_number,0)+1, :now
      FROM incoming i JOIN questions q ON q.bank_key = i.k AND q.category = i.cat AND q.bank_prompt = i.prompt
      LEFT JOIN question_versions old ON old.version_id = (
        SELECT version_id FROM question_versions WHERE question_id = q.question_id ORDER BY version_number DESC LIMIT 1)
      WHERE ${allowed} AND q.status <> 'rejected' AND (old.version_id IS NULL OR
        (old.question_text,old.option_a,old.option_b,old.option_c,old.option_d,old.correct_option,old.explanation,old.source)
        <> (i.body,i.a,i.b,i.c,i.d,i.answer,i.detail,i.url))`, bindings },
    { sql: input+`UPDATE questions AS q SET status = 'approved', updated_at = :now,
        approved_version_id = (SELECT version_id FROM question_versions WHERE question_id = q.question_id ORDER BY version_number DESC LIMIT 1)
      WHERE ${allowed} AND EXISTS (SELECT 1 FROM incoming WHERE k = q.bank_key AND cat = q.category AND prompt = q.bank_prompt) AND q.status <> 'rejected'
        AND (q.status <> 'approved' OR q.approved_version_id IS DISTINCT FROM
          (SELECT version_id FROM question_versions WHERE question_id = q.question_id ORDER BY version_number DESC LIMIT 1))`, bindings },
  ]);
  return versions.rowsAffected;
}

export async function publishCards(db, cards, now = Date.now(), guard) {
  validateBatch(cards);
  let changed = 0;
  for(let i=0;i<cards.length;i+=100) changed += await installBatch(db,cards.slice(i,i+100),now,guard);
  return changed;
}
