import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LoginGate } from './components/LoginGate';
import { PortalPage } from './pages/PortalPage';

const onHashChange = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

// "/#portal" is the meeting room for participants; everything else is the organiser dashboard.
// Switching happens in the page, without downloading it again.
function Root() {
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  return hash === '#portal' ? (
    <PortalPage />
  ) : (
    <LoginGate>
      <App />
    </LoginGate>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
