import { RequestError } from './auth.js';

export const INVITE_CHANNEL_KEY = 'stadium:referral-channel';
export const INVITE_REWARDS = { membership: 10, participation: 25 };

export function referralChannel(value) {
  const id = typeof value === 'string' && /^-\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(id) && id < 0 ? id : null;
}

export async function getChannelInvite(db, bot, userId, channelId) {
  if (!channelId) throw new RequestError('UNAVAILABLE', 'The referral channel is not configured');
  const scope = { ':user': userId, ':channel': channelId };
  const read = () => db.get('SELECT url FROM channel_invite_links WHERE user_id = :user AND channel_id = :channel', scope);
  const existing = await read();
  if (existing) return existing.url;
  const created = await bot.createChatInviteLink({ chat_id: channelId, name: 'Stadium ' + userId });
  const { rowsAffected } = await db.run(
    `INSERT INTO channel_invite_links (user_id, channel_id, url) VALUES (:user, :channel, :url)
     ON CONFLICT (user_id, channel_id) DO NOTHING`,
    { ...scope, ':url': created.invite_link },
  );
  if (rowsAffected) return created.invite_link;
  try {
    await bot.revokeChatInviteLink({ chat_id: channelId, invite_link: created.invite_link });
  } catch { /* The unregistered link cannot earn rewards. */ }
  return (await read()).url;
}

function isMember(member) {
  return ['creator', 'administrator', 'member'].includes(member?.status) ||
    (member?.status === 'restricted' && member.is_member === true);
}

export function channelMembershipStatement(channelId, update, fromAcceptedUpdate = false) {
  const oldMember = update.old_chat_member;
  const newMember = update.new_chat_member;
  const user = newMember?.user;
  if (!channelId || update.chat?.id !== channelId || update.chat?.type !== 'channel' ||
      !Number.isSafeInteger(user?.id) || user.id <= 0 || user.is_bot ||
      !Number.isSafeInteger(update.date * 1000) || update.date <= 0 ||
      (!isMember(newMember) && !isMember(oldMember))) return false;
  const acquired = !isMember(oldMember) && isMember(newMember);
  const link = acquired && typeof update.invite_link?.invite_link === 'string' ? update.invite_link.invite_link : null;
  return {
    sql: `INSERT INTO channel_acquisitions (member_id, channel_id, inviter_id, joined_at)
     SELECT CAST(:member AS BIGINT), CAST(:channel AS BIGINT), l.user_id, CAST(:joined AS BIGINT)
     FROM ${fromAcceptedUpdate ? 'accepted' : '(SELECT 1) observation'} LEFT JOIN channel_invite_links l
       ON l.url = :url AND l.channel_id = :channel AND l.user_id <> :member
     ON CONFLICT (member_id) DO NOTHING`,
    bindings: { ':member': user.id, ':channel': channelId, ':joined': update.date * 1000, ':url': link },
  };
}

export async function recordChannelMembership(db, channelId, update) {
  const statement = channelMembershipStatement(channelId, update);
  return statement ? Boolean((await db.run(statement.sql, statement.bindings)).rowsAffected) : false;
}

const referredDays = `SELECT a.member_id, a.inviter_id, s.contest_date, MIN(s.submitted_at) AS earned_at
  FROM channel_acquisitions a JOIN (
    SELECT user_id, contest_date, submitted_at FROM final_submissions WHERE is_void = 0
    UNION ALL SELECT user_id, contest_date, finished_at FROM quiz_runs WHERE finished_at IS NOT NULL
  ) s ON s.user_id = a.member_id AND s.submitted_at >= a.joined_at
  WHERE a.inviter_id IS NOT NULL GROUP BY a.member_id, a.inviter_id, s.contest_date`;

export async function reconcileInviteRewards(db, start, end, now) {
  await db.run(
    `WITH recorded_days AS (${referredDays}), milestones AS (
       SELECT member_id, inviter_id, joined_at AS earned_at, 'joined' AS kind,
         CAST(:membership AS BIGINT) AS points FROM channel_acquisitions WHERE inviter_id IS NOT NULL
       UNION ALL
       SELECT member_id, inviter_id, earned_at, 'played_three_days', CAST(:participation AS BIGINT)
       FROM (
         SELECT member_id, inviter_id, earned_at,
           ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY contest_date) AS day_number
         FROM recorded_days
       ) completed WHERE day_number = 3
     )
     INSERT INTO score_ledger (user_id, source, event_type, event_key, raw_score, counted_score,
       period_start, period_end, effective_at, law_version, created_at)
     SELECT inviter_id, 'invite', kind, 'invite:' || kind || ':' || member_id, points, 0,
       earned_at, earned_at + 1, earned_at, 1, :now FROM milestones
     WHERE earned_at >= :start AND earned_at < :end AND earned_at <= :now
     ON CONFLICT (event_key) DO NOTHING`,
    { ':start': start, ':end': end, ':now': now,
      ':membership': INVITE_REWARDS.membership, ':participation': INVITE_REWARDS.participation },
  );
}

export function referralReport(db, inviterId = null, channelId = null) {
  return db.get(
    `WITH recorded_days AS (${referredDays}), participation AS (
       SELECT member_id, COUNT(*) AS days FROM recorded_days GROUP BY member_id
     )
     SELECT COUNT(*) AS "verifiedMembers",
       COUNT(CASE WHEN p.days >= 1 THEN 1 END) AS "membersWhoPlayed",
       COUNT(CASE WHEN p.days >= 3 THEN 1 END) AS "membersWhoPlayedThreeDays"
     FROM channel_acquisitions a LEFT JOIN participation p ON p.member_id = a.member_id
     WHERE a.inviter_id IS NOT NULL AND (CAST(:inviter AS BIGINT) IS NULL OR a.inviter_id = :inviter)
       AND (CAST(:channel AS BIGINT) IS NULL OR a.channel_id = :channel)`,
    { ':inviter': inviterId, ':channel': channelId },
  );
}
