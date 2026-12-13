import { PageStatus } from '../components/PageStatus';
import type { DailyQuiz, FootballCategory } from '../api/contracts';
import { tehranDate } from '../telegram';

export function ActivityHome({ onDaily, onPredictions }: { onDaily: () => void; onPredictions: () => void }) {
  return (
    <div className="home-activities">
      <section>
        <h2>مسابقهٔ روزانه</h2>
        <p>در یکی از دو دستهٔ فوتبال ایران و اروپا بازی کنید.</p>
        <button type="button" onClick={onDaily}>مسابقهٔ روزانه</button>
      </section>
      <section>
        <h2>پیش‌بینی بازی‌ها</h2>
        <p>تعداد گل هر دو تیم را پیش از شروع بازی پیش‌بینی کنید.</p>
        <button type="button" onClick={onPredictions}>پیش‌بینی بازی‌ها</button>
      </section>
    </div>
  );
}

export function DailyQuizPage({ data, category, pending, error, onRetry, onSelect, onStart, onResult }: {
  data: DailyQuiz | null;
  category: FootballCategory | null;
  pending: boolean;
  error: string;
  onRetry: () => void;
  onSelect: (category: FootballCategory) => void;
  onStart: () => void;
  onResult: (contestId: number) => void;
}) {
  const latest = data?.latestResultContestId;
  const selected = data?.categories.find(round => round.category === category);
  return (
    <PageStatus pending={pending} error={error}>
      <section>
        <h2>مسابقهٔ روزانه</h2>
        {data && (
          <>
            <p className="date">{tehranDate.format(data.day)}</p>
            {data.submission ? <p role="status">دور امروز پایان یافت · رسید {data.submission.submissionId}</p> : (
              <>
                <div className="product-actions">
                  {data.categories.map(round => {
                    const available = round.contest?.status === 'published' && round.questionCount > 0;
                    return (
                      <button type="button" key={round.category} aria-pressed={category === round.category}
                        disabled={!available || pending} onClick={() => onSelect(round.category)}>
                        {round.category === 'iran_football' ? 'فوتبال ایران' : 'فوتبال اروپا'}
                        {' · '}{available ? `${round.questionCount} سؤال` : 'در دسترس نیست'}
                      </button>
                    );
                  })}
                </div>
                <button type="button" disabled={pending || selected?.contest?.status !== 'published' || !selected.questionCount}
                  onClick={onStart}>شروع مسابقه</button>
              </>
            )}
            {latest != null && <button type="button" onClick={() => onResult(latest)}>آخرین نتیجهٔ بسته‌شده</button>}
          </>
        )}
        {error && <button type="button" onClick={onRetry}>تلاش دوباره</button>}
      </section>
    </PageStatus>
  );
}
