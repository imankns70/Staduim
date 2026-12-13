export const SCORE_VALUES = { easy: 10, medium: 15, hard: 20 };

export const PREDICTION_POINTS = { exact: 30, correctOutcome: 10, weeklyCap: 60 };

export const TOPIC_PILOT = {
  quotaPerCategoryPerDay: 5,
  pointsByDifficulty: SCORE_VALUES,
  rawDailyCap: 100,
  countedDailyCap: 20,
  countedWeeklyCap: 70,
  categories: ['iran_football', 'europe_football'],
};

export function topicDailyScore(validRawPoints) {
  const dailyRaw = Math.min(TOPIC_PILOT.rawDailyCap, validRawPoints);
  return { dailyRaw, dailyCounted: Math.min(TOPIC_PILOT.countedDailyCap, dailyRaw) };
}

export function topicWeeklyScore(days) {
  return Math.min(TOPIC_PILOT.countedWeeklyCap, days.reduce((total, points) => total + points, 0));
}

export function dailyWeeklyScore(rounds) {
  return [...rounds].sort((a, b) => b - a).slice(0, 4)
    .reduce((total, score) => total + Math.max(0, Math.min(70, score)), 0);
}
