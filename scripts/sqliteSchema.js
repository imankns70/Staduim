// SQLite schema retained for local development and offline tests.
import { integer, table, text, unique, index } from './localSqlite.js';

export const prizeFinals = table('prize_finals', {
  start: integer('month_start').primaryKey().references('monthly_prizes', 'month_start'),
  at: integer('finalized_at').notNull(),
  admin: integer('finalized_by').notNull().references('users', 'user_id'),
  remaining: integer('unallocated').notNull().check('unallocated >= 0'),
});
export const prizeAwards = table('prize_awards', {
  id: text('award_id').primaryKey(),
  start: integer('month_start').notNull().references('prize_finals', 'month_start'),
  user: integer('user_id').notNull().references('users', 'user_id'),
  alias: text('alias').notNull(),
  rank: integer('place_rank').notNull(),
  score: integer('score').notNull(),
  amount: integer('amount').notNull().check('amount > 0'),
}, t => ({
  winner: unique('uq_prize_winner').on(t.user, t.start),
  month: index('idx_awards_month').on(t.start),
}));
export const payoutAccounts = table('payout_accounts', {
  user: integer('user_id').notNull().references('users', 'user_id'),
  kind: text('kind', { enum: ['card', 'sheba'] }).notNull(),
  value: text('encrypted_value').notNull(),
  nonce: text('nonce').notNull(),
  lastFour: text('last_four').notNull(),
}, t => ({ account: unique('uq_payout_account').on(t.user, t.kind) }));
export const prizePayments = table('prize_payments', {
  kind: text('destination_kind'),
  digits: text('destination_last_four'),
  nonce: text('destination_nonce'),
  id: text('award_id').primaryKey().references('prize_awards', 'award_id'),
  code: text('tracking_code').notNull(),
  at: integer('recorded_at').notNull(),
  admin: integer('recorded_by').notNull().references('users', 'user_id'),
});

export const channelPosts = table('channel_posts', {
  channel: integer('channel_id').primaryKey().check('channel_id < 0'),
  revision: integer('revision').notNull(),
  banner: text('banner').notNull(),
  caption: text('caption').notNull(),
  label: text('label').notNull(),
  style: text('style', { enum: ['success', 'primary', 'danger'] }).notNull(),
  bot: text('bot_name').notNull(),
  status: text('status', { enum: ['draft', 'sending', 'sent', 'pinned'] }).notNull(),
  message: integer('message_id'),
  changed: integer('changed_at').notNull(),
});

export const monthlyPrizes = table('monthly_prizes', {
  monthStart: integer('month_start').primaryKey(),
  amount: integer('amount').notNull(),
  winners: integer('winners').notNull().check('(amount = 0 AND winners = 0) OR (winners > 0 AND amount >= winners)'),
  revision: integer('revision').notNull(),
  updatedBy: integer('updated_by').notNull().references('users', 'user_id'),
  updatedAt: integer('updated_at').notNull(),
});

export const connectionProbes = table('connection_probes', {
  userId: integer('user_id').primaryKey(),
  createdAt: integer('created_at').notNull(),
});

export const workerBotChats = table('worker_bot_chats', {
  userId: integer('user_id').primaryKey(),
  activeSince: integer('active_since'),
  remindSince: integer('remind_since'),
  lastUpdate: integer('last_update').notNull(),
  lastAt: integer('last_at').notNull(),
});
export const workerBotDeliveries = table('worker_bot_deliveries', {
  deliveryKey: text('delivery_key').primaryKey(),
  userId: integer('user_id').notNull(),
  claimedAt: integer('claimed_at').notNull(),
  retryAt: integer('retry_at'),
  status: text('status', { enum: ['sending','sent','retry','failed'] }).notNull(),
});

export const users = table('users', {
  userId: integer('user_id').primaryKey(),
  username: text('username'),
  displayName: text('display_name'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const questions = table('questions', {
  questionId: integer('question_id').primaryKey(),
  category: text('category', { enum: ['iran_football', 'europe_football'] }).notNull(),
  difficulty: text('difficulty', { enum: ['easy', 'medium', 'hard'] }).notNull(),
  status: text('status', { enum: ['draft', 'approved', 'rejected', 'retired'] }).notNull().default('draft'),
  approvedVersionId: integer('approved_version_id'),
  bankKey: text('bank_key'),
  bankTemplate: text('bank_template'),
  bankPrompt: text('bank_prompt'),
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => ({
  bankKey: unique('uq_bank_key').on(t.bankKey),
  bankPrompt: unique('uq_bank_prompt').on(t.bankPrompt),
  active: index('idx_questions_active').on(t.category, t.status, t.difficulty),
  version: index('idx_bank_version').on(t.approvedVersionId),
}));


export const questionBankMetadata = table('question_bank_metadata', {
  questionId: integer('question_id').primaryKey().references('questions', 'question_id'),
  generation: text('generation').notNull(),
  topicFamily: text('topic_family', { enum: [
    'players', 'coaches', 'clubs', 'national_teams', 'tournaments', 'football_history', 'football_laws',
  ] }).notNull(),
  factKey: text('fact_key').notNull(),
  topicTags: text('topic_tags').notNull().default('[]'),
  createdAt: integer('created_at').notNull(),
}, t => ({
  factKey: unique('uq_question_bank_metadata_fact_key').on(t.factKey),
  generationFamily: index('idx_question_bank_metadata_generation_family').on(t.generation, t.topicFamily),
}));

export const questionVersions = table('question_versions', {
  versionId: integer('version_id').primaryKey(),
  questionId: integer('question_id').notNull(),
  questionText: text('question_text').notNull(),
  optionA: text('option_a').notNull(),
  optionB: text('option_b').notNull(),
  optionC: text('option_c').notNull(),
  optionD: text('option_d').notNull(),
  correctOption: text('correct_option', { enum: ['A', 'B', 'C', 'D'] }).notNull(),
  explanation: text('explanation').notNull(),
  source: text('source').notNull(),
  versionNumber: integer('version_number').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  version: unique('uq_question_version').on(t.questionId, t.versionNumber),
}));

export const dailyContests = table('daily_contests', {
  contestId: integer('contest_id').primaryKey(),
  contestDate: integer('contest_date').notNull(),
  category: text('category', { enum: ['legacy', 'iran_football', 'europe_football'] }).notNull().default('legacy'),
  status: text('status', { enum: ['draft', 'published', 'closed'] }).notNull().default('draft'),
  publishedAt: integer('published_at'),
  closedAt: integer('closed_at'),
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  date: unique('uq_daily_contest_date_category').on(t.contestDate, t.category),
}));

export const contestItems = table('contest_items', {
  itemId: integer('item_id').primaryKey(),
  contestId: integer('contest_id').notNull(),
  questionId: integer('question_id').notNull(),
  versionId: integer('version_id').notNull(),
  position: integer('position').notNull(),
  scoreValue: integer('score_value').notNull(),
  category: text('category'),
}, (t) => ({
  position: unique('uq_contest_item_position').on(t.contestId, t.position),
  question: unique('uq_contest_item_question').on(t.contestId, t.questionId),
}));

export const finalSubmissions = table('final_submissions', {
  submissionId: integer('submission_id').primaryKey(),
  userId: integer('user_id').notNull(),
  contestId: integer('contest_id').notNull(),
  contestDate: integer('contest_date'),
  submittedAt: integer('submitted_at').notNull(),
  answersJson: text('answers_json'),
  totalScore: integer('total_score').notNull().default(0),
  isVoid: integer('is_void', { mode: 'boolean' }).notNull().default(false),
  voidReason: text('void_reason'),
  voidedAt: integer('voided_at'),
  lawVersion: integer('law_version').notNull().default(1),
}, (t) => ({
  userContest: unique('uq_final_submission_user_contest').on(t.userId, t.contestId),
  userDay: unique('uq_final_submission_user_day').on(t.userId, t.contestDate),
  contest: index('idx_final_submissions_contest').on(t.contestId),
}));

export const dailyQuizAttempts = table('daily_quiz_attempts', {
  userId: integer('user_id').notNull().references('users', 'user_id'),
  contestDate: integer('contest_date').notNull(),
  contestId: integer('contest_id').notNull().references('daily_contests', 'contest_id'),
  startedAt: integer('started_at').notNull(),
  deadlineAt: integer('deadline_at').notNull().check('deadline_at > started_at AND deadline_at <= contest_date + 86400000'),
  answersJson: text('answers_json').notNull().default('{}'),
  finalizedAt: integer('finalized_at'),
}, (t) => ({ userDay: unique('uq_daily_quiz_attempt_user_day').on(t.userId, t.contestDate) }));

export const answers = table('answers', {
  answerId: integer('answer_id').primaryKey(),
  submissionId: integer('submission_id').notNull(),
  itemId: integer('item_id').notNull(),
  selectedOption: text('selected_option', { enum: ['A', 'B', 'C', 'D'] }),
  isCorrect: integer('is_correct', { mode: 'boolean' }).notNull().default(false),
  scoreAwarded: integer('score_awarded').notNull().default(0),
}, (t) => ({
  submissionItem: unique('uq_answer_submission_item').on(t.submissionId, t.itemId),
}));

export const scoreLedger = table('score_ledger', {
  inviteSlot: integer('invite_slot'),
  ledgerId: integer('ledger_id').primaryKey(),
  userId: integer('user_id').notNull(),
  contestId: integer('contest_id'),
  source: text('source', { enum: ['daily_contest', 'prediction', 'invite'] }).notNull(),
  eventType: text('event_type').notNull(),
  eventKey: text('event_key'),
  rawScore: integer('raw_score').notNull(),
  countedScore: integer('counted_score').notNull(),
  periodStart: integer('period_start').notNull(),
  periodEnd: integer('period_end').notNull(),
  effectiveAt: integer('effective_at').notNull(),
  lawVersion: integer('law_version').notNull().default(1),
  voided: integer('voided', { mode: 'boolean' }).notNull().default(false),
  voidReason: text('void_reason'),
  voidedAt: integer('voided_at'),
  submissionId: integer('submission_id'),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  inviteSlotIndex: unique('uq_invite_month_slot').on(t.userId, t.periodStart, t.inviteSlot),
  event: unique('uq_score_ledger_event').on(t.eventKey),
  userPeriod: index('idx_score_ledger_user_period').on(t.userId, t.periodStart, t.periodEnd),
  contest: index('idx_score_ledger_contest').on(t.contestId),
  source: index('idx_score_ledger_source').on(t.source),
  sourcePeriod: index('idx_score_ledger_source_period_effective').on(t.source, t.voided, t.effectiveAt),
}));

export const contestItemVoids = table('contest_item_voids', {
  itemId: integer('item_id').primaryKey(),
  adminId: integer('admin_id').notNull(),
  reason: text('reason').notNull(),
  voidedAt: integer('voided_at').notNull(),
});

export const predictionMatches = table('prediction_matches', {
  matchId: integer('match_id').primaryKey(),
  homeTeam: text('home_team').notNull(),
  awayTeam: text('away_team').notNull(),
  scheduledKickoffAt: integer('scheduled_kickoff_at').check('provider IS NOT NULL OR scheduled_kickoff_at IS NOT NULL'),
  actualKickoffAt: integer('actual_kickoff_at'),
  region: text('region', { enum: ['iran_football', 'europe_football'] }),
  fixtureKey: text('fixture_key'),
  scheduleSource: text('schedule_source'),
  provider: text('provider'),
  providerFixtureId: integer('provider_fixture_id'),
  competition: text('competition'),
  providerStatus: text('provider_status'),
  fixtureState: text('fixture_state').notNull().default('scheduled'),
  hasStarted: integer('has_started').notNull().default(false),
  providerObservedAt: integer('provider_observed_at'),
  regulationHomeGoals: integer('regulation_home_goals'),
  regulationAwayGoals: integer('regulation_away_goals'),
  liveHomeGoals: integer('live_home_goals'),
  liveAwayGoals: integer('live_away_goals'),
  homeLogo: text('home_logo'),
  awayLogo: text('away_logo'),
}, (t) => ({
  fixture: unique('uq_prediction_fixture_key').on(t.fixtureKey),
  providerFixture: unique('uq_prediction_provider_fixture').on(t.provider, t.providerFixtureId),
}));

export const channelInviteLinks = table('channel_invite_links', {
  userId: integer('user_id').notNull().references('users', 'user_id'),
  channelId: integer('channel_id').notNull(),
  url: text('url').notNull(),
}, (t) => ({
  owner: unique('uq_invite_channel_owner').on(t.userId, t.channelId),
  url: unique('uq_channel_invite_url').on(t.url),
}));

export const channelAcquisitions = table('channel_acquisitions', {
  memberId: integer('member_id').primaryKey(),
  channelId: integer('channel_id').notNull(),
  inviterId: integer('inviter_id').references('users', 'user_id').check('inviter_id IS NULL OR inviter_id <> member_id'),
  joinedAt: integer('joined_at').notNull(),
}, (t) => ({ inviter: index('idx_channel_acquisition_inviter').on(t.inviterId) }));

export const predictionRounds = table('prediction_rounds', {
  roundId: integer('round_id').primaryKey(),
  matchId: integer('match_id').notNull().references('prediction_matches', 'match_id'),
  status: text('status', { enum: ['draft', 'published', 'closed', 'voided'] }).notNull().default('draft'),
  scheduledKickoffAt: integer('scheduled_kickoff_at').notNull(),
  deadlineAt: integer('deadline_at').notNull().check('deadline_at <= scheduled_kickoff_at'),
  weekStart: integer('week_start').notNull(),
  publishedAt: integer('published_at')
    .check('published_at < deadline_at')
    .check("status <> 'published' OR published_at IS NOT NULL"),
});

// Offline schedules and evening match selection use these observation fields.
export const fixtureIdentities = table('worker_fixture_observations', {
  matchId: integer('match_id').primaryKey(),
  competitionId: integer('competition_id').notNull(),
  homeId: integer('home_id').notNull(),
  awayId: integer('away_id').notNull(),
  issue: text('issue'),
  missingSince: integer('missing_since'),
});

export const predictionLeagues = table('prediction_leagues', {
  leagueId: integer('league_id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  country: text('country'),
  logo: text('logo'),
  region: text('region'),
  refreshedAt: integer('refreshed_at').notNull(),
});

export const predictionFavorites = table('prediction_favorites', {
  userId: integer('user_id').notNull().references('users', 'user_id'),
  key: text('favorite_key').notNull(),
}, t => ({ favorite: unique('uq_favorite').on(t.userId, t.key), supporters: index('idx_favorite_supporters').on(t.key, t.userId) }));

export const predictions = table('predictions', {
  predictionId: integer('prediction_id').primaryKey(),
  userId: integer('user_id').notNull().references('users', 'user_id'),
  roundId: integer('round_id').notNull().references('prediction_rounds', 'round_id'),
  homeGoals: integer('home_goals').notNull().check("typeof(home_goals) = 'integer' AND home_goals >= 0"),
  awayGoals: integer('away_goals').notNull().check("typeof(away_goals) = 'integer' AND away_goals >= 0"),
  submittedAt: integer('submitted_at').notNull(),
}, (t) => ({
  userRound: unique('uq_prediction_user_round').on(t.userId, t.roundId),
}));

export const predictionResultViews = table('prediction_result_views', {
  predictionId: integer('prediction_id').notNull().references('predictions', 'prediction_id'),
  revision: integer('revision').notNull().check('revision > 0'),
}, t => ({ viewed: unique('uq_prediction_view').on(t.predictionId, t.revision) }));

export const predictionResults = table('prediction_results', {
  importedFrom: text('imported_from'),
  roundId: integer('round_id').notNull().references('prediction_rounds', 'round_id'),
  revision: integer('revision').notNull().check('revision > 0'),
  outcome: text('outcome', { enum: ['confirmed', 'voided'] }).notNull()
    .check("outcome <> 'confirmed' OR (home_goals IS NOT NULL AND away_goals IS NOT NULL AND source_url IS NOT NULL)")
    .check("outcome <> 'voided' OR (reason IS NOT NULL AND counts_for_week = 0)"),
  homeGoals: integer('home_goals').check('home_goals >= 0'),
  awayGoals: integer('away_goals').check('away_goals >= 0'),
  actualKickoffAt: integer('actual_kickoff_at'),
  source: text('source_url'),
  reason: text('reason'),
  recordedAt: integer('recorded_at').notNull(),
  countsForWeek: integer('counts_for_week').notNull().check('counts_for_week IN (0, 1)'),
}, t => ({ roundRevision: unique('uq_prediction_result_revision').on(t.roundId, t.revision) }));

export const eveningChannelPublications = table('evening_channel_publications', {
  tehranDay: integer('tehran_day').primaryKey(),
  roundId: integer('round_id').notNull().references('prediction_rounds', 'round_id'),
  status: text('status', { enum: ['pending', 'sending', 'sent'] }).notNull(),
  snapshot: text('snapshot').notNull(),
  retryAt: integer('retry_at'),
  sentAt: integer('sent_at'),
  telegramMessageId: integer('telegram_message_id'),
});

export const channelDigestSettings = table('channel_digest_settings', {
  channelId: integer('channel_id').primaryKey().check('channel_id < 0'),
  revision: integer('revision').notNull(),
  minute: integer('target_minute').notNull().check('target_minute BETWEEN 0 AND 59'),
  options: text('options').notNull(),
});

export const dailyChannelPublications = table('daily_channel_publications', {
  tehranDay: integer('tehran_day').primaryKey(),
  targetMinute: integer('target_minute').notNull(),
  status: text('status').notNull(),
  createdAt: integer('created_at').notNull(),
  sentAt: integer('sent_at'),
  snapshot: text('snapshot'),
  albumStatus: text('album_status', { enum: ['pending', 'sending', 'sent'] }).notNull().default('pending'),
  telegramMessageId: integer('telegram_message_id'),
  retryAt: integer('retry_at'),
  albumSentAt: integer('album_sent_at'),
});
