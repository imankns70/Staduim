import { CalendarDays, Shirt, Plus, Minus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PredictionRegion, PredictionReview, ScheduledPrediction } from '../api/contracts';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import { tehranDate } from '../telegram';
import type { WebApp } from '../telegram';

const tehranDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
const time = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit' });
const number = new Intl.NumberFormat('fa-IR', { useGrouping: false });
const regions = { all: 'همه', iran_football: 'ایران', europe_football: 'اروپا' } as const;
const statusLabels = { open: 'آمادهٔ ثبت', submitted: 'ثبت‌شده', closed: 'بسته',
  postponed: 'به تعویق افتاده', canceled: 'لغو شده', in_play: 'در حال برگزاری',
  unconfirmed: 'زمان بازی تأیید نشده', held: 'وضعیت بازی در دست بررسی' };
const competitions: Record<string, string> = {
  persian_gulf_pro_league: 'لیگ برتر خلیج فارس', hazfi_cup: 'جام حذفی ایران',
  premier_league: 'لیگ برتر انگلیس', champions_league: 'لیگ قهرمانان اروپا',
};
const reasons = { exact: 'پیش‌بینی دقیق', outcome: 'پیش‌بینی درست برد، باخت یا مساوی',
  incorrect: 'پیش‌بینی اشتباه', late: 'ثبت پس از شروع واقعی', voided: 'دور باطل شده است' };
const emptyDraft = { home: '', away: '' };

export function PredictionsPage({ app, target }: { app: WebApp; target?: { day: number; roundId: number } }) {
  const [date, setDate] = useState(() => tehranDay.format(target?.day ?? Date.now()));
  const [region, setRegion] = useState<PredictionRegion>('all');
  const [matches, setMatches] = useState<ScheduledPrediction[]>([]);
  const [roundId, setRoundId] = useState<number | null>(target?.roundId ?? null);
  const [drafts, setDrafts] = useState<Record<number, typeof emptyDraft>>({});
  const [review, setReview] = useState<PredictionReview | null>(null);
  const [pending, setPending] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, refresh] = useState(0);
  const match = matches.find(row => row.roundId === roundId);
  const draft = roundId === null ? emptyDraft : drafts[roundId] ?? emptyDraft;
  const changeGoals = (key: keyof typeof emptyDraft, value: string) => {
    if (match) setDrafts({ ...drafts, [match.roundId]: { ...draft, [key]: value } });
  };
  const dateEpoch = Date.parse(date + 'T00:00:00+03:30');

  useEffect(() => {
    let active = true;
    setPending(true);
    setNotice('');
    setError('');
    void api.predictions.schedule(app, dateEpoch, region).then(data => {
      if (active) setMatches(data.matches);
    }).catch(cause => {
      if (active) { setMatches([]); setError(cause.message); }
    }).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [app, dateEpoch, region, revision]);

  useEffect(() => {
    let active = true;
    setReview(null);
    if (match?.status === 'closed') {
      void api.predictions.review(app, match.roundId).then(result => {
        if (active) setReview(result);
      }).catch(cause => { if (active) setError(cause.message); });
    }
    return () => { active = false; };
  }, [app, match]);

  const place = async () => {
    if (!match || !draft.home || !draft.away) return;
    const home = Number(draft.home);
    const away = Number(draft.away);
    if (![home, away].every(value => Number.isSafeInteger(value) && value >= 0)) {
      setError('برای هر تیم یک تعداد گل صحیح و نامنفی وارد کنید.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const prediction = await api.predictions.submit(app, match.roundId, home, away);
      setMatches(rows => rows.map(row => row.roundId === match.roundId ? { ...row, status: 'submitted', prediction } : row));
    } catch (cause) {
      try {
        const fresh = await api.predictions.schedule(app, dateEpoch, region);
        setMatches(fresh.matches);
        if (!fresh.matches.find(row => row.roundId === match.roundId)?.prediction) {
          setError(cause instanceof Error ? cause.message : 'ثبت پیش‌بینی ناموفق بود.');
        }
      } catch {
        setError(cause instanceof Error ? cause.message : 'ثبت پیش‌بینی ناموفق بود.');
      }
    } finally { setBusy(false); }
  };

  const next = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const candidate = (await api.predictions.open(app)).matches.find(row => !row.prediction);
      if (!candidate) { setNotice('فعلاً بازی دیگری برای پیش‌بینی نیست.'); return; }
      setDate(tehranDay.format(candidate.scheduledKickoffAt));
      setRegion('all');
      setRoundId(candidate.roundId);
      refresh(value => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بارگیری بازی بعدی ناموفق بود.');
    } finally { setBusy(false); }
  };

  return (
    <section>
      <h2>پیش‌بینی بازی‌ها</h2>
      {(!match || match.status === 'open') && <p className="notice">گل‌های دو تیم را در وقت قانونی حدس بزن. نتیجهٔ دقیق ۳۰ امتیاز دارد. اگر فقط برنده یا مساوی را درست بگویی، ۱۰ امتیاز می‌گیری.</p>}
      {!match && (
        <div className="product-actions">
          <label className="admin-field">روز بازی<span className="calendar"><CalendarDays size={17}/>{tehranDate.format(dateEpoch)}<input aria-label="روز بازی" type="date" disabled={busy} value={date}
            onChange={event => { if (event.target.value) { setDate(event.target.value); setRoundId(null); } }} /></span></label>
          <label className="admin-field">منطقه<select disabled={busy} value={region}
            onChange={event => { setRegion(event.target.value as PredictionRegion); setRoundId(null); }}>
            {Object.entries(regions).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select></label>
        </div>
      )}
      <PageStatus pending={pending} error={error}>
        {notice && <p role="status">{notice}</p>}
        {!match ? (
          <>
            <p className="date">زمان بازی‌ها به وقت تهران است.</p>
            <div className="match-list">
              {matches.map(row => (
                <button key={row.roundId} type="button" onClick={() => { setRoundId(row.roundId); setNotice(''); setError(''); }}>
                  <strong className="teams"><span><Shirt/>{row.homeTeam}</span> مقابل <span><Shirt/>{row.awayTeam}</span></strong>
                  <span>{row.competition && competitions[row.competition] && `${competitions[row.competition]} · `}
                    {time.format(row.scheduledKickoffAt)} · {statusLabels[row.status]}</span>
                </button>
              ))}
            </div>
            {!matches.length && !error && !notice && <>
              <p>برای این روز و منطقه بازی‌ای در دسترس نیست.</p>
              <button type="button" disabled={busy} onClick={() => void next()}>یافتن بازی بعدی در همهٔ مناطق</button>
            </>}
          </>
        ) : (
          <>
            {match.status !== 'open' && <h3>{match.homeTeam} – {match.awayTeam}</h3>}
            <p className="date">{match.competition && competitions[match.competition] && `${competitions[match.competition]} · `}
              {time.format(match.scheduledKickoffAt)} · {statusLabels[match.status]}</p>
            {match.prediction && <p role="status">پیش‌بینی شما {number.format(match.prediction.homeGoals)} – {number.format(match.prediction.awayGoals)}
              {' · رسید '}{number.format(match.prediction.receipt)}</p>}
            {match.status === 'open' && (
              <form className="admin-form" onSubmit={event => { event.preventDefault(); void place(); }}>
                <div className="goals">
                  {([['home', match.homeTeam], ['away', match.awayTeam]] as const).map(([key, team]) => (
                    <div key={key}>
                      <label htmlFor={key}><Shirt/>{team}</label>
                      <div className="stepper" dir="ltr">
                      <button type="button" aria-label={`کاهش گل ${team}`} disabled={busy || draft[key] === '0'}
                        onClick={() => changeGoals(key, String(Math.max(0, Number(draft[key]) - 1)))}><Minus size={17}/></button>
                      <input id={key} placeholder="–" type="number" inputMode="numeric" min="0" step="1" required value={draft[key]} disabled={busy}
                        onChange={event => changeGoals(key, event.target.value)} />
                      <button type="button" aria-label={`افزایش گل ${team}`} disabled={busy}
                        onClick={() => changeGoals(key, String(Number(draft[key]) + 1))}><Plus size={17}/></button>
                      </div>
                    </div>
                  ))}
                </div>
                <small>تعداد گل هر تیم را مشخص کن. پیش‌بینی بعد از ثبت قابل تغییر نیست.</small>
                <button className="primary" type="submit" disabled={busy}>ثبت پیش‌بینی</button>
              </form>
            )}
            {match.status === 'closed' && (
              review ? (
                <>
                  {review.status === 'pending' && <p>نتیجهٔ رسمی هنوز تأیید نشده است.</p>}
                  {review.status === 'voided' && <p>دور باطل شده است. {review.result?.reason}</p>}
                  {review.status === 'confirmed' && review.result &&
                    <p>نتیجهٔ رسمی {number.format(review.result.homeGoals ?? 0)} – {number.format(review.result.awayGoals ?? 0)}</p>}
                  {review.points !== null && <p>امتیاز {number.format(review.points)} · {review.pointsReason && reasons[review.pointsReason]}</p>}
                  {review.result?.source && <p><a href={review.result.source} target="_blank" rel="noreferrer">منبع نتیجه</a></p>}
                </>
              ) : !error && <p role="status">در حال بارگیری نتیجه…</p>
            )}
            <div className="product-actions">
              <button type="button" disabled={busy} onClick={() => { setRoundId(null); setError(''); }}>بازگشت به فهرست</button>
              {match.prediction && <button type="button" disabled={busy} onClick={() => void next()}>پیش‌بینی بازی بعدی</button>}
            </div>
          </>
        )}
        {error && <button type="button" disabled={busy} onClick={() => refresh(value => value + 1)}>تلاش دوباره</button>}
      </PageStatus>
    </section>
  );
}
