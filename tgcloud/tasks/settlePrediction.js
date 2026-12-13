import { getDatabase } from '../lib/storage.js';
import { settlePredictionRound } from '../lib/predictionResults.js';

export default async function (input) {
  return settlePredictionRound(getDatabase(), input ?? {});
}
