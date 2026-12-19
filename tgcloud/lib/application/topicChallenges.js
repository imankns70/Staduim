import { requireId, requireUser, RequestError } from '../auth.js';
import { getOrCreateUser } from '../db.js';
import { options } from '../questions.js';
import * as T from '../topicChallenges.js';

export default async function topicChallenges(db, input, ctx) {
  const userId = requireUser(ctx);
  switch (input.action) {
    case 'get_today': {
      await getOrCreateUser(db, userId, ctx.initData.user);
      return T.getToday(db, userId);
    }
    case 'submit_answer': {
      const { itemId, selectedOption } = input;
      requireId(itemId);
      if (!options.includes(selectedOption)) throw new RequestError('INVALID_INPUT', 'Bad option');
      await getOrCreateUser(db, userId, ctx.initData.user);
      return T.submitAnswer(db, userId, itemId, selectedOption);
    }
    case 'get_result': return T.getResult(db, userId, requireId(input.challengeId));
    default: throw new RequestError('INVALID_INPUT','Unknown action');
  }
}
