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
  lifetimeData, monthly,
  onDaily, onPredictions, onInvites, onScores,
  pending,
  error,
  app,
  onProfileChange,
  onError,
  onPending,
}: ProfilePageProps) {
  const [alias, setAlias] = useState(profileData?.user.display_name ?? '');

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
