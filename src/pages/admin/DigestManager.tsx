import { useState } from 'react';
import type { DigestPreview, DigestSettings } from '../../api/contracts';
import { api } from '../../api/stadium';
import type { WebApp } from '../../telegram';

const flags = [
  ['enabled', 'ارسال خودکار در کانال'],
  ['evening', 'بازی مهم امشب · ساعت ۱۸ تا ۱۹ تهران'],
  ['photo', 'پوستر با کپشن برای گزارش صبح'],
  ['predictions', 'پیش‌بینی‌های دقیق'],
  ['quiz', 'پنج‌ستاره‌های چالش روزانه'],
  ['weekly', 'شنبه‌ها مرور هفته و جدول کل'],
  ['finals', 'برنده‌های قطعی ماه، صبح روز بعد از تأیید'],
] as const;

export function DigestManager({ app }: { app: WebApp }) {
  const [settings, setSettings] = useState<DigestSettings>();
  const [preview, setPreview] = useState<DigestPreview | null>();
  const [evening, setEvening] = useState<{ text: string; reason: string } | null>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: 'load' | 'save' | 'preview' | 'evening') {
    setBusy(true);
    setMessage('');
    setPreview(undefined);
    setEvening(undefined);
    try {
      if (action === 'evening' && settings) setEvening(await api.channel.previewEvening(app, settings));
      else if (action === 'preview' && settings) setPreview(await api.channel.preview(app, settings));
      else if (action === 'save' && settings) {
        setSettings(await api.channel.saveDigest(app, settings));
        setMessage('تنظیمات گزارش ذخیره شد.');
      } else setSettings(await api.channel.digest(app));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'دریافت تنظیمات ناموفق بود.');
    } finally { setBusy(false); }
  }
  function change(next: Partial<DigestSettings>) {
    if (settings) setSettings({ ...settings, ...next });
    setPreview(undefined);
    setEvening(undefined);
    setMessage('');
  }
  return <details className="digest" onToggle={e => {
    if (e.currentTarget.open && !settings && !busy) void run('load');
  }}>
    <summary>ستاره‌های استادیوم · گزارش خودکار</summary>
    <div className="admin-form">
      {settings && <>
        <p>صبح یک گزارش و عصر فقط برای یک بازی مهم یک پیام متنی می‌فرستیم. بین دو پست خودکار حداقل ۸ ساعت فاصله می‌ذاریم.</p>
        {flags.map(([key, label]) => <label className="digest-check" key={key}>
          <input type="checkbox" checked={settings[key]} disabled={busy} onChange={e => change({ [key]: e.target.checked })}/>
          {label}
        </label>)}
        <label className="admin-field">زمان انتشار در ساعت ۹ صبح تهران
          <select dir="ltr" disabled={busy} value={settings.minute} onChange={e => change({ minute: Number(e.target.value) })}>
            {Array.from({ length: 60 }, (_, i) => <option key={i} value={i}>۰۹:{i.toLocaleString('fa-IR', {minimumIntegerDigits: 2})}</option>)}
          </select>
        </label>
        <button disabled={busy} onClick={() => void run('preview')}>پیش‌نمایش گزارش صبح بدون ارسال</button>
        {preview === null && <p>با این تنظیمات برای امروز مطلب تازه‌ای نداریم.</p>}
        {preview && <div className="channel-preview">
          {preview.poster && <img alt="پوستر گزارش" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(preview.poster)}/>}
          <div>{preview.poster ? preview.caption : preview.text}</div>
        </div>}
        <button disabled={busy} onClick={() => void run('evening')}>پیش‌نمایش بازی امشب بدون ارسال</button>
        {evening === null && <p>فعلاً بازی واجد شرایطی برای پیام امشب نداریم یا زمان ارسال گذشته.</p>}
        {evening && <>
          <p>دلیل انتخاب فعلی ‌·‌ {evening.reason}</p>
          <div className="channel-preview">
            <div>{evening.text}</div>
            <b>⚽ پیش‌بینی این بازی</b>
          </div>
        </>}
        <button className="primary" disabled={busy} onClick={() => void run('save')}>ذخیره تنظیمات گزارش</button>
      </>}
      {busy && <p className="inline-loading" role="status">در حال دریافت…</p>}
      {message && <p role="status">{message}</p>}
      {!busy && message && <button onClick={() => void run('load')}>بارگذاری دوباره</button>}
    </div>
  </details>;
}
