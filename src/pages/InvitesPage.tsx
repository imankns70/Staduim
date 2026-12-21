import { UsersRound } from 'lucide-react';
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
      <div className="notice"><UsersRound/>با عضویت تأییدشدهٔ هر دوست ۱۰ امتیاز بگیر. اگر در سه روز متفاوت مسابقه بدهد، ۲۵ امتیاز دیگر می‌گیری.</div>
      <PageStatus pending={pending} error={error}>
        {progress && (
          <>
            <div className="metrics">
              {[[progress.verifiedMembers, 'عضو جدید'], [progress.membersWhoPlayed, 'بازیکن'], [progress.membersWhoPlayedThreeDays, 'سه روز بازی']].map(([value,label]) =>
                <span key={label}>{label}<b>{value.toLocaleString('fa-IR')}</b></span>)}
            </div>
            {!progress.configured ? <p>دعوت به کانال هنوز فعال نشده است.</p> :
              !link && <button className="primary" type="button" onClick={() => void loadLink()}>دریافت لینک اختصاصی</button>}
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
