import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { App } from './App';
import { ConnectionNotice } from './components/ConnectionNotice';
import { ProbePage } from './pages/ProbePage';
import { openTelegram } from './telegram';
import { initializeTheme } from './theme';
import './style.css';
import './game.css';

initializeTheme();

const isProbe = new URLSearchParams(location.search).get('probe') === '1';

function SplashExit() {
  useEffect(() => {
    const splash = document.getElementById('splash');
    if (!splash) return;
    if (isProbe || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      splash.remove();
      return;
    }
    // Count time spent loading the bundle toward the intro.
    const delay = Math.max(0, 1350 - performance.now());
    const dismiss = () => splash.remove();
    const timer = window.setTimeout(() => splash.classList.add('leaving'), delay);
    // Also remove hidden intros, which do not fire animationend.
    const cleanup = window.setTimeout(dismiss, delay + 300);
    splash.addEventListener('click', dismiss, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(cleanup);
      splash.removeEventListener('click', dismiss);
    };
  }, []);
  return null;
}

const root = document.getElementById('root');
if (!root) throw new Error('Root element is missing');
const appRoot = createRoot(root);
void openTelegram().then(app => {
  appRoot.render(<>
    <SplashExit/>
    <ConnectionNotice/>
    {isProbe ? <ProbePage app={app} /> : <App app={app} />}
  </>);
});
