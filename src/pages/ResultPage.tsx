import { tehranDate } from '../telegram';
import type { ResultData } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';

interface ResultPageProps {
  resultData: ResultData | null;
  pending: boolean;
  error: string;
  onBack: () => void;
}

export function ResultPage({
  resultData,
  pending,
  error,
  onBack,
}: ResultPageProps) {
  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {resultData && (
          <>
            <h2>نتیجه مسابقه</h2>
            <p className="date">{tehranDate.format(resultData.contest.contestDate)}</p>
            <div className="total-score">امتیاز کل: {resultData.totalScore.toLocaleString('fa-IR')} / {resultData.maxScore.toLocaleString('fa-IR')}</div>
            <div className="results-list">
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
                      <p className="explanation"><strong>توضیح:</strong> {item.explanation}</p>
                      <p className="source"><strong>منبع:</strong> {item.source}</p>
                      <p className="score">امتیاز: {item.scoreAwarded.toLocaleString('fa-IR')} / {item.scoreValue.toLocaleString('fa-IR')}</p>
                    </>
                  )}
                </div>
              ))}
            </div>
            <button onClick={onBack}>بازگشت به مسابقه امروز</button>
          </>
        )}
      </section>
    </PageStatus>
  );
}
