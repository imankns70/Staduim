import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createNeonDatabase } from '../tgcloud/lib/neon.js';

const privateDirectory = new URL('../.neon/', import.meta.url);
const destination = new URL('app-database-url', privateDirectory);
const owner = process.env.DATABASE_URL?.trim() ||
  (await readFile(new URL('database-url', privateDirectory), 'utf8')).trim();
const connect = url => createNeonDatabase((target, init) => fetch(target, {
  ...init, signal: AbortSignal.timeout(20000),
}), () => url);
const db = connect(owner);
const role = 'stadium_app';
const tables = [
  'monthly_prizes',
  'answers', 'connection_probes', 'contest_item_voids', 'contest_items', 'daily_contests',
  'question_bank_metadata',
  'daily_channel_publications', 'daily_quiz_attempts', 'quiz_runs', 'quiz_cards', 'final_submissions', 'question_versions', 'questions', 'score_ledger',
  'users',
];
const current = await db.get('SELECT 1 FROM pg_roles WHERE rolname = :role', { ':role': role });
if (current) {
  const saved = await readFile(destination, 'utf8').catch(() => '');
  const existing = saved.trim();
  if (existing && new URL(existing).hostname === new URL(owner).hostname &&
      new URL(existing).pathname === new URL(owner).pathname &&
      (await connect(existing).get('SELECT current_user AS role')).role === role) {
    console.log('Neon application role already configured.');
  } else {
    throw new Error('stadium_app already exists. Supply its current URL locally or use the Neon console to rotate it.');
  }
} else {
  const password = randomBytes(32).toString('hex');
  const app = new URL(owner);
  app.username = role;
  app.password = password;
  await mkdir(privateDirectory, { recursive: true });
  await db.transaction([
    { sql: "CREATE ROLE stadium_app LOGIN PASSWORD '" + password + "'" },
    { sql: 'GRANT USAGE ON SCHEMA public TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, UPDATE ON TABLE ' + tables.join(', ') + ' TO stadium_app' },
    { sql: 'GRANT SELECT ON TABLE prediction_matches, prediction_rounds TO stadium_app' },
    { sql: 'GRANT UPDATE (live_home_goals, live_away_goals, home_logo, away_logo) ON TABLE prediction_matches TO stadium_app' },
    { sql: 'GRANT UPDATE (actual_kickoff_at, home_team, away_team, scheduled_kickoff_at, competition, region, provider_status, fixture_state, has_started, provider_observed_at, regulation_home_goals, regulation_away_goals) ON TABLE prediction_matches TO stadium_app' },
    { sql: 'GRANT UPDATE (status, scheduled_kickoff_at, deadline_at, week_start) ON TABLE prediction_rounds TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT ON TABLE predictions TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, UPDATE ON TABLE prediction_leagues TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, DELETE ON TABLE prediction_favorites TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT ON TABLE channel_invite_links, channel_acquisitions TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT ON TABLE prize_finals, prize_awards, prize_payments TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE payout_accounts TO stadium_app' },
    { sql: 'GRANT INSERT ON TABLE prediction_matches, prediction_rounds TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT ON TABLE prediction_results TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, UPDATE ON TABLE channel_posts, channel_digest_settings, evening_channel_publications TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT ON TABLE prediction_result_views TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, UPDATE ON TABLE worker_job_leases, worker_fixture_observations, worker_shadow_reviews, worker_shadow_scores TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, DELETE ON TABLE worker_telegram_updates TO stadium_app' },
    { sql: 'GRANT SELECT, INSERT, UPDATE ON TABLE worker_bot_chats, worker_bot_deliveries TO stadium_app' },
    { sql: 'GRANT DELETE ON TABLE worker_shadow_scores TO stadium_app' },
    { sql: 'GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO stadium_app' },
  ]);
  await writeFile(destination, app.href + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  if ((await connect(app.href).get('SELECT current_user AS role')).role !== role) {
    throw new Error('The Neon application role could not be verified.');
  }
  console.log('Neon application role created. Its URL is saved under .neon/.');
}
