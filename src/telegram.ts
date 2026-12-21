import type { ServerlessAction } from './api/contracts';
import { ERROR_MESSAGES } from './api/contracts';

type Endpoint = 'readProbe' | 'writeProbe' | 'player' | 'leaderboard' | 'topicChallenges' | 'predictions' | 'invites'
  | 'adminQuestions' | 'adminContest' | 'adminPredictions';

export type WebApp = {
  initData?: string;
  ready?(): void;
  Serverless?: {
    call(
      name: Endpoint,
      input: ServerlessAction,
      callback: (error: TelegramError, result?: unknown) => void,
    ): void;
  };
};

type TelegramError = { type?: string; status?: number; parameters?: { code?: string } } | null;

export const workerApi = import.meta.env.MODE === 'cloudflare';
export const hostedApi = workerApi || import.meta.env.MODE === 'hosted';

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export async function openTelegram(): Promise<WebApp | undefined> {
  if (hostedApi) {
    const app = window.Telegram?.WebApp;
    app?.ready?.();
    // Keep the original signed payload for the server to validate.
    const launchParameters = new URLSearchParams(window.location.hash.slice(1));
    return { initData: app?.initData || launchParameters.get('tgWebAppData') || undefined };
  }

  await new Promise<void>(resolve => {
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.append(script);
  });
  const app = window.Telegram?.WebApp;
  app?.ready?.();
  return app;
}

export function callServerless<T>(app: WebApp, endpoint: Endpoint, input: ServerlessAction): Promise<T> {
  if (hostedApi) return callHosted<T>(app, endpoint, input);
  const serverless = app.Serverless;
  if (!serverless || !app.initData) {
    return Promise.reject(new Error('مینی‌اپ را از داخل تلگرام باز کنید.'));
  }

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error('پاسخی دریافت نشد. برای دیدن وضعیت، دوباره تلاش کنید.')),
      15000,
    );

    try {
      serverless.call(endpoint, input, (error, result) => {
        window.clearTimeout(timer);
        if (error?.status === 401 || error?.type === 'UNAUTHORIZED' || error?.parameters?.code === 'USER_REQUIRED') {
          reject(new Error('هویت تأیید نشد. مینی‌اپ را در تلگرام دوباره باز کنید.'));
        } else if (error) {
          const code = error.parameters?.code;
          const msg = code && Object.hasOwn(ERROR_MESSAGES, code)
            ? ERROR_MESSAGES[code]
            : 'خطای سرور. دوباره تلاش کنید.';
          reject(new Error(msg));
        } else {
          resolve(result as T);
        }
      });
    } catch {
      window.clearTimeout(timer);
      reject(new Error('فراخوانی Telegram Serverless انجام نشد.'));
    }
  });
}

async function callHosted<T>(app: WebApp, endpoint: Endpoint, input: ServerlessAction): Promise<T> {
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
