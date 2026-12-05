import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Divider,
  Grid2 as Grid,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import SkipNextRoundedIcon from '@mui/icons-material/SkipNextRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined';
import RecordVoiceOverOutlinedIcon from '@mui/icons-material/RecordVoiceOverOutlined';
import { api } from '../services/api';
import { useMeetingSocket, type LiveEvent } from '../hooks/useMeetingSocket';
import { TurnBanner } from '../components/TurnBanner';
import { IssueKeyBadge, StatusPill, UserAvatar, VerificationChip } from '../components/StatusChip';
import type { ConversationState, HealthStatus, Meeting, Participant, ParticipantUpdate } from '../types';

interface Props {
  health: HealthStatus | null;
  onReportApproved: (reportId: string) => void;
}

const STATE_LABELS: Record<ConversationState, string> = {
  WAITING_FOR_PARTICIPANT: 'Waiting for Participant',
  ASK_YESTERDAY_UPDATE: 'Yesterday Update',
  ASK_TODAY_PLAN: 'Today Plan',
  ASK_BLOCKERS: 'Checking Blockers',
  CONFIRM_UNCLEAR_DETAILS: 'Confirming Details',
  NEXT_PARTICIPANT: 'Next Speaker',
  SESSION_COMPLETE: 'Session Complete',
};

function meetingStatusTone(status: string): 'success' | 'info' | 'primary' | 'neutral' {
  if (status === 'live') return 'success';
  if (status === 'approved') return 'info';
  if (status === 'joining' || status === 'completed') return 'primary';
  return 'neutral';
}

export function LiveStandupPage({ health, onReportApproved }: Props) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [updates, setUpdates] = useState<ParticipantUpdate[]>([]);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New meeting form
  const [title, setTitle] = useState('Daily Standup');
  const [selectedPids, setSelectedPids] = useState<number[]>([]);

  // Simulation & approval forms
  const [simText, setSimText] = useState('');
  const [approvedBy, setApprovedBy] = useState('PMO Organiser');
  const [organiserNotes, setOrganiserNotes] = useState('');

  const loadBase = useCallback(async () => {
    try {
      const [pList, mList] = await Promise.all([api.listParticipants(), api.listMeetings()]);
      setParticipants(pList);
      setMeetings(mList);
      if (selectedPids.length === 0 && pList.length > 0) {
        setSelectedPids(pList.map((p) => p.id));
      }
      if (!selectedId && mList.length > 0) {
        setSelectedId(mList[0].id);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [selectedId, selectedPids.length]);

  const refreshMeeting = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const m = await api.getMeeting(id);
      setMeeting(m);
      try {
        setUpdates(await api.getUpdates(id));
      } catch {
        setUpdates([]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    if (selectedId) void refreshMeeting(selectedId);
  }, [selectedId, refreshMeeting]);

  const [turnEvent, setTurnEvent] = useState<LiveEvent | null>(null);
  useEffect(() => setTurnEvent(null), [selectedId]);

  const { connected, snapshot } = useMeetingSocket(selectedId || null, (ev) => {
    if (ev.type === 'turn') setTurnEvent(ev);
    if (ev.type === 'update' || ev.type === 'meeting_status') {
      if (selectedId) void refreshMeeting(selectedId);
    }
  });

  const liveSession = snapshot ?? meeting?.session ?? null;

  const [pending, setPending] = useState<string | null>(null); // the button that is waiting
  const run = async (name: string, action: () => Promise<void>) => {
    if (pending) return;
    setPending(name);
    try {
      await action();
    } finally {
      setPending(null);
    }
  };
  const busy = (name: string) => ({ loading: pending === name, loadingPosition: 'start' as const });

  const handleCreate = async () => {
    setError(null);
    setNotice(null);
    try {
      const created = await api.createMeeting({
        title: title.trim() || 'Daily Standup',
        participant_ids: selectedPids,
      });
      setMeetings((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setLastPrompt(null);
      setNotice('Standup session created.');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleClearSessions = async () => {
    if (!meetings.length) return;
    if (!window.confirm(`Remove all ${meetings.length} standup sessions and their reports? Participants will be kept.`)) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await api.clearMeetings();
      setMeetings([]);
      setSelectedId('');
      setMeeting(null);
      setUpdates([]);
      setLastPrompt(null);
      setTurnEvent(null);
      setNotice('All standup sessions cleared.');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleStart = async () => {
    if (!selectedId) return;
    setError(null);
    try {
      const reply = await api.startMeeting(selectedId);
      setLastPrompt(reply.say);
      await refreshMeeting(selectedId);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleSimulate = async (overrideText?: string) => {
    const text = (overrideText ?? simText).trim();
    if (!selectedId || !text) return;
    setError(null);
    try {
      const reply = await api.simulateUtterance(selectedId, {
        speaker: liveSession?.current_speaker ?? null,
        text,
      });
      if (!overrideText) setSimText('');
      if (reply.say) setLastPrompt(reply.say);
      await refreshMeeting(selectedId);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleRemoveBlocker = async (update: ParticipantUpdate, idx: number) => {
    if (!selectedId) return;
    const next: ParticipantUpdate = {
      ...update,
      blockers: update.blockers.filter((_, i) => i !== idx),
    };
    try {
      await api.replaceUpdate(selectedId, update.participant, next);
      await refreshMeeting(selectedId);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleApprove = async () => {
    if (!selectedId || !approvedBy.trim()) return;
    setError(null);
    try {
      const report = await api.approveMeeting(selectedId, {
        approved_by: approvedBy.trim(),
        organiser_notes: organiserNotes.trim() || null,
      });
      setNotice(`Report approved (${report.persisted ? 'saved to DB' : 'in-memory only'}).`);
      await refreshMeeting(selectedId);
      onReportApproved(report.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggleAllParticipants = () => {
    if (selectedPids.length === participants.length) {
      setSelectedPids([]);
    } else {
      setSelectedPids(participants.map((p) => p.id));
    }
  };

  const progressPct =
    liveSession && liveSession.progress.total > 0
      ? Math.round((liveSession.progress.completed / liveSession.progress.total) * 100)
      : 0;

  return (
    <Stack spacing={2.5}>
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert severity="info" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <TurnBanner event={turnEvent} />

      <Grid container spacing={3} alignItems="flex-start">
        {/* Left Column: Session Switcher & Creator */}
        <Grid size={{ xs: 12, lg: 4 }}>
          <Stack spacing={2.5}>
            {/* Active Session Selector */}
            <Card>
              <CardContent>
                <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1.5} gap={1}>
                  <Typography variant="subtitle1" fontWeight={700}>
                    Active Session
                  </Typography>
                  <Stack direction="row" spacing={0.75} alignItems="center">
                    <Chip
                      size="small"
                      label={`${meetings.length} total`}
                      sx={{ bgcolor: 'rgba(148, 163, 184, 0.1)', color: 'text.secondary' }}
                    />
                    {meetings.length > 0 && (
                      <Button
                        size="small"
                        color="error"
                        variant="text"
                        startIcon={<DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />}
                        {...busy('clear')}
                        onClick={() => void run('clear', handleClearSessions)}
                        sx={{ minWidth: 0, px: 1 }}
                      >
                        Clear all
                      </Button>
                    )}
                  </Stack>
                </Stack>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Select Standup Session"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  disabled={meetings.length === 0}
                >
                  {meetings.map((m) => (
                    <MenuItem key={m.id} value={m.id}>
                      <Stack direction="row" justifyContent="space-between" alignItems="center" width="100%" gap={1}>
                        <Typography variant="body2" noWrap fontWeight={500}>
                          {m.title}
                        </Typography>
                        <StatusPill label={m.status} tone={meetingStatusTone(m.status)} />
                      </Stack>
                    </MenuItem>
                  ))}
                </TextField>
              </CardContent>
            </Card>

            {/* Create New Session */}
            <Card>
              <CardContent>
                <Stack direction="row" alignItems="center" spacing={1} mb={2}>
                  <GroupsOutlinedIcon fontSize="small" sx={{ color: 'primary.light' }} />
                  <Typography variant="subtitle1" fontWeight={700}>
                    New Standup Session
                  </Typography>
                </Stack>

                <Stack spacing={2}>
                  <TextField
                    label="Meeting Title"
                    size="small"
                    fullWidth
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />

                  <Box>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
                      <Typography variant="caption" fontWeight={600} color="text.secondary">
                        Participants ({selectedPids.length}/{participants.length})
                      </Typography>
                      {participants.length > 0 && (
                        <Button size="small" variant="text" onClick={toggleAllParticipants} sx={{ py: 0, minWidth: 0 }}>
                          {selectedPids.length === participants.length ? 'Clear all' : 'Select all'}
                        </Button>
                      )}
                    </Stack>

                    {participants.length === 0 ? (
                      <Alert severity="warning">
                        Add participants in Settings &amp; Integrations first.
                      </Alert>
                    ) : (
                      <Box
                        sx={{
                          maxHeight: 240,
                          overflowY: 'auto',
                          borderRadius: 2,
                          border: '1px solid rgba(148, 163, 184, 0.12)',
                          bgcolor: 'rgba(9, 13, 22, 0.45)',
                          p: 0.75,
                        }}
                      >
                        <Stack spacing={0.5}>
                          {participants.map((p) => {
                            const checked = selectedPids.includes(p.id);
                            return (
                              <Stack
                                key={p.id}
                                direction="row"
                                alignItems="center"
                                justifyContent="space-between"
                                onClick={() =>
                                  setSelectedPids((prev) =>
                                    checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                                  )
                                }
                                sx={{
                                  px: 1,
                                  py: 0.65,
                                  borderRadius: 1.5,
                                  cursor: 'pointer',
                                  bgcolor: checked ? alpha('#6366F1', 0.1) : 'transparent',
                                  '&:hover': { bgcolor: checked ? alpha('#6366F1', 0.15) : 'rgba(148, 163, 184, 0.06)' },
                                }}
                              >
                                <Stack direction="row" alignItems="center" spacing={1} minWidth={0}>
                                  <Checkbox size="small" checked={checked} sx={{ p: 0.25 }} />
                                  <UserAvatar name={p.display_name} size={24} />
                                  <Typography variant="body2" noWrap fontWeight={checked ? 600 : 400}>
                                    {p.display_name}
                                  </Typography>
                                </Stack>
                                {p.jira_account_id && (
                                  <Chip
                                    size="small"
                                    label="Jira"
                                    sx={{
                                      height: 20,
                                      fontSize: '0.68rem',
                                      bgcolor: alpha('#10B981', 0.12),
                                      color: '#34D399',
                                      border: `1px solid ${alpha('#10B981', 0.25)}`,
                                    }}
                                  />
                                )}
                              </Stack>
                            );
                          })}
                        </Stack>
                      </Box>
                    )}
                  </Box>

                  <Button
                    variant="contained"
                    fullWidth
                    startIcon={<AddRoundedIcon />}
                    {...busy('create')}
                    onClick={() => void run('create', handleCreate)}
                    sx={{ py: 1 }}
                  >
                    Create Standup Session
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Stack>
        </Grid>

        {/* Right Column: Live Session Controls & Organiser Review */}
        <Grid size={{ xs: 12, lg: 8 }}>
          {!meeting ? (
            <Card>
              <CardContent sx={{ py: 8, textAlign: 'center' }}>
                <Box
                  sx={{
                    width: 52,
                    height: 52,
                    borderRadius: 3,
                    mx: 'auto',
                    mb: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: alpha('#6366F1', 0.12),
                    border: `1px solid ${alpha('#6366F1', 0.28)}`,
                    color: 'primary.light',
                  }}
                >
                  <RecordVoiceOverOutlinedIcon />
                </Box>
                <Typography variant="h6" gutterBottom>
                  No Active Standup Session
                </Typography>
                <Typography variant="body2" color="text.secondary" maxWidth={380} mx="auto">
                  Create a new standup session on the left or select an existing session to start moderating and reviewing updates.
                </Typography>
              </CardContent>
            </Card>
          ) : (
            <Stack spacing={2.5}>
              {/* Session Control Card */}
              <Card>
                <CardContent>
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    justifyContent="space-between"
                    alignItems={{ xs: 'flex-start', sm: 'center' }}
                    spacing={2}
                  >
                    <Box>
                      <Typography variant="h5" fontWeight={700} mb={0.75}>
                        {meeting.title}
                      </Typography>
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        <StatusPill
                          label={`Status: ${meeting.status}`}
                          tone={meetingStatusTone(meeting.status)}
                          pulse={meeting.status === 'live'}
                        />
                        <StatusPill
                          label={connected ? 'Live Stream Connected' : 'Stream Disconnected'}
                          tone={connected ? 'success' : 'neutral'}
                        />
                        {liveSession && (
                          <StatusPill
                            label={STATE_LABELS[liveSession.state] ?? liveSession.state}
                            tone="primary"
                          />
                        )}
                      </Stack>
                    </Box>

                    <Stack direction="row" spacing={1.25} flexShrink={0}>
                      <Button
                        variant="contained"
                        startIcon={<PlayArrowRoundedIcon />}
                        disabled={meeting.status === 'approved'}
                        {...busy('start')}
                        onClick={() => void run('start', handleStart)}
                      >
                        Start Standup
                      </Button>
                    </Stack>
                  </Stack>

                  {/* Live Progress & Speaker Queue */}
                  {liveSession && (
                    <Box
                      sx={{
                        mt: 2.5,
                        p: 2,
                        borderRadius: 2.5,
                        bgcolor: 'rgba(9, 13, 22, 0.5)',
                        border: '1px solid rgba(148, 163, 184, 0.1)',
                      }}
                    >
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        justifyContent="space-between"
                        alignItems={{ xs: 'flex-start', sm: 'center' }}
                        spacing={1}
                        mb={1.25}
                      >
                        <Stack direction="row" alignItems="center" spacing={1.25}>
                          {liveSession.current_speaker ? (
                            <UserAvatar name={liveSession.current_speaker} size={30} />
                          ) : null}
                          <Box>
                            <Typography variant="caption" color="text.secondary" display="block" lineHeight={1.1}>
                              Current Speaker
                            </Typography>
                            <Typography variant="subtitle2" fontWeight={700}>
                              {liveSession.current_speaker ?? 'Waiting to start'}
                            </Typography>
                          </Box>
                        </Stack>

                        <Stack direction="row" alignItems="center" spacing={1}>
                          <Typography variant="body2" fontWeight={600}>
                            {liveSession.progress.completed} / {liveSession.progress.total}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            completed ({progressPct}%)
                          </Typography>
                        </Stack>
                      </Stack>

                      <LinearProgress variant="determinate" value={progressPct} sx={{ mb: 1.75 }} />

                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        {liveSession.participants.map((p) => {
                          const isActive = p.status === 'active';
                          const isDone = p.status === 'done';
                          const toneColor = isActive ? '#818CF8' : isDone ? '#10B981' : '#94A3B8';
                          return (
                            <Chip
                              key={p.name}
                              size="small"
                              avatar={<UserAvatar name={p.name} size={20} />}
                              label={`${p.name} · ${p.status}`}
                              sx={{
                                height: 28,
                                bgcolor: alpha(toneColor, isActive ? 0.18 : 0.1),
                                color: isActive ? '#E0E7FF' : isDone ? '#6EE7B7' : '#CBD5E1',
                                border: `1px solid ${alpha(toneColor, isActive ? 0.45 : 0.22)}`,
                                fontWeight: isActive ? 600 : 500,
                              }}
                            />
                          );
                        })}
                      </Stack>
                    </Box>
                  )}

                  {/* DSA Assistant Prompt */}
                  {lastPrompt && (
                    <Stack
                      direction="row"
                      spacing={1.5}
                      alignItems="flex-start"
                      sx={{
                        mt: 2.5,
                        p: 1.75,
                        borderRadius: 2.5,
                        bgcolor: alpha('#6366F1', 0.09),
                        border: `1px solid ${alpha('#6366F1', 0.28)}`,
                      }}
                    >
                      <Box
                        sx={{
                          width: 30,
                          height: 30,
                          borderRadius: 1.5,
                          bgcolor: alpha('#6366F1', 0.2),
                          color: '#A5B4FC',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          mt: 0.2,
                        }}
                      >
                        <SmartToyOutlinedIcon fontSize="small" />
                      </Box>
                      <Box>
                        <Typography
                          variant="caption"
                          sx={{ fontWeight: 700, color: '#A5B4FC', letterSpacing: '0.04em', textTransform: 'uppercase' }}
                        >
                          DSA Assistant Prompt
                        </Typography>
                        <Typography variant="body2" sx={{ mt: 0.25, color: 'text.primary' }}>
                          {lastPrompt}
                        </Typography>
                      </Box>
                    </Stack>
                  )}

                  {/* Simulation Input Bar */}
                  {health?.simulation_enabled && liveSession && liveSession.state !== 'SESSION_COMPLETE' && (
                    <Box sx={{ mt: 2.5 }}>
                      <Typography variant="caption" color="text.secondary" fontWeight={600} display="block" mb={0.75}>
                        Simulator Input · Speaking as {liveSession.current_speaker ?? 'participant'}
                      </Typography>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                        <TextField
                          fullWidth
                          size="small"
                          placeholder="e.g. I completed PROJ-124 and started PROJ-130"
                          value={simText}
                          onChange={(e) => setSimText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSimulate();
                          }}
                        />
                        <Stack direction="row" spacing={1} flexShrink={0}>
                          <Button
                            variant="contained"
                            endIcon={<SendRoundedIcon />}
                            loading={pending === 'send'}
                            loadingPosition="end"
                            onClick={() => void run('send', () => handleSimulate())}
                          >
                            Send
                          </Button>
                          <Button
                            variant="outlined"
                            startIcon={<SkipNextRoundedIcon />}
                            {...busy('skip')}
                            onClick={() => void run('skip', () => handleSimulate('skip'))}
                          >
                            Skip
                          </Button>
                        </Stack>
                      </Stack>
                    </Box>
                  )}
                </CardContent>
              </Card>

              {/* Review Structured Updates */}
              {updates.length > 0 && (
                <Card>
                  <CardContent>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" mb={2.25}>
                      <Box>
                        <Typography variant="h6">Session Updates — Organiser Review</Typography>
                        <Typography variant="caption" color="text.secondary">
                          Verify extracted Jira references, remove false blockers, and approve the final report.
                        </Typography>
                      </Box>
                      <StatusPill label={`${updates.length} participants`} tone="info" />
                    </Stack>

                    <Stack spacing={2}>
                      {updates.map((u) => (
                        <Box
                          key={u.participant}
                          sx={{
                            p: 2,
                            borderRadius: 2.5,
                            bgcolor: 'rgba(9, 13, 22, 0.45)',
                            border: '1px solid rgba(148, 163, 184, 0.12)',
                          }}
                        >
                          <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.5}>
                            <Stack direction="row" alignItems="center" spacing={1.25}>
                              <UserAvatar name={u.participant} size={30} />
                              <Typography variant="subtitle1" fontWeight={700}>
                                {u.participant}
                              </Typography>
                            </Stack>
                            <StatusPill
                              label={u.skipped ? 'Skipped' : u.completed ? 'Completed' : 'In Progress'}
                              tone={u.completed ? 'success' : u.skipped ? 'warning' : 'neutral'}
                            />
                          </Stack>

                          <Stack spacing={1.5}>
                            {u.yesterday.length > 0 && (
                              <Box>
                                <Typography
                                  variant="caption"
                                  sx={{
                                    display: 'block',
                                    mb: 0.75,
                                    fontWeight: 700,
                                    letterSpacing: '0.06em',
                                    textTransform: 'uppercase',
                                    color: 'text.secondary',
                                    fontSize: '0.68rem',
                                  }}
                                >
                                  Yesterday
                                </Typography>
                                <Stack spacing={0.75}>
                                  {u.yesterday.map((item, idx) => (
                                    <Stack
                                      key={idx}
                                      direction="row"
                                      spacing={1}
                                      alignItems="center"
                                      flexWrap="wrap"
                                      useFlexGap
                                    >
                                      {item.issue_key ? (
                                        <IssueKeyBadge issueKey={item.issue_key} />
                                      ) : (
                                        <Chip
                                          size="small"
                                          label="General"
                                          sx={{ height: 22, bgcolor: 'rgba(148, 163, 184, 0.12)', color: 'text.secondary' }}
                                        />
                                      )}
                                      <Typography variant="body2">{item.reported_update}</Typography>
                                      <VerificationChip state={item.verification} />
                                      {item.jira_status && (
                                        <Chip
                                          size="small"
                                          label={`Jira: ${item.jira_status}`}
                                          sx={{
                                            height: 22,
                                            bgcolor: 'rgba(148, 163, 184, 0.1)',
                                            color: 'text.secondary',
                                          }}
                                        />
                                      )}
                                    </Stack>
                                  ))}
                                </Stack>
                              </Box>
                            )}

                            {u.today.length > 0 && (
                              <Box>
                                <Typography
                                  variant="caption"
                                  sx={{
                                    display: 'block',
                                    mb: 0.75,
                                    fontWeight: 700,
                                    letterSpacing: '0.06em',
                                    textTransform: 'uppercase',
                                    color: 'text.secondary',
                                    fontSize: '0.68rem',
                                  }}
                                >
                                  Today&apos;s Plan
                                </Typography>
                                <Stack spacing={0.75}>
                                  {u.today.map((item, idx) => (
                                    <Stack
                                      key={idx}
                                      direction="row"
                                      spacing={1}
                                      alignItems="center"
                                      flexWrap="wrap"
                                      useFlexGap
                                    >
                                      {item.issue_key ? (
                                        <IssueKeyBadge issueKey={item.issue_key} />
                                      ) : (
                                        <Chip
                                          size="small"
                                          label="General"
                                          sx={{ height: 22, bgcolor: 'rgba(148, 163, 184, 0.12)', color: 'text.secondary' }}
                                        />
                                      )}
                                      <Typography variant="body2">{item.reported_plan}</Typography>
                                      <VerificationChip state={item.verification} />
                                    </Stack>
                                  ))}
                                </Stack>
                              </Box>
                            )}

                            {u.blockers.length > 0 && (
                              <Box>
                                <Stack direction="row" alignItems="center" spacing={0.6} mb={0.75}>
                                  <WarningAmberRoundedIcon sx={{ fontSize: 15, color: 'error.main' }} />
                                  <Typography
                                    variant="caption"
                                    sx={{
                                      fontWeight: 700,
                                      letterSpacing: '0.06em',
                                      textTransform: 'uppercase',
                                      color: 'error.light',
                                      fontSize: '0.68rem',
                                    }}
                                  >
                                    Blockers
                                  </Typography>
                                </Stack>
                                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                                  {u.blockers.map((b, idx) => (
                                    <Chip
                                      key={idx}
                                      size="small"
                                      label={`${b.description}${b.related_team ? ` (${b.related_team})` : ''}`}
                                      onDelete={() => void handleRemoveBlocker(u, idx)}
                                      sx={{
                                        bgcolor: alpha('#F43F5E', 0.12),
                                        color: '#FDA4AF',
                                        border: `1px solid ${alpha('#F43F5E', 0.3)}`,
                                        '& .MuiChip-deleteIcon': { color: '#FB7185' },
                                      }}
                                    />
                                  ))}
                                </Stack>
                              </Box>
                            )}

                            {u.suggested_jira_updates.length > 0 && (
                              <Box
                                sx={{
                                  p: 1.25,
                                  borderRadius: 2,
                                  bgcolor: alpha('#F59E0B', 0.08),
                                  border: `1px solid ${alpha('#F59E0B', 0.22)}`,
                                }}
                              >
                                <Stack direction="row" alignItems="center" spacing={0.75} mb={0.5}>
                                  <AutoFixHighOutlinedIcon sx={{ fontSize: 15, color: 'warning.light' }} />
                                  <Typography
                                    variant="caption"
                                    sx={{
                                      fontWeight: 700,
                                      letterSpacing: '0.05em',
                                      textTransform: 'uppercase',
                                      color: 'warning.light',
                                      fontSize: '0.68rem',
                                    }}
                                  >
                                    Suggested Jira Updates (Read-Only)
                                  </Typography>
                                </Stack>
                                <Stack spacing={0.5}>
                                  {u.suggested_jira_updates.map((s, idx) => (
                                    <Stack key={idx} direction="row" spacing={0.85} alignItems="center" flexWrap="wrap" useFlexGap>
                                      <IssueKeyBadge issueKey={s.issue_key} />
                                      <Typography variant="body2" color="text.primary">
                                        {s.current_status ?? '?'} → <strong>{s.suggested_status}</strong>
                                      </Typography>
                                      <Typography variant="caption" color="text.secondary">
                                        ({s.reason})
                                      </Typography>
                                    </Stack>
                                  ))}
                                </Stack>
                              </Box>
                            )}
                          </Stack>
                        </Box>
                      ))}

                      <Divider />

                      {/* Approval Bar */}
                      <Box
                        sx={{
                          p: 2,
                          borderRadius: 2.5,
                          bgcolor: alpha('#10B981', 0.06),
                          border: `1px solid ${alpha('#10B981', 0.22)}`,
                        }}
                      >
                        <Typography variant="subtitle2" fontWeight={700} color="#6EE7B7" mb={1.5}>
                          Approve &amp; Finalize Standup Report
                        </Typography>
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="stretch">
                          <TextField
                            size="small"
                            label="Approved By"
                            value={approvedBy}
                            onChange={(e) => setApprovedBy(e.target.value)}
                            sx={{ minWidth: { sm: 180 } }}
                          />
                          <TextField
                            fullWidth
                            size="small"
                            label="Organiser Notes (optional)"
                            placeholder="Add executive context or follow-up notes..."
                            value={organiserNotes}
                            onChange={(e) => setOrganiserNotes(e.target.value)}
                          />
                          <Button
                            variant="contained"
                            color="success"
                            startIcon={<CheckCircleOutlineRoundedIcon />}
                            {...busy('approve')}
                            onClick={() => void run('approve', handleApprove)}
                            sx={{ whiteSpace: 'nowrap', px: 2.5 }}
                          >
                            Approve Report
                          </Button>
                        </Stack>
                      </Box>
                    </Stack>
                  </CardContent>
                </Card>
              )}
            </Stack>
          )}
        </Grid>
      </Grid>
    </Stack>
  );
}
