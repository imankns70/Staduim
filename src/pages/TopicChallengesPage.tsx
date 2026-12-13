import { useCallback, useEffect, useState } from 'react';
import type { AnswerOption, FootballCategory, TopicResult, TopicToday } from '../api/contracts';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import { tehranDate } from '../telegram';
import type { WebApp } from '../telegram';

const labels: Record<FootballCategory, string> = {
  iran_football: 'فوتبال ایران',
  europe_football: 'فوتبال اروپا',
};
const choices = { A: 'الف', B: 'ب', C: 'ج', D: 'د' } as const;
const options = Object.keys(choices) as AnswerOption[];
const number = new Intl.NumberFormat('fa-IR', { useGrouping: false });

export default function TopicChallengesPage({ app }: { app: WebApp }) {
  const [today, setToday] = useState<TopicToday | null>(null);
  const [category, setCategory] = useState<FootballCategory | null>(null);
  const [selection, setSelection] = useState<{ itemId: number; option: AnswerOption } | null>(null);
  const [result, setResult] = useState<TopicResult | null>(null);
  const [pending, setPending] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadToday = useCallback(async () => {
    setPending(true);
    setError('');
    setResult(null);
    setSelection(null);
    try {
      setToday(await api.topics.getToday(app));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بارگیری چالش‌ها ناموفق بود.');
    } finally {
      setPending(false);
    }
  }, [app]);

  useEffect(() => { void loadToday(); }, [loadToday]);

  const loadResult = async (challengeId: number) => {
    setPending(true);
    setError('');
    try {
      setResult(await api.topics.getResult(app, challengeId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بارگیری نتیجه ناموفق بود.');
    } finally {
      setPending(false);
    }
  };

  const submit = async (itemId: number, option: AnswerOption) => {
    setSubmitting(true);
    setError('');
    try {
      const { receipt } = await api.topics.submitAnswer(app, itemId, option);
      setToday(current => current && {
        ...current,
        categories: current.categories.map(round => {
          const answered = round.items.find(item => item.itemId === itemId);
          if (!answered) return round;
          return {
            ...round,
            remaining: answered.receipt === null ? Math.max(0, round.remaining - 1) : round.remaining,
            items: round.items.map(item => item.itemId === itemId ? { ...item, receipt, selectedOption: option } : item),
          };
        }),
      });
      setSelection(null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'ثبت پاسخ ناموفق بود.';
      try {
        // A response can be lost after the attempt has already been saved.
        const current = await api.topics.getToday(app);
        setToday(current);
        if (current.categories.some(round => round.items.some(item => item.itemId === itemId && item.receipt !== null))) {
          setSelection(null);
        } else {
          setError(message);
        }
      } catch {
        setError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const active = today?.categories.find(round => round.category === category);
  const todayResultId = active?.status === 'closed' ? active.challengeId : null;
  const latestResult = active?.latestResult;

  return (
    <section dir="rtl" className="topic-screen" aria-label="چالش‌های موضوعی فوتبال">
      <PageStatus pending={pending} error={error}>
        {result ? (
          <>
            <div className="topic-heading">
              <h2>نتیجهٔ {labels[result.category]}</h2>
              <time className="date">{tehranDate.format(result.day)}</time>
            </div>
            {result.closed ? (
              <>
                <div className="topic-totals">
                  <div>امتیاز خام روز <strong>{number.format(result.dailyRaw)}</strong></div>
                  <div>سهم جدول از این روز <strong>{number.format(result.dailyCounted)}</strong></div>
                </div>
                <p className="date">امتیاز روز از مجموع چالش‌های ایران و اروپا محاسبه می‌شود.</p>
                <div className="results-list">
                  {result.items.map(item => (
                    <article key={item.itemId} className="result-item">
                      <h3>{item.questionText}</h3>
                      {item.voided ? <p>این سؤال باطل شده است.</p> : (
                        <p>پاسخ درست: {choices[item.correctOption]} · {item[`option${item.correctOption}`]}</p>
                      )}
                      {item.selectedOption !== null ? (
                        <>
                          <p>پاسخ شما: {item[`option${item.selectedOption}`]}</p>
                          <p>امتیاز پاسخ: {number.format(item.rawScore ?? 0)}</p>
                        </>
                      ) : <p>پاسخی ثبت نشده است.</p>}
                    </article>
                  ))}
                </div>
              </>
            ) : <p>نتیجه پس از پایان دور نمایش داده می‌شود.</p>}
            <button type="button" onClick={() => { setError(''); setResult(null); }}>بازگشت به چالش‌ها</button>
          </>
        ) : (
          <>
            <div className="topic-heading">
              <h2>چالش امروز</h2>
              {today && <time className="date">{tehranDate.format(today.day)}</time>}
            </div>
            {today && (
              <>
                <div className="topic-categories" role="group" aria-label="انتخاب دسته">
                  {today.categories.map(round => (
                    <button key={round.category} type="button" aria-pressed={category === round.category}
                      disabled={submitting}
                      onClick={() => { setCategory(round.category); setSelection(null); setError(''); }}>
                      <strong>{labels[round.category]}</strong>
                      <span>{round.status === 'unavailable' ? 'چالشی در دسترس نیست'
                        : round.status === 'closed' ? 'دور بسته شده است'
                          : `${number.format(round.remaining)} تلاش باقی مانده`}</span>
                    </button>
                  ))}
                </div>
                {active && (
                  <>
                    {active.status === 'unavailable' && <p>برای امروز در این دسته سؤالی منتشر نشده است.</p>}
                    {todayResultId !== null && (
                      <button type="button" onClick={() => void loadResult(todayResultId)}>نتیجهٔ امروز</button>
                    )}
                    {active.status === 'published' && (
                      <div className="topic-questions">
                        {active.items.map(item => {
                          const locked = item.voided || item.receipt !== null || active.remaining === 0;
                          const selected = selection?.itemId === item.itemId ? selection.option : null;
                          return (
                            <article key={item.itemId} className="question-card topic-question">
                              <h3>{number.format(item.position)}. {item.questionText}</h3>
                              {item.voided ? <p>این سؤال باطل شده است.</p> : (
                                <div className="options" role="group" aria-label={item.questionText}>
                                  {options.map(option => {
                                    const pressed = (item.selectedOption ?? selected) === option;
                                    return (
                                      <button key={option} type="button" className={`option${pressed ? ' selected' : ''}`}
                                        aria-pressed={pressed} disabled={locked || submitting}
                                        onClick={() => setSelection({ itemId: item.itemId, option })}>
                                        <span className="option-letter">{choices[option]}</span>
                                        <span>{item[`option${option}`]}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              {item.receipt !== null && (
                                <p className="topic-receipt" role="status">پاسخ ثبت شد · رسید {number.format(item.receipt)}</p>
                              )}
                              {!locked && selected !== null && (
                                <button type="button" onClick={() => void submit(item.itemId, selected)} disabled={submitting}>
                                  {submitting ? 'در حال ثبت…' : 'ثبت پاسخ'}
                                </button>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                    {latestResult && latestResult.challengeId !== todayResultId && (
                      <button type="button" className="topic-previous" disabled={submitting}
                        onClick={() => void loadResult(latestResult.challengeId)}>
                        آخرین نتیجه · {tehranDate.format(latestResult.day)}
                      </button>
                    )}
                  </>
                )}
              </>
            )}
            <button type="button" className="topic-refresh" disabled={submitting} onClick={() => void loadToday()}>
              به‌روزرسانی چالش‌ها
            </button>
          </>
        )}
      </PageStatus>
    </section>
  );
}
