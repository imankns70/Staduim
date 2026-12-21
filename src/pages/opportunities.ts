import type { DailyQuiz, ScheduledPrediction } from '../api/contracts';

export function opportunities(daily: DailyQuiz, matches: ScheduledPrediction[]) {
  const completedQuiz = !!daily.submission && !daily.attempt;
  const playable = !completedQuiz && (!!daily.attempt || daily.categories.some(
    round => round.contest?.status === 'published' && round.questionCount > 0,
  ));
  const submitted = matches.filter(match => match.prediction).length;
  // The schedule is ordered by kickoff, then by round ID.
  const open = matches.filter(match => match.status === 'open' && !match.prediction);
  const done = Number(completedQuiz) + submitted;
  const total = done + Number(playable) + open.length;
  return { playable, completedQuiz, submitted, open, done, total };
}
