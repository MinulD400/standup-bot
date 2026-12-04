import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LoginGate } from './components/LoginGate';
import { PortalPage } from './pages/PortalPage';

const onHashChange = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

// "/#portal" (or "/#portal/team-name") is a meeting room for participants; everything else is the organiser dashboard.
// Switching happens in the page, without downloading it again.
function Root() {
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  const portal = /^#portal(?:\/([^/]*))?$/.exec(hash);
  const roomName = (portal?.[1] ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  return portal ? (
    <PortalPage key={roomName} roomName={roomName} />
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
