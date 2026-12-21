import { ArrowRight, ShieldHalf, UserRound } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WebApp } from './telegram';
import { hostedApi } from './telegram';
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
  ResultData,
  ChampionshipData,
  ProfileData,
  AnswerOption,
} from './api/contracts';

export function App({ app }: { app?: WebApp }) {
  if (!app?.initData || (!hostedApi && !app.Serverless)) {
    const message = !app ? 'اسکریپت اتصال تلگرام بارگیری نشد. اتصال را بررسی کنید.'
      : !app.initData ? 'برای بازی و ثبت امتیاز، استادیوم را از داخل تلگرام باز کنید.'
      : 'ارتباط با Telegram Serverless در دسترس نیست.';
    return (
      <main>
        <header><h1><ShieldHalf /> استادیوم</h1></header>
        <section><p>{message}</p></section>
      </main>
    );
  }
  return <ConnectedApp app={app} />;
}

function ConnectedApp({ app }: { app: WebApp }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>('home');
  const [daily, setDaily] = useState<DailyQuiz | null>(null);
  const [category, setCategory] = useState<FootballCategory | null>(null);
  const [resultData, setResultData] = useState<ResultData | null>(null);
  const [lifetime, setLifetime] = useState<ChampionshipData | null>(null);
  const [scoreReturn, setScoreReturn] = useState<'profile' | 'leaderboard'>('leaderboard');
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localDeadline, setLocalDeadline] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(0);
  const quizRequest = useRef(0);
  const attempt = daily?.attempt;
  const round = daily?.categories.find(item => item.contest?.contestId === attempt?.contestId);
  const contestData = round && daily ? {
    contest: round.contest, items: round.items, submission: daily.submission, latestResultContestId: daily.latestResultContestId,
  } : null;
  const applyQuiz = useCallback((current: DailyQuiz) => {
    setDaily(current);
    const remainingMs = current.attempt ? Math.max(0, current.attempt.deadlineAt - current.attempt.serverNow) : 0;
    setRemaining(Math.ceil(remainingMs / 1000));
    setLocalDeadline(current.attempt ? performance.now() + remainingMs : null);
  }, []);

  const loadTodaysContest = useCallback(async () => {
    ++quizRequest.current;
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
    const request = ++quizRequest.current;
    void api.player.getDailyQuiz(app).then(current => {
      if (quizRequest.current !== request) return;
      if (!current.attempt) { setDaily(current); return; }
      applyQuiz(current);
      setView(view => view === 'home' ? 'contest' : view);
    }).catch(() => { /* The daily quiz page can retry. */ });
    return () => { ++quizRequest.current; };
  }, [app, applyQuiz]);

  useEffect(() => {
    if (view !== 'contest' || localDeadline === null) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((localDeadline - performance.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) {
        window.clearInterval(timer);
        void loadTodaysContest();
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [localDeadline, loadTodaysContest, view]);

  const loadResult = async (contestId: number) => {
    setPending(true);
    setError('');
    try {
      const data = await api.player.getResult(app, contestId);
      setResultData(data);
      setView('result');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگیری نتیجه ناموفق بود.');
    } finally {
      setPending(false);
    }
  };

  const loadProfile = async () => {
    setView('profile');
    setPending(true);
    setError('');
    try {
      const [data, standings] = await Promise.all([
        api.player.getProfile(app),
        api.leaderboard.getChampionship(app, 'lifetime'),
      ]);
      setProfileData(data);
      setLifetime(standings);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگیری پروفایل ناموفق بود.');
    } finally {
      setPending(false);
    }
  };

  const handleAnswerSelect = async (itemId: number, option: AnswerOption) => {
    if (!attempt || saving || submitting || remaining === 0) return;
    setSaving(true);
    setError('');
    try {
      await api.player.saveQuizAnswer(app, attempt.contestId, itemId, option);
      setDaily(current => current?.attempt?.contestId === attempt.contestId ? {
        ...current, attempt: { ...current.attempt, answers: { ...current.attempt.answers, [itemId]: option } },
      } : current);
    } catch {
      setError('ذخیرهٔ پاسخ ناموفق بود. دوباره پاسخ را انتخاب کنید یا مسابقه را بازخوانی کنید.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!attempt || saving || submitting || remaining === 0) return;
    setSubmitting(true);
    setError('');
    try {
      const current = await api.player.finishQuiz(app, attempt.contestId);
      applyQuiz(current);
      setView(current.attempt ? 'contest' : 'daily');
    } catch {
      setError('ثبت نهایی ناموفق بود. مسابقه را بازخوانی کنید.');
    } finally {
      setSubmitting(false);
    }
  };

  const startQuiz = async () => {
    const selected = daily?.categories.find(item => item.category === category)?.contest;
    if (!selected || pending) return;
    ++quizRequest.current;
    setPending(true);
    setError('');
    try {
      const current = await api.player.startQuiz(app, selected.contestId);
      setCurrentQuestionIndex(0);
      applyQuiz(current);
      setView(current.attempt ? 'contest' : 'daily');
    } catch {
      setError('شروع مسابقه ناموفق بود. دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  };

  const navigateToResult = (contestId: number) => {
    loadResult(contestId);
  };

  useEffect(() => {
    void api.player.getProfile(app)
      .then(setProfileData)
      .catch(() => { /* Profile page can retry independently */ });
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, currentQuestionIndex]);

  const isAdmin = profileData?.user.is_admin === 1;

  return (
    <main className={view}>
      {view !== 'contest' && <header>
        {view !== 'home' && <button className="icon" aria-label="بازگشت" disabled={pending}
          onClick={() => {
            if (view === 'result') return void loadTodaysContest();
            setError('');
            setView(view === 'scores' ? scoreReturn : 'home');
          }}><ArrowRight /></button>}
        <h1><ShieldHalf /> استادیوم</h1>
        {view === 'home' && <button className="account" disabled={pending} onClick={loadProfile}>
          <UserRound size={18}/><span>{profileData?.user.display_name || profileData?.user.first_name || 'بازیکن'}</span>
        </button>}
      </header>}

      {view === 'home' && <ActivityHome app={app} daily={daily} deadline={localDeadline} onLeaderboard={() => setView('leaderboard')} onDaily={() => { setView('daily'); void loadTodaysContest(); }}
        onPredictions={() => setView('predictions')} />}

      {view === 'daily' && <DailyQuizPage
        data={daily}
        category={category}
        pending={pending}
        error={error}
        onRetry={loadTodaysContest}
        onSelect={setCategory}
        onStart={startQuiz}
        onResult={navigateToResult}
      />}

      {view === 'contest' && <ContestPage
        contestData={contestData}
        pending={pending}
        error={error}
        submitting={submitting}
        saving={saving}
        remaining={remaining}
        onRefresh={loadTodaysContest}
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
        onBack={loadTodaysContest}
      />}

      {view === 'predictions' && <PredictionsPage app={app} />}

      {view === 'invites' && <InvitesPage app={app} />}

      {view === 'leaderboard' && <ChampionshipPage app={app}
        onScores={() => { setScoreReturn('leaderboard'); setView('scores'); }} />}

      {view === 'scores' && <ScoreGuide onBack={() => setView(scoreReturn)} />}

      {view === 'profile' && <ProfilePage
        profileData={profileData}
        lifetimeData={lifetime}
        pending={pending}
        error={error}
        app={app}
        onProfileChange={setProfileData}
        onError={setError}
        onPending={setPending}
        onScores={() => { setScoreReturn('profile'); setView('scores'); }}
      />}

      {view === 'admin' && isAdmin && <AdminPanel app={app} />}

      {view !== 'contest' && <BottomNav
        currentView={view === 'scores' ? scoreReturn : view}
        onHome={() => { setError(''); setView('home'); }}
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
