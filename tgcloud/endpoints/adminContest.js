import { EndpointError } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import adminContest from '../lib/application/adminContest.js';

export default endpoint(adminContest, getDatabase, EndpointError);
