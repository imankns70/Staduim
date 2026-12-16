export const SCORE_VALUES = { easy: 10, medium: 15, hard: 20 };

export const PREDICTION_POINTS = { exact: 30, correctOutcome: 10 };

export const TOPIC_PILOT = {
  quotaPerCategoryPerDay: 5,
  pointsByDifficulty: SCORE_VALUES,
  categories: ['iran_football', 'europe_football'],
};

export function topicDailyScore(validRawPoints) {
  const dailyRaw = Math.max(0, validRawPoints);
  return { dailyRaw, dailyCounted: dailyRaw };
}

export function topicWeeklyScore(days) {
  return days.reduce((total, points) => total + Math.max(0, points), 0);
}

export function dailyWeeklyScore(rounds) {
  return [...rounds].sort((a, b) => b - a).slice(0, 4)
    .reduce((total, score) => total + Math.max(0, Math.min(70, score)), 0);
}
