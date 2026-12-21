import { refreshQuestions } from './questionBank.js';
import finalizeDailyQuiz from '../tgcloud/lib/application/finalizeDailyQuiz.js';
import { clockParts } from '../tgcloud/lib/application/championshipPublication.js';
import { referralChannel } from '../tgcloud/lib/invites.js';
import { competitionPolicy, syncFixtures, trackMissingFixtures } from './fixtures.js';
import { databaseClock, withLease } from './lease.js';
import { publishChampionships } from './publication.js';
import { evaluateShadow } from './shadow.js';

async function refreshFeed(db, policies, lease, fetchImpl) {
  const state = await db.get('SELECT failures, retry_at, ' + databaseClock +
    ' AS now_ms FROM worker_job_leases WHERE job = :job AND owner = :owner', lease);
  if (!state || state.retry_at > state.now_ms) return;
  try {
    await syncFixtures(db, policies, lease, fetchImpl);
    if (state.failures) {
      await db.run('UPDATE worker_job_leases SET failures = 0, retry_at = 0 WHERE job = :job AND owner = :owner', lease);
    }
  } catch (error) {
    const delay = Math.max(error.retryAfterMs ?? 0,
      Math.min(3600000, 300000 * 2 ** Math.min(state.failures, 4)) + Math.floor(Math.random() * 30000));
    await db.run('UPDATE worker_job_leases SET failures = failures + 1, retry_at = ' + databaseClock +
      ' + :delay WHERE job = :job AND owner = :owner', { ...lease, ':delay': delay });
    throw error;
  }
}

export async function runScheduled(db, bot, env, event, fetchImpl = fetch) {
  const tasks = [];
  if (event.cron === '* * * * *') {
    tasks.push(['quiz', () => finalizeDailyQuiz(db)]);
    const local = clockParts(event.scheduledTime);
    if (local.hour === 3 && [10,40].includes(local.minute)) {
      tasks.push(['question_bank', lease => refreshQuestions(db, competitionPolicy(env.VARZESH3_COMPETITIONS), event.scheduledTime, lease)]);
    }
    if (clockParts(event.scheduledTime).hour === 9) {
      const image = env.LEADERBOARD_IMAGE === 'true' && env.BROWSER
        ? async html => {
          const response = await env.BROWSER.quickAction('screenshot', {
            html, viewport: { width: 1080, height: 1350 }, screenshotOptions: { fullPage: true, type: 'png' },
          });
          if (!response.ok) throw new Error('Screenshot unavailable');
          return response.blob();
        } : undefined;
      tasks.push(['championship', lease => publishChampionships(
        db, bot, referralChannel(env.TELEGRAM_CHANNEL_ID), event.scheduledTime, lease, { image, botName: env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') },
      )]);
    }
    // Telegram only retains pending updates for up to 24 hours. Keep receipts for seven days.
    if (clockParts(event.scheduledTime).hour === 4 && clockParts(event.scheduledTime).minute === 0) {
      tasks.push(['webhook_prune', () => db.run('DELETE FROM worker_telegram_updates WHERE received_at < :cutoff',
        { ':cutoff': event.scheduledTime - 7 * 86400000 })]);
    }
  } else if (event.cron === '*/5 * * * *') {
    const policies = competitionPolicy(env.VARZESH3_COMPETITIONS);
    tasks.push(['fixtures', lease => refreshFeed(db, policies, lease, fetchImpl)]);
    // Follow-up still runs when the daily feed fails or is in backoff.
    tasks.push(['fixture_followup', lease => trackMissingFixtures(db, lease, fetchImpl)]);
    tasks.push(['shadow', lease => evaluateShadow(db, policies, lease)]);
  }

  let failed = false;
  for (const [name, work] of tasks) {
    try { await withLease(db, name, work); } catch {
      console.error('Scheduled job failed:', name);
      failed = true;
    }
  }
  if (failed) throw new Error('One or more scheduled jobs failed');
}
