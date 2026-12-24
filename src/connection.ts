export type Connection = 'online' | 'offline' | 'unreachable' | 'checking';

// A failed request can also mean a timeout. Verify reachability without replaying it.
export function watchConnection(report: (state: Connection) => void) {
  let state: Connection = 'online';
  let request: AbortController | undefined;
  let timer: number;

  function settle(next: Connection) {
    request?.abort();
    request = undefined;
    window.clearTimeout(timer);
    state = next;
    report(next);
    if (!document.hidden && next !== 'checking') {
      timer = window.setTimeout(check, next === 'online' ? 60_000 : 10_000);
    }
  }

  async function check() {
    if (!navigator.onLine) return settle('offline');
    if (request || document.hidden) return;
    if (state !== 'online') settle('checking');
    const controller = new AbortController();
    request = controller;
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('/healthz', { cache: 'no-store', signal: controller.signal });
      if (request === controller) settle(response.ok ? 'online' : 'unreachable');
    } catch {
      if (request === controller) settle(navigator.onLine ? 'unreachable' : 'offline');
    } finally {
      window.clearTimeout(timeout);
    }
  }

  window.addEventListener('online', check);
  window.addEventListener('offline', check);
  window.addEventListener('stadium:network-error', check);
  document.addEventListener('visibilitychange', check);
  void check();
  return { check, dispose() {
    window.removeEventListener('online', check);
    window.removeEventListener('offline', check);
    window.removeEventListener('stadium:network-error', check);
    document.removeEventListener('visibilitychange', check);
    window.clearTimeout(timer);
    request?.abort();
    request = undefined;
  } };
}
