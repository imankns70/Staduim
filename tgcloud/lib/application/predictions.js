import { requireId, requireUser, RequestError } from '../auth.js';
import { getOrCreateUser } from '../db.js';
import { getPredictionResult } from '../predictionResults.js';
import { listPredictions, predictionSchedule, setFavorite, submitPrediction } from '../predictions.js';

export default async function predictions(db, input, ctx) {
  const userId = requireUser(ctx);
  switch (input.action) {
    case 'list':
      return listPredictions(db, userId);
    case 'schedule':
      return predictionSchedule(db, userId, input);
    case 'calendar':
      return predictionSchedule(db, userId, {}, true);
    case 'favorite':
      await getOrCreateUser(db, userId, ctx.initData.user);
      return setFavorite(db, userId, input);
    case 'submit':
      await getOrCreateUser(db, userId, ctx.initData.user);
      return submitPrediction(db, userId, input);
    case 'get_result':
      return getPredictionResult(db, userId, requireId(input.roundId));
    case 'review':
      return getPredictionResult(db, userId, requireId(input.roundId), Date.now(), true);
    default:
      throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}
