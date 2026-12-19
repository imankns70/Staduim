import { EndpointError } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import topicChallenges from '../lib/application/topicChallenges.js';

export default endpoint(topicChallenges, getDatabase, EndpointError);
