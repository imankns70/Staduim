import { Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChampionshipData } from '../api/contracts';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import { tehranDate } from '../telegram';
import type { WebApp } from '../telegram';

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
      <div className="row"><h2>جدول قهرمانی</h2><button className="link" onClick={onScores}>راهنمای امتیازها</button></div>
      <p>مجموع امتیاز مسابقه، پیش‌بینی و دعوت دوستان</p>
      <div className="product-actions">
        {(['weekly', 'monthly'] as const).map(value => (
          <button type="button" aria-pressed={period === value} key={value}
            onClick={() => { setPeriod(value); setStart(undefined); }}>
            {value === 'weekly' ? 'هفتگی' : 'ماهانه شمسی'}
          </button>
        ))}
      </div>
      <PageStatus pending={pending} error={error}>
        {error && <button type="button" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</button>}
        {!error && data && (
          <>
            <p className="date">{tehranDate.format(data.start)} تا {tehranDate.format(data.end - 1)}</p>
            <div className="product-actions">
              <button type="button" disabled={data.previousStart === null || data.previousStart < 0}
                onClick={() => setStart(data.previousStart ?? undefined)}>دورهٔ قبل</button>
              <button type="button" disabled={start === undefined} onClick={() => setStart(undefined)}>دورهٔ جاری</button>
            </div>
            <p className="notice"><Trophy/> امتیاز شما {number.format(data.myTotal)} · رتبه {data.myRank === null ? '—' : number.format(data.myRank)}</p>
            {data.leaderboard.length ? (
              <>
              <div className="podium">
                {data.leaderboard.filter(row => row.rank <= 3).map(row =>
                  <div key={row.place} data-rank={row.rank}><Trophy size={22}/>
                    <small>رتبهٔ {number.format(row.rank)}</small>
                    <strong>{row.alias}</strong>{number.format(row.score)} امتیاز
                  </div>)}
              </div>
              <table className="score-guide">
                <thead><tr><th>رتبه</th><th>لقب</th><th>امتیاز</th></tr></thead>
                <tbody>{data.leaderboard.map(row => (
                  <tr className={row.isMine ? "mine" : ""} key={row.place}><td>{number.format(row.rank)}</td>
                    <td>{row.alias}{row.isMine && ' (شما)'}</td>
                    <td>{number.format(row.score)}</td></tr>
                ))}</tbody>
              </table></>
            ) : <p>هنوز امتیازی در این دوره ثبت نشده است.</p>}
            <p>حداکثر ۱۰ نفر نمایش داده می‌شوند. سه رتبهٔ اول برندهٔ دوره هستند.</p>
          </>
        )}
      </PageStatus>
    </section>
  );
}
