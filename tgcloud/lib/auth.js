import { verifiedUserId } from './probe.js';

export class RequestError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function requireId(id) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new RequestError('INVALID_INPUT', 'Invalid ID');
  return id;
}

export function requireUser(ctx) {
  const id = verifiedUserId(ctx);
  if (!id) throw new RequestError('USER_REQUIRED', 'Verified Telegram user required');
  return id;
}

export async function requireAdmin(db, ctx) {
  const id = requireUser(ctx);
  const user = await db.get('SELECT is_admin FROM users WHERE user_id = :id', { ':id': id });
  if (user?.is_admin !== 1) throw new RequestError('ADMIN_REQUIRED', 'Administrator required');
  return id;
}

export function endpoint(handler, getDatabase, EndpointError) {
  return async (input, ctx) => {
    try {
      return await handler(getDatabase(), input ?? {}, ctx);
    } catch (error) {
      if (error instanceof RequestError) {
        throw new EndpointError(error.message, { code: error.code });
      }
      throw error;
    }
  };
}
