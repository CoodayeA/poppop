import '@fontsource-variable/fraunces';
import '@fontsource-variable/fraunces/wght-italic.css';
import '@fontsource-variable/dm-sans';
import './styles.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');

// A deploy can replace hashed chunks while a tab is open; reload once to pick up the new index.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  window.location.reload();
});

createRoot(container).render(
  <ErrorBoundary variant="page" label="PopPop">
    <App />
  </ErrorBoundary>,
);

// Warm the 3D chunk once the shell is idle so the first visit to a clearing starts sooner.
const onClearingRoute = window.location.pathname === '/' || /^\/c\/[a-z0-9-]+\/?$/i.test(window.location.pathname);
if (onClearingRoute) {
  const warm = () => {
    void import('./components/WorldCanvas');
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(warm, { timeout: 2500 });
  else window.setTimeout(warm, 1200);
}
