import type { LeaderboardData } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';

interface LeaderboardPageProps {
  leaderboardData: LeaderboardData | null;
  pending: boolean;
  error: string;
}

export function LeaderboardPage({
  leaderboardData,
  pending,
  error,
}: LeaderboardPageProps) {
  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {leaderboardData && (
          <>
            <h2>جدول هفته</h2>
            <p className="my-rank">رتبه شما: {leaderboardData.myRank ?? '—'} | امتیاز شما: {leaderboardData.myTotal}</p>
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th>رتبه</th>
                  <th>بازیکن</th>
                  <th>امتیاز</th>
                </tr>
              </thead>
              <tbody>
                {leaderboardData.leaderboard.map((entry) => (
                  <tr key={entry.place} className={entry.isMine ? 'me' : ''}>
                    <td>{entry.rank}</td>
                    <td>{entry.alias}</td>
                    <td>{entry.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!leaderboardData.leaderboard.length && <p>هنوز امتیاز تأییدشده‌ای در جدول این هفته ثبت نشده است.</p>}
          </>
        )}
      </section>
    </PageStatus>
  );
}
