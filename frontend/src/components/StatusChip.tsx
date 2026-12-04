import { Chip } from '@mui/material';
import type { VerificationState } from '../types';

const VERIFICATION_CONFIG: Record<VerificationState, { label: string; color: 'default' | 'success' | 'warning' | 'info' }> = {
  reported: { label: 'Reported', color: 'default' },
  verified: { label: 'Verified in Jira', color: 'success' },
  needs_confirmation: { label: 'Needs confirmation', color: 'warning' },
  confirmed: { label: 'Confirmed', color: 'info' },
};

export function VerificationChip({ state }: { state: VerificationState }) {
  const cfg = VERIFICATION_CONFIG[state] || { label: state, color: 'default' as const };
  return <Chip size="small" label={cfg.label} color={cfg.color} variant="outlined" />;
}
