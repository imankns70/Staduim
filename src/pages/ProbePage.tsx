import { useState } from 'react';
import { callServerless, tehranTime } from '../telegram';
import type { WebApp } from '../telegram';

type Probe = { userId: number; record: { createdAt: number } | null };

export function ProbePage({ app }: { app?: WebApp }) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Probe | null>(null);
  const [error, setError] = useState('');
  async function check(action: 'readProbe' | 'writeProbe') {
    if (!app || pending) return;
    setPending(true);
    setError('');
    try {
      setResult(await callServerless<Probe>(app, action, {}));
    } catch (reason) {
      setResult(null);
      setError(reason instanceof Error ? reason.message : 'آزمون کامل نشد.');
    } finally {
      setPending(false);
    }
  }
  return (
    <main>
      <header><p className="brand">استادیوم</p><h1>آزمون اتصال</h1></header>
      <section>
        <div className="navigation">
          <button disabled={!app?.initData || pending} onClick={() => void check('readProbe')}>بررسی هویت و خواندن</button>
          <button disabled={!app?.initData || pending} onClick={() => void check('writeProbe')}>ثبت آزمایشی</button>
        </div>
        {!app?.initData && <p>مینی‌اپ را از داخل تلگرام باز کنید.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {result && <p>شناسهٔ تأییدشدهٔ تلگرام <bdi>{result.userId}</bdi> · {result.record ? tehranTime.format(result.record.createdAt) : 'هنوز ثبت نشده است.'}</p>}
      </section>
    </main>
  );
}
