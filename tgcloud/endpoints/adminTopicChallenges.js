import { EndpointError } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import adminTopicChallenges from '../lib/application/adminTopicChallenges.js';

export default endpoint(adminTopicChallenges, getDatabase, EndpointError);
