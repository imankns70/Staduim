import { callServerless } from '../telegram';
import type { WebApp } from '../telegram';
import type {
  AdminFixture,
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
  TopicToday,
  TopicResult,
  TopicReceipt,
  AnswerOption,
  ChampionshipData,
  ChampionshipPeriod,
  LeaderboardSource,
  RankingData,
  DailyQuiz,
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
      callServerless<DailyQuiz>(app, 'player', { action: 'quiz_start', contestId }),
    saveQuizAnswer: (app: WebApp, contestId: number, itemId: number, option: AnswerOption) =>
      callServerless<{ itemId: number; option: AnswerOption }>(app, 'player', { action: 'quiz_save', contestId, itemId, option }),
    finishQuiz: (app: WebApp, contestId: number) =>
      callServerless<DailyQuiz>(app, 'player', { action: 'quiz_finish', contestId }),
    getToday: (app: WebApp) =>
      callServerless<ContestData>(app, 'player', { action: 'get_today' }),

    submit: (app: WebApp, contestId: number, answers: Record<number, 'A' | 'B' | 'C' | 'D'>) =>
      callServerless<Submission>(app, 'player', { action: 'submit', contestId, answers }),

    getResult: (app: WebApp, contestId: number) =>
      callServerless<ResultData>(app, 'player', { action: 'get_result', contestId }),

    getProfile: (app: WebApp) =>
      callServerless<ProfileData>(app, 'player', { action: 'profile' }),

    setAlias: (app: WebApp, alias: string) =>
      callServerless<ProfileData>(app, 'player', { action: 'set_alias', alias }),
  },

  leaderboard: {
    getChampionship: (app: WebApp, period: ChampionshipPeriod, start?: number) =>
      callServerless<ChampionshipData>(app, 'leaderboard', { action: 'championship', period, start }),
    getWeekly: (app: WebApp) =>
      callServerless<LeaderboardData>(app, 'leaderboard', { action: 'weekly' }),
    getRanking: (app: WebApp, source: LeaderboardSource, period: 'weekly' | 'monthly', start?: number) =>
      callServerless<RankingData>(app, 'leaderboard', { action: 'ranking', source, period, start }),
  },

  predictions: {
    open: (app: WebApp) => callServerless<{ matches: PredictionMatch[] }>(app, 'predictions', { action: 'list' }),
    schedule: (app: WebApp, day: number, region: PredictionRegion) =>
      callServerless<{ matches: ScheduledPrediction[] }>(app, 'predictions', { action: 'schedule', day, region }),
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

  topics: {
    getToday: (app: WebApp) =>
      callServerless<TopicToday>(app, 'topicChallenges', { action: 'get_today' }),

    submitAnswer: (app: WebApp, itemId: number, selectedOption: AnswerOption) =>
      callServerless<TopicReceipt>(app, 'topicChallenges', { action: 'submit_answer', itemId, selectedOption }),

    getResult: (app: WebApp, challengeId: number) =>
      callServerless<TopicResult>(app, 'topicChallenges', { action: 'get_result', challengeId }),
  },

  adminQuestions: {
    list: (app: WebApp) =>
      callServerless<{ questions: Question[] }>(app, 'adminQuestions', { action: 'list' }),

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
