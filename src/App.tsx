import { ArrowRight, Moon, Sun, UserRound } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WebApp } from './telegram';
import { nextQuestion } from './pages/gameplay';
import { Footballer } from './components/GameArt';
import { applyTheme } from './theme';
import { useReleaseUpdate } from './useReleaseUpdate';
import { AdminPanel } from './pages/admin/AdminPanel';
import { ActivityHome, DailyQuizPage } from './pages/DailyQuizPage';
import { ContestPage } from './pages/ContestPage';
import { ResultPage } from './pages/ResultPage';
import { ChampionshipPage } from './pages/ChampionshipPage';
import { ProfilePage } from './pages/ProfilePage';
import { PredictionsPage } from './pages/PredictionsPage';
import { InvitesPage } from './pages/InvitesPage';
import { ScoreGuide } from './pages/ScoreGuide';
import { BottomNav } from './components/BottomNav';
import { api } from './api/stadium';
import type {
  View,
  DailyQuiz,
  FootballCategory,
  QuizResult,
  ChampionshipData,
  ProfileData,
  AnswerOption,
} from './api/contracts';

function Brand() {
  return <h1><img src="/stadium.svg" width="40" height="40" alt=""/>استادیوم</h1>;
}

function ThemeToggle() {
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === 'light');
  const label = light ? 'تغییر به تم تیره' : 'تغییر به تم روشن';
  return <button className="icon theme" type="button" aria-label={label} title={label}
    onClick={() => {
      applyTheme(light ? 'dark' : 'light');
      setLight(!light);
    }}>
    {light ? <Moon size={21}/> : <Sun size={21}/>}
  </button>;
}

export function App({ app }: { app?: WebApp }) {
  if (!app?.initData) {
    const message = 'برای بازی و ثبت امتیاز، استادیوم را از داخل تلگرام باز کنید.';
    return (
      <main className="welcome">
        <header><Brand/><ThemeToggle/></header>
        <div className="arena"><Footballer/><div><h2>وارد زمین شو</h2><p>در مسابقه ستاره بگیر و نتیجهٔ بازی‌ها رو حدس بزن.</p></div></div>
        <section><h2>ورود به استادیوم</h2><p>{message}</p></section>
      </main>
    );
  }
  return <ConnectedApp app={app} />;
}

function ConnectedApp({ app }: { app: WebApp }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [launch] = useState(() => {
    const param = new URLSearchParams(app.initData).get('start_param');
    const roundId = Number(/^match_([1-9]\d{0,15})$/.exec(param ?? '')?.[1]);
    return { report: param === 'results', match: Number.isSafeInteger(roundId) ? { day: Date.now(), roundId } : undefined };
  });
  const viaReport = launch.report;
  const [view, setView] = useState<View>(viaReport ? 'profile' : launch.match ? 'predictions' : 'home');
  const [monthly, setMonthly] = useState<ChampionshipData | null>(null);
  const [weekly, setWeekly] = useState<ChampionshipData | null>(null);
  const [daily, setDaily] = useState<DailyQuiz | null>(null);
  const [category, setCategory] = useState<FootballCategory | null>(null);
  const [resultData, setResultData] = useState<QuizResult | null>(null);
  const [lifetime, setLifetime] = useState<ChampionshipData | null>(null);
  const [scoreReturn, setScoreReturn] = useState<'home' | 'profile' | 'leaderboard'>('leaderboard');
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [savingOption, setSavingOption] = useState<AnswerOption | null>(null);
  const saving = savingOption !== null;
  const [localDeadline, setLocalDeadline] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(0);
  const initialVisit = useRef(true);
  const [target, setTarget] = useState<{ day: number; roundId: number } | 'unread' | undefined>(launch.match);
  const [homeRevision, setHomeRevision] = useState(0);
  const [dailyFailed, setDailyFailed] = useState(false);
  const refreshHome = useCallback(() => setHomeRevision(value => value + 1), []);
  const attempt = daily?.attempt;
  const canUpdate = (view === 'home' || view === 'result') && !pending && !saving && !submitting && !attempt;
  const updateAvailable = useReleaseUpdate(canUpdate);
  const round = daily?.categories.find(item => item.contest?.contestId === attempt?.contestId);
  const contestData = round && daily ? {
    contest: round.contest, items: round.items, submission: daily.submission, latestResultContestId: null,
  } : null;
  const applyQuiz = useCallback((current: DailyQuiz) => {
    setDaily(current);
    if (current.attempt) {
      const { contestId, answers } = current.attempt;
      const items = current.categories.find(row => row.contest?.contestId === contestId)?.items ?? [];
      const { next } = nextQuestion(items, answers);
      setCurrentQuestionIndex(next ?? Math.max(0, items.length - 1));
    }
    const available = current.categories.filter(row => row.questionCount && row.contest?.status === 'published');
    setCategory(previous => available.find(row => row.contest?.contestId === current.attempt?.contestId)?.category
      ?? available.find(row => row.category === previous)?.category
      ?? (available.length === 1 ? available[0].category : null));
    const remainingMs = current.attempt ? Math.max(0, current.attempt.deadlineAt - current.attempt.serverNow) : 0;
    setRemaining(Math.ceil(remainingMs / 1000));
    setLocalDeadline(current.attempt ? performance.now() + remainingMs : null);
  }, []);

  const loadTodaysContest = useCallback(async () => {
    setPending(true);
    setError('');
    try {
      const current = await api.player.getDailyQuiz(app);
      applyQuiz(current);
      setView(current.attempt ? 'contest' : 'daily');
    } catch {
      setError('بارگیری مسابقه ناموفق بود.');
    } finally {
      setPending(false);
    }
  }, [app, applyQuiz]);

  useEffect(() => {
    if (view !== 'home') {
      initialVisit.current = false;
      return;
    }
    let active = true;
    setDailyFailed(false);
    void api.player.getDailyQuiz(app).then(current => {
      if (!active) return;
      applyQuiz(current);
      if (initialVisit.current && current.attempt) setView('contest');
      initialVisit.current = false;
    }).catch(() => {
      if (active) setDailyFailed(true);
    });
    const resume = () => { if (!document.hidden) refreshHome(); };
    document.addEventListener('visibilitychange', resume);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', resume);
    };
  }, [app, applyQuiz, view, homeRevision, refreshHome]);

  const expiredRun = useRef<number | null>(null);
  const finishRun = useCallback(async (runId: number) => {
    setSubmitting(true);
    setError('');
    try {
      const result = await api.player.finishQuiz(app, runId);
      setResultData(result);
      setDaily(null);
      setLocalDeadline(null);
      setView('result');
    } catch {
      setError('ثبت نهایی ناموفق بود. دوباره تلاش کن.');
    } finally {
      setSubmitting(false);
    }
  }, [app]);

  useEffect(() => {
    if (view !== 'contest' || localDeadline === null || !attempt || submitting) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((localDeadline - performance.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) {
        window.clearInterval(timer);
        if (!saving && expiredRun.current !== attempt.runId) {
          expiredRun.current = attempt.runId;
          void finishRun(attempt.runId);
        }
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [localDeadline, attempt, view, saving, submitting, finishRun]);

  const loadResult = async (runId: number) => {
    setPending(true);
    setError('');
    try {
      const data = await api.player.quizResult(app, runId);
      setResultData(data);
      setView('result');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگیری نتیجه ناموفق بود.');
    } finally {
      setPending(false);
    }
  };

  const loadProfile = useCallback(async () => {
    setView('profile');
    setPending(true);
    setError('');
    try {
      const [data, currentMonth, standings, currentWeek] = await Promise.all([
        api.player.getProfile(app, true),
        api.leaderboard.getChampionship(app, 'monthly'),
        api.leaderboard.getChampionship(app, 'lifetime'),
        api.leaderboard.getChampionship(app, 'weekly'),
      ]);
      setProfileData(data);
      setLifetime(standings);
      setMonthly(currentMonth);
      setWeekly(currentWeek);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگیری پروفایل ناموفق بود.');
    } finally {
      setPending(false);
    }
  }, [app]);

  const handleAnswerSelect = async (itemId: number, option: AnswerOption) => {
    if (!attempt || saving || submitting || remaining === 0) return;
    setSavingOption(option);
    setError('');
    try {
      const feedback = await api.player.saveQuizAnswer(app, attempt.runId, itemId, option);
      setDaily(current => current?.attempt?.runId === attempt.runId ? {
        ...current,
        categories: current.categories.map(category => ({
          ...category, items: category.items.map(item => item.itemId === itemId ? feedback : item),
        })),
        attempt: { ...current.attempt, answers: { ...current.attempt.answers, [itemId]: option } },
      } : current);
    } catch {
      setError('ذخیرهٔ پاسخ ناموفق بود. دوباره پاسخ را انتخاب کنید یا مسابقه را بازخوانی کنید.');
    } finally {
      setSavingOption(null);
    }
  };

  const handleSubmit = () => {
    if (attempt && !saving && !submitting) void finishRun(attempt.runId);
  };

  const startQuiz = async () => {
    const selected = daily?.categories.find(item => item.category === category)?.contest;
    if (!selected || pending) return;
    setPending(true);
    setError('');
    try {
      const current = await api.player.startQuiz(app, selected.contestId);
      applyQuiz(current);
      setView(current.attempt ? 'contest' : 'daily');
    } catch {
      setError('شروع مسابقه ناموفق بود. دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  };


  useEffect(() => {
    if (viaReport) { void loadProfile(); return; }
    void api.player.getProfile(app)
      .then(data => setProfileData(existing => existing ?? data))
      .catch(() => { /* Profile page can retry independently */ });
  }, [app, loadProfile, viaReport]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, currentQuestionIndex]);

  const activities = {
    onDaily: () => { setView('daily'); void loadTodaysContest(); },
    onPredictions: () => {
      setTarget(undefined);
      setView('predictions');
    },
    onInvites: () => setView('invites'),
  };
  const isAdmin = profileData?.user.is_admin === 1;

  return (
    <main className={view}>
      <div key={view} className="route-progress" aria-hidden="true"/>
      {view !== 'contest' && <header>
        {view !== 'home' && <button className="icon" aria-label="بازگشت" disabled={pending}
          onClick={() => {
            if (view === 'result') return setView('home');
            setError('');
            setView(view === 'scores' ? scoreReturn : 'home');
          }}><ArrowRight /></button>}
        <Brand/>
        {view === 'home' && <button className="account" disabled={pending} onClick={loadProfile}>
          <UserRound size={18}/><span>{profileData?.user.display_name || profileData?.user.first_name || 'بازیکن'}</span>
        </button>}
        <ThemeToggle/>
      </header>}

      {updateAvailable && <div className="notice row">
        <span>نسخهٔ جدید آماده است.</span>
        <button type="button" onClick={() => location.reload()}>به‌روزرسانی</button>
      </div>}

      {view === 'home' && <ActivityHome app={app} daily={daily} deadline={localDeadline} {...activities}
        revision={homeRevision} dailyFailed={dailyFailed} onRefresh={refreshHome}
        onMatch={(day, roundId) => { setTarget({ day, roundId }); setView('predictions'); }}
        onResults={() => { setTarget('unread'); setView('predictions'); }}
        onLeaderboard={() => setView('leaderboard')}
        onScores={() => { setScoreReturn('home'); setView('scores'); }} />}

      {view === 'daily' && <DailyQuizPage
        data={daily}
        category={category}
        pending={pending}
        error={error}
        onRetry={loadTodaysContest}
        onSelect={setCategory}
        onStart={startQuiz}
        onResult={loadResult}
      />}

      {view === 'contest' && <ContestPage
        contestData={contestData}
        pending={pending}
        error={error}
        submitting={submitting}
        savingOption={savingOption}
        remaining={remaining}
        onRefresh={remaining === 0 ? handleSubmit : loadTodaysContest}
        onLeave={() => setView('home')}
        onAnswerSelect={handleAnswerSelect}
        onSubmit={handleSubmit}
        onNavigate={setCurrentQuestionIndex}
        selectedAnswers={attempt?.answers ?? {}}
        currentQuestionIndex={Math.min(currentQuestionIndex, Math.max(0, (round?.items.length ?? 1) - 1))}
      />}

      {view === 'result' && <ResultPage
        resultData={resultData}
        pending={pending}
        error={error}
        onBack={activities.onDaily}
        onPredictions={activities.onPredictions}
        onLeaderboard={() => setView('leaderboard')}
      />}

      {view === 'predictions' && <PredictionsPage app={app} target={target} />}

      {view === 'invites' && <InvitesPage app={app} />}

      {view === 'leaderboard' && <ChampionshipPage app={app}
        onScores={() => { setScoreReturn('leaderboard'); setView('scores'); }} />}

      {view === 'scores' && <ScoreGuide {...activities} />}

      {view === 'profile' && <ProfilePage
        profileData={profileData}
        lifetimeData={lifetime}
        monthly={monthly}
        weekly={weekly}
        onLeaderboard={() => setView('leaderboard')}
        pending={pending}
        error={error}
        app={app}
        {...activities}
        onProfileChange={setProfileData}
        onError={setError}
        onPending={setPending}
        onScores={() => { setScoreReturn('profile'); setView('scores'); }}
      />}

      {view === 'admin' && isAdmin && <AdminPanel app={app} />}

      {view !== 'contest' && <BottomNav
        currentView={view === 'scores' ? scoreReturn : view}
        onHome={() => { setError(''); setView('home'); }}
        onPredictions={activities.onPredictions}
        onInvites={() => setView('invites')}
        onLeaderboard={() => setView('leaderboard')}
        onProfile={loadProfile}
        onAdmin={() => { setError(''); setView('admin'); }}
        pending={pending || saving || submitting}
        isAdmin={isAdmin}
      />}
    </main>
  );
}
