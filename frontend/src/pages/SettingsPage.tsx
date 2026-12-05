import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Divider,
  Grid2 as Grid,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PersonAddOutlinedIcon from '@mui/icons-material/PersonAddOutlined';
import CloudDoneOutlinedIcon from '@mui/icons-material/CloudDoneOutlined';
import HeadsetMicOutlinedIcon from '@mui/icons-material/HeadsetMicOutlined';
import RecordVoiceOverOutlinedIcon from '@mui/icons-material/RecordVoiceOverOutlined';
import PsychologyOutlinedIcon from '@mui/icons-material/PsychologyOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import { api } from '../services/api';
import { StatusPill, UserAvatar } from '../components/StatusChip';
import { MONO_FONT } from '../theme';
import type { HealthStatus, Participant } from '../types';

interface Props {
  health: HealthStatus | null;
}

function IntegrationRow({
  icon,
  title,
  description,
  badgeLabel,
  badgeTone,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  badgeLabel: string;
  badgeTone: 'success' | 'info' | 'primary' | 'warning' | 'neutral';
}) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} py={0.5}>
      <Stack direction="row" spacing={1.5} alignItems="center" minWidth={0}>
        <Box
          sx={{
            width: 34,
            height: 34,
            borderRadius: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: 'rgba(148, 163, 184, 0.1)',
            color: 'text.secondary',
            flexShrink: 0,
          }}
        >
          {icon}
        </Box>
        <Box minWidth={0}>
          <Typography variant="body2" fontWeight={600} noWrap>
            {title}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap display="block">
            {description}
          </Typography>
        </Box>
      </Stack>
      <StatusPill label={badgeLabel} tone={badgeTone} />
    </Stack>
  );
}

// Groq does not tell us the plan's name, only what is left of its limits.
function voiceRow(voice: HealthStatus['voice']) {
  if (!voice) return { text: 'Not set up: each browser speaks', badge: 'Off', tone: 'neutral' as const };
  if (voice.error) return { text: `Last request refused: ${voice.error}`, badge: 'Refused', tone: 'warning' as const };
  if (voice.requests_left === undefined) return { text: 'Not used since the server started', badge: 'Ready', tone: 'info' as const };
  return {
    text: `${voice.requests_left} of ${voice.requests_limit} requests left today, as of the last line`,
    badge: voice.requests_left > 20 ? 'OK' : 'Low',
    tone: voice.requests_left > 20 ? ('success' as const) : ('warning' as const),
  };
}

export function SettingsPage({ health }: Props) {
  const voice = voiceRow(health?.voice);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [jiraAccountId, setJiraAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      setParticipants(await api.listParticipants());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const fillForm = (p: Participant | null) => {
    setEditingId(p?.id ?? null);
    setName(p?.display_name ?? '');
    setEmail(p?.email ?? '');
    setJiraAccountId(p?.jira_account_id ?? '');
  };

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setError(null);
    setSaving(true);
    try {
      const details = {
        display_name: name.trim(),
        email: email.trim() || null,
        jira_account_id: jiraAccountId.trim() || null,
      };
      if (editingId === null) await api.createParticipant(details);
      else await api.updateParticipant(editingId, details);
      fillForm(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setSaving(false);
  };

  const handleDelete = async (id: number) => {
    setError(null);
    try {
      await api.deleteParticipant(id);
      if (id === editingId) fillForm(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Stack spacing={3}>
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Grid container spacing={3} alignItems="flex-start">
        {/* Left: Integration Status & Compliance */}
        <Grid size={{ xs: 12, lg: 5 }}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Integration Status
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block" mb={2.25}>
                Live backend health and external service connectivity.
              </Typography>

              <Stack divider={<Divider flexItem />} spacing={1.5}>
                <IntegrationRow
                  icon={<CloudDoneOutlinedIcon fontSize="small" />}
                  title="Jira Cloud (REST v3)"
                  description="Read-only sprint and ticket verification"
                  badgeLabel={health?.jira_configured ? 'Connected' : 'Not Configured'}
                  badgeTone={health?.jira_configured ? 'success' : 'neutral'}
                />
                <IntegrationRow
                  icon={<HeadsetMicOutlinedIcon fontSize="small" />}
                  title="Teams Voice Adapter"
                  description=".NET Cloud Communications bot bridge"
                  badgeLabel={health?.teams_adapter_configured ? 'Configured' : 'Offline'}
                  badgeTone={health?.teams_adapter_configured ? 'info' : 'neutral'}
                />
                <IntegrationRow
                  icon={<PsychologyOutlinedIcon fontSize="small" />}
                  title="AI Extraction Engine"
                  description="Utterance parsing & ticket matching"
                  badgeLabel={health?.ai ?? 'rule-based'}
                  badgeTone="primary"
                />
                <IntegrationRow
                  icon={<RecordVoiceOverOutlinedIcon fontSize="small" />}
                  title="Natural Voice (Groq)"
                  description={voice.text}
                  badgeLabel={voice.badge}
                  badgeTone={voice.tone}
                />
                <IntegrationRow
                  icon={<ShieldOutlinedIcon fontSize="small" />}
                  title="Report Persistence"
                  description="Compliance retention policy"
                  badgeLabel={health?.persist_reports ? 'DB Persistence ON' : 'Memory Only'}
                  badgeTone={health?.persist_reports ? 'warning' : 'success'}
                />
              </Stack>

              <Button
                size="small"
                href="https://console.groq.com/settings/limits"
                target="_blank"
                rel="noreferrer"
                sx={{ mt: 1.5 }}
              >
                See your Groq plan and limits
              </Button>

              <Alert severity="warning" sx={{ mt: 2.5 }}>
                <strong>Teams Privacy Constraint:</strong> Microsoft Cloud Communications API terms restrict persisting
                meeting media or speech-derived data. Keep <code>DSA_PERSIST_REPORTS=false</code> until your Microsoft
                365 administrator approves retention.
              </Alert>
            </CardContent>
          </Card>
        </Grid>

        {/* Right: Participant & Jira Mapping */}
        <Grid size={{ xs: 12, lg: 7 }}>
          <Card>
            <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
              <Box sx={{ p: 2.5, borderBottom: '1px solid rgba(148, 163, 184, 0.1)' }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" mb={2}>
                  <Box>
                    <Typography variant="h6">Participant &amp; Jira Mapping</Typography>
                    <Typography variant="caption" color="text.secondary">
                      Map team members to Jira Account IDs for automatic standup cross-checking.
                    </Typography>
                  </Box>
                  <StatusPill label={`${participants.length} members`} tone="info" />
                </Stack>

                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
                  <TextField
                    size="small"
                    fullWidth
                    label="Display Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <TextField
                    size="small"
                    fullWidth
                    label="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <TextField
                    size="small"
                    fullWidth
                    label="Jira Account ID"
                    placeholder="5b10ac8d..."
                    value={jiraAccountId}
                    onChange={(e) => setJiraAccountId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSave();
                    }}
                  />
                  <Button
                    variant="contained"
                    startIcon={editingId === null ? <PersonAddOutlinedIcon /> : undefined}
                    loading={saving}
                    loadingPosition="start"
                    disabled={!name.trim()}
                    onClick={() => void handleSave()}
                    sx={{ flexShrink: 0, px: 2.25 }}
                  >
                    {editingId === null ? 'Add' : 'Save'}
                  </Button>
                  {editingId !== null && (
                    <Button onClick={() => fillForm(null)} sx={{ flexShrink: 0 }}>
                      Cancel
                    </Button>
                  )}
                </Stack>
              </Box>

              {participants.length === 0 ? (
                <Box sx={{ py: 6, px: 3, textAlign: 'center' }}>
                  <GroupOutlinedIcon sx={{ fontSize: 36, color: 'text.disabled', mb: 1 }} />
                  <Typography variant="subtitle2" gutterBottom>
                    No participants configured
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Add team members above to include them in standup sessions and link their Jira accounts.
                  </Typography>
                </Box>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Member</TableCell>
                        <TableCell>Email</TableCell>
                        <TableCell>Jira Account ID</TableCell>
                        <TableCell align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {participants.map((p) => (
                        <TableRow key={p.id} hover>
                          <TableCell>
                            <Stack direction="row" spacing={1.25} alignItems="center">
                              <UserAvatar name={p.display_name} size={26} />
                              <Typography variant="body2" fontWeight={600}>
                                {p.display_name}
                              </Typography>
                            </Stack>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" color={p.email ? 'text.secondary' : 'text.disabled'}>
                              {p.email ?? '—'}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            {p.jira_account_id ? (
                              <Box
                                component="span"
                                sx={{
                                  fontFamily: MONO_FONT,
                                  fontSize: '0.75rem',
                                  color: '#6EE7B7',
                                  bgcolor: alpha('#10B981', 0.1),
                                  border: `1px solid ${alpha('#10B981', 0.24)}`,
                                  px: 0.9,
                                  py: 0.25,
                                  borderRadius: 1,
                                }}
                              >
                                {p.jira_account_id}
                              </Box>
                            ) : (
                              <Typography variant="caption" color="text.disabled">
                                Not linked
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <Tooltip title="Edit participant">
                              <IconButton size="small" aria-label={`Edit ${p.display_name}`} onClick={() => fillForm(p)}>
                                <EditOutlinedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Remove participant">
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => void handleDelete(p.id)}
                                sx={{ '&:hover': { bgcolor: alpha('#F43F5E', 0.12) } }}
                              >
                                <DeleteOutlineRoundedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Stack>
  );
}
