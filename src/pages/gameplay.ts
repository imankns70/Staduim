import type { AnswerOption, ContestItem } from '../api/contracts';

// Stars only describe points already awarded by the daily quiz.
export function dailyStars(score: number) {
  return Math.floor(score / 20);
}

export function nextQuestion(
  items: Pick<ContestItem, 'itemId'>[], answers: Record<number, AnswerOption>, current = -1,
) {
  const unanswered = items.flatMap(({ itemId }, i) => answers[itemId] ? [] : [i]);
  return {
    complete: !unanswered.length,
    next: unanswered.find(i => i > current) ?? unanswered.find(i => i !== current),
  };
}

export const outcomes = [
  { label: 'برد میزبان', home: '1', away: '0' },
  { label: 'مساوی', home: '0', away: '0' },
  { label: 'برد مهمان', home: '0', away: '1' },
];

export function selectedOutcome({ home, away }: { home: string; away: string }) {
  if (!home || !away) return undefined;
  return outcomes.find(item => Math.sign(+item.home - +item.away) === Math.sign(+home - +away));
}
