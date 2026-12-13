import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ProbePage } from './pages/ProbePage';
import { openTelegram } from './telegram';
import './style.css';

const app = openTelegram();
const isProbe = new URLSearchParams(location.search).get('probe') === '1';

const root = document.getElementById('root');
if (!root) throw new Error('Root element is missing');
createRoot(root).render(isProbe ? <ProbePage app={app} /> : <App app={app} />);
