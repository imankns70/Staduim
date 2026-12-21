import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ChampionshipData, ProfileData, LeaderboardData } from '../api/contracts';
import { api } from '../api/stadium';
import type { WebApp } from '../telegram';
import { PageStatus } from '../components/PageStatus';

interface ProfilePageProps {
  profileData: ProfileData | null;
  leaderboardData?: LeaderboardData | null;
  lifetimeData?: ChampionshipData | null;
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
  leaderboardData,
  lifetimeData,
  onScores,
  pending,
  error,
  app,
  onProfileChange,
  onError,
  onPending,
}: ProfilePageProps) {
  const [alias, setAlias] = useState(profileData?.user.display_name ?? '');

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
            <h2>پروفایل</h2>
            <div className="profile-info">
              <details>
                <summary>{profileData.user.display_name || profileData.user.first_name || 'بازیکن'} · اطلاعات حساب</summary>
                <p>نام {profileData.user.first_name || '—'} {profileData.user.last_name || ''}</p>
                <p>نام کاربری <bdi dir="ltr">{profileData.user.username ? '@' + profileData.user.username : '—'}</bdi></p>
                <p>شناسه <bdi>{profileData.user.user_id}</bdi></p>
              </details>
              {leaderboardData && (
                <>
                  <p>امتیاز مسابقهٔ روزانه در این هفته {leaderboardData.myScores.daily_contest}</p>
                  <p>سهم پیش‌بینی فوتبال در این هفته {leaderboardData.myScores.prediction}</p>
                  <p>سهم دعوت دوستان در این هفته {leaderboardData.myScores.invite}</p>
                  <p>مجموع امتیاز هفته {leaderboardData.myTotal} · رتبه {leaderboardData.myRank ?? '—'}</p>
                </>
              )}
              {lifetimeData && (
                <>
                  <p className="notice"><strong>مجموع امتیاز از زمان عضویت</strong> {lifetimeData.myTotal.toLocaleString('fa-IR')}</p>
                  <div className="breakdown">
                    <p>مسابقهٔ روزانه <b>{lifetimeData.myScores.daily_contest.toLocaleString('fa-IR')}</b></p>
                    <p>پیش‌بینی <b>{lifetimeData.myScores.prediction.toLocaleString('fa-IR')}</b></p>
                    <p>دعوت دوستان <b>{lifetimeData.myScores.invite.toLocaleString('fa-IR')}</b></p>
                  </div>
                </>
              )}
            </div>
            {onScores && <button type="button" onClick={onScores}>راهنمای امتیازها</button>}
            <form className="admin-form" onSubmit={handleAliasSubmit}>
              <label className="admin-field">لقب نمایشی جدول
                <input name="alias" required maxLength={40} value={alias} onChange={e => setAlias(e.target.value)} />
              </label>
              <button className="primary" disabled={pending}>ذخیرهٔ لقب</button>
            </form>
          </>
        )}
      </section>
    </PageStatus>
  );
}
