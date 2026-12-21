import { useRef } from 'react';
import { ArrowRight, ArrowLeft, Timer } from 'lucide-react';
import type { ContestData, ContestItem } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';

interface ContestPageProps {
  contestData: ContestData | null;
  pending: boolean;
  error: string;
  submitting: boolean;
  saving: boolean;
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
  saving,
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
  const canEdit = remaining > 0 && !saving && !submitting;

  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {contestData && (
          <>
            <div className="row quiz-top">
              <button className="icon" aria-label="بازگشت به خانه" disabled={saving || submitting} onClick={onLeave}><ArrowRight/></button>
              <strong>سؤال {fa.format(localIndex + 1)} از {fa.format(contestData.items.length)}</strong>
              <span className={remaining <= 30 ? 'urgent' : ''} role="timer" aria-label="زمان باقی‌مانده">
                <Timer size={18}/><bdi dir="ltr">{time.format(Math.floor(remaining / 60))}:{time.format(remaining % 60)}</bdi>
              </span>
            </div>
            <div className="question-nav">
              {contestData.items.map((item, idx) => (
                <button key={item.itemId} aria-current={idx === localIndex ? 'step' : undefined}
                  aria-label={`سؤال ${fa.format(idx + 1)}${selectedAnswers[item.itemId] ? '، پاسخ داده شده' : ''}`}
                  className={selectedAnswers[item.itemId] ? 'answered' : ''}
                  onClick={() => onNavigate(idx)}>{fa.format(idx + 1)}</button>
              ))}
            </div>
            {currentQuestion && (
              <div className="question-card">
                <span className="difficulty-badge">
                  {getDifficultyLabel(currentQuestion.difficulty)} — {fa.format(currentQuestion.scoreValue)} امتیاز
                </span>
                <h3 aria-live="polite">{currentQuestion.questionText}</h3>
                <div className="options">
                  {(['A', 'B', 'C', 'D'] as const).map((opt, index) => (
                    <button
                      key={opt}
                      className={`option ${currentQuestion.correctOption === opt ? 'correct-answer' : selectedAnswers[currentQuestion.itemId] === opt ? 'wrong-answer' : ''}`}
                      aria-pressed={selectedAnswers[currentQuestion.itemId] === opt}
                      disabled={!canEdit || !!currentQuestion.correctOption}
                      onClick={() => onAnswerSelect(currentQuestion.itemId, opt)}
                    >
                      <span className="option-letter">{fa.format(index + 1)}</span>
                      <span>{currentQuestion[`option${opt}` as keyof ContestItem] as string}</span>
                    </button>
                  ))}
                </div>
                {currentQuestion.correctOption && <div className={currentQuestion.isCorrect ? 'notice feedback' : 'error feedback'} role="status">
                  <strong>{currentQuestion.isCorrect ? `درست بود! ${fa.format(currentQuestion.scoreValue)} امتیاز` :
                    `اشتباه بود. پاسخ درست گزینهٔ ${fa.format('ABCD'.indexOf(currentQuestion.correctOption) + 1)} بود`}</strong>
                  {currentQuestion.explanation && <div>{currentQuestion.explanation}</div>}
                </div>}
                <div className="navigation">
                  <button onClick={() => onNavigate(localIndex - 1)} disabled={localIndex === 0}>قبلی</button>
                  {localIndex < contestData.items.length - 1 &&
                    <button className="primary" onClick={() => onNavigate(localIndex + 1)}>بعدی <ArrowLeft size={18}/></button>}
                  <button className={localIndex === contestData.items.length - 1 ? 'primary' : 'finish'}
                    onClick={() => contestData.items.every(item => selectedAnswers[item.itemId]) ? onSubmit() : confirm.current?.showModal()} disabled={!canEdit}>
                    {submitting ? 'در حال ثبت…' : saving ? 'ذخیره…' : 'ثبت نهایی'}
                  </button>
                </div>
                <dialog ref={confirm} aria-labelledby="final-title">
                  <h3 id="final-title">ثبت نهایی پاسخ‌ها؟</h3>
                  <p>{fa.format(contestData.items.filter(item => selectedAnswers[item.itemId]).length)} از {fa.format(contestData.items.length)} سؤال را پاسخ دادی. سؤال‌های بی‌پاسخ امتیازی ندارند.</p>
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
