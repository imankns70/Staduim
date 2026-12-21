type Theme = 'light' | 'dark';
const key = 'stadium-theme';

export function initializeTheme() {
  let saved: string | null = null;
  try { saved = localStorage.getItem(key); } catch { /* Storage can be blocked in a WebView. */ }
  const system = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  applyTheme(saved === 'light' || saved === 'dark' ? saved : system, false);
}

export function applyTheme(theme: Theme, persist = true) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (persist) {
    try { localStorage.setItem(key, theme); } catch { /* Keep the choice for this session. */ }
  }
}
