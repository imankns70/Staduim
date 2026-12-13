import { tehranDate, tehranTime } from '../telegram';
import type { ContestData } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';

interface HomePageProps {
  contestData: ContestData | null;
  pending: boolean;
  error: string;
  onStartContest: () => void;
  onViewResult: (contestId: number) => void;
}

export function HomePage({
  contestData,
  pending,
  error,
  onStartContest,
  onViewResult,
}: HomePageProps) {
  const resultId = contestData?.latestResultContestId;
  const formatTimeRemaining = (timestamp: number) => {
    const now = Date.now();
    const diff = timestamp - now;
    if (diff <= 0) return 'زمان تمام شده';
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours} ساعت و ${minutes} دقیقه`;
  };

  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {contestData?.contest ? (
          <>
            <div className="contest-card">
              <h2>مسابقه امروز</h2>
              <p className="date">{tehranDate.format(contestData.contest.contestDate)}</p>
              <p className="deadline">مهلت: {formatTimeRemaining(contestData.contest.closesAt)}</p>
              {!contestData.submission && (
                <>
                  <p>{contestData.items.length} سؤال — سقف امتیاز: ۷۰</p>
                  <button onClick={onStartContest} disabled={pending}>
                    شروع مسابقه
                  </button>
                </>
              )}
            </div>
            {contestData.submission && (
              <div className="contest-card submitted">
                <h3>شما در این مسابقه شرکت کرده‌اید</h3>
                <p>پاسخ‌ها ثبت شد. نتیجه پس از بسته‌شدن دور نمایش داده می‌شود.</p>
                <p className="date">{tehranTime.format(contestData.submission.submittedAt)}</p>
              </div>
            )}
          </>
        ) : (
          !pending && <p>در حال حاضر مسابقه‌ای برای امروز باز نیست.</p>
        )}
        {resultId && (
          <button onClick={() => onViewResult(resultId)} disabled={pending}>
            مشاهدهٔ آخرین نتیجه
          </button>
        )}
      </section>
    </PageStatus>
  );
}
