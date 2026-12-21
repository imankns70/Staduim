import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronLeft, CheckCircle2, Timer, Trophy, Crosshair, Globe2, Flag, Zap, UsersRound, CircleHelp } from 'lucide-react';
import { DailyRecords } from '../components/DailyRecords';
import { opportunities } from './opportunities';
import type { ChampionshipData, ScheduledPrediction } from '../api/contracts';
import type { WebApp } from '../telegram';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import type { DailyQuiz, FootballCategory } from '../api/contracts';
import { tehranDate } from '../telegram';

const fa = new Intl.NumberFormat('fa-IR');

export function ActivityHome({ app, daily, deadline, onDaily, onPredictions, onInvites, onScores, onLeaderboard,
  onMatch, revision, dailyFailed, onRefresh }: {
  onMatch: (day: number, roundId: number) => void;
  revision: number; dailyFailed: boolean; onRefresh: () => void;
  onInvites: () => void; onScores: () => void;
  app: WebApp; deadline: number | null; daily: DailyQuiz | null; onDaily: () => void; onPredictions: () => void; onLeaderboard: () => void;
}) {
  const [now, setNow] = useState(() => performance.now());
  const seconds = deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000));
  const running = seconds > 0;
  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setNow(performance.now()), 500);
    return () => window.clearInterval(interval);
  }, [running]);

  const day = daily?.day;
  const [ranking, setRanking] = useState<ChampionshipData>();
  useEffect(() => {
    let active = true;
    void api.leaderboard.getChampionship(app, 'lifetime').then(data => {
      if (active) setRanking(data);
    }).catch(() => { /* The full ranking screen offers retry. */ });
    return () => { active = false; };
  }, [app, revision]);

  const [schedule, setSchedule] = useState<{ day: number; matches: ScheduledPrediction[] }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (day == null) return;
    let active = true;
    setFailed(false);
    void api.predictions.schedule(app, day, 'all').then(({ matches }) => {
      if (active) setSchedule({ day, matches });
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [app, day, revision]);

  const matches = schedule?.day === day && !failed ? schedule?.matches : undefined;
  useEffect(() => {
    if (day == null) return;
    const now = Date.now();
    let next = day + 86_400_000;
    for (const match of matches ?? []) {
      if (match.status === 'open' && match.closesAt > now) next = Math.min(next, match.closesAt);
    }
    // Refresh newly published fixtures even if the player stays on the home screen.
    const delay = next > now ? Math.min(next - now + 500, 300_000) : 60_000;
    const timer = window.setTimeout(() => { if (!document.hidden) onRefresh(); }, delay);
    return () => window.clearTimeout(timer);
  }, [day, matches, revision, onRefresh]);

  useEffect(() => {
    if (deadline == null) return;
    const timer = window.setTimeout(onRefresh, Math.max(0, deadline - performance.now()) + 500);
    return () => window.clearTimeout(timer);
  }, [deadline, onRefresh]);

  const stats = daily && !dailyFailed ? opportunities(daily, matches ?? []) : null;
  const next = stats?.open[0];
  const complete = !!stats?.submitted && !next;
  const showMatch = daily && stats && !stats.playable && next;
  return (
    <div className="dashboard">
      <button className="weekly" onClick={onLeaderboard}>
        <Trophy size={21}/>جدول کل
        <span><b>{ranking ? fa.format(ranking.myTotal) : '—'}</b> امتیاز</span>
        <span>رتبهٔ <b>{ranking?.myRank != null ? fa.format(ranking.myRank) : '—'}</b></span>
        <ChevronLeft size={18}/>
        {ranking && <small className="week-growth">این هفته {fa.format(ranking.myWeek)} امتیاز
          {ranking.gap != null && ` · ${fa.format(ranking.gap)} امتیاز تا رتبهٔ بالاتر`}</small>}
      </button>
      <div className="today">
        <div className="row"><h2>فرصت‌های امروز</h2>
          <button className="link" onClick={onScores}><CircleHelp size={17}/>راهنمای امتیازها</button>
        </div>
        <div aria-live="polite">
          {dailyFailed || failed ? <button className="link" onClick={onRefresh}>دریافت فرصت‌ها ناموفق بود · تلاش دوباره</button>
            : !stats || !matches ? <small>در حال دریافت فرصت‌ها…</small>
            : stats.total === 0 ? <small>فعلاً بازی تازه‌ای برای امروز نیست.</small>
            : <>
              <progress aria-label="پیشرفت امروز" value={stats.done} max={stats.total}/>
              <div className="row">
                <strong>{fa.format(stats.done)} از {fa.format(stats.total)} انجام شد</strong>
                {showMatch ? <button className="link schedule-link" onClick={onPredictions}>
                  {fa.format(stats.open.length)} پیش‌بینی باز <ChevronLeft size={15}/>
                </button> : <small>{stats.done === stats.total ? 'بازی مجدد آزاد است' :
                  stats.open.length ? `${fa.format(stats.open.length)} پیش‌بینی باز` : 'یک مسابقهٔ روزانه'}</small>}
              </div>
            </>}
        </div>
      </div>
      {stats?.playable && <section className="hero">
        <span className="tag"><Zap size={15} fill="currentColor"/>{daily?.attempt ? running ? 'در حال بازی' : 'پایان زمان' : 'بازی نامحدود · ۹۰ ثانیه'}</span>
        <h2>مسابقهٔ روزانه</h2>
        <p>{daily?.attempt ? `${fa.format(seconds)} ثانیه مانده` : 'هر پاسخ درست ۲۰ امتیاز'}</p>
        <button className="primary" onClick={onDaily}>
          {daily?.attempt ? running ? 'ادامهٔ مسابقه' : 'بررسی وضعیت' : 'انتخاب دسته'} <ArrowLeft size={19}/>
        </button>
      </section>}
      {showMatch && <section className="hero upcoming">
        <span className="tag"><Crosshair size={16}/>پیش‌بینی بعدی</span>
        <h2>{next.homeTeam} و {next.awayTeam}</h2>
        <p>نتیجهٔ دقیق ۳۰ امتیاز</p>
        <button className="primary" onClick={() => onMatch(daily.day, next.roundId)}>
          پیش‌بینی کن <ArrowLeft size={19}/>
        </button>
      </section>}
      {!stats?.playable && <button className={stats?.completedQuiz ? 'fixture done' : 'fixture'} onClick={onDaily}>
        {stats?.completedQuiz ? <CheckCircle2/> : <Timer/>}
        <span><strong>{stats?.completedQuiz ? 'دوباره بازی کن' : 'مسابقهٔ روزانه'}</strong>
          {stats?.completedQuiz ? `رکورد امروزت ${fa.format(daily?.dailyScore ?? 0)} از ۱۰۰` : stats ? 'هنوز سؤالی منتشر نشده' : 'بررسی وضعیت مسابقه'}</span>
        <ChevronLeft size={18}/>
      </button>}
      {!showMatch && <button className={complete ? 'fixture done' : 'fixture'} onClick={onPredictions}>
        {complete ? <CheckCircle2/> : <Crosshair/>}
        <span><strong>{complete ? `${fa.format(stats.submitted)} پیش‌بینی ثبت شد` : next ?
          `${fa.format(stats.open.length)} بازی برای پیش‌بینی` : 'پیش‌بینی بازی‌ها'}</strong>
          {complete ? 'مشاهدهٔ بازی‌ها و نتایج' : matches && !next ? 'مشاهدهٔ تقویم بازی‌ها' : 'نتیجهٔ دقیق ۳۰ · برد یا مساوی ۱۰ امتیاز'}</span>
        <ChevronLeft size={18}/>
      </button>}
      <button className="fixture invite" onClick={onInvites}>
        <UsersRound/><span><strong>دعوت دوستان</strong>هر عضو تأییدشده ۱۰ امتیاز</span><ChevronLeft size={18}/>
      </button>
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
  onResult: (runId: number) => void;
}) {
  const latest = data?.latestRunId;
  const selected = data?.categories.find(round => round.category === category);
  return (
    <PageStatus pending={pending} error={error}>
      <section>
        <h2>مسابقهٔ روزانه</h2>
        {data && (
          <>
            <p className="date">{tehranDate.format(data.day)}</p>
            {data.categories.every(row => !row.questionCount || row.contest?.status !== 'published') &&
              <p role="status">هنوز سؤالی برای امروز آماده نشده است.</p>}
            <p className="notice"><Timer size={22}/>هر دور ۹۰ ثانیه یا تا نیمه‌شب تهران وقت داری. پاسخ‌ها بلافاصله بررسی و قفل می‌شوند.</p>
            <p>هر پاسخ درست ۲۰ امتیاز دارد. هر چند بار که خواستی بازی کن. فقط بهترین دور امروزت بین ایران و اروپا حساب می‌شود.</p>
            <h3>دسته را انتخاب کن</h3>
            <div className="categories">
              {data.categories.map(round => {
                const available = round.contest?.status === 'published' && round.questionCount > 0;
                return (
                  <button type="button" key={round.category} aria-pressed={category === round.category}
                    disabled={!available || pending} onClick={() => onSelect(round.category)}>
                    {round.category === 'iran_football' ? <Flag/> : <Globe2/>}
                    {round.category === 'iran_football' ? 'فوتبال ایران' : 'فوتبال اروپا'}
                    <small>{available ? `${fa.format(round.questionCount)} سؤال` : 'در دسترس نیست'}</small>
                    {category === round.category && <CheckCircle2 size={18}/>}
                  </button>
                );
              })}
            </div>
            <button className="primary" type="button" disabled={pending || selected?.contest?.status !== 'published' || !selected.questionCount}
              onClick={onStart}>شروع مسابقه <ArrowLeft size={18}/></button>
            {data.submission && <DailyRecords {...data}/>}
            {latest != null && <button type="button" onClick={() => onResult(latest)}>مرور آخرین بازی</button>}
          </>
        )}
        {error && <button type="button" onClick={onRetry}>تلاش دوباره</button>}
      </section>
    </PageStatus>
  );
}
