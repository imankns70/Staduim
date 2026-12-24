import { Cup } from '../components/GameArt';
import { Medal } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChampionshipData } from '../api/contracts';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import type { WebApp } from '../telegram';

const number = new Intl.NumberFormat('fa-IR');

export function ChampionshipPage({ app, onScores }: { app: WebApp; onScores: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<ChampionshipData | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setPending(true);
    setError('');
    let loading = false;
    const refresh = async (initial = false) => {
      if (loading || (!initial && document.hidden)) return;
      loading = true;
      try {
        const result = await api.leaderboard.getChampionship(app, 'monthly', offset);
        if (active) {
          if (offset && !result.leaderboard.length) setOffset(0);
          setData(result);
          setError('');
        }
      } catch (cause) {
        if (active && initial) setError((cause as Error).message);
      } finally {
        loading = false;
        if (active) setPending(false);
      }
    };
    void refresh(true);
    const resume = () => void refresh();
    const timer = window.setInterval(resume, 30_000);
    document.addEventListener('visibilitychange', resume);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [app, offset, retry]);

  const rows = data?.leaderboard.filter(row => expanded || offset !== 0 || row.rank > 3) ?? [];
  return (
    <section>
      <div className="row"><h2>جدول ماهانه</h2><button className="link" onClick={onScores}>راهنمای امتیازها</button></div>
      <PageStatus pending={pending} error={error}>
        {error && <button type="button" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</button>}
        {!error && data && (
          <>
            <div className="player-card">
              <Cup/><h3>{data.myRank === null ? 'هنوز رتبه نداری' : 'رتبهٔ ' + number.format(data.myRank)}</h3>
              <strong>{number.format(data.myTotal)} امتیاز این ماه</strong>
            </div>
            <details><summary>{data.prize?.amount ? 'جایزهٔ نقدی و وضعیت من' : 'وضعیت من و قوانین ماهانه'}</summary>
            <p>اول هر ماه شمسی به وقت تهران، رقابت از صفر شروع می‌شه. امتیاز کل در پروفایل می‌مونه.</p>
            {data.prize && (data.prize.amount ? (
              <div className="prize-card">
                <strong>{number.format(data.prize.amount)} تومان جایزه نقدی</strong>
                <p>{number.format(data.prize.winners)} جایگاه اول · هر جایگاه {number.format(data.prize.share)} تومان</p>
                {data.prize.mine > 0 ? <b>سهم فعلی تو {number.format(data.prize.mine)} تومان</b> :
                  data.prize.cutoff != null && data.prize.cutoff > data.myTotal &&
                  <b>تا امتیاز آخرین جایگاه جایزه {number.format(data.prize.cutoff - data.myTotal)} امتیاز مانده.</b>}
                <p>تا پایان ماه رتبه‌ها ممکن است تغییر کنند. در تساوی، سهم جایگاه‌های باقی‌مانده بین هم‌امتیازها تقسیم می‌شود. مبالغ به تومان رو به پایین گرد می‌شوند.</p>
              </div>
            ) : <p>این ماه جایزهٔ نقدی ندارد.</p>)}
            <p>از شنبه {number.format(data.myWeek)} امتیاز گرفته‌ای.{data.gap != null && ` تا رتبهٔ بالاتر ${number.format(data.gap)} امتیاز مانده.`}</p>
            {data.myChange != null && data.myChange !== 0 &&
              <p>از ابتدای هفته {number.format(Math.abs(data.myChange))} رتبه {data.myChange > 0 ? 'صعود' : 'افت'} داشتی.</p>}
            </details>
            {data.leaderboard.length ? (
              <>
              {offset === 0 && <div className="podium">
                {data.leaderboard.filter(row => row.rank <= 3).map(row =>
                  <div key={row.place} data-rank={row.rank}><Medal size={28}/>
                    <small>رتبهٔ {number.format(row.rank)}</small>
                    <strong>{row.alias}{row.isMine && ' (شما)'}</strong>{number.format(row.score)} امتیاز
                  </div>)}
              </div>}
              <button className="link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'بستن جزئیات هفته' : 'نمایش جزئیات هفته'}
              </button>
              {rows.length > 0 && <table className="score-guide">
                <thead><tr><th>رتبه</th><th>لقب</th><th>این ماه</th>{expanded && <><th>این هفته</th><th>تغییر رتبه</th></>}</tr></thead>
                <tbody>{rows.map(row => (
                  <tr className={row.isMine ? "mine" : ""} key={row.place}><td>{number.format(row.rank)}</td>
                    <td>{row.alias}{row.isMine && ' (شما)'}{expanded && !!row.prize && <small className="prize-line">{number.format(row.prize)} تومان</small>}</td>
                    <td>{number.format(row.score)}</td>
                    {expanded && <><td>{number.format(row.weekPoints)}</td>
                    <td>{row.change == null ? 'تازه' : row.change === 0 ? '—' :
                      (row.change > 0 ? '↑ ' : '↓ ') + number.format(Math.abs(row.change))}</td></>}</tr>
                ))}</tbody>
              </table>}</>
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
