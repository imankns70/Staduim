import { Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChampionshipData } from '../api/contracts';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import type { WebApp } from '../telegram';

const number = new Intl.NumberFormat('fa-IR');

export function ChampionshipPage({ app, onScores }: { app: WebApp; onScores: () => void }) {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<ChampionshipData | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setPending(true);
    setError('');
    void api.leaderboard.getChampionship(app, 'lifetime', offset).then(result => {
      if (active) setData(result);
    }).catch(cause => {
      if (active) setError(cause.message);
    }).finally(() => {
      if (active) setPending(false);
    });
    return () => { active = false; };
  }, [app, offset, retry]);

  return (
    <section>
      <div className="row"><h2>جدول کل</h2><button className="link" onClick={onScores}>راهنمای امتیازها</button></div>
      <p>مجموع امتیاز مسابقه، پیش‌بینی و دعوت دوستان</p>
      <PageStatus pending={pending} error={error}>
        {error && <button type="button" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</button>}
        {!error && data && (
          <>
            <p className="notice"><Trophy/> امتیاز شما {number.format(data.myTotal)} · رتبه {data.myRank === null ? '—' : number.format(data.myRank)}</p>
            <p>از شنبه {number.format(data.myWeek)} امتیاز گرفته‌ای.{data.gap != null && ` تا رتبهٔ بالاتر ${number.format(data.gap)} امتیاز مانده.`}</p>
            {data.myChange != null && data.myChange !== 0 &&
              <p>از ابتدای هفته {number.format(Math.abs(data.myChange))} رتبه {data.myChange > 0 ? 'صعود' : 'افت'} داشتی.</p>}
            {data.leaderboard.length ? (
              <>
              {offset === 0 && <div className="podium">
                {data.leaderboard.filter(row => row.rank <= 3).map(row =>
                  <div key={row.place} data-rank={row.rank}><Trophy size={22}/>
                    <small>رتبهٔ {number.format(row.rank)}</small>
                    <strong>{row.alias}</strong>{number.format(row.score)} امتیاز
                  </div>)}
              </div>}
              <table className="score-guide">
                <thead><tr><th>رتبه</th><th>لقب</th><th>کل</th><th>این هفته</th><th>تغییر رتبه</th></tr></thead>
                <tbody>{data.leaderboard.map(row => (
                  <tr className={row.isMine ? "mine" : ""} key={row.place}><td>{number.format(row.rank)}</td>
                    <td>{row.alias}{row.isMine && ' (شما)'}</td>
                    <td>{number.format(row.score)}</td>
                    <td>{number.format(row.weekPoints)}</td>
                    <td>{row.change == null ? 'تازه' : row.change === 0 ? '—' :
                      (row.change > 0 ? '↑ ' : '↓ ') + number.format(Math.abs(row.change))}</td></tr>
                ))}</tbody>
              </table></>
            ) : <p>هنوز امتیازی ثبت نشده است.</p>}
            {(offset > 0 || data.hasMore) && <div className="product-actions">
              <button disabled={!offset} onClick={() => setOffset(offset - 10)}>قبلی</button>
              <button disabled={!data.hasMore} onClick={() => setOffset(offset + 10)}>بعدی</button>
            </div>}
          </>
        )}
      </PageStatus>
    </section>
  );
}
