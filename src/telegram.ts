import type { ApiAction } from './api/contracts';
import { ERROR_MESSAGES } from './api/contracts';

type Endpoint = 'readProbe' | 'writeProbe' | 'player' | 'leaderboard' | 'predictions' | 'invites'
  | 'adminQuestions' | 'adminContest' | 'adminPredictions';

export type WebApp = {
  initData?: string;
  ready?(): void;
};

export const workerApi = import.meta.env.MODE === 'cloudflare';

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export async function openTelegram(): Promise<WebApp | undefined> {
  const app = window.Telegram?.WebApp;
  app?.ready?.();
  // Keep the original signed payload for the server to validate.
  const launchParameters = new URLSearchParams(window.location.hash.slice(1));
  return { initData: app?.initData || launchParameters.get('tgWebAppData') || undefined };
}

export async function callApi<T>(app: WebApp, endpoint: Endpoint, input: ApiAction): Promise<T> {
  if (!app.initData) throw new Error('مینی‌اپ را از داخل تلگرام باز کنید.');
  let response: Response;
  try {
    response = await fetch(`/api/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': app.initData },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    window.dispatchEvent(new Event('stadium:network-error'));
    throw new Error('پاسخی دریافت نشد. برای دیدن وضعیت، دوباره تلاش کنید.');
  }
  if (response.status === 401) throw new Error('هویت تأیید نشد. مینی‌اپ را در تلگرام دوباره باز کنید.');
  const data = await response.json().catch(() => null);
  if (response.ok) return data as T;
  const code = data?.code;
  throw new Error(typeof code === 'string' && Object.hasOwn(ERROR_MESSAGES, code)
    ? ERROR_MESSAGES[code] : 'خطای سرور. دوباره تلاش کنید.');
}

export const tehranTime = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Asia/Tehran',
});

export const tehranDate = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'medium',
  timeZone: 'Asia/Tehran',
});
