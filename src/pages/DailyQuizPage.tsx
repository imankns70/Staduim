import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronLeft, CheckCircle2, Timer, Trophy, Crosshair, Globe2, Flag, Zap } from 'lucide-react';
import type { ChampionshipData } from '../api/contracts';
import type { WebApp } from '../telegram';
import { api } from '../api/stadium';
import { PageStatus } from '../components/PageStatus';
import type { DailyQuiz, FootballCategory } from '../api/contracts';
import { tehranDate } from '../telegram';

const fa = new Intl.NumberFormat('fa-IR');

export function ActivityHome({ app, daily, deadline, onDaily, onPredictions, onLeaderboard }: {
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

  const [ranking, setRanking] = useState<ChampionshipData>();
  useEffect(() => {
    let active = true;
    void api.leaderboard.getChampionship(app, 'weekly').then(data => {
      if (active) setRanking(data);
    }).catch(() => { /* The full ranking screen offers retry. */ });
    return () => { active = false; };
  }, [app]);

  return (
    <div className="dashboard">
      <div className="row"><h2>زمین بازی</h2><span className="date">{tehranDate.format(Date.now())}</span></div>
      <section className="hero">
        <span className="tag"><Zap size={15} fill="currentColor"/>{daily?.attempt ? running ? 'در حال بازی' : 'پایان زمان' : daily?.submission ? 'ثبت شده' : 'بازی امروز'}</span>
        <h2>مسابقهٔ روزانه</h2>
        <p>{daily?.attempt ? `${fa.format(seconds)} ثانیه مانده` : daily?.submission ? 'پاسخ‌هایت ثبت شد' : 'فوتبال ایران یا اروپا'}</p>
        <button className="primary" onClick={onDaily}>
          {daily?.attempt ? running ? 'ادامهٔ مسابقه' : 'بررسی وضعیت' : daily?.submission ? 'مشاهدهٔ رسید' : 'انتخاب دسته'} <ArrowLeft size={19}/>
        </button>
      </section>
      <button className="fixture" onClick={onPredictions}>
        <Crosshair size={32}/><span><strong>پیش‌بینی بازی‌ها</strong>نتیجهٔ دقیق، ۳۰ امتیاز</span><ChevronLeft />
      </button>
      <button className="weekly" onClick={onLeaderboard}>
        <span className="row"><Trophy size={20}/>قهرمانی این هفته<ChevronLeft size={20}/></span>
        <span className="metrics"><span>امتیاز من<b>{ranking ? fa.format(ranking.myTotal) : '—'}</b></span>
          <span>رتبهٔ من<b>{ranking?.myRank != null ? fa.format(ranking.myRank) : '—'}</b></span></span>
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
  onResult: (contestId: number) => void;
}) {
  const latest = data?.latestResultContestId;
  const selected = data?.categories.find(round => round.category === category);
  return (
    <PageStatus pending={pending} error={error}>
      <section>
        <h2>مسابقهٔ روزانه</h2>
        {data && (
          <>
            <p className="date">{tehranDate.format(data.day)}</p>
            {data.submission ? <p role="status">پاسخ‌ها ثبت شدند · رسید {fa.format(data.submission.submissionId)}<br/>نتیجه بعد از پایان روز تهران نمایش داده می‌شود.</p> : (
              <>
                <p className="notice"><Timer size={22}/> روزی یک فرصت بین دو دسته داری. از لحظهٔ شروع، حداکثر ۱۵۰ ثانیه و تا نیمه‌شب تهران وقت داری.</p>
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
              </>
            )}
            {latest != null && <button type="button" onClick={() => onResult(latest)}>آخرین نتیجهٔ بسته‌شده</button>}
          </>
        )}
        {error && <button type="button" onClick={onRetry}>تلاش دوباره</button>}
      </section>
    </PageStatus>
  );
}
