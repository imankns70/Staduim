import type { ContestData, ContestItem } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';

interface ContestPageProps {
  contestData: ContestData | null;
  pending: boolean;
  error: string;
  submitting: boolean;
  saving: boolean;
  remaining: number;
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

  const getDifficultyColor = (difficulty: string) => {
    switch (difficulty) {
      case 'easy': return '#4ade80';
      case 'medium': return '#fbbf24';
      case 'hard': return '#f87171';
      default: return '#888';
    }
  };

  const currentQuestion = contestData?.items[localIndex];
  const time = new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2, useGrouping: false });
  const canEdit = remaining > 0 && !saving && !submitting;

  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {contestData && (
          <>
            <p className="question-counter" role="timer">زمان باقی‌مانده <bdi dir="ltr">
              {time.format(Math.floor(remaining / 60))}:{time.format(remaining % 60)}
            </bdi></p>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${((localIndex + 1) / contestData.items.length) * 100}%` }} />
            </div>
            <p className="question-counter">سؤال {localIndex + 1} از {contestData.items.length}</p>

            {currentQuestion && (
              <div className="question-card">
                <span className="difficulty-badge" style={{ background: getDifficultyColor(currentQuestion.difficulty) }}>
                  {getDifficultyLabel(currentQuestion.difficulty)} — {currentQuestion.scoreValue} امتیاز
                </span>
                <h3>{currentQuestion.questionText}</h3>
                <div className="options">
                  {(['A', 'B', 'C', 'D'] as const).map(opt => (
                    <button
                      key={opt}
                      className={`option ${selectedAnswers[currentQuestion.itemId] === opt ? 'selected' : ''}`}
                      aria-pressed={selectedAnswers[currentQuestion.itemId] === opt}
                      disabled={!canEdit}
                      onClick={() => onAnswerSelect(currentQuestion.itemId, opt)}
                    >
                      <span className="option-letter">{opt}</span>
                      <span>{currentQuestion[`option${opt}` as keyof ContestItem] as string}</span>
                    </button>
                  ))}
                </div>
                <div className="navigation">
                  <button onClick={() => onNavigate(Math.max(0, localIndex - 1))} disabled={localIndex === 0}>
                    قبلی
                  </button>
                  <span>{localIndex + 1} / {contestData.items.length}</span>
                  <button
                    onClick={() => onNavigate(Math.min(contestData.items.length - 1, localIndex + 1))}
                    disabled={localIndex === contestData.items.length - 1}
                  >
                    بعدی
                  </button>
                </div>
              </div>
            )}

            <div className="question-nav">
              {contestData.items.map((item, idx) => (
                <button
                  key={item.itemId}
                  className={`nav-btn ${idx === localIndex ? 'current' : ''} ${selectedAnswers[item.itemId] ? 'answered' : ''}`}
                  onClick={() => onNavigate(idx)}
                >
                  {idx + 1}
                </button>
              ))}
            </div>

            {contestData.items.length > 0 && (
              <button className="submit-btn" onClick={onSubmit} disabled={!canEdit}>
                {submitting ? 'در حال ثبت…' : saving ? 'در حال ذخیرهٔ پاسخ…' : 'ثبت نهایی پاسخ‌ها'}
              </button>
            )}
            {error && <button type="button" disabled={pending || saving || submitting} onClick={onRefresh}>بازخوانی مسابقه</button>}
          </>
        )}
      </section>
    </PageStatus>
  );
}
