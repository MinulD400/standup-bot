import { useState, type ReactNode } from 'react';
import {
  AppBar,
  Box,
  Button,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Toolbar,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import RecordVoiceOverOutlinedIcon from '@mui/icons-material/RecordVoiceOverOutlined';
import BugReportOutlinedIcon from '@mui/icons-material/BugReportOutlined';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import MenuIcon from '@mui/icons-material/Menu';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import { StatusPill } from './StatusChip';
import type { HealthStatus } from '../types';

export type PageKey = 'live' | 'jira' | 'reports' | 'settings';

const NAV_ITEMS: Array<{
  key: PageKey;
  label: string;
  subtitle: string;
  icon: ReactNode;
}> = [
  {
    key: 'live',
    label: 'Live Standup',
    subtitle: 'Orchestrate real-time standups & review updates',
    icon: <RecordVoiceOverOutlinedIcon fontSize="small" />,
  },
  {
    key: 'jira',
    label: 'Jira Intelligence',
    subtitle: 'Read-only issue lookup & sprint verification',
    icon: <BugReportOutlinedIcon fontSize="small" />,
  },
  {
    key: 'reports',
    label: 'Standup Reports',
    subtitle: 'Approved executive summaries & Markdown export',
    icon: <AssessmentOutlinedIcon fontSize="small" />,
  },
  {
    key: 'settings',
    label: 'Settings & Integrations',
    subtitle: 'System health, compliance & participant mapping',
    icon: <SettingsOutlinedIcon fontSize="small" />,
  },
];

const DRAWER_WIDTH = 264;

interface Props {
  page: PageKey;
  onNavigate: (page: PageKey) => void;
  health: HealthStatus | null;
  children: ReactNode;
}

function SidebarStatusRow({
  label,
  value,
  active,
  tone = 'success',
}: {
  label: string;
  value: string;
  active: boolean;
  tone?: 'success' | 'info' | 'primary';
}) {
  const dotColor = !active
    ? '#64748B'
    : tone === 'info'
      ? '#38BDF8'
      : tone === 'primary'
        ? '#818CF8'
        : '#10B981';

  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
      <Stack direction="row" alignItems="center" spacing={1} minWidth={0}>
        <Box
          sx={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            bgcolor: dotColor,
            boxShadow: active ? `0 0 8px ${alpha(dotColor, 0.7)}` : 'none',
            flexShrink: 0,
          }}
        />
        <Typography variant="caption" color="text.secondary" noWrap>
          {label}
        </Typography>
      </Stack>
      <Typography
        variant="caption"
        sx={{
          fontWeight: 600,
          color: active ? 'text.primary' : 'text.disabled',
          fontSize: '0.7rem',
        }}
        noWrap
      >
        {value}
      </Typography>
    </Stack>
  );
}

export function Layout({ page, onNavigate, health, children }: Props) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.key === page) ?? NAV_ITEMS[0];

  const handleSelect = (key: PageKey) => {
    onNavigate(key);
    setMobileOpen(false);
  };

  const drawerContent = (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: '#0C111E',
        borderRight: '1px solid rgba(148, 163, 184, 0.1)',
      }}
    >
      {/* Brand Header */}
      <Stack
        direction="row"
        alignItems="center"
        spacing={1.5}
        sx={{
          px: 2.25,
          height: 64,
          borderBottom: '1px solid rgba(148, 163, 184, 0.1)',
        }}
      >
        <Box
          sx={{
            width: 34,
            height: 34,
            borderRadius: 2,
            background: 'linear-gradient(135deg, #6366F1 0%, #38BDF8 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 14px rgba(99, 102, 241, 0.35)',
            flexShrink: 0,
          }}
        >
          <GraphicEqIcon sx={{ color: '#fff', fontSize: 20 }} />
        </Box>
        <Box minWidth={0}>
          <Typography variant="subtitle1" fontWeight={700} lineHeight={1.2} noWrap>
            DSA Console
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem' }}>
            Daily Standup Assistant
          </Typography>
        </Box>
      </Stack>

      {/* Navigation */}
      <Box sx={{ px: 1.5, py: 2, flexGrow: 1, overflowY: 'auto' }}>
        <Typography
          variant="caption"
          sx={{
            px: 1.25,
            mb: 1,
            display: 'block',
            fontSize: '0.67rem',
            fontWeight: 700,
            letterSpacing: '0.09em',
            color: 'text.disabled',
            textTransform: 'uppercase',
          }}
        >
          Workspace
        </Typography>
        <List disablePadding sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          {NAV_ITEMS.map((item) => {
            const active = page === item.key;
            return (
              <ListItemButton
                key={item.key}
                selected={active}
                onClick={() => handleSelect(item.key)}
                sx={{
                  borderRadius: 2,
                  py: 1,
                  px: 1.25,
                  position: 'relative',
                  color: active ? '#F8FAFC' : '#94A3B8',
                  bgcolor: active ? alpha('#6366F1', 0.14) : 'transparent',
                  border: '1px solid',
                  borderColor: active ? alpha('#6366F1', 0.3) : 'transparent',
                  '&:hover': {
                    bgcolor: active ? alpha('#6366F1', 0.18) : 'rgba(148, 163, 184, 0.06)',
                    color: '#F8FAFC',
                  },
                  '&.Mui-selected': {
                    bgcolor: alpha('#6366F1', 0.14),
                    '&:hover': {
                      bgcolor: alpha('#6366F1', 0.2),
                    },
                  },
                }}
              >
                <ListItemIcon
                  sx={{
                    minWidth: 34,
                    color: active ? '#818CF8' : '#64748B',
                  }}
                >
                  {item.icon}
                </ListItemIcon>
                <ListItemText
                  primary={item.label}
                  primaryTypographyProps={{
                    fontSize: '0.855rem',
                    fontWeight: active ? 600 : 500,
                  }}
                />
              </ListItemButton>
            );
          })}
        </List>
        <Button fullWidth variant="contained" href="/#portal" startIcon={<GraphicEqIcon />} sx={{ mt: 2 }}>
          Open Standup Room
        </Button>
      </Box>

      {/* Sidebar Footer: System Health */}
      <Box sx={{ p: 1.75, borderTop: '1px solid rgba(148, 163, 184, 0.1)' }}>
        <Box
          sx={{
            p: 1.5,
            borderRadius: 2.5,
            bgcolor: 'rgba(17, 24, 39, 0.75)',
            border: '1px solid rgba(148, 163, 184, 0.1)',
          }}
        >
          <Typography
            variant="caption"
            sx={{
              display: 'block',
              mb: 1.1,
              fontSize: '0.67rem',
              fontWeight: 700,
              letterSpacing: '0.08em',
              color: 'text.disabled',
              textTransform: 'uppercase',
            }}
          >
            System Health
          </Typography>
          <Stack spacing={0.9}>
            <SidebarStatusRow
              label="Jira Cloud"
              value={health?.jira_configured ? 'Read-Only' : 'Offline'}
              active={Boolean(health?.jira_configured)}
              tone="success"
            />
            <SidebarStatusRow
              label="Teams Voice"
              value={health?.teams_adapter_configured ? 'Ready' : 'Offline'}
              active={Boolean(health?.teams_adapter_configured)}
              tone="info"
            />
            <SidebarStatusRow
              label="AI Engine"
              value={health?.ai ?? 'Connecting...'}
              active={Boolean(health?.ai)}
              tone="primary"
            />
          </Stack>
        </Box>
      </Box>
    </Box>
  );

  return (
    <Box
      sx={{
        display: 'flex',
        minHeight: '100vh',
        bgcolor: 'background.default',
        backgroundImage:
          'radial-gradient(ellipse 80% 50% at 50% -20%, rgba(99, 102, 241, 0.12), transparent)',
      }}
    >
      {/* Sidebar Navigation */}
      <Box component="nav" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
        {isMobile ? (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            ModalProps={{ keepMounted: true }}
            sx={{
              '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box', border: 'none' },
            }}
          >
            {drawerContent}
          </Drawer>
        ) : (
          <Drawer
            variant="permanent"
            open
            sx={{
              '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box', border: 'none' },
            }}
          >
            {drawerContent}
          </Drawer>
        )}
      </Box>

      {/* Main Column */}
      <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <AppBar
          position="sticky"
          elevation={0}
          sx={{
            bgcolor: alpha('#090D16', 0.78),
            backdropFilter: 'blur(12px)',
            borderBottom: '1px solid rgba(148, 163, 184, 0.1)',
          }}
        >
          <Toolbar sx={{ minHeight: '64px !important', justifyContent: 'space-between', px: { xs: 2, md: 3.5 } }}>
            <Stack direction="row" alignItems="center" spacing={1.5} minWidth={0}>
              {isMobile && (
                <IconButton
                  edge="start"
                  color="inherit"
                  aria-label="open navigation"
                  onClick={() => setMobileOpen(true)}
                  sx={{ mr: 0.5 }}
                >
                  <MenuIcon />
                </IconButton>
              )}
              <Box minWidth={0}>
                <Typography variant="h6" fontWeight={700} lineHeight={1.2} noWrap>
                  {currentNav.label}
                </Typography>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  noWrap
                  sx={{ display: { xs: 'none', sm: 'block' } }}
                >
                  {currentNav.subtitle}
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={1} alignItems="center">
              <Box sx={{ display: { xs: 'none', sm: 'flex' }, gap: 1 }}>
                <StatusPill
                  label={health?.jira_configured ? 'Jira Connected' : 'Jira Offline'}
                  tone={health?.jira_configured ? 'success' : 'neutral'}
                />
                <StatusPill
                  label={health?.teams_adapter_configured ? 'Teams Ready' : 'Teams Offline'}
                  tone={health?.teams_adapter_configured ? 'info' : 'neutral'}
                />
              </Box>
              <StatusPill label={`AI: ${health?.ai ?? '...'}`} tone="primary" />
            </Stack>
          </Toolbar>
        </AppBar>

        <Box
          component="main"
          sx={{
            flexGrow: 1,
            width: '100%',
            maxWidth: 1440,
            mx: 'auto',
            px: { xs: 2, sm: 3, md: 3.5 },
            py: { xs: 2.5, md: 3.5 },
          }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
}
