import { getDatabase } from '../lib/storage.js';
import finalizeDailyQuiz from '../lib/application/finalizeDailyQuiz.js';

export default (input = {}) => finalizeDailyQuiz(getDatabase(), input);
