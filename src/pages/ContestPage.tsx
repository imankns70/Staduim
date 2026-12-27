import { useRef } from 'react';
import { ArrowRight, ArrowLeft, Timer, Star, X, Check, Circle, Flag } from 'lucide-react';
import type { AnswerOption, ContestData } from '../api/contracts';
import { nextQuestion } from './gameplay';
import { Ball } from '../components/GameArt';
import { PageStatus } from '../components/PageStatus';

interface ContestPageProps {
  contestData: ContestData | null;
  pending: boolean;
  error: string;
  submitting: boolean;
  savingOption: AnswerOption | null;
  remaining: number;
  onLeave: () => void;
  onRefresh: () => void;
  onAnswerSelect: (itemId: number, option: 'A' | 'B' | 'C' | 'D') => void;
  onSubmit: () => void;
  onNavigate: (index: number) => void;
  selectedAnswers: Record<number, 'A' | 'B' | 'C' | 'D'>;
  currentQuestionIndex: number;
}

export function ContestPage({
  contestData,
  pending,
  error,
  submitting,
  savingOption,
  remaining,
  onLeave,
  onRefresh,
  onAnswerSelect,
  onSubmit,
  onNavigate,
  selectedAnswers,
  currentQuestionIndex: localIndex,
}: ContestPageProps) {
  const getDifficultyLabel = (difficulty: string) => {
    switch (difficulty) {
      case 'easy': return 'آسان';
      case 'medium': return 'متوسط';
      case 'hard': return 'سخت';
      default: return difficulty;
    }
  };

  const confirm = useRef<HTMLDialogElement>(null);
  const fa = new Intl.NumberFormat('fa-IR');
  const currentQuestion = contestData?.items[localIndex];
  const time = new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2, useGrouping: false });
  const saving = savingOption !== null;
  const canEdit = remaining > 0 && !saving && !submitting;
  const items = contestData?.items ?? [];
  const regularItems = items.filter(item => !item.isChallenge);
  const required = nextQuestion(regularItems, selectedAnswers, localIndex);
  const challengeIndex = items.findIndex(item => item.isChallenge && !selectedAnswers[item.itemId]);
  const complete = required.complete;
  const next = required.next ?? (required.complete && challengeIndex > localIndex ? challengeIndex : undefined);

  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {contestData && (
          <>
            <div className="row quiz-top">
              <button className="icon" aria-label="بازگشت به خانه" disabled={saving || submitting} onClick={onLeave}><ArrowRight/></button>
              <strong>مسابقهٔ روزانه</strong>
              <span className={remaining <= 30 ? 'urgent' : ''} role="timer" aria-label="زمان باقی‌مانده">
                <Timer size={18}/><bdi dir="ltr">{time.format(Math.floor(remaining / 60))}:{time.format(remaining % 60)}</bdi>
              </span>
            </div>
            <div className="clock-track"><div style={{ width: `${Math.min(100, remaining / 90 * 100)}%` }}/></div>
            <div className="question-nav">
              {items.map((item, idx) => {
                const answered = !!selectedAnswers[item.itemId];
                return <button key={item.itemId} aria-current={idx === localIndex ? 'step' : undefined}
                  aria-label={item.isChallenge ? `چالش ویژه، ${answered ? item.isCorrect ? 'درست' : 'اشتباه' : 'بی‌پاسخ'}` : `سؤال ${fa.format(idx + 1)}، ${answered ? item.isCorrect ? 'درست' : 'اشتباه' : 'بی‌پاسخ'}`}
                  className={answered ? item.isCorrect ? 'won' : 'missed' : ''} disabled={saving || submitting}
                  onClick={() => onNavigate(idx)}>
                  {answered ? item.isCorrect ? <Star fill="currentColor"/> : <X/> :
                    idx === localIndex ? <Ball/> : <Star/>}
                </button>;
              })}
            </div>
            {currentQuestion && (
              <div className="question-card">
                <span className="difficulty-badge">{currentQuestion.isChallenge ? 'چالش ویژه' : getDifficultyLabel(currentQuestion.difficulty)}</span>
                <h3 key={currentQuestion.itemId} aria-live="polite">{currentQuestion.questionText}</h3>
                <div className="options">
                  {(['A', 'B', 'C', 'D'] as const).map(opt => (
                    <button
                      key={opt} aria-busy={savingOption === opt}
                      className={`option ${currentQuestion.correctOption === opt ? 'correct-answer' : selectedAnswers[currentQuestion.itemId] === opt ? 'wrong-answer' : ''}`}
                      aria-pressed={selectedAnswers[currentQuestion.itemId] === opt}
                      disabled={!canEdit || !!selectedAnswers[currentQuestion.itemId]}
                      onClick={() => onAnswerSelect(currentQuestion.itemId, opt)}
                    >
                      <span className="choice-mark">{savingOption === opt ? <span className="spinner"/> : currentQuestion.correctOption === opt ? <Check/> :
                        selectedAnswers[currentQuestion.itemId] === opt ? <X/> : <Circle size={18}/>}</span>
                      <span>{currentQuestion[`option${opt}`]}</span>
                    </button>
                  ))}
                </div>
                {currentQuestion.correctOption && <div className={currentQuestion.isCorrect ? 'notice feedback' : 'error feedback'} role="status">
                  <strong>{currentQuestion.isChallenge
                    ? currentQuestion.isCorrect
                      ? <><Star size={20} fill="currentColor"/> چالش رو حل کردی! یک امتیاز چالش گرفتی</>
                      : <>این بار چالش ویژه رو از دست دادی.</>
                    : currentQuestion.isCorrect
                      ? <><Star size={20} fill="currentColor"/> گل زدی! یک ستاره گرفتی</>
                      : <>جواب درست {currentQuestion[`option${currentQuestion.correctOption}`]} بود.</>}</strong>
                  {currentQuestion.explanation && <div>{currentQuestion.explanation}</div>}
                </div>}
                <div className="navigation">
                  {next !== undefined && <button className="primary" disabled={!canEdit} onClick={() => onNavigate(next)}>
                    {currentQuestion.correctOption ? 'سؤال بعدی' : 'فعلاً رد می‌کنم'} <ArrowLeft size={18}/></button>}
                  <button className={next === undefined ? 'primary' : 'finish'}
                    aria-busy={submitting} onClick={() => complete ? onSubmit() : confirm.current?.showModal()} disabled={!canEdit}>
                    {!submitting && <Flag size={17}/>}{submitting ? 'در حال ثبت…' : 'پایان بازی'}
                  </button>
                </div>
                <dialog ref={confirm} aria-labelledby="final-title">
                  <h3 id="final-title">ثبت نهایی پاسخ‌ها؟</h3>
                  <p>هنوز سؤال بی‌پاسخ داری. اگر بازی رو تموم کنی، برای اون‌ها ستاره نمی‌گیری.</p>
                  <form method="dialog" className="product-actions">
                    <button>بازگشت</button>
                    <button className="primary" onClick={onSubmit} disabled={!canEdit}>ثبت پاسخ‌ها</button>
                  </form>
                </dialog>
              </div>
            )}
            {error && <button type="button" disabled={pending || saving || submitting} onClick={onRefresh}>{remaining ? 'بازخوانی مسابقه' : 'دریافت نتیجه'}</button>}
          </>
        )}
      </section>
    </PageStatus>
  );
}
