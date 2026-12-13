import { EndpointError } from 'sdk';
import { getDatabase } from '../lib/storage.js';
import { endpoint, requireId, requireUser, RequestError } from '../lib/auth.js';
import { getOrCreateUser } from '../lib/db.js';
import { options } from '../lib/questions.js';
import * as T from '../lib/topicChallenges.js';

export default endpoint(async (db, input, ctx) => {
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
}, getDatabase, EndpointError);
