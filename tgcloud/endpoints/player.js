import { EndpointError, tasks } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import player from '../lib/application/player.js';

export default endpoint((db, input, ctx) => player(db, input, ctx, {
  scheduleQuiz: (userId, deadline) => tasks.enqueue('finalizeDailyQuiz', { userId }, { at: Math.ceil(deadline / 1000) }),
}), getDatabase, EndpointError);
