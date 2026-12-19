import { EndpointError } from 'sdk';
import { endpoint } from '../lib/auth.js';
import { getDatabase } from '../lib/storage.js';
import predictions from '../lib/application/predictions.js';

export default endpoint(predictions, getDatabase, EndpointError);
