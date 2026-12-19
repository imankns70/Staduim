import { requireAdmin, RequestError } from '../auth.js';
import { createQuestion, reviewQuestion, createQuestionVersion, listQuestions, getApprovedQuestions } from '../questions.js';

export default async function adminQuestions(db, input, ctx) {
  const adminId = await requireAdmin(db, ctx);
  switch (input.action) {
    case 'create': return { questionId: await createQuestion(db, { ...input, createdBy: adminId }) };
    case 'add_version': return createQuestionVersion(db, input);
    case 'update':
      await reviewQuestion(db, input.questionId, input.versionId, input.status);
      return { ok: true };
    case 'list': return { questions: await listQuestions(db) };
    case 'list_approved': return { questions: await getApprovedQuestions(db) };
    default: throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}
