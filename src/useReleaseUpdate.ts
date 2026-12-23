import { useEffect, useState } from 'react';

const releaseId = import.meta.env.VITE_RELEASE_ID;

export function useReleaseUpdate(enabled: boolean) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!releaseId || !enabled) return;
    const request = new AbortController();
    let checking = false;
    const check = async () => {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch('/release.json', {
          cache: 'no-store', signal: request.signal,
        });
        if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) return;
        const { id } = await response.json();
        if (!request.signal.aborted && typeof id === 'string') setAvailable(id !== releaseId);
      } catch {
        // A release check must never interfere with gameplay.
      } finally {
        checking = false;
      }
    };
    void check();
    const interval = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      request.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', check);
    };
  }, [enabled]);

  return enabled && available;
}
