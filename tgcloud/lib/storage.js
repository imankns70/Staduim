import { fetch, kv } from 'sdk';
import { createNeonDatabase, NEON_CONFIG_KEY } from './neon.js';

export function getDatabase() {
  return createNeonDatabase(fetch, () => kv.get(NEON_CONFIG_KEY, { consistent: true }));
}
