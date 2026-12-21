import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AdminFixture, ShadowReview } from '../../api/contracts';
import { api } from '../../api/stadium';
import { tehranTime } from '../../telegram';
import type { WebApp } from '../../telegram';

const reasons: Record<string, string> = {
  stable_regulation_candidate: 'نتیجهٔ پیشنهادی وقت قانونی',
  awaiting_final: 'در انتظار نتیجهٔ نهایی',
  awaiting_second_observation: 'در انتظار مشاهدهٔ دوم',
  regulation_result_unverified: 'نتیجهٔ وقت قانونی تأیید نشده',
  missing_final_score: 'امتیاز نهایی در خوراک نیست',
  stale_feed: 'به‌روزرسانی خوراک در دسترس نیست',
  missing_from_feed: 'بازی از خوراک روز خارج شده',
  uncertain_final: 'وضعیت نهایی نامطمئن',
  provider_identity_changed: 'مشخصات بازی در ورزش سه تغییر کرده',
  unknown_provider_state: 'وضعیت ناشناخته در ورزش سه',
};

export function PredictionOperations({ app }: { app: WebApp }) {
  const [fixtures, setFixtures] = useState<AdminFixture[]>([]);
  const [reviews, setReviews] = useState<ShadowReview[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function perform(action: () => Promise<void>, success = '') {
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (success) setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'عملیات پیش‌بینی انجام نشد.');
    } finally { setBusy(false); }
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const matchId = Number(new FormData(form).get('match'));
    void perform(async () => {
      const result = await api.adminPredictions.publish(app, matchId);
      setFixtures(items => items.filter(item => item.matchId !== matchId));
      setMessage('شمارهٔ دور منتشرشده ' + result.roundId);
    });
  }

  function settle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const roundId = Number(values.get('round'));
    const revision = Number(values.get('revision'));
    const reason = String(values.get('reason') ?? '').trim() || null;
    const result = values.get('operation') === 'void_round'
      ? { action: 'void_round' as const, roundId, revision, reason }
      : { action: 'confirm_result' as const, roundId, revision, reason,
        homeGoals: Number(values.get('home')), awayGoals: Number(values.get('away')),
        source: String(values.get('source') ?? '').trim() };
    if (result.action === 'confirm_result' && (!values.get('home') || !values.get('away') || !result.source)) {
      setMessage('برای تأیید، هر دو گل وقت قانونی و نشانی منبع را وارد کنید.');
      return;
    }
    void perform(() => api.adminPredictions.settle(app, result), 'بازبینی واقعی در دفتر امتیاز ثبت شد.');
  }

  return <section>
    <h3>مدیریت پیش‌بینی</h3>
    <button type="button" disabled={busy} onClick={() => void perform(async () => {
      const [upcoming, shadow] = await Promise.all([api.adminPredictions.fixtures(app), api.adminPredictions.shadow(app)]);
      setFixtures(upcoming);
      setReviews(shadow);
    }, 'پرونده‌های پیش‌بینی به‌روز شدند.')}>دریافت بازی‌ها و گزارش آزمایشی</button>
    {message && <p role="status">{message}</p>}
    {fixtures.length > 0 && <form className="admin-form" onSubmit={publish}>
      <label className="admin-field">بازی ورزش سه
        <select name="match" required defaultValue="" disabled={busy}>
          <option value="">انتخاب بازی برای انتشار</option>
          {fixtures.map(match => <option key={match.matchId} value={match.matchId}>
            {match.home} – {match.away} · {tehranTime.format(match.kickoffAt)}
          </option>)}
        </select>
      </label>
      <button disabled={busy}>انتشار دور پیش‌بینی</button>
    </form>}
    {reviews.length > 0 && <>
      <h4>پرونده‌های تسویهٔ آزمایشی</h4>
      <ul>{reviews.map(review => <li key={review.roundId}>
        {review.home} – {review.away} · دور {review.roundId} · {reasons[review.reason] ?? review.reason}
        {review.homeGoals !== null && review.awayGoals !== null && <> · {review.homeGoals}–{review.awayGoals}</>}
      </li>)}</ul>
    </>}
    <details>
      <summary>ثبت دستی نتیجه یا ابطال دور</summary>
      <form className="admin-form" onSubmit={settle}>
        <label className="admin-field">عملیات<select name="operation"><option value="confirm_result">تأیید یا اصلاح نتیجه</option>
          <option value="void_round">ابطال دور</option></select></label>
        <label className="admin-field">شمارهٔ دور<input name="round" type="number" min={1} required /></label>
        <label className="admin-field">شمارهٔ بازبینی<input name="revision" type="number" min={1} defaultValue={1} required /></label>
        <label className="admin-field">گل وقت قانونی میزبان<input name="home" type="number" min={0} /></label>
        <label className="admin-field">گل وقت قانونی مهمان<input name="away" type="number" min={0} /></label>
        <label className="admin-field">نشانی منبع<input name="source" type="url" dir="ltr" /></label>
        <label className="admin-field">دلیل اصلاح یا ابطال<input name="reason" maxLength={2000} /></label>
        <button disabled={busy}>ثبت بازبینی در امتیاز واقعی</button>
      </form>
    </details>
  </section>;
}
