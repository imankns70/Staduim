import { PersonalReport } from './PersonalReport';
import { Ball, Badge, Cup, Jersey } from '../components/GameArt';
import { PayoutAccounts } from './PayoutAccounts';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ChampionshipData, ProfileData } from '../api/contracts';
import { api } from '../api/stadium';
import type { WebApp } from '../telegram';
import { PageStatus } from '../components/PageStatus';

interface ProfilePageProps {
  profileData: ProfileData | null;
  monthly?: ChampionshipData | null;
  weekly?: ChampionshipData | null;
  onLeaderboard: () => void;
  lifetimeData?: ChampionshipData | null;
  onDaily: () => void;
  onPredictions: () => void;
  onInvites: () => void;
  onScores?: () => void;
  pending: boolean;
  error: string;
  app: WebApp;
  onProfileChange: (profile: ProfileData) => void;
  onError: (error: string) => void;
  onPending: (pending: boolean) => void;
}

export function ProfilePage({
  profileData,
  lifetimeData, monthly, weekly,
  onDaily, onPredictions, onInvites, onScores, onLeaderboard,
  pending,
  error,
  app,
  onProfileChange,
  onError,
  onPending,
}: ProfilePageProps) {
  const [alias, setAlias] = useState(profileData?.user.display_name ?? '');
  const [rankingPeriod, setRankingPeriod] = useState<'weekly' | 'monthly'>('weekly');
  const ranking = rankingPeriod === 'weekly' ? weekly : monthly;

  useEffect(() => setAlias(profileData?.user.display_name ?? ''), [profileData?.user.display_name]);
  const scores = lifetimeData?.myScores;
  const badges = [
    { title: 'گل‌زن', icon: <Ball/>, points: scores?.daily_contest, play: onDaily, action: 'بازی روزانه' },
    { title: 'پیش‌بین', icon: <Cup/>, points: scores?.prediction, play: onPredictions, action: 'پیش‌بینی' },
    { title: 'کاپیتان', icon: <Jersey red/>, points: scores?.invite, play: onInvites, action: 'دعوت' },
  ];

  const handleAliasSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = alias.trim();
    if (!trimmed) return;
    onPending(true);
    onError('');
    try {
      const data = await api.player.setAlias(app, trimmed);
      onProfileChange(data);
      setAlias(data.user.display_name ?? '');
    } catch (e) {
      onError(e instanceof Error ? e.message : 'لقب ذخیره نشد.');
    } finally {
      onPending(false);
    }
  };

  return (
    <PageStatus pending={pending} error={error}>
      <section>
        {profileData && (
          <>
            <div className="player-card">
              <Jersey/><h2>{profileData.user.display_name || profileData.user.first_name || 'بازیکن'}</h2>
              {lifetimeData && <strong>{lifetimeData.myTotal.toLocaleString('fa-IR')} امتیاز کل</strong>}
            </div>
            {weekly && monthly && (
              <div className="profile-rankings">
                <h3>جایگاه من در رقابت‌ها</h3>
                <div className="profile-rank-cards">
                  <div className="profile-rank-card">
                    <span>رتبه این هفته</span>
                    <strong>{weekly.myRank == null ? '—' : weekly.myRank.toLocaleString('fa-IR')}</strong>
                    <small>{weekly.myTotal.toLocaleString('fa-IR')} امتیاز</small>
                  </div>
                  <div className="profile-rank-card monthly">
                    <span>رتبه این ماه</span>
                    <strong>{monthly.myRank == null ? '—' : monthly.myRank.toLocaleString('fa-IR')}</strong>
                    <small>{monthly.myTotal.toLocaleString('fa-IR')} امتیاز</small>
                  </div>
                </div>
                <div className="profile-ranking-tabs" role="group" aria-label="دوره جدول امتیازات">
                  <button type="button" aria-pressed={rankingPeriod === 'weekly'} onClick={() => setRankingPeriod('weekly')}>این هفته</button>
                  <button type="button" aria-pressed={rankingPeriod === 'monthly'} onClick={() => setRankingPeriod('monthly')}>این ماه</button>
                </div>
                {ranking && (
                  <>
                    <div className="profile-ranking-table-wrap">
                      <table className="profile-ranking-table">
                        <thead><tr><th>رتبه</th><th>بازیکن</th><th>امتیاز</th></tr></thead>
                        <tbody>
                          {ranking.leaderboard.map(entry => (
                            <tr key={entry.place} className={entry.isMine ? 'me' : ''}>
                              <td>{entry.rank.toLocaleString('fa-IR')}</td>
                              <td>{entry.alias}{entry.isMine ? ' (شما)' : ''}</td>
                              <td>{entry.score.toLocaleString('fa-IR')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!ranking.leaderboard.length && <p>هنوز امتیازی در این دوره ثبت نشده است.</p>}
                    </div>
                    <p className="profile-ranking-note">رتبه شما: <b>{ranking.myRank == null ? '—' : ranking.myRank.toLocaleString('fa-IR')}</b> · امتیاز: <b>{ranking.myTotal.toLocaleString('fa-IR')}</b></p>
                  </>
                )}
                <button type="button" className="profile-full-ranking" onClick={onLeaderboard}>مشاهده جدول کامل رتبه‌بندی</button>
              </div>
            )}
            {monthly && profileData.yesterday &&
              <PersonalReport result={profileData.yesterday} monthly={monthly} alias={profileData.user.display_name}/>}

            {scores && <>
              <h3>نشان‌های من</h3>
              <p>با گرفتن امتیاز از هر بخش، نشانش رو باز کن.</p>
              <div className="badges">
                {badges.map(badge => <button key={badge.title} onClick={badge.play}>
                  <Badge earned={!!badge.points && badge.points > 0} title={badge.title}>{badge.icon}</Badge>
                  {badge.action}
                </button>)}
              </div>
              <details><summary>ریز امتیازها از زمان عضویت</summary>
                <div className="breakdown">
                  {badges.map(badge => <p key={badge.title}>{badge.action}<b>{badge.points?.toLocaleString('fa-IR')}</b></p>)}
                </div>
              </details>
            </>}
            {onScores && <button type="button" onClick={onScores}>راهنمای امتیازها</button>}
            <details open={!!profileData.prizes?.length}><summary>جوایز نقدی من</summary>
            {!profileData.prizes?.length && <p>هنوز جایزه‌ای برایت نهایی نشده است.</p>}
            {profileData.prizes?.map(prize => <div className="prize-card" key={prize.start}>
              <b>{new Date(prize.start).toLocaleDateString('fa-IR-u-ca-persian', {
                timeZone: 'Asia/Tehran', year: 'numeric', month: 'long',
              })} · رتبه {prize.rank.toLocaleString('fa-IR')}</b>
              <strong>{prize.amount.toLocaleString('fa-IR')} تومان</strong>
              {prize.recordedAt ? <>
                <b>واریز شد</b>
                {prize.destinationKind && <p>واریز به {prize.destinationKind === 'sheba' ? 'شبا' : 'کارت'} با چهار رقم آخر <bdi>{prize.destinationLastFour}</bdi></p>}
                <p>کد پیگیری <bdi dir="ltr">{prize.trackingCode}</bdi></p>
                <p>زمان ثبت واریز {new Date(prize.recordedAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}</p>
              </> : <b>در انتظار واریز</b>}
            </div>)}
            </details>
            <details><summary>حساب دریافت جایزه</summary>
            <PayoutAccounts app={app} accounts={profileData.accounts ?? []}
              onChange={accounts => onProfileChange({ ...profileData, accounts })} />
            </details>
            <details><summary>اطلاعات حساب و تغییر لقب</summary>
              <p>نام {profileData.user.first_name || '—'} {profileData.user.last_name || ''}</p>
              <p>نام کاربری <bdi dir="ltr">{profileData.user.username ? '@' + profileData.user.username : '—'}</bdi></p>
              <p>شناسه <bdi>{profileData.user.user_id}</bdi></p>
            <form className="admin-form" onSubmit={handleAliasSubmit}>
              <label className="admin-field">لقب نمایشی جدول
                <input name="alias" required maxLength={40} value={alias} onChange={e => setAlias(e.target.value)} />
              </label>
              <button className="primary" disabled={pending}>ذخیرهٔ لقب</button>
            </form>
            </details>
          </>
        )}
      </section>
    </PageStatus>
  );
}
