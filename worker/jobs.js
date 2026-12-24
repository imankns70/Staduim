import { refreshQuestions } from './questionBank.js';
import { notifyPlayers } from './notifications.js';
import finalizeDailyQuiz from '../tgcloud/lib/application/finalizeDailyQuiz.js';
import { clockParts } from '../tgcloud/lib/application/championshipPublication.js';
import { referralChannel } from '../tgcloud/lib/invites.js';
import { competitionPolicy, predictionPolicies, syncFixtures, trackMissingFixtures } from './fixtures.js';
import { databaseClock, withLease } from './lease.js';
import { publishChampionships, publishEveningMatch } from './publication.js';
import { evaluateShadow } from './shadow.js';
import { settleFixtures } from './settleFixtures.js';
import { refreshCalendar } from './calendar.js';

async function refreshFeed(db, policies, lease, fetchImpl, env) {
  const state = await db.get('SELECT failures, retry_at, ' + databaseClock +
    ' AS now_ms FROM worker_job_leases WHERE job = :job AND owner = :owner', lease);
  if (!state || state.retry_at > state.now_ms) return;
  try {
    await syncFixtures(db, policies, lease, fetchImpl, Date.now, env.VARZESH3_DISCOVERY === 'true');
    // One shared feed for every match. Poll each minute near kickoff and every two during play.
    const cadence = await db.get(`SELECT MIN(CASE
      WHEN fixture_state = 'scheduled' AND scheduled_kickoff_at BETWEEN CAST(:now AS BIGINT) - 300000
        AND CAST(:now AS BIGINT) + 1200000 THEN 60000
      WHEN fixture_state = 'in_play' AND scheduled_kickoff_at > CAST(:now AS BIGINT) - 18000000 THEN 120000
      ELSE 300000 END) AS ms FROM prediction_matches
      WHERE provider = 'varzesh3' AND fixture_state IN ('scheduled', 'in_play')`, { ':now': state.now_ms });
    const interval = cadence.ms ?? 300000;
    const next = Math.min((Math.floor(state.now_ms / 300000) + 1) * 300000,
      Math.floor(state.now_ms / 60000) * 60000 + interval);
    await db.run('UPDATE worker_job_leases SET failures = 0, retry_at = :next WHERE job = :job AND owner = :owner',
      { ...lease, ':next': next });
  } catch (error) {
    const delay = Math.max(error.retryAfterMs ?? 0,
      Math.min(3600000, 300000 * 2 ** Math.min(state.failures, 4)) + Math.floor(Math.random() * 30000));
    await db.run('UPDATE worker_job_leases SET failures = failures + 1, retry_at = ' + databaseClock +
      ' + :delay WHERE job = :job AND owner = :owner', { ...lease, ':delay': delay });
    throw error;
  }
}

export async function ensureFixtures(db, env, fetchImpl) {
  const state = () => db.get("SELECT retry_at, expires_at, " + databaseClock +
    " AS now_ms FROM worker_job_leases WHERE job = 'fixtures'");
  const current = await state();
  if (current && current.retry_at > current.now_ms) return;
  const policies = await predictionPolicies(db, env, fetchImpl);
  if (!policies.size && env.VARZESH3_DISCOVERY !== 'true') return;
  if (await withLease(db, 'fixtures', lease => refreshFeed(db, policies, lease, fetchImpl, env))) return;
  // Another request or cron is already fetching the schedule. Wait for its commit.
  for (const ms of [100, 200, 400, 800, 1600, 2400, 3000]) {
    await new Promise(resolve => setTimeout(resolve, ms));
    const job = await state();
    if (!job || job.retry_at > job.now_ms || job.expires_at <= job.now_ms) return;
  }
}

export async function runScheduled(db, bot, env, event, fetchImpl = fetch) {
  const tasks = [];
  if (event.cron === '* * * * *') {
    tasks.push(['quiz', () => finalizeDailyQuiz(db)]);
    const local = clockParts(event.scheduledTime);
    if (local.minute % 5 !== 0 && (env.VARZESH3_COMPETITIONS || env.VARZESH3_DISCOVERY === 'true')) {
      tasks.push(['fixture_tick', () => ensureFixtures(db, env, fetchImpl)]);
      if (local.minute % 5 === 1 || env.VARZESH3_DISCOVERY === 'true') {
        tasks.push(['calendar_tick', async () => refreshCalendar(db, await predictionPolicies(db, env, fetchImpl), fetchImpl)]);
      }
    }
    if (env.MINI_APP_URL && (local.hour === 20 || local.minute % 5 === 0)) {
      tasks.push(['player_notifications', lease => notifyPlayers(db, bot, env, event.scheduledTime, lease)]);
    }
    if (local.hour === 3 && [10,40].includes(local.minute)) {
      tasks.push(['question_bank', lease => refreshQuestions(db, competitionPolicy(env.VARZESH3_COMPETITIONS), event.scheduledTime, lease)]);
    }
    if (local.hour === 9 && referralChannel(env.TELEGRAM_CHANNEL_ID)) {
      const image = env.LEADERBOARD_IMAGE === 'true' && env.BROWSER
        ? async (html, height) => {
          const { default: font } = await import('../node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2');
          const bytes = new Uint8Array(font);
          let binary = '';
          for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          const encoded = btoa(binary);
          const css = '<style>@font-face{font-family:Vazirmatn;font-weight:100 900;src:url(data:font/woff2;base64,' + encoded + ')}</style>';
          const response = await env.BROWSER.quickAction('screenshot', {
            html: html.replace('<body', css + '<body'), viewport: { width: 1080, height },
            screenshotOptions: { fullPage: true, type: 'png' },
          });
          if (!response.ok) throw new Error('Screenshot unavailable');
          return response.blob();
        } : undefined;
      tasks.push(['championship', lease => publishChampionships(
        db, bot, referralChannel(env.TELEGRAM_CHANNEL_ID), event.scheduledTime, lease, { image, botName: env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') },
      )]);
    }
    if (local.hour === 18 && local.minute % 5 === 0 && referralChannel(env.TELEGRAM_CHANNEL_ID)) {
      tasks.push(['evening_match', lease => publishEveningMatch(db, bot, referralChannel(env.TELEGRAM_CHANNEL_ID),
        event.scheduledTime, lease, { botName: env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') })]);
    }
    // Telegram only retains pending updates for up to 24 hours. Keep receipts for seven days.
    if (local.hour === 4 && local.minute === 0) {
      tasks.push(['webhook_prune', () => db.run('DELETE FROM worker_telegram_updates WHERE received_at < :cutoff',
        { ':cutoff': event.scheduledTime - 7 * 86400000 })]);
    }
  } else if (event.cron === '*/5 * * * *') {
    const policies = await predictionPolicies(db, env, fetchImpl);
    tasks.push(['fixtures', lease => refreshFeed(db, policies, lease, fetchImpl, env)]);
    tasks.push(['fixture_results', lease => settleFixtures(db, policies, lease, fetchImpl)]);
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
