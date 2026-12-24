import { useState } from 'react';
import type { PrizeReport, PrizeSettings, WinnerAccount } from '../../api/contracts';
import { api } from '../../api/stadium';
import type { WebApp } from '../../telegram';

const monthName = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  month: 'long', year: 'numeric', timeZone: 'Asia/Tehran',
});
const fa = (value: number) => value.toLocaleString('fa-IR');
function parseInteger(text: string) {
  const digits = text.trim().replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15));
  return /^(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)$/.test(digits)
    ? Number(digits.replace(/[,٬]/g, '')) : NaN;
}

export function MonthlyPrizes({ app }: { app: WebApp }) {
  const [month, setMonth] = useState<PrizeSettings>();
  const [budget, setBudget] = useState('');
  const [count, setCount] = useState('');
  const [report, setReport] = useState<PrizeReport>();
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [payment, setPayment] = useState<{ userId: number; code: string; review: boolean; accounts: WinnerAccount[]; version?: string }>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const amount = parseInteger(budget);
  const winners = amount === 0 ? 0 : parseInteger(count);
  const valid = Number.isSafeInteger(amount) && Number.isSafeInteger(winners) &&
    (amount === 0 || (winners > 0 && amount >= winners));
  const changed = month && (amount !== month.amount || winners !== month.winners);

  async function run(task: () => Promise<void>, keepReport = false) {
    setBusy(true);
    setStatus('');
    setConfirmFinal(false);
    setPayment(undefined);
    if (!keepReport) setReport(undefined);
    try { await task(); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'خطا در دریافت اطلاعات'); }
    finally { setBusy(false); }
  }

  function show(data: PrizeSettings) {
    setMonth(data);
    setBudget(String(data.amount));
    setCount(String(data.winners));
  }
  function load(start?: number) {
    void run(async () => show(await api.leaderboard.prizeSettings(app, start)));
  }

  return <details onToggle={event => {
    if (event.currentTarget.open && !month && !busy) load();
  }}>
    <summary>جوایز نقدی ماهانه</summary>
    {month && <form className="admin-form" onSubmit={event => {
      event.preventDefault();
      if (!valid || busy || !changed || month.start < month.current) return;
      void run(async () => {
        show(await api.leaderboard.savePrize(app, month, amount, winners));
        setStatus('تنظیمات جایزه ذخیره شد.');
      });
    }}>
      <div className="product-actions">
        <button type="button" disabled={busy} onClick={() => load(month.previous)}>ماه قبل</button>
        <button type="button" disabled={busy} onClick={() => load()}>ماه جاری</button>
        <button type="button" disabled={busy} onClick={() => load(month.next)}>ماه بعد</button>
      </div>
      <h3>{monthName.format(month.start)} {month.start === month.current && '· ماه جاری'}</h3>
      <label className="admin-field">مجموع جایزه به تومان
        <input dir="ltr" inputMode="numeric" disabled={busy || month.start < month.current}
          value={budget} onChange={e => setBudget(e.target.value)} />
      </label>
      <label className="admin-field">تعداد برندگان
        <input dir="ltr" inputMode="numeric" disabled={busy || month.start < month.current || amount === 0}
          value={amount === 0 ? '0' : count} onChange={e => setCount(e.target.value)} />
      </label>
      {!valid ? <p role="alert">مبلغ و تعداد را به عدد صحیح وارد کن. سهم هر جایگاه باید حداقل یک تومان باشد.</p>
        : amount === 0 ? <p>با مبلغ صفر، جایزهٔ نقدی این ماه غیرفعال است.</p>
        : <div className="prize-card">
          <strong>هر جایگاه {fa(Math.floor(amount / winners))} تومان</strong>
          <p>از مجموع {fa(amount)} تومان برای {fa(winners)} جایگاه، {fa(amount % winners)} تومان باقی می‌ماند.</p>
          <p>در مرز تساوی، سهم جایگاه‌های باقی‌مانده بین افراد هم‌امتیاز تقسیم می‌شود و ممکن است تعداد برندگان بیشتر شود.</p>
        </div>}
      {month.start >= month.current ? <>
        <p>تنظیمات ماه جاری با ذخیره بلافاصله برای بازیکنان نمایش داده می‌شود.</p>
        <button className="primary" disabled={busy || !valid || !changed}>ذخیره برای {monthName.format(month.start)}</button>
      </> : <p>دوره پایان یافته و تنظیمات آن قابل تغییر نیست.</p>}
      {month.start <= month.current && month.amount > 0 && !changed &&
        <button type="button" disabled={busy} onClick={() => void run(async () =>
          setReport(await api.leaderboard.prizeReport(app, month.start)))}>گزارش سهم برندگان</button>}
    </form>}
    {month && report && !changed && <div className="admin-form">
      <h3>{report.finalizedAt ? 'برندگان نهایی' : 'پیش‌نمایش برندگان'} {monthName.format(month.start)}</h3>
      {report.finalizedAt && <p>نهایی‌شده در {new Date(report.finalizedAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })} ·
        {' '}{fa(report.recipients.filter(row => row.recordedAt).length)} واریز از {fa(report.recipients.length)}</p>}
      <p>مبلغ تقسیم‌نشده {fa(report.unallocated)} تومان</p>
      {!report.recipients.length && <p>هنوز کسی مشمول جایزه نیست.</p>}
      {report.recipients.map(row => <div className="prize-card" key={row.userId}>
        <b>رتبه {fa(row.rank)} · <bdi>{row.alias}</bdi> · <bdi>{row.userId}</bdi></b>
        <p>{fa(row.score)} امتیاز · {fa(row.amount)} تومان</p>
        {report.finalizedAt && (row.recordedAt ? <>
          <b>واریز شد · کد پیگیری <bdi dir="ltr">{row.trackingCode}</bdi></b>
          {row.destinationKind && <p>مقصد {row.destinationKind === 'sheba' ? 'شبا' : 'کارت'} با چهار رقم آخر <bdi>{row.destinationLastFour}</bdi></p>}
          <p>زمان ثبت {new Date(row.recordedAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}</p>
        </> : payment?.userId !== row.userId ?
          <button disabled={busy} type="button" onClick={() => void run(async () => {
            const accounts = await api.leaderboard.winnerAccounts(app, month.start, row.userId);
            setPayment({ userId: row.userId, code: '', review: false, accounts, version: accounts[0]?.version });
          }, true)}>مشاهده مقصد و ثبت واریز</button> :
          <>
            {payment.accounts.length ? <>
              <b>مقصد واریز را انتخاب کنید</b>
              {payment.accounts.map(account => <label className="payout-choice" key={account.kind}>
                <input type="radio" name="destination" disabled={payment.review} checked={account.version === payment.version}
                  onChange={() => setPayment({ ...payment, version: account.version, code: '' })}/>
                {account.kind === 'sheba' ? 'شبا' : 'کارت'}
                <bdi dir="ltr">{payment.review ? '•••• ' + account.value.slice(-4) : account.value}</bdi>
              </label>)}
            </> : <p>برنده مقصدی ثبت نکرده است. فقط اگر قبلاً خارج از برنامه واریز کرده‌اید، رسید را بدون مقصد ثبت کنید.</p>}
            <label className="admin-field">کد پیگیری بانکی
              <input dir="ltr" maxLength={80} value={payment.code} disabled={payment.review}
                onChange={e => setPayment({ ...payment, code: e.target.value })}/>
            </label>
            {payment.review && <p>واریز {fa(row.amount)} تومان به این برنده را با کد <bdi>{payment.code}</bdi> تأیید می‌کنی؟ این ثبت قابل ویرایش نیست و پولی منتقل نمی‌کند.</p>}
            <button disabled={busy || !payment.code.trim()} onClick={() => {
              if (!payment.review) return setPayment({ ...payment, code: payment.code.trim(), review: true });
              void run(async () => {
                setReport(await api.leaderboard.recordPayment(app, month.start, row.userId, payment.code, payment.version));
                setStatus('واریز در پروفایل برنده ثبت شد.');
              }, true);
            }}>{payment.review ? 'تأیید نهایی واریز' : 'بررسی واریز'}</button>
            <button disabled={busy} onClick={() => setPayment(undefined)}>انصراف</button>
          </>)}
      </div>)}
      {month.start < month.current && report.preview && report.recipients.length > 0 && <>
        {confirmFinal && <p role="alert">با تأیید، فهرست و مبلغ {fa(report.recipients.length)} برنده برای همیشه ثابت می‌شود. اصلاح امتیازها پس از این مرحله روی جوایز اثر ندارد.</p>}
        <button className="primary" onClick={() => {
          if (!confirmFinal) return setConfirmFinal(true);
          const preview = report.preview;
          if (preview) void run(async () => {
            setReport(await api.leaderboard.finalizePrize(app, month.start, preview));
            setStatus('فهرست نهایی در پروفایل برندگان ثبت شد.');
          });
        }}>{confirmFinal ? 'تأیید قطعی برندگان' : 'نهایی کردن برندگان'}</button>
        {confirmFinal && <button onClick={() => setConfirmFinal(false)}>انصراف</button>}
      </>}
    </div>}
    {busy && <p className="inline-loading" role="status">در حال انجام…</p>}
    {status && <p role="status">{status}</p>}
    {!busy && status && <button type="button" onClick={() => load(month?.start)}>بارگذاری دوباره</button>}
  </details>;
}
