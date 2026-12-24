import { callApi } from '../telegram';
import type { WebApp } from '../telegram';
import type {
  ChannelPost, DigestSettings, DigestPreview,
  BankStats, AdminFixture, AccountKind, MaskedAccount, WinnerAccount,
  ManualPredictionResult,
  ShadowReview,
  ContestData,
  ResultData,
  LeaderboardData,
  ProfileData,
  Submission,
  Question,
  ContestAdmin,
  ContestItemAdmin,
  AnswerOption,
  ChampionshipData, PrizeSettings, PrizeReport,
  ChampionshipPeriod,
  LeaderboardSource,
  RankingData,
  DailyQuiz, QuizResult, ContestItem,
  InviteProgress,
  InviteReport,
  PredictionMatch,
  HistoryFilter, HistoryMatch, UnreadSummary, ViewedResult,
  PredictionReceipt,
  PredictionRegion,
  PredictionReview,
  ScheduledPrediction,
} from './contracts';

export const api = {
  channel: {
    digest: (app: WebApp) => callApi<DigestSettings>(app, 'invites', { action: 'digest_settings' }),
    previewEvening: (app: WebApp, { channelId, revision }: DigestSettings) =>
      callApi<{ text: string; reason: string } | null>(app, 'invites', { action: 'preview_evening', channelId, revision }),
    saveDigest: (app: WebApp, settings: DigestSettings) =>
      callApi<DigestSettings>(app, 'invites', { ...settings, action: 'save_digest' }),
    preview: (app: WebApp, settings: DigestSettings) =>
      callApi<DigestPreview | null>(app, 'invites', { ...settings, action: 'preview_digest' }),
    get: (app: WebApp) => callApi<ChannelPost>(app, 'invites', { action: 'channel_settings' }),
    save: (app: WebApp, post: ChannelPost) =>
      callApi<ChannelPost>(app, 'invites', { ...post, action: 'save_channel' }),
    publish: (app: WebApp, { channelId, revision }: ChannelPost) =>
      callApi<ChannelPost>(app, 'invites', { action: 'publish_channel', channelId, revision }),
  },
  player: {
    getDailyQuiz: (app: WebApp) =>
      callApi<DailyQuiz>(app, 'player', { action: 'daily_quiz' }),
    startQuiz: (app: WebApp, contestId: number) =>
      callApi<DailyQuiz>(app, 'player', { action: 'quiz_start', contestId, requestKey: crypto.randomUUID() }),
    saveQuizAnswer: (app: WebApp, runId: number, itemId: number, option: AnswerOption) =>
      callApi<ContestItem>(app, 'player', { action: 'quiz_save', runId, itemId, option }),
    finishQuiz: (app: WebApp, runId: number) =>
      callApi<QuizResult>(app, 'player', { action: 'quiz_finish', runId }),
    quizResult: (app: WebApp, runId: number) =>
      callApi<QuizResult>(app, 'player', { action: 'quiz_result', runId }),
    getToday: (app: WebApp) =>
      callApi<ContestData>(app, 'player', { action: 'get_today' }),

    submit: (app: WebApp, contestId: number, answers: Record<number, 'A' | 'B' | 'C' | 'D'>) =>
      callApi<Submission>(app, 'player', { action: 'submit', contestId, answers }),

    getResult: (app: WebApp, contestId: number) =>
      callApi<ResultData>(app, 'player', { action: 'get_result', contestId }),

    getProfile: (app: WebApp, summary = false) =>
      callApi<ProfileData>(app, 'player', { action: 'profile', summary }),

    saveAccount: (app: WebApp, kind: AccountKind, value: string) =>
      callApi<MaskedAccount[]>(app, 'player', { action: 'save_account', kind, value }),
    removeAccount: (app: WebApp, kind: AccountKind) =>
      callApi<MaskedAccount[]>(app, 'player', { action: 'remove_account', kind }),
    setAlias: (app: WebApp, alias: string) =>
      callApi<ProfileData>(app, 'player', { action: 'set_alias', alias }),
  },

  leaderboard: {
    prizeSettings: (app: WebApp, start?: number) =>
      callApi<PrizeSettings>(app, 'leaderboard', { action: 'prize_settings', start }),
    savePrize: (app: WebApp, month: PrizeSettings, amount: number, winners: number) =>
      callApi<PrizeSettings>(app, 'leaderboard', { action: 'save_prize', start: month.start, revision: month.revision, amount, winners }),
    finalizePrize: (app: WebApp, start: number, preview: string) =>
      callApi<PrizeReport>(app, 'leaderboard', { action: 'finalize_prize', start, preview }),
    winnerAccounts: (app: WebApp, start: number, userId: number) =>
      callApi<WinnerAccount[]>(app, 'leaderboard', { action: 'winner_accounts', start, userId }),
    recordPayment: (app: WebApp, start: number, userId: number, trackingCode: string, version?: string) =>
      callApi<PrizeReport>(app, 'leaderboard', { action: 'record_payment', start, userId, trackingCode, version }),
    prizeReport: (app: WebApp, start: number) =>
      callApi<PrizeReport>(app, 'leaderboard', { action: 'prize_report', start }),
    getChampionship: (app: WebApp, period: ChampionshipPeriod, offset = 0) =>
      callApi<ChampionshipData>(app, 'leaderboard', { action: 'championship', period, offset }),
    getWeekly: (app: WebApp) =>
      callApi<LeaderboardData>(app, 'leaderboard', { action: 'weekly' }),
    getRanking: (app: WebApp, source: LeaderboardSource, period: 'weekly' | 'monthly', start?: number) =>
      callApi<RankingData>(app, 'leaderboard', { action: 'ranking', source, period, start }),
  },

  predictions: {
    unread: (app: WebApp) => callApi<UnreadSummary>(app, 'predictions', { action: 'unread' }),
    history: (app: WebApp, filter: HistoryFilter, page: number) =>
      callApi<{ matches: HistoryMatch[]; hasMore: boolean }>(app, 'predictions', { action: 'history', filter, page }),
    markViewed: (app: WebApp, results: ViewedResult[]) =>
      callApi<{ ok: boolean }>(app, 'predictions', { action: 'mark_viewed', results }),
    favorite: (app: WebApp, roundId: number, key: string, enabled: boolean) =>
      callApi<{ key: string; enabled: boolean }>(app, 'predictions', { action: 'favorite', roundId, key, enabled }),
    calendar: (app: WebApp) =>
      callApi<{ day: number; favorites: string[]; matches: ScheduledPrediction[] }>(app, 'predictions', { action: 'calendar' }),
    open: (app: WebApp) => callApi<{ matches: PredictionMatch[] }>(app, 'predictions', { action: 'list' }),
    schedule: (app: WebApp, day: number, region: PredictionRegion) =>
      callApi<{ day: number; favorites: string[]; matches: ScheduledPrediction[] }>(app, 'predictions', { action: 'schedule', day, region }),
    submit: (app: WebApp, roundId: number, homeGoals: number, awayGoals: number) =>
      callApi<PredictionReceipt>(app, 'predictions', { action: 'submit', roundId, homeGoals, awayGoals }),
    review: (app: WebApp, roundId: number) =>
      callApi<PredictionReview>(app, 'predictions', { action: 'review', roundId }),
  },

  invites: {
    link: (app: WebApp) => callApi<{ url: string }>(app, 'invites', { action: 'get_link' }),
    progress: (app: WebApp) => callApi<InviteProgress>(app, 'invites', { action: 'get_progress' }),
    report: (app: WebApp) => callApi<InviteReport>(app, 'invites', { action: 'report' }),
  },

  adminQuestions: {
    list: (app: WebApp, search = '', offset = 0) =>
      callApi<{ questions: Question[]; stats: BankStats; hasMore: boolean }>(app, 'adminQuestions', { action: 'list', search, offset }),

    listApproved: (app: WebApp) =>
      callApi<{ questions: Question[] }>(app, 'adminQuestions', { action: 'list_approved' }),

    create: (app: WebApp, category: Question['category'], difficulty: Question['difficulty']) =>
      callApi<{ questionId: number }>(app, 'adminQuestions', { action: 'create', category, difficulty }),

    addVersion: (app: WebApp, questionId: number, data: {
      questionText: string; optionA: string; optionB: string; optionC: string; optionD: string;
      correctOption: 'A' | 'B' | 'C' | 'D'; explanation: string; source: string;
    }) =>
      callApi(app, 'adminQuestions', { action: 'add_version', questionId, ...data }),

    update: (app: WebApp, questionId: number, versionId: number, status: 'approved' | 'rejected') =>
      callApi(app, 'adminQuestions', { action: 'update', questionId, versionId, status }),
  },

  adminPredictions: {
    fixtures: (app: WebApp) => callApi<AdminFixture[]>(app, 'adminPredictions', { action: 'publishable' }),
    shadow: (app: WebApp) => callApi<ShadowReview[]>(app, 'adminPredictions', { action: 'recent_shadow' }),
    publish: (app: WebApp, matchId: number) => callApi<{ roundId: number }>(app, 'adminPredictions', { action: 'publish_fixture', matchId }),
    settle: async (app: WebApp, result: ManualPredictionResult) => { await callApi(app, 'adminPredictions', { action: 'settle', result }); },
  },

  adminContest: {
    list: (app: WebApp) =>
      callApi<{ contests: ContestAdmin[] }>(app, 'adminContest', { action: 'list' }),

    create: (app: WebApp, contestDate: number) =>
      callApi<{ contestId: number }>(app, 'adminContest', { action: 'create', contestDate }),

    addItems: (app: WebApp, contestId: number, items: Array<{ questionId: number; position: number }>) =>
      callApi(app, 'adminContest', { action: 'add_items', contestId, items }),

    getWithAnswers: (app: WebApp, contestId: number) =>
      callApi<{ items: ContestItemAdmin[] }>(app, 'adminContest', { action: 'get_with_answers', contestId }),

    publish: (app: WebApp, contestId: number) =>
      callApi(app, 'adminContest', { action: 'publish', contestId }),

    close: (app: WebApp, contestId: number) =>
      callApi(app, 'adminContest', { action: 'close', contestId }),

    voidQuestion: (app: WebApp, contestId: number, itemId: number, reason: string) =>
      callApi(app, 'adminContest', { action: 'void_question', contestId, itemId, reason }),
  },
};
