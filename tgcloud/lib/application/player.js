import { requireId, requireUser, RequestError } from '../auth.js';
import { getOrCreateUser, getUserProfile } from '../db.js';
import { todayForPlayer, submitAnswers } from '../contests.js';
import { contestResult } from '../scoreLedger.js';
import { dailyQuizToday, quizResult } from '../dailyQuiz.js';
import { finalizeDailyQuizzes, saveDailyQuizAnswer, startDailyQuiz } from '../dailyQuizAttempts.js';

export default async function player(db, input, ctx, { scheduleQuiz } = {}) {
  const userId = requireUser(ctx);
  const { action, contestId, answers } = input;
  if (['get_today', 'daily_quiz', 'quiz_start', 'submit', 'profile'].includes(action)) {
    await getOrCreateUser(db, userId, ctx.initData.user);
  }
  switch (action) {
    case 'get_today': return todayForPlayer(db, userId);
    case 'daily_quiz': return dailyQuizToday(db, userId);
    case 'quiz_start': {
      const deadline = await startDailyQuiz(db, userId, contestId, input.requestKey);
      if (deadline !== null) {
        try {
          await scheduleQuiz?.(userId, deadline);
        } catch {
          console.warn('Quiz deadline task could not be queued. The expiry sweep will retry.');
        }
      }
      const state = await dailyQuizToday(db, userId);
      if (!state.attempt && !state.submission) throw new RequestError('CONTEST_CLOSED', 'Quiz is not available');
      return state;
    }
    case 'quiz_save': return saveDailyQuizAnswer(db, userId, input);
    case 'quiz_finish':
      await finalizeDailyQuizzes(db, userId, requireId(input.runId));
      return quizResult(db, userId, input.runId);
    case 'quiz_result': return quizResult(db, userId, input.runId);
    case 'submit': return submitAnswers(db, userId, contestId, answers);
    case 'get_result': return contestResult(db, userId, contestId);
    case 'profile': return { user: await getUserProfile(db, userId) };
    case 'set_alias': {
      const alias = typeof input.alias === 'string' ? input.alias.trim() : '';
      if (!alias || alias.length > 40) throw new RequestError('INVALID_INPUT', 'Choose a name up to 40 characters');
      await getOrCreateUser(db, userId, ctx.initData.user);
      await db.run('UPDATE users SET display_name = :alias WHERE user_id = :id', { ':alias': alias, ':id': userId });
      return { user: await getUserProfile(db, userId) };
    }
    default: throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}
