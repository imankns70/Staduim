import { tehranSolarMonthStart, tehranSolarMonthEnd } from './tehranTime.js';
import { RequestError } from './auth.js';

export const INVITE_CHANNEL_KEY = 'stadium:referral-channel';
export const MONTHLY_INVITE_LIMIT = 10;
export const INVITE_REWARDS = { membership: 10, participation: 25, monthlyParticipation: 2, participationMonths: 3 };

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

export async function inviteQuota(db, userId, now) {
  const { used } = await db.get(
    `SELECT COUNT(*) AS used FROM score_ledger WHERE user_id = :user AND source = 'invite'
       AND event_type = 'joined' AND effective_at >= :month AND effective_at <= :now`,
    { ':user': userId, ':month': tehranSolarMonthStart(now), ':now': now });
  return { limit: MONTHLY_INVITE_LIMIT, used: Math.min(Number(used), MONTHLY_INVITE_LIMIT) };
}

// Allocate slots before participation rewards, even when a friend joined in an earlier period.
// A late Telegram update cannot displace an awarded member. The unique slot guards parallel readers.
async function awardMemberships(db, now) {
  const pending = await db.all(
    `SELECT DISTINCT a.joined_at FROM channel_acquisitions a
     WHERE a.inviter_id IS NOT NULL AND a.joined_at <= :now
       AND NOT EXISTS (SELECT 1 FROM score_ledger l WHERE l.event_key = 'invite:joined:' || a.member_id)
       AND NOT EXISTS (SELECT 1 FROM score_ledger l WHERE l.user_id = a.inviter_id
         AND l.invite_slot = :cap AND a.joined_at >= l.period_start AND a.joined_at < l.period_end)
     ORDER BY a.joined_at`, { ':now': now, ':cap': MONTHLY_INVITE_LIMIT });
  let end = 0;
  for (const row of pending) {
    if (Number(row.joined_at) < end) continue;
    const month = tehranSolarMonthStart(Number(row.joined_at));
    end = tehranSolarMonthEnd(month);
    await db.run(
      `WITH used AS (
         SELECT user_id, COUNT(*) AS total FROM score_ledger
         WHERE source = 'invite' AND event_type = 'joined' AND effective_at >= :month AND effective_at < :end
         GROUP BY user_id
       ), candidates AS (
         SELECT a.*, COALESCE(u.total, 0) + ROW_NUMBER() OVER (
           PARTITION BY a.inviter_id ORDER BY a.joined_at, a.member_id) AS slot
         FROM channel_acquisitions a LEFT JOIN used u ON u.user_id = a.inviter_id
         WHERE a.inviter_id IS NOT NULL AND a.joined_at >= :month AND a.joined_at < :end AND a.joined_at <= :now
           AND NOT EXISTS (SELECT 1 FROM score_ledger l WHERE l.event_key = 'invite:joined:' || a.member_id)
       )
       INSERT INTO score_ledger (user_id, source, event_type, event_key, raw_score, counted_score,
         period_start, period_end, effective_at, law_version, created_at, invite_slot)
       SELECT inviter_id, 'invite', 'joined', 'invite:joined:' || member_id, :points, 0,
         :month, :end, joined_at, 2, :now, slot FROM candidates WHERE slot <= :cap
       ON CONFLICT DO NOTHING`,
      { ':now': now, ':month': month, ':end': end, ':points': INVITE_REWARDS.membership, ':cap': MONTHLY_INVITE_LIMIT });
  }
}

export async function reconcileInviteRewards(db, start, end, now) {
  await awardMemberships(db, now);
  await db.run(
    `WITH recorded_days AS (${referredDays}), milestones AS (
       SELECT member_id, inviter_id, earned_at, 'played_three_days' AS kind, CAST(:participation AS BIGINT) AS points
       FROM (
         SELECT member_id, inviter_id, earned_at,
           ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY contest_date) AS day_number
         FROM recorded_days
       ) completed WHERE day_number = 3
         AND EXISTS (SELECT 1 FROM score_ledger l WHERE l.event_key = 'invite:joined:' || completed.member_id
           AND l.user_id = completed.inviter_id AND l.voided = 0)
     )
     INSERT INTO score_ledger (user_id, source, event_type, event_key, raw_score, counted_score,
       period_start, period_end, effective_at, law_version, created_at)
     SELECT inviter_id, 'invite', kind, 'invite:' || kind || ':' || member_id, points, 0,
       earned_at, earned_at + 1, earned_at, 1, :now FROM milestones
     WHERE earned_at >= :start AND earned_at < :end AND earned_at <= :now
     ON CONFLICT (event_key) DO NOTHING`,
    { ':start': start, ':end': end, ':now': now,
      ':participation': INVITE_REWARDS.participation },
  );

  const activeDays = await db.all(
    `WITH recorded_days AS (${referredDays})
     SELECT d.member_id, d.inviter_id, a.joined_at, d.contest_date, d.earned_at
     FROM recorded_days d JOIN channel_acquisitions a ON a.member_id = d.member_id
     WHERE EXISTS (SELECT 1 FROM score_ledger l WHERE l.event_key = 'invite:joined:' || d.member_id
       AND l.user_id = d.inviter_id AND l.voided = 0)
     ORDER BY d.member_id, d.contest_date`,
  );
  const monthsByInvite = new Map();
  for (const day of activeDays) {
    const joinedMonth = tehranSolarMonthStart(Number(day.joined_at));
    let month = tehranSolarMonthEnd(joinedMonth);
    let eligible = false;
    for (let index = 0; index < INVITE_REWARDS.participationMonths; index++) {
      if (month === tehranSolarMonthStart(Number(day.contest_date))) { eligible = true; break; }
      month = tehranSolarMonthEnd(month);
    }
    if (!eligible) continue;
    const key = day.member_id + ':' + month;
    if (!monthsByInvite.has(key)) monthsByInvite.set(key, {
      memberId: day.member_id, inviterId: day.inviter_id, month, days: [],
    });
    monthsByInvite.get(key).days.push({ contestDate: day.contest_date, earnedAt: day.earned_at });
  }
  for (const reward of monthsByInvite.values()) {
    if (reward.days.length < 2) continue;
    const earnedAt = Number(reward.days[1].earnedAt);
    const monthEnd = tehranSolarMonthEnd(reward.month);
    await db.run(
      `INSERT INTO score_ledger (user_id, source, event_type, event_key, raw_score, counted_score,
        period_start, period_end, effective_at, law_version, created_at)
       VALUES (:user, 'invite', 'active_month', :key, :points, 0, :start, :end, :earned, 3, :now)
       ON CONFLICT (event_key) DO NOTHING`,
      { ':user': reward.inviterId, ':key': 'invite:active_month:' + reward.memberId + ':' + reward.month,
        ':points': INVITE_REWARDS.monthlyParticipation, ':start': reward.month, ':end': monthEnd,
        ':earned': earnedAt, ':now': now },
    );
  }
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
