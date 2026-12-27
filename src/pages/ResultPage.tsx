import { dailyStars } from './gameplay';
import { Ball, Cup, Stars } from '../components/GameArt';
import { Check, Crosshair, RotateCcw, X } from 'lucide-react';
import { tehranDate } from '../telegram';
import type { QuizResult } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';

interface ResultPageProps {
  resultData: QuizResult | null;
  pending: boolean;
  error: string;
  onLeaderboard: () => void;
  onPredictions: () => void;
  onBack: () => void;
}

export function ResultPage({
  resultData,
  pending,
  error,
  onBack, onLeaderboard, onPredictions,
}: ResultPageProps) {
  const fa = new Intl.NumberFormat('fa-IR');
  const items = resultData?.items ?? [];
  const full = resultData?.dailyScore === 100;
  const normalQuestionCount = items.filter(item => !item.isChallenge).length;
  const hardChallenge = items.find(item => item.isChallenge);
  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {resultData && (
          <>
            <div className="celebration">
              {resultData.totalScore ? <Cup/> : <Ball/>}
              <h2>{resultData.totalScore === 100 ? 'درخشیدی!' : resultData.added ? 'رکورد تازه!' :
                resultData.totalScore ? 'خسته نباشی!' : 'یه دور دیگه امتحان کن'}</h2>
              <Stars count={dailyStars(resultData.totalScore)} max={normalQuestionCount}/>
              <p role="status">{resultData.added ? `${fa.format(resultData.added)} امتیاز به جدول ماهانه اضافه شد` :
                'امتیاز جدول ماهانه تغییری نکرد'}</p>
              <small>{full ? 'رکورد این روز کامله. بازی بیشتر برای تمرینه.' : 'فقط بهترین دورِ روز به جدول می‌ره.'}</small>
              {hardChallenge && <p className="challenge-result" role="status">{hardChallenge.isCorrect
                ? 'چالش ویژه رو با موفقیت حل کردی؛ یک امتیاز مستقل گرفتی.'
                : 'چالش ویژه این بار حل نشد؛ رکورد مسابقهٔ عادی‌ات محفوظ موند.'}</p>}
            </div>
            <button className="primary play" onClick={full ? onPredictions : onBack}>
              {full ? <><Crosshair size={19}/> بریم پیش‌بینی</> : <><RotateCcw size={19}/> دوباره بازی کن</>}
            </button>
            <div className="product-actions">
              <button onClick={full ? onBack : onPredictions}>{full ? 'بازی دوباره' : 'پیش‌بینی بازی‌ها'}</button>
              <button onClick={onLeaderboard}>جدول ماهانه</button>
            </div>
            <details className="results-list"><summary>مرور پاسخ‌ها و امتیازها</summary>
              <p>{tehranDate.format(resultData.contest.contestDate)} · {fa.format(resultData.elapsed)} ثانیه</p>
              <p>این دور {fa.format(resultData.totalScore)} از {fa.format(resultData.maxScore)} · رکورد روز {fa.format(resultData.dailyScore)}</p>
              {resultData.items.map((item) => (
                <div key={item.itemId} className={`result-item ${item.isCorrect ? 'correct' : 'incorrect'}`}>
                  <h4>{item.isChallenge && <span className="difficulty-badge">چالش ویژه · </span>}{item.questionText}</h4>
                  {item.voidReason ? (
                    <p>این سؤال باطل شد. {item.voidReason}</p>
                  ) : (
                    <>
                      <div className="options-review">
                        {!item.userAnswer && <small>بی‌پاسخ</small>}
                        {(['A', 'B', 'C', 'D'] as const).map(opt => (
                          <div key={opt} className={`option-review ${opt === item.correctOption ? 'correct-answer' : ''} ${item.userAnswer === opt ? 'user-answer' : ''}`}>
                            <span>{item[`option${opt}` as keyof typeof item] as string}</span>
                            {opt === item.correctOption && <Check className="check" aria-label="درست"/>}
                            {item.userAnswer === opt && opt !== item.correctOption && <X className="cross" aria-label="اشتباه"/>}
                          </div>
                        ))}
                      </div>
                      {item.explanation && <p className="explanation">{item.explanation}</p>}
                      {item.source && <p className="source">{/^https?:\/\//i.test(item.source) ? <a href={item.source} target="_blank" rel="noopener noreferrer">مشاهدهٔ منبع پاسخ</a> : item.source}</p>}
                      {item.isChallenge
                        ? <p className="score">امتیاز چالش: {fa.format(item.challengePoints ?? 0)} · خارج از جدول قهرمانی</p>
                        : <p className="score">امتیاز {item.scoreAwarded.toLocaleString('fa-IR')} / {item.scoreValue.toLocaleString('fa-IR')}</p>}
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
