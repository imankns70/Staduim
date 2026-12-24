import { useEffect, useRef, useState } from 'react';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { watchConnection, type Connection } from '../connection';

const messages = {
  offline: 'اینترنت قطع است.',
  unreachable: 'ارتباط با استادیوم برقرار نشد.',
  checking: 'در حال بررسی اتصال…',
  online: 'دوباره وصل شدی!',
};

export function ConnectionNotice() {
  const [status, setStatus] = useState<Connection | null>(null);
  const monitor = useRef<ReturnType<typeof watchConnection> | null>(null);
  useEffect(() => {
    const watcher = watchConnection(next => {
      setStatus(previous => next === 'online' && !previous ? null : next);
    });
    monitor.current = watcher;
    return watcher.dispose;
  }, []);
  useEffect(() => {
    if (status !== 'online') return;
    const timer = window.setTimeout(() => setStatus(null), 2400);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (!status) return null;
  const online = status === 'online';
  return <aside className="connection" data-state={status}>
    {online ? <Wifi size={20}/> : <WifiOff size={20}/>}
    <span role="status">{messages[status]}</span>
    {!online && <button disabled={status === 'checking'} onClick={() => monitor.current?.check()}>
      <RefreshCw size={16}/>بررسی مجدد
    </button>}
  </aside>;
}
