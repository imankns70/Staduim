import { CalendarDays, Plus, Minus, Search, Star, SlidersHorizontal, CheckCircle2 } from 'lucide-react';
import { category, compareCategories, FavoriteStar, includesQuery, isFavorite, LeagueGroups, LeagueLogo, leagueName } from '../components/LeagueGroups';
import { outcomes, selectedOutcome } from './gameplay';
import { MatchTeams, TeamLogo } from '../components/MatchTeams';
import { useEffect, useState } from 'react';
import type { PredictionRegion, PredictionReview, ScheduledPrediction } from '../api/contracts';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import { PredictionHistory, useUnread } from './PredictionHistory';
import { tehranDate } from '../telegram';
import type { WebApp } from '../telegram';

const tehranDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
const time = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit' });
const number = new Intl.NumberFormat('fa-IR', { useGrouping: false });
const dayMs = 86_400_000;
const weekday = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', weekday: 'long' });
const shortDate = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', day: 'numeric', month: 'short' });
const score = (home: number, away: number) => <b dir="rtl">{number.format(home)} – {number.format(away)}</b>;
function countdown(ms: number) {
  const minutes = Math.ceil(ms / 60000);
  if (minutes <= 0) return 'مهلت تمام شد';
  if (minutes >= 1440) return number.format(Math.floor(minutes / 1440)) + ' روز مانده';
  const hours = Math.floor(minutes / 60);
  return (hours ? number.format(hours) + ' ساعت و ' : '') + number.format(minutes % 60) + ' دقیقه مانده';
}
const regions = { all: 'همه', iran_football: 'ایران', europe_football: 'اروپا' } as const;
const statusLabels = { open: 'آمادهٔ ثبت', submitted: 'ثبت‌شده', closed: 'بسته',
  postponed: 'به تعویق افتاده', canceled: 'لغو شده', in_play: 'در حال برگزاری',
  unconfirmed: 'زمان بازی تأیید نشده', held: 'وضعیت بازی در دست بررسی' };
const reasons = { exact: 'پیش‌بینی دقیق', outcome: 'پیش‌بینی درست برد، باخت یا مساوی',
  incorrect: 'پیش‌بینی اشتباه', late: 'ثبت پس از شروع واقعی', voided: 'دور باطل شده است' };
const emptyDraft = { home: '', away: '' };

export function PredictionsPage({ app, target }: { app: WebApp; target?: { day: number; roundId: number } | 'unread' }) {
  const [history, setHistory] = useState<'all' | 'unread' | null>(target === 'unread' ? 'unread' : null);
  const [date, setDate] = useState(() => tehranDay.format(typeof target === 'object' ? target.day : Date.now()));
  const [region, setRegion] = useState<PredictionRegion>('all');
  const [calendar, setCalendar] = useState<ScheduledPrediction[]>([]);
  const [today, setToday] = useState(() => Date.parse(tehranDay.format(Date.now()) + 'T00:00:00+03:30'));
  const [now, setNow] = useState(Date.now);
  const [unplayed, setUnplayed] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [byLeague, setByLeague] = useState(false);
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('');
  const [favorites, setFavorites] = useState(new Set<string>());
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [roundId, setRoundId] = useState<number | null>(typeof target === 'object' ? target.roundId : null);
  const unread = useUnread(app, history || roundId !== null ? null : 0);
  const [drafts, setDrafts] = useState<Record<number, typeof emptyDraft>>({});
  const [review, setReview] = useState<PredictionReview | null>(null);
  const [pending, setPending] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, refresh] = useState(0);
  const dateEpoch = Date.parse(date + 'T00:00:00+03:30');
  const archive = dateEpoch < today - dayMs ? dateEpoch : null;
  const match = calendar.find(row => row.roundId === roundId);
  const scope = byLeague ? calendar.filter(row => row.scheduledKickoffAt >= today) : calendar;
  const categories = [...new Set(scope.map(category))].sort(compareCategories);
  const filtered = scope.filter(row => (region === 'all' || row.region === region) &&
    (!country || category(row) === country) && (!query || includesQuery(row, query)) &&
    (!favoritesOnly || isFavorite(row, favorites)) &&
    (!unplayed || (row.status === 'open' && row.closesAt > now)));
  const forDay = (day: number) => filtered.filter(row => row.scheduledKickoffAt >= day && row.scheduledKickoffAt < day + dayMs);
  const matches = byLeague ? filtered : forDay(dateEpoch);
  const controls = { favorites, saving, toggle: async (round: number, key: string) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await api.predictions.favorite(app, round, key, !favorites.has(key));
      const saved = new Set(favorites);
      if (result.enabled) saved.add(key);
      else saved.delete(key);
      setFavorites(saved);
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setSaving(false); }
  } };
  const days = Array.from({ length: 8 }, (_, i) => today + (i - 1) * dayMs);
  const draft = roundId === null ? emptyDraft : drafts[roundId] ?? emptyDraft;
  const outcome = selectedOutcome(draft);
  const changeGoals = (key: keyof typeof emptyDraft, value: string) => {
    if (match) setDrafts({ ...drafts, [match.roundId]: { ...draft, [key]: value } });
  };
  useEffect(() => {
    let active = true;
    if (busy || saving || history) return;
    let loading = false;
    const load = async (initial = false) => {
      if (loading || (!initial && document.hidden)) return;
      loading = true;
      try {
        const data = archive === null ? await api.predictions.calendar(app)
          : await api.predictions.schedule(app, archive, 'all');
        if (!active) return;
        if (archive === null) {
          const start = data.day;
          setToday(start);
          setDate(previous => previous === tehranDay.format(today) && start !== today ? tehranDay.format(start) : previous);
        }
        setCalendar(data.matches);
        setFavorites(new Set(data.favorites));
      } catch (cause) {
        if (active && initial) setError((cause as Error).message);
      } finally {
        loading = false;
        if (active) setPending(false);
      }
    };
    void load(true);
    const refreshVisible = () => { setNow(Date.now()); void load(); };
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [app, archive, revision, busy, saving, today, history]);

  useEffect(() => {
    const next = Math.min(today + dayMs, ...calendar.filter(row => row.status === 'open' && row.closesAt > now)
      .map(row => row.closesAt));
    if (next <= Date.now()) return;
    const timer = window.setTimeout(() => { setNow(Date.now()); refresh(v => v + 1); }, next - Date.now() + 100);
    return () => window.clearTimeout(timer);
  }, [calendar, now, today]);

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

  useEffect(() => { window.scrollTo(0, 0); }, [roundId, history]);

  const receipt = review?.prediction?.receipt;
  const resultRevision = review?.result?.revision;
  useEffect(() => {
    if (!receipt || !resultRevision || !match || match.prediction?.receipt !== receipt || document.hidden) return;
    void api.predictions.markViewed(app, [{ receipt, revision: resultRevision }])
      .catch(() => { /* Keep the result in the unread list if saving fails. */ });
  }, [app, receipt, resultRevision, match?.prediction?.receipt]);

  const place = async () => {
    if (!match || busy || !draft.home || !draft.away) return;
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
      setCalendar(rows => rows.map(row => row.roundId === match.roundId ? { ...row, status: 'submitted', prediction } : row));
    } catch (cause) {
      try {
        const fresh = await api.predictions.calendar(app);
        setCalendar(fresh.matches);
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
      setUnplayed(false);
      setQuery('');
      setCountry('');
      setFavoritesOnly(false);
      setRoundId(candidate.roundId);
      refresh(value => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بارگیری بازی بعدی ناموفق بود.');
    } finally { setBusy(false); }
  };

  return (
    <section>
      <div className="row">
        <h2>پیش‌بینی بازی‌ها</h2>
        {!history && !match && !byLeague && <label className="calendar archive-picker"><CalendarDays size={17}/>تاریخ
          <input aria-label="روز بازی" type="date" disabled={busy} value={date} max={tehranDay.format(today + 6 * dayMs)}
            onChange={event => {
              if (!event.target.value) return;
              setDate(event.target.value); setRoundId(null); setNotice(''); setError('');
            }} />
        </label>}
      </div>
      {!match && <div className="league-tabs">
        <button aria-pressed={!history} onClick={() => setHistory(null)}>بازی‌ها</button>
        <button aria-pressed={!!history} onClick={() => setHistory(history ?? 'all')}>پیش‌بینی‌های من
          {!history && !!unread?.total && <span className="result-count">{number.format(unread.total)}</span>}
        </button>
      </div>}
      {history ? <PredictionHistory app={app} initial={history}/> : <>
      {!match && (
        <>
          <div className="league-tabs">
            {['تقویم', 'لیگ‌ها'].map((label, index) =>
              <button key={label} aria-pressed={byLeague === Boolean(index)} onClick={() => {
                if (archive !== null) setDate(tehranDay.format(today));
                setByLeague(Boolean(index)); setNotice(''); setCountry('');
              }}>{label}</button>)}
          </div>
          {!byLeague && <div className="prediction-days" aria-label="تقویم بازی‌ها">
            {days.map((day, i) => <button key={day} aria-pressed={day === dateEpoch} disabled={busy}
              onClick={() => { setDate(tehranDay.format(day)); setRoundId(null); setNotice(''); setError(''); }}>
              <strong>{['دیروز', 'امروز', 'فردا'][i] ?? weekday.format(day)}</strong>
              <span>{shortDate.format(day)}</span>
            </button>)}
          </div>}
          <button className="filter-switch" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
            <SlidersHorizontal size={17}/> جست‌وجو و فیلتر
            {(country || query || unplayed || favoritesOnly || region !== 'all') && <small>فعال</small>}
          </button>
          <div hidden={!filtersOpen}>
          <div className="league-search">
            <label><Search size={17}/><input type="search" aria-label="جست‌وجوی تیم، لیگ یا کشور" placeholder="تیم، لیگ یا کشور"
              value={query} onChange={e => { setQuery(e.target.value); setNotice(''); }}/></label>
            <select aria-label="دسته‌بندی رقابت‌ها" value={country} onChange={e => {
              setCountry(e.target.value); setRegion('all'); setNotice('');
            }}>
              <option value="">همهٔ دسته‌ها</option>
              {categories.map(name => <option key={name}>{name}</option>)}
            </select>
          </div>
          <div className="prediction-filters">
            {Object.entries(regions).map(([key, title]) => <button key={key} aria-pressed={key === region && !country}
              onClick={() => { setRegion(key as PredictionRegion); setCountry(''); setNotice('');
                if (key === 'all') { setUnplayed(false); setFavoritesOnly(false); setQuery(''); }
              }}>{title}</button>)}
            <button aria-label="علاقه‌مندی‌ها" aria-pressed={favoritesOnly}
              onClick={() => { setFavoritesOnly(!favoritesOnly); setNotice(''); }}><Star size={16} fill={favoritesOnly ? 'currentColor' : 'none'}/></button>
            <button aria-pressed={unplayed} onClick={() => { setUnplayed(!unplayed); setNotice(''); }}>پیش‌بینی‌نشده</button>
          </div>
          </div>
        </>
      )}
      <PageStatus pending={pending} error={error}>
        {notice && <p role="status">{notice}</p>}
        {!match ? (
          <>
            <p className="date">{byLeague ? 'هفتهٔ پیش رو' : tehranDate.format(dateEpoch)} · به وقت تهران</p>
            <LeagueGroups key={byLeague ? 'week' : date} matches={matches} byLeague={byLeague}
              controls={controls} expand={!!query || !!country} renderMatch={row => (
                <button key={row.roundId} type="button" data-state={row.status} onClick={() => { setRoundId(row.roundId); setNotice(''); setError(''); }}>
                  <small className="row">{byLeague ? weekday.format(row.scheduledKickoffAt) + ' · ' + shortDate.format(row.scheduledKickoffAt) :
                    row.competition?.split(' - ')[1] || ''}
                    {isFavorite(row, favorites) && <Star size={14} fill="currentColor"/>}<b>{time.format(row.scheduledKickoffAt)}</b></small>
                  <MatchTeams match={row}>
                    {row.scoreHome != null && row.scoreAway != null ? score(row.scoreHome, row.scoreAway)
                      : row.prediction ? score(row.prediction.homeGoals, row.prediction.awayGoals) : 'مقابل'}
                  </MatchTeams>
                  <span className="row"><b>{row.status === 'open' ? 'ثبت پیش‌بینی' :
                    row.status === 'closed' && row.scoreHome != null ? 'پایان‌یافته' : statusLabels[row.status]}</b>
                    {row.status === 'open' && row.closesAt - now < 3_600_000 && <small>{countdown(row.closesAt - now)}</small>}
                    {row.prediction && row.scoreHome != null && <small>پیش‌بینی شما {score(row.prediction.homeGoals, row.prediction.awayGoals)}</small>}
                    {row.points != null && <b>{number.format(row.points)} امتیاز</b>}
                  </span>
                </button>
              )}/>
            {!matches.length && !error && !notice && <>
              <p>{favoritesOnly && !favorites.size ? 'با ستارهٔ کنار لیگ یا نام تیم در صفحهٔ بازی، آن را به علاقه‌مندی‌ها اضافه کن.' :
                'با این انتخاب‌ها بازی‌ای پیدا نشد.'}</p>
              <button type="button" aria-busy={busy} disabled={busy} onClick={() => void next()}>یافتن بازی بعدی در همهٔ مناطق</button>
            </>}
          </>
        ) : (
          <>
            <div className="league-detail"><LeagueLogo match={match}/>{leagueName(match)}
              <FavoriteStar controls={controls} round={match.roundId} id={match.leagueKey} name={leagueName(match)}/>
            </div>
            {match.status !== 'open' && <div className="team-stars">
              {([['home', match.homeTeam, match.homeLogo, match.homeKey], ['away', match.awayTeam, match.awayLogo, match.awayKey]] as const)
                .map(([side, name, logo, key]) => <span key={side}>
                  <TeamLogo url={logo}/>{name}
                  <FavoriteStar controls={controls} round={match.roundId} id={key} name={name}/>
                </span>)}
            </div>}
            <p className="date">{shortDate.format(match.scheduledKickoffAt)} · {time.format(match.scheduledKickoffAt)} · {match.status === 'open' ? countdown(match.closesAt - now) : statusLabels[match.status]}</p>
            {match.status === 'in_play' && match.scoreHome != null && match.scoreAway != null &&
              <p role="status">نتیجهٔ زنده {score(match.scoreHome, match.scoreAway)}</p>}
            {match.prediction && <div className="receipt" role="status">
              <CheckCircle2/>پیش‌بینی تو {score(match.prediction.homeGoals, match.prediction.awayGoals)}
              <details><summary>رسید</summary>{number.format(match.prediction.receipt)}</details>
            </div>}
            {match.status === 'open' && (
              <form className="admin-form predict-form" onSubmit={event => { event.preventDefault(); void place(); }}>
                <h3>حدست برای وقت قانونی چیه؟</h3>
                <div className="goals">
                  {([['home', match.homeTeam], ['away', match.awayTeam]] as const).map(([key, team]) => (
                    <div key={key}>
                      <div className="goal-team">
                        <label htmlFor={key}><TeamLogo url={key === 'home' ? match.homeLogo : match.awayLogo}/>{team}</label>
                        <FavoriteStar controls={controls} round={match.roundId} id={key === 'home' ? match.homeKey : match.awayKey} name={team}/>
                      </div>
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
                <div className="quick-scores">
                  {outcomes.map(choice =>
                    <button type="button" key={choice.label} disabled={busy}
                      aria-pressed={outcome === choice}
                      onClick={() => {
                        if (outcome === choice) return;
                        setDrafts({ ...drafts, [match.roundId]: { home: choice.home, away: choice.away } });
                      }}>
                      {choice.label}
                    </button>)}
                </div>
                <small>گل‌ها رو تنظیم کن. بعد از ثبت، نتیجه قابل تغییر نیست.</small>
                <button className="primary play" type="submit" aria-busy={busy} disabled={busy || !draft.home || !draft.away}>{busy ? 'در حال ثبت…' : 'ثبت پیش‌بینی'}</button>
                <details><summary>چطور امتیاز می‌گیرم؟</summary>
                  <p>نتیجهٔ دقیق ۳۰ امتیاز داره. اگر فقط برنده یا مساوی رو درست بگی، ۱۰ امتیاز می‌گیری.</p>
                </details>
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
              ) : !error && <p className="inline-loading" role="status">در حال بارگیری نتیجه…</p>
            )}
            <div className="product-actions">
              <button type="button" disabled={busy} onClick={() => { setRoundId(null); setError(''); }}>بازگشت به فهرست</button>
              {match.prediction && <button type="button" aria-busy={busy} disabled={busy} onClick={() => void next()}>پیش‌بینی بازی بعدی</button>}
            </div>
          </>
        )}
        {error && <button type="button" disabled={busy} onClick={() => { setError(''); refresh(value => value + 1); }}>تلاش دوباره</button>}
      </PageStatus>
      </>}
    </section>
  );
}
