import { RequestError, requireId } from './auth.js';
import { promptKey } from './questionBank.js';
import { SCORE_VALUES } from './scoring.js';

const categories = ['iran_football', 'europe_football', 'football_knowledge'];
export const options = ['A', 'B', 'C', 'D'];

export async function createQuestion(db, { category, difficulty, createdBy }) {
  if (!categories.includes(category) || !Object.hasOwn(SCORE_VALUES, difficulty)) {
    throw new RequestError('INVALID_INPUT', 'Invalid category or difficulty');
  }
  const row = await db.get(
    `INSERT INTO questions (category, difficulty, status, created_by, created_at, updated_at)
     VALUES (:category, :difficulty, 'draft', :createdBy, :now, :now) RETURNING question_id`,
    { ':category': category, ':difficulty': difficulty, ':createdBy': createdBy, ':now': Date.now() },
  );
  return row.question_id;
}

export async function reviewQuestion(db, questionId, versionId, status) {
  requireId(questionId);
  requireId(versionId);
  if (status !== 'approved' && status !== 'rejected') {
    throw new RequestError('INVALID_INPUT', 'Invalid review status');
  }
  const result = await db.run(
    `UPDATE questions SET status = :status, approved_version_id = :approved, updated_at = :now
     WHERE question_id = :questionId AND :versionId = (
       SELECT version_id FROM question_versions WHERE question_id = :questionId
       ORDER BY version_number DESC LIMIT 1
     )`,
    {
      ':questionId': questionId, ':versionId': versionId, ':status': status,
      ':approved': status === 'approved' ? versionId : null, ':now': Date.now(),
    },
  );
  if (!result.rowsAffected) throw new RequestError('INVALID_INPUT', 'Review the latest question version');
}

export async function createQuestionVersion(db, input) {
  const questionId = requireId(input.questionId);
  const { correctOption } = input;
  const fields = ['questionText', 'optionA', 'optionB', 'optionC', 'optionD', 'explanation', 'source'];
  const values = fields.map(field => typeof input[field] === 'string' ? input[field].trim() : '');
  const [questionText, optionA, optionB, optionC, optionD, explanation, source] = values;
  if (values.some(value => !value || value.length > 2000) || !options.includes(correctOption) ||
      new Set([optionA, optionB, optionC, optionD].map(promptKey)).size !== 4 || !/^https?:\/\/[^\s]+$/i.test(source)) {
    throw new RequestError('INVALID_INPUT', 'Provide a complete question, distinct options and a source link');
  }
  const row = await db.get(
    `INSERT INTO question_versions
       (question_id, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, source, version_number, created_at)
     SELECT q.question_id, :text, :a, :b, :c, :d, :correct, :explanation, :source,
       COALESCE((SELECT MAX(version_number) FROM question_versions WHERE question_id = q.question_id), 0) + 1, :now
     FROM questions q WHERE q.question_id = :questionId AND q.bank_key IS NULL RETURNING version_id`,
    {
      ':questionId': questionId, ':text': questionText, ':a': optionA, ':b': optionB, ':c': optionC, ':d': optionD,
      ':correct': correctOption, ':explanation': explanation, ':source': source, ':now': Date.now(),
    },
  );
  if (!row) throw new RequestError('NOT_FOUND', 'Question not found');
  await reviewQuestion(db, questionId, row.version_id, 'approved');
  return { versionId: row.version_id };
}

export async function listQuestions(db, { search = '', offset = 0 } = {}) {
  if(typeof search !== 'string' || search.length > 100 || !Number.isSafeInteger(offset) || offset < 0)
    throw new RequestError('INVALID_INPUT','Invalid search');
  return db.all(`
    SELECT q.question_id, q.category, q.difficulty, q.bank_template,
      CASE WHEN qv.version_id IS DISTINCT FROM q.approved_version_id AND q.status = 'approved'
        THEN 'draft' ELSE q.status END AS status,
      qv.version_id, qv.question_text, qv.option_a, qv.option_b, qv.option_c, qv.option_d,
      qv.correct_option, qv.explanation, qv.source
    FROM questions q
    LEFT JOIN question_versions qv ON qv.version_id = (
      SELECT version_id FROM question_versions WHERE question_id = q.question_id ORDER BY version_number DESC LIMIT 1
    )
    WHERE COALESCE(qv.question_text,'') LIKE :term OR CAST(q.question_id AS TEXT) = :id
    ORDER BY q.question_id DESC LIMIT 51 OFFSET :offset`, { ':term': '%'+search.trim()+'%', ':id':search.trim(), ':offset':offset });
}

export async function bankStats(db) {
  return db.get(`SELECT COUNT(*) AS total,
    COUNT(CASE WHEN status = 'approved' AND category = 'iran_football' THEN 1 END) AS iran,
    COUNT(CASE WHEN status = 'approved' AND category = 'europe_football' THEN 1 END) AS europe,\n    COUNT(CASE WHEN status = 'approved' AND category = 'football_knowledge' THEN 1 END) AS knowledge,
    COUNT(CASE WHEN status = 'approved' AND bank_key IS NOT NULL THEN 1 END) AS generated,
    MAX(CASE WHEN bank_key IS NOT NULL THEN updated_at END) AS latest FROM questions`);
}

export async function getApprovedQuestions(db) {
  return db.all(`
    SELECT q.question_id, q.category, q.difficulty, qv.version_id, qv.question_text
    FROM questions q JOIN question_versions qv ON qv.version_id = q.approved_version_id
    WHERE q.status = 'approved' AND qv.question_id = q.question_id
    ORDER BY q.question_id DESC`);
}
