import { callServerless } from '../telegram';
import type { WebApp } from '../telegram';
import type {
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
  PredictionReceipt,
  PredictionRegion,
  PredictionReview,
  ScheduledPrediction,
} from './contracts';

export const api = {
  player: {
    getDailyQuiz: (app: WebApp) =>
      callServerless<DailyQuiz>(app, 'player', { action: 'daily_quiz' }),
    startQuiz: (app: WebApp, contestId: number) =>
      callServerless<DailyQuiz>(app, 'player', { action: 'quiz_start', contestId, requestKey: crypto.randomUUID() }),
    saveQuizAnswer: (app: WebApp, runId: number, itemId: number, option: AnswerOption) =>
      callServerless<ContestItem>(app, 'player', { action: 'quiz_save', runId, itemId, option }),
    finishQuiz: (app: WebApp, runId: number) =>
      callServerless<QuizResult>(app, 'player', { action: 'quiz_finish', runId }),
    quizResult: (app: WebApp, runId: number) =>
      callServerless<QuizResult>(app, 'player', { action: 'quiz_result', runId }),
    getToday: (app: WebApp) =>
      callServerless<ContestData>(app, 'player', { action: 'get_today' }),

    submit: (app: WebApp, contestId: number, answers: Record<number, 'A' | 'B' | 'C' | 'D'>) =>
      callServerless<Submission>(app, 'player', { action: 'submit', contestId, answers }),

    getResult: (app: WebApp, contestId: number) =>
      callServerless<ResultData>(app, 'player', { action: 'get_result', contestId }),

    getProfile: (app: WebApp) =>
      callServerless<ProfileData>(app, 'player', { action: 'profile' }),

    saveAccount: (app: WebApp, kind: AccountKind, value: string) =>
      callServerless<MaskedAccount[]>(app, 'player', { action: 'save_account', kind, value }),
    removeAccount: (app: WebApp, kind: AccountKind) =>
      callServerless<MaskedAccount[]>(app, 'player', { action: 'remove_account', kind }),
    setAlias: (app: WebApp, alias: string) =>
      callServerless<ProfileData>(app, 'player', { action: 'set_alias', alias }),
  },

  leaderboard: {
    prizeSettings: (app: WebApp, start?: number) =>
      callServerless<PrizeSettings>(app, 'leaderboard', { action: 'prize_settings', start }),
    savePrize: (app: WebApp, month: PrizeSettings, amount: number, winners: number) =>
      callServerless<PrizeSettings>(app, 'leaderboard', { action: 'save_prize', start: month.start, revision: month.revision, amount, winners }),
    finalizePrize: (app: WebApp, start: number, preview: string) =>
      callServerless<PrizeReport>(app, 'leaderboard', { action: 'finalize_prize', start, preview }),
    winnerAccounts: (app: WebApp, start: number, userId: number) =>
      callServerless<WinnerAccount[]>(app, 'leaderboard', { action: 'winner_accounts', start, userId }),
    recordPayment: (app: WebApp, start: number, userId: number, trackingCode: string, version?: string) =>
      callServerless<PrizeReport>(app, 'leaderboard', { action: 'record_payment', start, userId, trackingCode, version }),
    prizeReport: (app: WebApp, start: number) =>
      callServerless<PrizeReport>(app, 'leaderboard', { action: 'prize_report', start }),
    getChampionship: (app: WebApp, period: ChampionshipPeriod, offset = 0) =>
      callServerless<ChampionshipData>(app, 'leaderboard', { action: 'championship', period, offset }),
    getWeekly: (app: WebApp) =>
      callServerless<LeaderboardData>(app, 'leaderboard', { action: 'weekly' }),
    getRanking: (app: WebApp, source: LeaderboardSource, period: 'weekly' | 'monthly', start?: number) =>
      callServerless<RankingData>(app, 'leaderboard', { action: 'ranking', source, period, start }),
  },

  predictions: {
    favorite: (app: WebApp, roundId: number, key: string, enabled: boolean) =>
      callServerless<{ key: string; enabled: boolean }>(app, 'predictions', { action: 'favorite', roundId, key, enabled }),
    calendar: (app: WebApp) =>
      callServerless<{ day: number; favorites: string[]; matches: ScheduledPrediction[] }>(app, 'predictions', { action: 'calendar' }),
    open: (app: WebApp) => callServerless<{ matches: PredictionMatch[] }>(app, 'predictions', { action: 'list' }),
    schedule: (app: WebApp, day: number, region: PredictionRegion) =>
      callServerless<{ day: number; favorites: string[]; matches: ScheduledPrediction[] }>(app, 'predictions', { action: 'schedule', day, region }),
    submit: (app: WebApp, roundId: number, homeGoals: number, awayGoals: number) =>
      callServerless<PredictionReceipt>(app, 'predictions', { action: 'submit', roundId, homeGoals, awayGoals }),
    review: (app: WebApp, roundId: number) =>
      callServerless<PredictionReview>(app, 'predictions', { action: 'review', roundId }),
  },

  invites: {
    link: (app: WebApp) => callServerless<{ url: string }>(app, 'invites', { action: 'get_link' }),
    progress: (app: WebApp) => callServerless<InviteProgress>(app, 'invites', { action: 'get_progress' }),
    report: (app: WebApp) => callServerless<InviteReport>(app, 'invites', { action: 'report' }),
  },

  adminQuestions: {
    list: (app: WebApp, search = '', offset = 0) =>
      callServerless<{ questions: Question[]; stats: BankStats; hasMore: boolean }>(app, 'adminQuestions', { action: 'list', search, offset }),

    listApproved: (app: WebApp) =>
      callServerless<{ questions: Question[] }>(app, 'adminQuestions', { action: 'list_approved' }),

    create: (app: WebApp, category: Question['category'], difficulty: Question['difficulty']) =>
      callServerless<{ questionId: number }>(app, 'adminQuestions', { action: 'create', category, difficulty }),

    addVersion: (app: WebApp, questionId: number, data: {
      questionText: string; optionA: string; optionB: string; optionC: string; optionD: string;
      correctOption: 'A' | 'B' | 'C' | 'D'; explanation: string; source: string;
    }) =>
      callServerless(app, 'adminQuestions', { action: 'add_version', questionId, ...data }),

    update: (app: WebApp, questionId: number, versionId: number, status: 'approved' | 'rejected') =>
      callServerless(app, 'adminQuestions', { action: 'update', questionId, versionId, status }),
  },

  adminPredictions: {
    fixtures: (app: WebApp) => callServerless<AdminFixture[]>(app, 'adminPredictions', { action: 'publishable' }),
    shadow: (app: WebApp) => callServerless<ShadowReview[]>(app, 'adminPredictions', { action: 'recent_shadow' }),
    publish: (app: WebApp, matchId: number) => callServerless<{ roundId: number }>(app, 'adminPredictions', { action: 'publish_fixture', matchId }),
    settle: async (app: WebApp, result: ManualPredictionResult) => { await callServerless(app, 'adminPredictions', { action: 'settle', result }); },
  },

  adminContest: {
    list: (app: WebApp) =>
      callServerless<{ contests: ContestAdmin[] }>(app, 'adminContest', { action: 'list' }),

    create: (app: WebApp, contestDate: number) =>
      callServerless<{ contestId: number }>(app, 'adminContest', { action: 'create', contestDate }),

    addItems: (app: WebApp, contestId: number, items: Array<{ questionId: number; position: number }>) =>
      callServerless(app, 'adminContest', { action: 'add_items', contestId, items }),

    getWithAnswers: (app: WebApp, contestId: number) =>
      callServerless<{ items: ContestItemAdmin[] }>(app, 'adminContest', { action: 'get_with_answers', contestId }),

    publish: (app: WebApp, contestId: number) =>
      callServerless(app, 'adminContest', { action: 'publish', contestId }),

    close: (app: WebApp, contestId: number) =>
      callServerless(app, 'adminContest', { action: 'close', contestId }),

    voidQuestion: (app: WebApp, contestId: number, itemId: number, reason: string) =>
      callServerless(app, 'adminContest', { action: 'void_question', contestId, itemId, reason }),
  },
};
