import { EndpointError } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import adminQuestions from '../lib/application/adminQuestions.js';

export default endpoint(adminQuestions, getDatabase, EndpointError);
