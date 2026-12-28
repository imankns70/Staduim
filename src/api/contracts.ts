export type AccountKind = 'sheba' | 'card';
export interface MaskedAccount { kind: AccountKind; lastFour: string }
export interface WinnerAccount { kind: AccountKind; value: string; version: string }
export type PlayerAction =
  | { action: 'save_account'; kind: AccountKind; value: string }
  | { action: 'remove_account'; kind: AccountKind }
  | { action: 'get_today' }
  | { action: 'daily_quiz' }
  | { action: 'quiz_start'; contestId: number; requestKey: string }
  | { action: 'quiz_finish' | 'quiz_result'; runId: number }
  | { action: 'quiz_save'; runId: number; itemId: number; option: AnswerOption }
  | { action: 'submit'; contestId: number; answers: Record<number, 'A' | 'B' | 'C' | 'D'> }
  | { action: 'get_result'; contestId: number }
  | { action: 'set_alias'; alias: string }
  | { action: 'profile'; summary?: boolean };

export type ChampionshipPeriod = 'weekly' | 'monthly' | 'lifetime';
export type LeaderboardSource = 'daily_contest' | 'prediction';
export interface RankingEntry extends LeaderboardEntry { isWinner: boolean }
export interface RankingData {
  source: LeaderboardSource;
  period: 'weekly' | 'monthly';
  start: number;
  end: number;
  previousStart: number;
  leaderboard: RankingEntry[];
  myRank: number | null;
  myTotal: number;
}
export interface PrizeSettings {
  start: number;
  current: number;
  previous: number;
  next: number;
  amount: number;
  winners: number;
  revision: number;
}
export interface PrizePayment {
  destinationKind?: AccountKind | null;
  destinationLastFour?: string | null;
  trackingCode?: string | null;
  recordedAt?: number | null;
}
export interface PrizeReport {
  finalizedAt?: number;
  preview?: string;
  recipients: (PrizePayment & { userId: number; alias: string; rank: number; score: number; amount: number })[];
  unallocated: number;
}
export type LeaderboardAction = { action: 'weekly'; weekStart?: number }
  | { action: 'prize_settings' | 'prize_report'; start?: number }
  | { action: 'finalize_prize'; start: number; preview: string }
  | { action: 'winner_accounts'; start: number; userId: number }
  | { action: 'record_payment'; version?: string; start: number; userId: number; trackingCode: string }
  | { action: 'save_prize'; start: number; amount: number; winners: number; revision: number }
  | { action: 'championship'; period: ChampionshipPeriod; start?: number; offset?: number }
  | { action: 'ranking'; source: LeaderboardSource; period: 'weekly' | 'monthly'; start?: number };

export type AnswerOption = 'A' | 'B' | 'C' | 'D';
export type FootballCategory = 'iran_football' | 'europe_football' | 'football_knowledge';\nexport type MatchFootballCategory = 'iran_football' | 'europe_football';
export type PredictionRegion = 'all' | MatchFootballCategory;
export type PredictionAction =
  | { action: 'history'; filter: HistoryFilter; page: number }
  | { action: 'unread' }
  | { action: 'mark_viewed'; results: ViewedResult[] }
  | { action: 'calendar' }
  | { action: 'favorite'; roundId: number; key: string; enabled: boolean }
  | { action: 'list' }
  | { action: 'schedule'; day: number; region: PredictionRegion }
  | { action: 'submit'; roundId: number; homeGoals: number; awayGoals: number }
  | { action: 'review'; roundId: number };
export interface DigestSettings {
  channelId: number;
  revision: number;
  minute: number;
  enabled: boolean;
  evening: boolean;
  photo: boolean;
  weekly: boolean;
  finals: boolean;
  predictions: boolean;
  quiz: boolean;
}
export interface DigestPreview { poster: string | null; caption: string; text: string }
export interface ChannelPost {
  channelId: number;
  revision: number;
  status: 'draft' | 'sending' | 'sent' | 'pinned';
  messageId: number | null;
  caption: string;
  banner: string;
  label: string;
  style: 'success' | 'primary' | 'danger';
}
export type InviteAction = { action: 'get_link' | 'get_progress' | 'report' | 'channel_settings' | 'digest_settings' }
  | { action: 'preview_evening'; channelId: number; revision: number }
  | ({ action: 'save_digest' | 'preview_digest' } & DigestSettings)
  | ({ action: 'save_channel' } & ChannelPost)
  | { action: 'publish_channel'; channelId: number; revision: number };
export type AdminQuestionsAction =
  | { action: 'create'; category: FootballCategory; difficulty: 'easy' | 'medium' | 'hard' }
  | { action: 'update'; questionId: number; versionId: number; status: 'approved' | 'rejected' }
  | { action: 'add_version'; questionId: number; questionText: string; optionA: string; optionB: string; optionC: string; optionD: string; correctOption: 'A' | 'B' | 'C' | 'D'; explanation: string; source: string }
  | { action: 'list_approved' }
  | { action: 'list'; search?: string; offset?: number };

export type AdminContestAction =
  | { action: 'create'; contestDate: number }
  | { action: 'add_items'; contestId: number; items: Array<{ questionId: number; position: number }> }
  | { action: 'publish'; contestId: number }
  | { action: 'close'; contestId: number }
  | { action: 'list' }
  | { action: 'get_with_answers'; contestId: number }
  | { action: 'void_question'; contestId: number; itemId: number; reason: string };

export interface AdminFixture { matchId: number; home: string; away: string; kickoffAt: number }
export interface ShadowReview {
  roundId: number; home: string; away: string; reason: string; homeGoals: number | null; awayGoals: number | null;
}
export type ManualPredictionResult = { roundId: number; revision: number; reason: string | null } & (
  { action: 'void_round' } |
  { action: 'confirm_result'; homeGoals: number; awayGoals: number; source: string }
);
export type AdminPredictionAction = { action: 'publishable' | 'recent_shadow' }
  | { action: 'publish_fixture'; matchId: number }
  | { action: 'settle'; result: ManualPredictionResult };

export type ApiAction = AdminPredictionAction | PlayerAction | LeaderboardAction | PredictionAction | InviteAction
  | AdminQuestionsAction | AdminContestAction | Record<string, never>;

export interface PredictionReceipt {
  receipt: number;
  homeGoals: number;
  awayGoals: number;
  submittedAt: number;
}

export interface PredictionMatch {
  roundId: number;
  homeTeam: string;
  awayTeam: string;
  competition: string | null;
  scheduledKickoffAt: number;
  closesAt: number;
  prediction: PredictionReceipt | null;
}

export interface ScheduledPrediction extends PredictionMatch {
  leagueName: string | null;
  leagueLogo: string | null;
  leagueCountry: string | null;
  leagueCategory: string | null;
  leagueKey: string;
  homeKey: string;
  awayKey: string;
  homeLogo: string | null;
  awayLogo: string | null;
  scoreHome: number | null;
  scoreAway: number | null;
  points: number | null;
  region: MatchFootballCategory | null;
  status: 'open' | 'submitted' | 'closed' | 'postponed' | 'canceled' | 'in_play' | 'unconfirmed' | 'held';
}

export type HistoryFilter = 'all' | 'pending' | 'finished' | 'unread';
export type ViewedResult = { receipt: number; revision: number };
export type UnreadSummary = { total: number; points: number; exact: number; correctOutcome: number; incorrect: number };
export interface HistoryMatch extends Pick<ScheduledPrediction, 'homeTeam' | 'awayTeam' | 'homeLogo' | 'awayLogo' |
  'scheduledKickoffAt' | 'competition' | 'scoreHome' | 'scoreAway' | 'points'> {
  receipt: number;
  homeGoals: number;
  awayGoals: number;
  status: PredictionReview['status'];
  fixtureState: string;
  revision: number | null;
  unread: number;
  late: number;
  reason: string | null;
}

export interface PredictionReview {
  status: 'confirmed' | 'voided' | 'pending';
  prediction: PredictionReceipt | null;
  result: { revision: number; homeGoals: number | null; awayGoals: number | null; source: string | null; reason: string | null } | null;
  points: number | null;
  pointsReason: 'exact' | 'outcome' | 'incorrect' | 'late' | 'voided' | null;
}

export interface InviteReport {
  verifiedMembers: number;
  membersWhoPlayed: number;
  membersWhoPlayedThreeDays: number;
}

export interface InviteProgress extends InviteReport {
  quota: { used: number; limit: number };
  configured: boolean;
  rewards: { membership: number; participation: number; monthlyParticipation: number; participationMonths: number };
}

export interface ContestItem {
  correctOption?: AnswerOption;
  userAnswer?: AnswerOption;
  explanation?: string | null;
  isCorrect?: boolean;
  scoreAwarded?: number;
  itemId: number;
  position: number;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  scoreValue: number;
  category: string;
  difficulty: string;
}

export interface Contest {
  contestId: number;
  contestDate: number;
  closesAt: number;
}

export interface Submission {
  submissionId: number;
  submittedAt: number;
}

export interface ContestData {
  contest: Contest | null;
  items: ContestItem[];
  submission: Submission | null;
  latestResultContestId: number | null;
}

export interface DailyQuiz {
  dailyScore: number;
  latestRunId: number | null;
  day: number;
  categories: Array<{ category: FootballCategory; contest: (Contest & { status: 'published' | 'closed' }) | null;
    questionCount: number; items: ContestItem[] }>;
  attempt: { runId: number; contestId: number; startedAt: number; deadlineAt: number; serverNow: number;
    answers: Record<number, AnswerOption> } | null;
  submission: Submission | null;
}

export interface ResultItem {
  itemId: number;
  position: number;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: 'A' | 'B' | 'C' | 'D' | null;
  explanation: string | null;
  source: string | null;
  voidReason: string | null;
  scoreValue: number;
  userAnswer: 'A' | 'B' | 'C' | 'D' | null;
  isCorrect: boolean;
  scoreAwarded: number;
}

export interface ResultData {
  contest: Contest;
  items: ResultItem[];
  totalScore: number;
  maxScore: number;
}

export interface QuizResult extends ResultData {
  dailyScore: number;
  added: number;
  elapsed: number;
}

export interface LeaderboardEntry {
  prize?: number;
  weekPoints: number;
  change: number | null;
  place: number;
  alias: string;
  score: number;
  isMine: boolean;
  rank: number;
}

export interface LeaderboardData {
  leaderboard: LeaderboardEntry[];
  myScores: Record<'daily_contest' | 'prediction' | 'invite', number>;
  myRank: number | null;
  myTotal: number;
}

export interface ChampionshipData extends Omit<LeaderboardData, 'myScores'> {
  prize?: { amount: number; winners: number; share: number; cutoff: number | null; mine: number; unallocated: number };
  myWeek: number;
  myChange: number | null;
  gap: number | null;
  hasMore: boolean;
  period: ChampionshipPeriod;
  previousStart: number | null;
  start: number;
  end: number;
  myScores: Record<'daily_contest' | 'prediction' | 'invite', number>;
}

export interface ProfileData {
  yesterday?: { day: number; best: number | null; games: number; exact: number; points: number };
  accounts: MaskedAccount[];
  prizes: (PrizePayment & { start: number; rank: number; amount: number })[];
  user: {
    user_id: number;
    username: string | null;
    first_name: string | null;
    last_name: string | null;
    display_name: string | null;
    is_admin: number;
  };
}

export interface BankStats {
  total: number;
  iran: number;
  europe: number;
  generated: number;
  latest: number | null;
}

export interface Question {
  bank_template: string | null;
  question_id: number;
  version_id: number | null;
  status: string;
  category: 'iran_football' | 'europe_football';
  difficulty: 'easy' | 'medium' | 'hard';
  question_text: string | null;
  option_a: string | null;
  option_b: string | null;
  option_c: string | null;
  option_d: string | null;
  correct_option: 'A' | 'B' | 'C' | 'D' | null;
  explanation: string | null;
  source: string | null;
}

export interface ContestAdmin {
  contestId: number;
  contestDate: number;
  status: 'draft' | 'published' | 'closed';
  category: 'legacy' | FootballCategory;
}

export interface ContestItemAdmin {
  itemId: number;
  questionText: string;
  voidReason: string | null;
}

export const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  CHANNEL_MISSING: 'شناسه کانال را در تنظیمات سرور مشخص کنید.',
  APP_MISSING: 'ابتدا Main Mini App ربات را در BotFather فعال کنید.',
  CHANNEL_CHANGED: 'وضعیت پست تغییر کرده یا ارسال هنوز در جریان است. دوباره بارگذاری کنید.',
  CHANNEL_REJECTED: 'تلگرام ارسال را نپذیرفت. لینک مستقیم تصویر و مجوز ارسال ربات را بررسی کنید.',
  CONTEST_CLOSED: 'مسابقه بسته شده است.',
  ITEM_VOIDED: 'این سؤال باطل شده است.',
  CONTEST_OPEN: 'نتیجه پس از پایان مسابقه نمایش داده می‌شود.',
  NO_SUBMISSION: 'ثبت نهایی یافت نشد.',
  ADMIN_REQUIRED: 'دسترسی مدیر لازم است.',
  ACCOUNT_CHANGED: 'اطلاعات مقصد تغییر کرده است. قبل از ثبت، مقصد واریز را دوباره بررسی کنید.',
  BANK_UNAVAILABLE: 'اطلاعات بانکی در دسترس نیست. تنظیمات کلید سرور را بررسی کنید.',
  INVALID_CARD: 'شماره کارت ۱۶ رقمی معتبر وارد کن.',
  INVALID_SHEBA: 'شماره شبای معتبر شامل IR و ۲۴ رقم وارد کن.',
  PRIZE_STALE: 'نتیجه تغییر کرده است. گزارش را دوباره بگیر و بررسی کن.',
  ALREADY_PAID: 'واریز قبلاً با کد دیگری ثبت شده است. گزارش را دوباره بگیر.',
  INVALID_TRACKING: 'کد پیگیری باید حداکثر ۸۰ نویسه باشد و با عدد یا حرف لاتین شروع شود. فقط اعداد، حروف لاتین و نشانه‌های . / - _ مجازند.',
  PRIZE_CHANGED: 'تنظیمات جایزه تغییر کرده است. ماه را دوباره بارگذاری کنید.',
  INVALID_INPUT: 'ورودی نامعتبر است. گزینه‌ها و اطلاعات را بررسی کنید.',
  ALREADY_SUBMITTED: 'پاسخ‌های نهایی از قبل ثبت شده‌اند.',
  NOT_FOUND: 'موردی پیدا نشد.',
  UNAVAILABLE: 'این امکان هنوز فعال نشده است.',
};

export type View = 'home' | 'daily' | 'contest' | 'result' | 'predictions' | 'invites' | 'leaderboard' | 'profile' | 'scores' | 'admin';
