import { EndpointError } from 'sdk';
import { getDatabase } from '../lib/storage.js';
import { endpoint, requireAdmin, requireId, RequestError } from '../lib/auth.js';
import * as T from '../lib/topicChallenges.js';

export default endpoint(async (db, input, ctx) => {
  const adminId = await requireAdmin(db, ctx);
  const { action } = input;
  switch (action) {
    case 'list': return { challenges: await T.listChallenges(db) };
    case 'create': {
      const { challengeDate, category } = input;
      const ch = await T.getOrCreateChallenge(db, challengeDate, category, adminId);
      return { challengeId: ch.challenge_id };
    }
    case 'set_items': {
      await T.setItems(db, input.challengeId, input.items);
      return { ok: true };
    }
    case 'publish': {
      await T.publishChallenge(db, input.challengeId);
      return { ok: true };
    }
    case 'void_item': {
      const itemId = requireId(input.itemId);
      const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
      if (!reason) throw new RequestError('INVALID_INPUT', 'Provide a reason for voiding the item');
      await T.voidItem(db, itemId, adminId, reason);
      return { ok: true };
    }
    default: throw new RequestError('INVALID_INPUT','Unknown action');
  }
}, getDatabase, EndpointError);
