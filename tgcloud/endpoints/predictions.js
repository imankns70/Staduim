import { EndpointError } from 'sdk';
import { endpoint, requireId, requireUser, RequestError } from '../lib/auth.js';
import { getOrCreateUser } from '../lib/db.js';
import { getPredictionResult } from '../lib/predictionResults.js';
import { listPredictions, predictionSchedule, submitPrediction } from '../lib/predictions.js';
import { getDatabase } from '../lib/storage.js';

export default endpoint(async (db, input, ctx) => {
  const userId = requireUser(ctx);
  switch (input.action) {
    case 'list':
      return listPredictions(db, userId);
    case 'schedule':
      return predictionSchedule(db, userId, input);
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
}, getDatabase, EndpointError);
