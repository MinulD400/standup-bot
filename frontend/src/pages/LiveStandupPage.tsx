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
  FormControlLabel,
  FormGroup,
  Grid2 as Grid,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import CallIcon from '@mui/icons-material/Call';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import SendIcon from '@mui/icons-material/Send';
import { api } from '../services/api';
import { useMeetingSocket } from '../hooks/useMeetingSocket';
import { VerificationChip } from '../components/StatusChip';
import type { HealthStatus, Meeting, Participant, ParticipantUpdate } from '../types';

interface Props {
  health: HealthStatus | null;
  onReportApproved: (reportId: string) => void;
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
  const [joinUrl, setJoinUrl] = useState('');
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

  const { connected, snapshot } = useMeetingSocket(selectedId || null, (ev) => {
    if (ev.type === 'update' || ev.type === 'meeting_status') {
      if (selectedId) void refreshMeeting(selectedId);
    }
  });

  const liveSession = snapshot ?? meeting?.session ?? null;

  const handleCreate = async () => {
    setError(null);
    setNotice(null);
    try {
      const created = await api.createMeeting({
        title: title.trim() || 'Daily Standup',
        join_url: joinUrl.trim() || null,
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

  const handleJoin = async () => {
    if (!selectedId) return;
    setError(null);
    try {
      const updated = await api.joinMeeting(selectedId);
      setMeeting(updated);
      setNotice('Requested Teams voice adapter to join the meeting.');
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

  const progressPct =
    liveSession && liveSession.progress.total > 0
      ? Math.round((liveSession.progress.completed / liveSession.progress.total) * 100)
      : 0;

  return (
    <Stack spacing={3}>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="info" onClose={() => setNotice(null)}>{notice}</Alert>}

      <Grid container spacing={3}>
        {/* Left: Create / Select Session */}
        <Grid size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Create Standup Session
              </Typography>
              <Stack spacing={2}>
                <TextField label="Meeting Title" size="small" value={title} onChange={(e) => setTitle(e.target.value)} />
                <TextField
                  label="Teams Join URL (optional)"
                  size="small"
                  placeholder="https://teams.microsoft.com/l/meetup-join/..."
                  value={joinUrl}
                  onChange={(e) => setJoinUrl(e.target.value)}
                />
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Participants ({selectedPids.length} selected)
                  </Typography>
                  {participants.length === 0 ? (
                    <Alert severity="warning" sx={{ mt: 1 }}>
                      Add participants in Settings &amp; Integrations first.
                    </Alert>
                  ) : (
                    <FormGroup>
                      {participants.map((p) => (
                        <FormControlLabel
                          key={p.id}
                          control={
                            <Checkbox
                              size="small"
                              checked={selectedPids.includes(p.id)}
                              onChange={(e) =>
                                setSelectedPids((prev) =>
                                  e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                                )
                              }
                            />
                          }
                          label={`${p.display_name}${p.jira_account_id ? ' (Jira linked)' : ''}`}
                        />
                      ))}
                    </FormGroup>
                  )}
                </Box>
                <Button variant="contained" onClick={handleCreate}>
                  Create Session
                </Button>
              </Stack>

              <Divider sx={{ my: 2 }} />
              <TextField
                select
                fullWidth
                size="small"
                label="Active Session"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {meetings.map((m) => (
                  <MenuItem key={m.id} value={m.id}>
                    {m.title} ({m.status})
                  </MenuItem>
                ))}
              </TextField>
            </CardContent>
          </Card>
        </Grid>

        {/* Right: Live Session Controls & Review */}
        <Grid size={{ xs: 12, md: 8 }}>
          {!meeting ? (
            <Card>
              <CardContent>
                <Typography color="text.secondary">Create or select a standup session to begin.</Typography>
              </CardContent>
            </Card>
          ) : (
            <Stack spacing={2}>
              <Card>
                <CardContent>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                    <Box>
                      <Typography variant="h6">{meeting.title}</Typography>
                      <Stack direction="row" spacing={1} mt={0.5}>
                        <Chip size="small" label={`Status: ${meeting.status}`} color={meeting.status === 'live' ? 'success' : 'default'} />
                        <Chip size="small" label={connected ? 'Live WS: Connected' : 'Live WS: Disconnected'} variant="outlined" />
                        {liveSession && <Chip size="small" label={`State: ${liveSession.state}`} color="primary" variant="outlined" />}
                      </Stack>
                    </Box>
                    <Stack direction="row" spacing={1}>
                      <Button
                        variant="outlined"
                        startIcon={<CallIcon />}
                        disabled={!meeting.join_url}
                        onClick={handleJoin}
                      >
                        Join Teams
                      </Button>
                      <Button
                        variant="contained"
                        startIcon={<PlayArrowIcon />}
                        disabled={meeting.status === 'approved'}
                        onClick={handleStart}
                      >
                        Start Standup
                      </Button>
                    </Stack>
                  </Stack>

                  {liveSession && (
                    <Box mt={2}>
                      <Stack direction="row" justifyContent="space-between" mb={0.5}>
                        <Typography variant="body2">
                          Current Speaker: <strong>{liveSession.current_speaker ?? 'None'}</strong>
                        </Typography>
                        <Typography variant="body2">
                          {liveSession.progress.completed} / {liveSession.progress.total} completed
                        </Typography>
                      </Stack>
                      <LinearProgress variant="determinate" value={progressPct} sx={{ mb: 1.5 }} />
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        {liveSession.participants.map((p) => (
                          <Chip
                            key={p.name}
                            size="small"
                            label={`${p.name} · ${p.status}`}
                            color={p.status === 'active' ? 'primary' : p.status === 'done' ? 'success' : 'default'}
                          />
                        ))}
                      </Stack>
                    </Box>
                  )}

                  {lastPrompt && (
                    <Alert severity="info" sx={{ mt: 2 }}>
                      <strong>DSA Prompt:</strong> {lastPrompt}
                    </Alert>
                  )}

                  {health?.simulation_enabled && liveSession && liveSession.state !== 'SESSION_COMPLETE' && (
                    <Stack direction="row" spacing={1} mt={2}>
                      <TextField
                        fullWidth
                        size="small"
                        label={`Simulate response as ${liveSession.current_speaker ?? 'participant'}`}
                        placeholder="e.g. I completed PROJ-124 and started PROJ-130"
                        value={simText}
                        onChange={(e) => setSimText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSimulate();
                        }}
                      />
                      <Button variant="contained" endIcon={<SendIcon />} onClick={() => void handleSimulate()}>
                        Send
                      </Button>
                      <Button variant="outlined" onClick={() => void handleSimulate('skip')}>
                        Skip
                      </Button>
                    </Stack>
                  )}
                </CardContent>
              </Card>

              {/* Review Structured Updates */}
              {updates.length > 0 && (
                <Card>
                  <CardContent>
                    <Typography variant="h6" gutterBottom>
                      Session Updates (Organiser Review)
                    </Typography>
                    <Stack spacing={2}>
                      {updates.map((u) => (
                        <Box key={u.participant} sx={{ p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                          <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
                            <Typography fontWeight={600}>{u.participant}</Typography>
                            <Chip
                              size="small"
                              label={u.skipped ? 'Skipped' : u.completed ? 'Completed' : 'In Progress'}
                              color={u.completed ? 'success' : 'default'}
                            />
                          </Stack>

                          {u.yesterday.length > 0 && (
                            <Box mb={1}>
                              <Typography variant="caption" color="text.secondary">Yesterday</Typography>
                              {u.yesterday.map((item, idx) => (
                                <Stack key={idx} direction="row" spacing={1} alignItems="center" mt={0.5} flexWrap="wrap">
                                  <Typography variant="body2">
                                    <strong>{item.issue_key ?? 'General'}:</strong> {item.reported_update}
                                  </Typography>
                                  <VerificationChip state={item.verification} />
                                  {item.jira_status && <Chip size="small" label={`Jira: ${item.jira_status}`} />}
                                </Stack>
                              ))}
                            </Box>
                          )}

                          {u.today.length > 0 && (
                            <Box mb={1}>
                              <Typography variant="caption" color="text.secondary">Today</Typography>
                              {u.today.map((item, idx) => (
                                <Stack key={idx} direction="row" spacing={1} alignItems="center" mt={0.5} flexWrap="wrap">
                                  <Typography variant="body2">
                                    <strong>{item.issue_key ?? 'General'}:</strong> {item.reported_plan}
                                  </Typography>
                                  <VerificationChip state={item.verification} />
                                </Stack>
                              ))}
                            </Box>
                          )}

                          {u.blockers.length > 0 && (
                            <Box mb={1}>
                              <Typography variant="caption" color="error">Blockers</Typography>
                              <Stack direction="row" spacing={1} flexWrap="wrap" mt={0.5}>
                                {u.blockers.map((b, idx) => (
                                  <Chip
                                    key={idx}
                                    size="small"
                                    color="error"
                                    variant="outlined"
                                    label={`${b.description}${b.related_team ? ` (${b.related_team})` : ''}`}
                                    onDelete={() => void handleRemoveBlocker(u, idx)}
                                  />
                                ))}
                              </Stack>
                            </Box>
                          )}

                          {u.suggested_jira_updates.length > 0 && (
                            <Box>
                              <Typography variant="caption" color="warning.main">
                                Suggested Jira Updates (Read-Only)
                              </Typography>
                              {u.suggested_jira_updates.map((s, idx) => (
                                <Typography key={idx} variant="body2">
                                  {s.issue_key}: {s.current_status ?? '?'} → <strong>{s.suggested_status}</strong> ({s.reason})
                                </Typography>
                              ))}
                            </Box>
                          )}
                        </Box>
                      ))}

                      <Divider />
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                        <TextField
                          size="small"
                          label="Approved By"
                          value={approvedBy}
                          onChange={(e) => setApprovedBy(e.target.value)}
                        />
                        <TextField
                          fullWidth
                          size="small"
                          label="Organiser Notes (optional)"
                          value={organiserNotes}
                          onChange={(e) => setOrganiserNotes(e.target.value)}
                        />
                        <Button
                          variant="contained"
                          color="success"
                          startIcon={<CheckCircleIcon />}
                          onClick={handleApprove}
                          sx={{ whiteSpace: 'nowrap' }}
                        >
                          Approve Report
                        </Button>
                      </Stack>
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
