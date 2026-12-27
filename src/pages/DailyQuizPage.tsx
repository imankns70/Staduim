import { useEffect, useState } from 'react';
import { ChevronLeft, CircleHelp, Play, Timer, CheckCircle2, Crosshair } from 'lucide-react';
import { Cup, Jersey, Footballer, Stars } from '../components/GameArt';
import { DailyRecords } from '../components/DailyRecords';
import { NewResults } from './PredictionHistory';
import { MatchTeams } from '../components/MatchTeams';
import { LeagueLogo, leagueName } from '../components/LeagueGroups';
import { dailyStars } from './gameplay';
import { homeOpenMatches, opportunities } from './opportunities';
import type { ChampionshipData, ScheduledPrediction } from '../api/contracts';
import type { WebApp } from '../telegram';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import type { DailyQuiz, FootballCategory } from '../api/contracts';
const kickoff = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', weekday: 'long', hour: '2-digit', minute: '2-digit' });

const fa = new Intl.NumberFormat('fa-IR');

export function ActivityHome({ app, daily, deadline, onDaily, onPredictions, onInvites, onScores, onLeaderboard,
  onMatch, onResults, revision, dailyFailed, onRefresh }: {
  onResults: () => void;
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
    void api.leaderboard.getChampionship(app, 'monthly').then(data => {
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
  const [upcoming, setUpcoming] = useState<ScheduledPrediction>();
  const todayOpen = stats?.open[0];
  const todayOpenMatches = homeOpenMatches(stats?.open ?? []);
  useEffect(() => {
    let active = true;
    setUpcoming(undefined);
    if (matches && todayOpenMatches.length === 0 && day != null) {
      void api.predictions.calendar(app).then(data => {
        if (active) setUpcoming(data.matches.find(row => row.status === 'open' && !row.prediction && row.scheduledKickoffAt >= day));
      }).catch(() => { /* Keep today's opportunities available offline. */ });
    }
    return () => { active = false; };
  }, [app, matches, todayOpen, day]);
  const next = todayOpenMatches.length ? todayOpenMatches : upcoming ? [upcoming] : [];
  const full = daily?.dailyScore === 100;
  const active = !!daily?.attempt;
  const canPlay = active || daily?.categories.some(row => row.questionCount && row.contest?.status === 'published');
  const label = active ? running ? 'ادامه بازی' : 'بررسی نتیجه' :
    full ? 'بازی تمرینی' : stats?.completedQuiz ? 'دوباره بازی کن' : 'شروع بازی';
  return (
    <div className="dashboard">
      <div className="row lobby-title">
        <h2>زمین بازی</h2>
        <button className="link" onClick={onScores}><CircleHelp size={17}/> چطور امتیاز بگیرم؟</button>
      </div>
      <div className="arena">
        <Footballer/>
        <div>
          <h2>مسابقهٔ روزانه</h2>
          <Stars count={dailyStars(daily?.dailyScore ?? 0)}/>
          <p>{active ? running ? `${fa.format(seconds)} ثانیه مانده` : 'وقت بازی تمام شد' :
            !stats ? 'رکورد امروز' : !canPlay ? 'هنوز سؤالی آماده نیست' :
            full ? 'رکورد کامل روز' : stats.completedQuiz ? 'رکورد امروزت رو بشکن' : 'دانش فوتبالت رو محک بزن'}</p>
          <button className="play primary" onClick={onDaily}><Play size={19} fill="currentColor"/>
            {stats && !canPlay ? 'وضعیت بازی' : label}
          </button>
        </div>
      </div>
      <NewResults app={app} revision={revision} onOpen={onResults}/>
      <div className="row lobby-title">
        <h2>پیش‌بینی فوتبال</h2>
        <button className="link" onClick={onPredictions}>همه بازی‌ها <ChevronLeft size={17}/></button>
      </div>
      {dailyFailed || failed ? <button onClick={onRefresh}>دریافت بازی‌ها ناموفق بود · تلاش دوباره</button>
        : !matches ? <p className="inline-loading" role="status">در حال دریافت بازی‌ها…</p>
        : next.length ? <div className="home-match-list">{next.map(match => <button key={match.roundId} className="spotlight"
          onClick={() => onMatch(match.scheduledKickoffAt, match.roundId)}>
          <span className="league-caption"><LeagueLogo match={match}/>{leagueName(match)}</span>
          <MatchTeams match={match}><b>{kickoff.format(match.scheduledKickoffAt)}</b></MatchTeams>
          <span className="predict-action"><Crosshair size={18}/> نتیجه رو حدس بزن <ChevronLeft size={17}/></span>
        </button>)}</div> : <button className="spotlight" onClick={onPredictions}>
          <Crosshair size={36}/>
          {stats?.submitted ? 'پیش‌بینی‌هات رو ببین' : 'تقویم بازی‌ها و نتایج'}
        </button>}
      <div className="shortcuts">
        <button onClick={onLeaderboard}>
          <Cup/><strong>جام ماهانه</strong>
          <span>{ranking ? fa.format(ranking.myTotal) + ' امتیاز' : 'جدول قهرمانی'}</span>
          {!!ranking?.prize?.amount && <small>جایزهٔ نقدی</small>}
        </button>
        <button onClick={onInvites}>
          <span className="pair"><Jersey/><Jersey red/></span><strong>دعوت دوستان</strong>
          <span>تیم خودت رو بساز</span>
        </button>
      </div>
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
  return <PageStatus pending={pending} error={error}>
    {data && <section className="choose">
      <h2>کجا بازی می‌کنی؟</h2>
      <p>هر پاسخ درست در سؤال‌های اصلی یک ستاره است؛ چالش ویژه امتیاز جداگانه دارد.</p>
      {data.categories.every(row => !row.questionCount || row.contest?.status !== 'published') &&
        <p role="status">هنوز سؤالی برای امروز آماده نشده است.</p>}
      <div className="categories">
        {data.categories.map(round => {
          const available = round.contest?.status === 'published' && round.questionCount > 0;
          return <button key={round.category} aria-pressed={category === round.category}
            disabled={!available} onClick={() => onSelect(round.category)}>
            <Jersey red={round.category === 'iran_football'}/>
            {round.category === 'iran_football' ? 'فوتبال ایران' : 'فوتبال اروپا'}
            {available ? <Stars count={0} max={round.questionCount}/> : <small>فعلاً بسته</small>}
            {category === round.category && <CheckCircle2 size={22}/>}
          </button>;
        })}
      </div>
      <div className="round-rules challenge-progress">
        <strong>مسابقه‌های کامل متوالی: {fa.format(data.perfectStreak)} از ۵</strong>
        <p>{data.perfectStreak >= 5
          ? 'عالیه! مسابقهٔ بعدی یک چالش ویژه هم خواهد داشت.'
          : `با ${fa.format(5 - data.perfectStreak)} مسابقهٔ کامل دیگه، چالش ویژه فعال می‌شه.`}</p>
      </div>
      <div className="round-rules">
        <Timer size={22}/><strong>{data.perfectStreak >= 5 ? 'حداکثر ۱۱۰ ثانیه وقت داری' : 'حداکثر ۹۰ ثانیه وقت داری'}</strong>
        <p>اولین انتخابت قفل می‌شه. با خروج، زمان ادامه داره و نیمه‌شب تهران بازی تموم می‌شه.</p>
      </div>
      <button className="primary play" disabled={selected?.contest?.status !== 'published' || !selected.questionCount}
        onClick={onStart}><Play size={19} fill="currentColor"/>شروع مسابقه</button>
      <p>هر چند بار بخوای بازی کن. فقط بهترین دور امروزت بین هر دو دسته حساب می‌شه.</p>
      {data.submission && <DailyRecords dailyScore={data.dailyScore}/>}
      {latest != null && <button onClick={() => onResult(latest)}>مرور آخرین بازی</button>}
    </section>}
    {error && <button onClick={onRetry}>تلاش دوباره</button>}
  </PageStatus>;
}
