import { DailyRecords } from '../components/DailyRecords';
import { tehranDate } from '../telegram';
import type { QuizResult } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';

interface ResultPageProps {
  resultData: QuizResult | null;
  pending: boolean;
  error: string;
  onLeaderboard: () => void;
  onBack: () => void;
}

export function ResultPage({
  resultData,
  pending,
  error,
  onBack, onLeaderboard,
}: ResultPageProps) {
  const fa = new Intl.NumberFormat('fa-IR');
  const items = resultData?.items ?? [];
  const correct = items.filter(item => item.isCorrect).length;
  const empty = items.filter(item => !item.userAnswer).length;
  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {resultData && (
          <>
            <h2>نتیجه مسابقه</h2>
            <p className="date">{tehranDate.format(resultData.contest.contestDate)} · {fa.format(resultData.elapsed)} ثانیه</p>
            <div className="total-score">
              <strong>این دور {fa.format(resultData.totalScore)} از {fa.format(resultData.maxScore)} امتیاز</strong>
              <div>{resultData.added ? `${fa.format(resultData.added)} امتیاز به جدول ماهانه اضافه شد` : 'امتیاز جدول ماهانه تغییری نکرد'}</div>
            </div>
            <div className="stats-grid">
              <strong className="check">{fa.format(correct)} درست</strong>
              <strong className="wrong">{fa.format(items.length - correct - empty)} اشتباه</strong>
              <strong>{fa.format(empty)} بی‌پاسخ</strong>
            </div>
            <DailyRecords {...resultData}/>
            <div className="product-actions">
              <button className="primary" onClick={onBack}>دوباره بازی کن</button>
              <button onClick={onLeaderboard}>جدول ماهانه</button>
            </div>
            <details className="results-list"><summary>مرور پاسخ‌ها</summary>
              {resultData.items.map((item) => (
                <div key={item.itemId} className={`result-item ${item.isCorrect ? 'correct' : 'incorrect'}`}>
                  <h4>سؤال {item.position.toLocaleString('fa-IR')}: {item.questionText}</h4>
                  {item.voidReason ? (
                    <p>این سؤال باطل شد. {item.voidReason}</p>
                  ) : (
                    <>
                      <div className="options-review">
                        {(['A', 'B', 'C', 'D'] as const).map((opt, i) => (
                          <div key={opt} className={`option-review ${opt === item.correctOption ? 'correct-answer' : ''} ${item.userAnswer === opt ? 'user-answer' : ''}`}>
                            <span className="option-letter">{(i + 1).toLocaleString('fa-IR')}</span>
                            <span>{item[`option${opt}` as keyof typeof item] as string}</span>
                            {opt === item.correctOption && <span className="check">✓</span>}
                            {item.userAnswer === opt && opt !== item.correctOption && <span className="cross">✗</span>}
                          </div>
                        ))}
                      </div>
                      {item.explanation && <p className="explanation">{item.explanation}</p>}
                      {item.source && <p className="source">{/^https?:\/\//i.test(item.source) ? <a href={item.source} target="_blank" rel="noopener noreferrer">مشاهدهٔ منبع پاسخ</a> : item.source}</p>}
                      <p className="score">امتیاز: {item.scoreAwarded.toLocaleString('fa-IR')} / {item.scoreValue.toLocaleString('fa-IR')}</p>
                    </>
                  )}
                </div>
              ))}
            </details>
          </>
        )}
      </section>
    </PageStatus>
  );
}
