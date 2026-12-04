import { useEffect, useState } from 'react';
import { createTheme, CssBaseline, ThemeProvider } from '@mui/material';
import { Layout, type PageKey } from './components/Layout';
import { LiveStandupPage } from './pages/LiveStandupPage';
import { JiraIntelligencePage } from './pages/JiraIntelligencePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { api } from './services/api';
import type { HealthStatus } from './types';

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#6366f1' },
    secondary: { main: '#38bdf8' },
    background: { default: '#0f1220', paper: '#171b2e' },
  },
  shape: { borderRadius: 10 },
});

export function App() {
  const [page, setPage] = useState<PageKey>('live');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [latestReportId, setLatestReportId] = useState<string | null>(null);

  useEffect(() => {
    api.health().then(setHealth).catch(() => {});
  }, []);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Layout page={page} onNavigate={setPage} health={health}>
        {page === 'live' && (
          <LiveStandupPage
            health={health}
            onReportApproved={(id) => {
              setLatestReportId(id);
              setPage('reports');
            }}
          />
        )}
        {page === 'jira' && <JiraIntelligencePage />}
        {page === 'reports' && <ReportsPage initialReportId={latestReportId} />}
        {page === 'settings' && <SettingsPage health={health} />}
      </Layout>
    </ThemeProvider>
  );
}

export default App;
