import { getDatabase } from '../lib/storage.js';
import managePredictionMatch from '../lib/application/managePredictionMatch.js';

export default (input = {}) => managePredictionMatch(getDatabase(), input);
