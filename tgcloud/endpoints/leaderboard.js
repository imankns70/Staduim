import { EndpointError } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import leaderboard from '../lib/application/leaderboard.js';

export default endpoint(leaderboard, getDatabase, EndpointError);
