import { Avatar, Box, Chip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import RadioButtonCheckedIcon from '@mui/icons-material/RadioButtonChecked';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import { MONO_FONT } from '../theme';
import type { VerificationState } from '../types';

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info';

const TONE_COLORS: Record<Tone, string> = {
  neutral: '#94A3B8',
  primary: '#818CF8',
  success: '#10B981',
  warning: '#F59E0B',
  error: '#F43F5E',
  info: '#38BDF8',
};

const VERIFICATION_CONFIG: Record<
  VerificationState,
  { label: string; tone: Tone; icon: React.ReactElement }
> = {
  reported: {
    label: 'Reported',
    tone: 'neutral',
    icon: <RadioButtonCheckedIcon sx={{ fontSize: '14px !important' }} />,
  },
  verified: {
    label: 'Verified in Jira',
    tone: 'success',
    icon: <VerifiedOutlinedIcon sx={{ fontSize: '14px !important' }} />,
  },
  needs_confirmation: {
    label: 'Needs confirmation',
    tone: 'warning',
    icon: <ErrorOutlineIcon sx={{ fontSize: '14px !important' }} />,
  },
  confirmed: {
    label: 'Confirmed',
    tone: 'info',
    icon: <CheckCircleOutlineIcon sx={{ fontSize: '14px !important' }} />,
  },
};

export function VerificationChip({ state }: { state: VerificationState }) {
  const cfg = VERIFICATION_CONFIG[state] || {
    label: state,
    tone: 'neutral' as Tone,
    icon: <RadioButtonCheckedIcon sx={{ fontSize: '14px !important' }} />,
  };
  const color = TONE_COLORS[cfg.tone];

  return (
    <Chip
      size="small"
      icon={cfg.icon}
      label={cfg.label}
      sx={{
        color,
        bgcolor: alpha(color, 0.12),
        border: `1px solid ${alpha(color, 0.28)}`,
        '& .MuiChip-icon': { color },
      }}
    />
  );
}

export function StatusPill({
  label,
  tone = 'neutral',
  pulse = false,
}: {
  label: string;
  tone?: Tone;
  pulse?: boolean;
}) {
  const color = TONE_COLORS[tone];
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1.1,
        py: 0.35,
        borderRadius: 999,
        fontSize: '0.73rem',
        fontWeight: 600,
        lineHeight: 1.2,
        color,
        bgcolor: alpha(color, 0.12),
        border: `1px solid ${alpha(color, 0.26)}`,
        whiteSpace: 'nowrap',
      }}
    >
      <Box
        component="span"
        sx={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          bgcolor: color,
          boxShadow: pulse ? `0 0 0 3px ${alpha(color, 0.28)}` : 'none',
          '@keyframes dsaPulse': {
            '0%, 100%': { opacity: 1, transform: 'scale(1)' },
            '50%': { opacity: 0.45, transform: 'scale(0.85)' },
          },
          animation: pulse ? 'dsaPulse 1.8s ease-in-out infinite' : 'none',
        }}
      />
      {label}
    </Box>
  );
}

export function IssueKeyBadge({ issueKey }: { issueKey: string }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        fontFamily: MONO_FONT,
        fontSize: '0.74rem',
        fontWeight: 600,
        color: '#A5B4FC',
        bgcolor: alpha('#6366F1', 0.14),
        border: `1px solid ${alpha('#6366F1', 0.3)}`,
        px: 0.85,
        py: 0.15,
        borderRadius: 1,
        letterSpacing: '0.01em',
      }}
    >
      {issueKey}
    </Box>
  );
}

const AVATAR_PALETTE = ['#6366F1', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function colorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

export function UserAvatar({ name, size = 28 }: { name: string; size?: number }) {
  const color = colorForName(name);
  return (
    <Avatar
      sx={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.4)),
        fontWeight: 700,
        bgcolor: alpha(color, 0.18),
        color,
        border: `1px solid ${alpha(color, 0.35)}`,
      }}
    >
      {initials(name)}
    </Avatar>
  );
}
