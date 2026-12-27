import { Jersey } from '../components/GameArt';
import { UserRoundPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/stadium';
import type { InviteProgress } from '../api/contracts';
import { PageStatus } from '../components/PageStatus';
import type { WebApp } from '../telegram';

export function InvitesPage({ app }: { app: WebApp }) {
  const [progress, setProgress] = useState<InviteProgress | null>(null);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(true);
  const [copyStatus, setCopyStatus] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setPending(true);
    setError('');
    void api.invites.progress(app).then(response => {
      if (active) setProgress(response);
    }).catch(cause => { if (active) setError(cause.message); })
      .finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [app, retry]);

  const loadLink = async () => {
    setPending(true);
    setError('');
    try { setLink((await api.invites.link(app)).url); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'ساخت لینک ناموفق بود.'); }
    finally { setPending(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopyStatus('لینک کپی شد.'); }
    catch { setCopyStatus('لینک را از کادر بالا انتخاب و کپی کنید.'); }
  };

  return (
    <section>
      <h2>دعوت دوستان</h2>
      <PageStatus pending={pending} error={error}>
        {progress && (
          <>
            <div className="squad">
              <span className="pair"><Jersey/><Jersey red/></span>
              <h3>{progress.quota.used >= progress.quota.limit ? 'تیم این ماهت کامله!' : 'تیمت رو کامل کن'}</h3>
              <p>برای عضویت دوستت در کانال و بازی کردنش امتیاز بگیر.</p>
              <div role="img" aria-label={`${progress.quota.used} از ${progress.quota.limit} دعوت امتیازدار این ماه`}>
                {Array.from({ length: progress.quota.limit }, (_, i) => i < progress.quota.used ?
                  <Jersey key={i}/> : <UserRoundPlus key={i}/>)}
              </div>
            </div>
            {progress.quota.used >= progress.quota.limit && <p>تا اول ماه بعد، دعوت‌های بیشتر فقط در آمار ثبت می‌شن.</p>}
            {!progress.configured ? <p>دعوت به کانال هنوز فعال نشده است.</p> :
              !link && <button className="primary play" type="button" onClick={() => void loadLink()}>دریافت لینک اختصاصی</button>}
            <details><summary>قوانین و آمار دعوت‌ها</summary>
            <p>هر دوست تازه‌ای که با لینک تو عضو کانال شود، {progress.rewards.membership.toLocaleString('fa-IR')} امتیاز دارد. اگر بعد از عضویت در سه روز جداگانه بازی کند، {progress.rewards.participation.toLocaleString('fa-IR')} امتیاز دیگر می‌گیری.</p>
            <p>بعد از ماه عضویت، تا {progress.rewards.participationMonths.toLocaleString('fa-IR')} ماه، هر ماهی که دوستت دست‌کم دو روز بازی کند {progress.rewards.monthlyParticipation.toLocaleString('fa-IR')} امتیاز دیگر می‌گیری.</p>
            <p>هر ماه شمسی تا {progress.quota.limit.toLocaleString('fa-IR')} عضویت برایت امتیاز دارد. دعوت‌های بیشتر در آمار می‌مانند و سهمیه اول ماه بعد تازه می‌شود.</p>
            <h3>آمار کل دعوت‌ها</h3>
            <div className="metrics">
              {[[progress.verifiedMembers, 'عضو جدید'], [progress.membersWhoPlayed, 'بازیکن'], [progress.membersWhoPlayedThreeDays, 'سه روز بازی']].map(([value,label]) =>
                <span key={label}>{label}<b>{value.toLocaleString('fa-IR')}</b></span>)}
            </div>
            </details>
          </>
        )}
        {link && (
          <>
            <label className="admin-field">لینک دعوت<input dir="ltr" readOnly value={link} /></label>
            <div className="product-actions">
              <button type="button" onClick={() => void copy()}>کپی لینک</button>
              <a href={`https://t.me/share/url?url=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer">اشتراک‌گذاری در تلگرام</a>
            </div>
          </>
        )}
        {copyStatus && <p role="status">{copyStatus}</p>}
        {error && <button type="button" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</button>}
      </PageStatus>
    </section>
  );
}
