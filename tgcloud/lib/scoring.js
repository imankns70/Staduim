export const SCORE_VALUES = { easy: 10, medium: 15, hard: 20 };

export const PREDICTION_POINTS = { exact: 30, correctOutcome: 10 };

export function dailyWeeklyScore(rounds) {
  return rounds.reduce((total, score) => total + Math.max(0, score), 0);
}
