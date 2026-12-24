import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Target } from 'lucide-react';
import type { HistoryFilter, HistoryMatch, UnreadSummary } from '../api/contracts';
import { api } from '../api/stadium';
import { MatchTeams } from '../components/MatchTeams';
import type { WebApp } from '../telegram';

const fa = new Intl.NumberFormat('fa-IR');
const date = new Intl.DateTimeFormat('fa-IR', {
  timeZone: 'Asia/Tehran', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const score = (home: number, away: number) => <b dir="rtl">{fa.format(home)} – {fa.format(away)}</b>;

export function useUnread(app: WebApp, revision: number | null) {
  const [summary, setSummary] = useState<UnreadSummary>();
  useEffect(() => {
    if (revision === null) { setSummary(undefined); return; }
    let active = true;
    void api.predictions.unread(app).then(data => {
      if (active) setSummary(data);
    }).catch(() => { if (active) setSummary(undefined); });
    return () => { active = false; };
  }, [app, revision]);
  return summary;
}

export function NewResults({ app, revision, onOpen }: { app: WebApp; revision: number; onOpen: () => void }) {
  const data = useUnread(app, revision);
  if (!data?.total) return null;
  return <button className="new-results" onClick={onOpen}>
    <Target size={20}/>نتیجهٔ پیش‌بینی‌هات اومد <ArrowLeft size={18}/>
  </button>;
}

const states: Record<string, string> = {
  in_play: 'در حال برگزاری', postponed: 'به تعویق افتاده', canceled: 'لغو شده',
  held: 'در دست بررسی', unconfirmed: 'زمان نامشخص', finished: 'در انتظار تأیید نتیجه',
};
function resultLabel(row: HistoryMatch) {
  if (row.status === 'voided') return 'بازی باطل شده';
  if (row.status === 'pending') return states[row.fixtureState] ??
    (row.scheduledKickoffAt > Date.now() ? 'هنوز شروع نشده' : 'در انتظار نتیجه');
  if (row.late) return 'ثبت پس از شروع واقعی';
  return row.points === 30 ? 'نتیجهٔ دقیق' : row.points === 10 ? 'برد یا مساوی درست' : 'پیش‌بینی اشتباه';
}

function ResultCard({ row }: { row: HistoryMatch }) {
  return <article className="history-card" data-receipt={row.receipt} data-points={row.points} data-status={row.status}>
    <small className="row">{date.format(row.scheduledKickoffAt)}
      {!!row.unread && <b className="score">جدید</b>}</small>
    {row.competition && <small>{row.competition}</small>}
    <MatchTeams match={row}>
      {row.scoreHome != null && row.scoreAway != null ? score(row.scoreHome, row.scoreAway) : 'مقابل'}
    </MatchTeams>
    <div className="row"><span>پیش‌بینی تو</span>{score(row.homeGoals, row.awayGoals)}</div>
    <div className="row history-verdict"><strong>{resultLabel(row)}</strong>
      {row.points != null && <b>{fa.format(row.points)} امتیاز</b>}</div>
    {row.reason && <small>{row.status === 'voided' ? 'دلیل ابطال' : 'اصلاح نتیجه'} · {row.reason}</small>}
  </article>;
}

const filters = { all: 'همه', pending: 'در انتظار نتیجه', finished: 'پایان‌یافته', unread: 'جدید' };
export function PredictionHistory({ app, initial }: { app: WebApp; initial: HistoryFilter }) {
  const [filter, setFilter] = useState(initial);
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<{ matches: HistoryMatch[]; hasMore: boolean }>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setData(undefined);
    setError('');
    setSaving(false);
    void api.predictions.history(app, filter, filter === 'unread' ? 0 : page).then(result => {
      if (active) setData(result);
    }).catch(() => { if (active) setError('دریافت پیش‌بینی‌ها ناموفق بود.'); });
    return () => { active = false; };
  }, [app, filter, page, retry]);

  useEffect(() => {
    if (!data || !list.current) return;
    const unseen = new Map(data.matches.flatMap(row => row.unread && row.revision
      ? [[String(row.receipt), { receipt: row.receipt, revision: row.revision }] as const] : []));
    if (!unseen.size) return;
    let active = true;
    let requests = 0;
    const cards = Array.from(list.current.querySelectorAll<HTMLElement>('[data-receipt]'));
    const mark = (elements: Element[]) => {
      if (!active || document.hidden) return;
      const results = elements.flatMap(element => {
        const key = element.getAttribute('data-receipt') ?? '';
        const result = unseen.get(key);
        if (!result) return [];
        unseen.delete(key);
        observer?.unobserve(element);
        return [result];
      });
      if (!results.length) return;
      requests++;
      setSaving(true);
      void api.predictions.markViewed(app, results).catch(() => {
        if (active) setError('ذخیرهٔ وضعیت مشاهده ناموفق بود.');
      }).finally(() => { if (--requests === 0 && active) setSaving(false); });
    };
    const observer = typeof IntersectionObserver === 'undefined' ? null :
      new IntersectionObserver(entries => mark(entries.filter(e => e.intersectionRatio >= 0.5).map(e => e.target)),
        { threshold: 0.5 });
    const observe = () => {
      observer?.disconnect();
      if (document.hidden) return;
      if (!observer) return mark(cards);
      cards.forEach(card => { if (unseen.has(card.dataset.receipt ?? '')) observer.observe(card); });
    };
    document.addEventListener('visibilitychange', observe);
    observe();
    return () => { active = false; observer?.disconnect(); document.removeEventListener('visibilitychange', observe); };
  }, [app, data]);

  function changePage(next: number) {
    setPage(next);
    window.scrollTo(0, 0);
  }
  return <>
    <div className="prediction-filters">
      {(Object.keys(filters) as HistoryFilter[]).map(key => (key !== 'unread' || initial === 'unread') &&
        <button key={key} aria-pressed={key === filter}
          onClick={() => { setFilter(key); setPage(0); }}>{filters[key]}</button>)}
    </div>
    {error && <button className="link" onClick={() => setRetry(n => n + 1)}>{error} تلاش دوباره</button>}
    {!data && !error && <p className="inline-loading" role="status">در حال دریافت پیش‌بینی‌ها…</p>}
    {data && !data.matches.length && <p>{filter === 'all' ? 'هنوز پیش‌بینی نکردی. از تب بازی‌ها شروع کن.' :
      filter === 'unread' ? 'همهٔ نتایج جدید را دیدی.' : 'در این بخش پیش‌بینی‌ای نداری.'}</p>}
    <div ref={list} className="history-list">
      {data?.matches.map(row => <ResultCard key={row.receipt} row={row}/>)}
    </div>
    {data && <div className="row">
      {page > 0 && filter !== 'unread' && <button onClick={() => changePage(page - 1)}>صفحهٔ قبل</button>}
      {data.hasMore && <button disabled={saving || !!error} onClick={() => changePage(page + 1)}>
        {filter === 'unread' ? 'نتایج جدید بعدی' : 'صفحهٔ بعد'}</button>}
    </div>}
  </>;
}
