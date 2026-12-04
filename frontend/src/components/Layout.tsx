import type { ReactNode } from 'react';
import {
  AppBar,
  Box,
  Chip,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Toolbar,
  Typography,
} from '@mui/material';
import RecordVoiceOverIcon from '@mui/icons-material/RecordVoiceOver';
import BugReportIcon from '@mui/icons-material/BugReport';
import AssessmentIcon from '@mui/icons-material/Assessment';
import SettingsIcon from '@mui/icons-material/Settings';
import type { HealthStatus } from '../types';

export type PageKey = 'live' | 'jira' | 'reports' | 'settings';

const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: ReactNode }> = [
  { key: 'live', label: 'Live Standup', icon: <RecordVoiceOverIcon /> },
  { key: 'jira', label: 'Jira Intelligence', icon: <BugReportIcon /> },
  { key: 'reports', label: 'Standup Reports', icon: <AssessmentIcon /> },
  { key: 'settings', label: 'Settings & Integrations', icon: <SettingsIcon /> },
];

const DRAWER_WIDTH = 240;

interface Props {
  page: PageKey;
  onNavigate: (page: PageKey) => void;
  health: HealthStatus | null;
  children: ReactNode;
}

export function Layout({ page, onNavigate, health, children }: Props) {
  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="fixed" sx={{ zIndex: (t) => t.zIndex.drawer + 1 }}>
        <Toolbar sx={{ justifyContent: 'space-between' }}>
          <Typography variant="h6" fontWeight={700} noWrap>
            DSA — Daily Standup Assistant
          </Typography>
          <Stack direction="row" spacing={1}>
            <Chip
              size="small"
              label={health?.jira_configured ? 'Jira: Connected (Read-Only)' : 'Jira: Not Configured'}
              color={health?.jira_configured ? 'success' : 'default'}
              variant="filled"
            />
            <Chip
              size="small"
              label={health?.teams_adapter_configured ? 'Teams Adapter: Ready' : 'Teams Adapter: Offline'}
              color={health?.teams_adapter_configured ? 'info' : 'default'}
              variant="filled"
            />
            <Chip
              size="small"
              label={`AI: ${health?.ai ?? '...'}`}
              color="secondary"
              variant="filled"
            />
          </Stack>
        </Toolbar>
      </AppBar>

      <Drawer
        variant="permanent"
        sx={{
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
        }}
      >
        <Toolbar />
        <List sx={{ pt: 1 }}>
          {NAV_ITEMS.map((item) => (
            <ListItemButton key={item.key} selected={page === item.key} onClick={() => onNavigate(item.key)}>
              <ListItemIcon>{item.icon}</ListItemIcon>
              <ListItemText primary={item.label} />
            </ListItemButton>
          ))}
        </List>
      </Drawer>

      <Box component="main" sx={{ flexGrow: 1, p: 3, maxWidth: '100%', overflowX: 'hidden' }}>
        <Toolbar />
        {children}
      </Box>
    </Box>
  );
}
