import { requireAdmin, RequestError } from '../auth.js';
import { bankStats, createQuestion, reviewQuestion, createQuestionVersion, listQuestions, getApprovedQuestions } from '../questions.js';

export default async function adminQuestions(db, input, ctx) {
  const adminId = await requireAdmin(db, ctx);
  switch (input.action) {
    case 'create': return { questionId: await createQuestion(db, { ...input, createdBy: adminId }) };
    case 'add_version': return createQuestionVersion(db, input);
    case 'update':
      await reviewQuestion(db, input.questionId, input.versionId, input.status);
      return { ok: true };
    case 'list': {
      const [rows,stats] = await Promise.all([listQuestions(db,input),bankStats(db)]);
      return { questions:rows.slice(0,50), hasMore:rows.length>50, stats };
    }
    case 'list_approved': return { questions: await getApprovedQuestions(db) };
    default: throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}
