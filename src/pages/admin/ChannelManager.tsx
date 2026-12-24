import { DigestManager } from './DigestManager';
import { useState } from 'react';
import type { ChannelPost } from '../../api/contracts';
import { api } from '../../api/stadium';
import type { WebApp } from '../../telegram';
import './channel.css';

const cover = new URL('/stadium-mini-app-cover.png', window.location.origin).href;

export function ChannelManager({ app }: { app: WebApp }) {
  const [saved, setSaved] = useState<ChannelPost>();
  const [post, setPost] = useState<ChannelPost>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState('');
  const [confirm, setConfirm] = useState(false);

  async function run(task: () => Promise<ChannelPost>, message = '') {
    setBusy(true);
    setConfirm(false);
    setNotice('');
    try {
      const data = await task();
      setSaved(data);
      setPost({ ...data, banner: data.banner || cover });
      setNotice(message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'خطا در دریافت اطلاعات');
    } finally { setBusy(false); }
  }
  const load = () => void run(() => api.channel.get(app));
  function edit(change: Partial<ChannelPost>) {
    setPost(previous => previous && { ...previous, ...change });
    setConfirm(false);
    setNotice('');
  }
  const changed = post && saved && (post.banner !== saved.banner || post.label !== saved.label ||
    post.style !== saved.style || post.caption !== saved.caption);
  const pending = post?.status === 'sending';
  const retryPin = post?.status === 'sent';
  const valid = post && post.caption.trim() && post.label.trim() && /^https:\/\//i.test(post.banner);
  return <details onToggle={event => {
    if (event.currentTarget.open && !post && !busy) load();
  }}>
    <summary>مدیریت کانال</summary>
    {post && <div className="admin-form">
      <DigestManager app={app}/>
      <strong>پست معرفی · کانال <bdi dir="ltr">{post.channelId}</bdi></strong>
      <label className="admin-field">لینک مستقیم بنر (HTTPS)
        <input type="url" dir="ltr" maxLength={2048} value={post.banner} disabled={busy}
          onChange={event => edit({ banner: event.target.value.trim() })} />
      </label>
      {post.banner !== cover && <button disabled={busy} onClick={() => edit({ banner: cover })}>استفاده از بنر استادیوم</button>}
      <label className="admin-field">متن معرفی · {post.caption.length.toLocaleString('fa-IR')} از ۱٬۰۲۴
        <textarea rows={6} maxLength={1024} disabled={busy} value={post.caption}
          onChange={event => edit({ caption: event.target.value })} />
      </label>
      <label className="admin-field">عنوان دکمه
        <input maxLength={64} value={post.label} disabled={busy} onChange={event => edit({ label: event.target.value })} />
      </label>
      <label className="admin-field">رنگ دکمه
        <select disabled={busy} value={post.style} onChange={event => edit({ style: event.target.value as ChannelPost['style'] })}>
          <option value="success">سبز</option><option value="primary">آبی</option><option value="danger">قرمز</option>
        </select>
      </label>
      <strong>پیش‌نمایش پست</strong>
      <div className="channel-preview">
        {/^https:\/\//i.test(post.banner) && <img src={post.banner} alt="بنر معرفی" referrerPolicy="no-referrer"
          onLoad={() => setFailed('')} onError={() => setFailed(post.banner)} />}
        <div>{post.caption}</div>
        <b data-color={post.style}>{post.label}</b>
      </div>
      {failed && failed === post.banner && <p role="alert">تصویر بارگذاری نشد. عمومی بودن لینک بنر را بررسی کنید.</p>}
      <p>با ذخیره، دکمهٔ گزارش‌های روزانهٔ بعدی هم تغییر می‌کند. پست‌های قبلی دست‌نخورده می‌مانند.</p>
      {pending && <p role="alert">نتیجه ارسال هنوز مشخص نیست. وضعیت را تازه کنید و کانال را بررسی کنید. اگر ارسال نشده، پس از دو دقیقه پیش‌نویس تازه بسازید.</p>}
      {retryPin && <p role="alert">پیام {post.messageId} منتشر شد. مجوز ویرایش پیام‌های کانال را به ربات بدهید و پین را دوباره امتحان کنید.</p>}
      {post.status === 'pinned' && <p role="status">پیام {post.messageId} منتشر و پین شد.</p>}
      {(changed || pending || post.status === 'pinned') &&
        <button disabled={busy || !valid} onClick={() => void run(() => api.channel.save(app, post), 'پیش‌نویس ذخیره شد.')}>
          {post.status === 'draft' ? 'ذخیره تنظیمات' : 'ذخیره به‌عنوان پیش‌نویس جدید'}
        </button>}
      {retryPin && <button disabled={busy} onClick={() => void run(() => api.channel.publish(app, post))}>
        پین دوباره همان پیام
      </button>}
      {!changed && post.status === 'draft' && <>
        {confirm && <p>این پست برای همه اعضای کانال منتشر و پین می‌شود. ادامه می‌دهید؟</p>}
        <button className="primary" disabled={busy} onClick={() => {
          if (!confirm) return setConfirm(true);
          void run(() => api.channel.publish(app, post));
        }}>{confirm ? 'تأیید انتشار و پین' : 'انتشار و پین در کانال'}</button>
        {confirm && <button onClick={() => setConfirm(false)}>انصراف</button>}
      </>}
    </div>}
    {busy && <p className="inline-loading" role="status">در حال انجام…</p>}
    {notice && <p role="status">{notice}</p>}
    {!busy && (notice || pending || retryPin) && <button onClick={load}>بارگذاری دوباره</button>}
  </details>;
}
