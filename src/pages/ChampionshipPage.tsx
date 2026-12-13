import { useEffect, useState } from 'react';
import type { ChampionshipData } from '../api/contracts';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import { tehranDate } from '../telegram';
import type { WebApp } from '../telegram';

const weekMs = 7 * 86400000;
const number = new Intl.NumberFormat('fa-IR');

export function ChampionshipPage({ app, onScores }: { app: WebApp; onScores: () => void }) {
  const [period, setPeriod] = useState<'weekly' | 'monthly'>('weekly');
  const [start, setStart] = useState<number>();
  const [data, setData] = useState<ChampionshipData | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setPending(true);
    setError('');
    void api.leaderboard.getChampionship(app, period, start).then(result => {
      if (active) setData(result);
    }).catch(cause => {
      if (active) setError(cause.message);
    }).finally(() => {
      if (active) setPending(false);
    });
    return () => { active = false; };
  }, [app, period, start, retry]);

  return (
    <section>
      <h2>جدول قهرمانی</h2>
      <div className="product-actions">
        {(['weekly', 'monthly'] as const).map(value => (
          <button type="button" aria-pressed={period === value} key={value}
            onClick={() => { setPeriod(value); setStart(undefined); }}>
            {value === 'weekly' ? 'هفتگی' : 'ماهانه'}
          </button>
        ))}
        <button type="button" onClick={onScores}>راهنمای امتیازها</button>
      </div>
      <PageStatus pending={pending} error={error}>
        {error && <button type="button" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</button>}
        {!error && data && (
          <>
            <p className="date">{tehranDate.format(data.start)} تا {tehranDate.format(data.end - 1)}</p>
            <div className="product-actions">
              <button type="button" disabled={data.start < 4 * weekMs}
                onClick={() => setStart(data.start - (period === 'weekly' ? weekMs : 4 * weekMs))}>دورهٔ قبل</button>
              <button type="button" disabled={start === undefined} onClick={() => setStart(undefined)}>دورهٔ جاری</button>
            </div>
            <p>امتیاز شما {number.format(data.myTotal)} · رتبه {data.myRank === null ? '—' : number.format(data.myRank)}</p>
            {data.leaderboard.length ? (
              <table className="score-guide">
                <thead><tr><th>رتبه</th><th>لقب</th><th>امتیاز</th></tr></thead>
                <tbody>{data.leaderboard.map(row => (
                  <tr key={row.place}><td>{number.format(row.rank)}</td><td>{row.alias}{row.isMine && ' (شما)'}</td>
                    <td>{number.format(row.score)}</td></tr>
                ))}</tbody>
              </table>
            ) : <p>هنوز امتیازی در این دوره ثبت نشده است.</p>}
          </>
        )}
      </PageStatus>
    </section>
  );
}
