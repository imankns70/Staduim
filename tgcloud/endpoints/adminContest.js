import { EndpointError } from 'sdk';
import { getDatabase } from '../lib/storage.js';
import { endpoint, requireAdmin, RequestError } from '../lib/auth.js';
import {
  createContest, addContestItems, publishContest, closeContest, listContests,
  getContest, getItems, getScoringItems, contestSummary, voidContestItem,
} from '../lib/contests.js';

export default endpoint(async (db, input, ctx) => {
  const adminId = await requireAdmin(db, ctx);
  const { contestId } = input;
  switch (input.action) {
    case 'create': return createContest(db, input.contestDate, adminId);
    case 'add_items':
      await addContestItems(db, contestId, input.items);
      return { ok: true };
    case 'publish':
      await publishContest(db, contestId);
      return { ok: true };
    case 'close':
      await closeContest(db, contestId);
      return { ok: true };
    case 'list': return { contests: await listContests(db) };
    case 'get_with_answers': {
      const contest = await getContest(db, contestId);
      const scores = await getScoringItems(db, contestId);
      const items = (await getItems(db, contestId)).map((item, index) => ({ ...item, ...scores[index] }));
      return { contest: contestSummary(contest), items };
    }
    case 'void_question':
      await voidContestItem(db, contestId, input.itemId, input.reason, adminId);
      return { ok: true };
    default: throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}, getDatabase, EndpointError);
