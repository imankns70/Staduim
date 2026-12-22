import { useState } from 'react';
import type { AccountKind, MaskedAccount } from '../api/contracts';
import { api } from '../api/stadium';
import type { WebApp } from '../telegram';

const labels = { sheba: 'شماره شبا', card: 'شماره کارت' };

export function PayoutAccounts({ app, accounts, onChange }: {
  app: WebApp;
  accounts: MaskedAccount[];
  onChange: (accounts: MaskedAccount[]) => void;
}) {
  const [edit, setEdit] = useState<{ kind: AccountKind; remove: boolean }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(kind: AccountKind, remove: boolean, value: string) {
    setBusy(true);
    setMessage('');
    try {
      const updated = remove ? await api.player.removeAccount(app, kind) : await api.player.saveAccount(app, kind, value);
      onChange(updated);
      setEdit(undefined);
      setMessage(labels[kind] + (remove ? ' حذف شد.' : ' ذخیره شد.'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'ذخیره انجام نشد.');
    } finally { setBusy(false); }
  }

  return <div className="admin-form payout-settings">
    <h3>حساب دریافت جایزه</h3>
    <p>شبا، کارت یا هر دو را به نام خودت ثبت کن. مدیر برای واریز جایزهٔ قطعی می‌تواند شمارهٔ کامل را ببیند.</p>
    {(['sheba', 'card'] as const).map(kind => {
      const saved = accounts.find(account => account.kind === kind);
      return <div key={kind}>
        <div className="row">
          <b>{labels[kind]} {saved && <bdi dir="ltr">•••• {saved.lastFour}</bdi>}</b>
          <button type="button" className="link" disabled={busy} onClick={() => {
            setMessage('');
            setEdit({ kind, remove: false });
          }}>{saved ? 'تغییر' : 'ثبت'} {labels[kind]}</button>
          {saved && <button type="button" className="link" disabled={busy} onClick={() => {
            setMessage('');
            setEdit({ kind, remove: true });
          }}>حذف</button>}
        </div>
        {edit?.kind === kind && <form className="admin-form" autoComplete="off" onSubmit={event => {
          event.preventDefault();
          if (!busy) void submit(kind, edit.remove, String(new FormData(event.currentTarget).get('value') ?? ''));
        }}>
          {edit.remove ? <p>{labels[kind]} حذف شود؟ رسیدهای قبلی حفظ می‌شوند.</p> :
            <label className="admin-field">{kind === 'sheba' ? 'شماره شبا با یا بدون IR' : 'شماره کارت ۱۶ رقمی'}
              <input name="value" required dir="ltr" inputMode={kind === 'card' ? 'numeric' : 'text'}
                maxLength={48} spellCheck={false} autoComplete="off" disabled={busy}
                placeholder={kind === 'sheba' ? 'IR…' : '•••• •••• •••• ••••'} />
            </label>}
          <div className="product-actions">
            <button disabled={busy} className="primary">{edit.remove ? 'تأیید حذف' : 'ذخیره'}</button>
            <button type="button" disabled={busy} onClick={() => { setEdit(undefined); setMessage(''); }}>انصراف</button>
          </div>
        </form>}
      </div>;
    })}
    {message && <p role="status">{message}</p>}
  </div>;
}
