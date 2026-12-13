import { finalizeDailyQuizzes } from '../lib/dailyQuizAttempts.js';
import { reconcileClosedSubmissions } from '../lib/scoreLedger.js';
import { getDatabase } from '../lib/storage.js';
import { requireId } from '../lib/auth.js';

export default async function (input = {}) {
  const userId = input.userId == null ? null : requireId(input.userId);
  const db = getDatabase();
  const finalized = await finalizeDailyQuizzes(db, userId);
  const now = Date.now();
  await reconcileClosedSubmissions(db, 0, now, now, { includeTimed: true, limit: 50, userId });
  return { finalized };
}
