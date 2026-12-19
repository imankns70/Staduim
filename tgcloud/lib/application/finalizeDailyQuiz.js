import { finalizeDailyQuizzes } from '../dailyQuizAttempts.js';
import { reconcileClosedSubmissions } from '../scoreLedger.js';
import { requireId } from '../auth.js';

export default async function finalizeDailyQuiz(db, input = {}) {
  const userId = input.userId == null ? null : requireId(input.userId);
  const finalized = await finalizeDailyQuizzes(db, userId);
  const now = Date.now();
  await reconcileClosedSubmissions(db, 0, now, now, { includeTimed: true, limit: 50, userId });
  return { finalized };
}
