import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ProbePage } from './pages/ProbePage';
import { openTelegram } from './telegram';
import { initializeTheme } from './theme';
import './style.css';

initializeTheme();

const isProbe = new URLSearchParams(location.search).get('probe') === '1';

const root = document.getElementById('root');
if (!root) throw new Error('Root element is missing');
const appRoot = createRoot(root);
void openTelegram().then(app => {
  appRoot.render(isProbe ? <ProbePage app={app} /> : <App app={app} />);
});
