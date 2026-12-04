import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid2 as Grid,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import ViewKanbanOutlinedIcon from '@mui/icons-material/ViewKanbanOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import { api } from '../services/api';
import { IssueKeyBadge, StatusPill, UserAvatar } from '../components/StatusChip';
import type { JiraIssue, Participant } from '../types';

function issueStatusTone(category: string): 'success' | 'info' | 'neutral' {
  if (category === 'done') return 'success';
  if (category === 'indeterminate') return 'info';
  return 'neutral';
}

export function JiraIntelligencePage() {
  const [jiraConfigured, setJiraConfigured] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [boardId, setBoardId] = useState('');
  const [issues, setIssues] = useState<JiraIssue[]>([]);
  const [loading, setLoading] = useState<'user' | 'issue' | 'sprint' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.jiraStatus(), api.listParticipants()])
      .then(([st, list]) => {
        setJiraConfigured(st.configured);
        setParticipants(list);
        const firstLinked = list.find((p) => p.jira_account_id);
        if (firstLinked?.jira_account_id) setSelectedAccount(firstLinked.jira_account_id);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const loadUserIssues = async () => {
    if (!selectedAccount) return;
    setError(null);
    setLoading('user');
    try {
      setIssues(await api.getUserJiraIssues(selectedAccount));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(null);
    }
  };

  const lookupIssue = async () => {
    if (!issueKey.trim()) return;
    setError(null);
    setLoading('issue');
    try {
      const issue = await api.getJiraIssue(issueKey.trim());
      setIssues([issue]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(null);
    }
  };

  const loadSprint = async () => {
    const id = Number(boardId);
    if (!Number.isInteger(id) || id <= 0) return;
    setError(null);
    setLoading('sprint');
    try {
      setIssues(await api.getSprintJiraIssues(id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(null);
    }
  };

  const linkedParticipants = participants.filter((p) => p.jira_account_id);

  return (
    <Stack spacing={3}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.5}>
        <Box>
          <Typography variant="h5" fontWeight={700}>
            Jira Cloud Intelligence
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Query assigned work items, verify ticket keys, and inspect active sprint boards.
          </Typography>
        </Box>
        <StatusPill
          label={jiraConfigured ? 'Connected · Read-Only (REST v3)' : 'Jira Not Configured'}
          tone={jiraConfigured ? 'success' : 'warning'}
        />
      </Stack>

      {!jiraConfigured && (
        <Alert severity="info">
          Set <code>JIRA_BASE_URL</code>, <code>JIRA_EMAIL</code>, and <code>JIRA_API_TOKEN</code> in{' '}
          <code>.env</code> to query live Jira Cloud issues. Jira access is strictly read-only in v1.
        </Alert>
      )}
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Query Action Cards */}
      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
              <Stack direction="row" spacing={1.25} alignItems="center" mb={1.5}>
                <Box
                  sx={{
                    width: 34,
                    height: 34,
                    borderRadius: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: alpha('#6366F1', 0.14),
                    color: '#A5B4FC',
                  }}
                >
                  <PersonSearchOutlinedIcon fontSize="small" />
                </Box>
                <Box>
                  <Typography variant="subtitle1" fontWeight={700} lineHeight={1.2}>
                    Participant Open Issues
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Filter by linked team member
                  </Typography>
                </Box>
              </Stack>

              <Stack spacing={1.5} mt="auto">
                <TextField
                  select
                  size="small"
                  fullWidth
                  label="Participant"
                  value={selectedAccount}
                  onChange={(e) => setSelectedAccount(e.target.value)}
                  disabled={linkedParticipants.length === 0}
                >
                  {linkedParticipants.map((p) => (
                    <MenuItem key={p.id} value={p.jira_account_id || ''}>
                      {p.display_name} ({p.jira_account_id})
                    </MenuItem>
                  ))}
                </TextField>
                <Button
                  variant="contained"
                  fullWidth
                  disabled={!selectedAccount || loading !== null}
                  onClick={loadUserIssues}
                >
                  {loading === 'user' ? 'Fetching...' : 'Fetch Assigned Issues'}
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
              <Stack direction="row" spacing={1.25} alignItems="center" mb={1.5}>
                <Box
                  sx={{
                    width: 34,
                    height: 34,
                    borderRadius: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: alpha('#38BDF8', 0.14),
                    color: '#7DD3FC',
                  }}
                >
                  <ConfirmationNumberOutlinedIcon fontSize="small" />
                </Box>
                <Box>
                  <Typography variant="subtitle1" fontWeight={700} lineHeight={1.2}>
                    Verify Issue Key
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Inspect a specific Jira ticket
                  </Typography>
                </Box>
              </Stack>

              <Stack spacing={1.5} mt="auto">
                <TextField
                  size="small"
                  fullWidth
                  label="Jira Issue Key"
                  placeholder="PROJ-124"
                  value={issueKey}
                  onChange={(e) => setIssueKey(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void lookupIssue();
                  }}
                />
                <Button
                  variant="contained"
                  fullWidth
                  startIcon={<SearchRoundedIcon />}
                  disabled={!issueKey.trim() || loading !== null}
                  onClick={lookupIssue}
                >
                  {loading === 'issue' ? 'Looking up...' : 'Lookup Issue'}
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
              <Stack direction="row" spacing={1.25} alignItems="center" mb={1.5}>
                <Box
                  sx={{
                    width: 34,
                    height: 34,
                    borderRadius: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: alpha('#10B981', 0.14),
                    color: '#6EE7B7',
                  }}
                >
                  <ViewKanbanOutlinedIcon fontSize="small" />
                </Box>
                <Box>
                  <Typography variant="subtitle1" fontWeight={700} lineHeight={1.2}>
                    Active Sprint Issues
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Load current board sprint scope
                  </Typography>
                </Box>
              </Stack>

              <Stack spacing={1.5} mt="auto">
                <TextField
                  size="small"
                  fullWidth
                  type="number"
                  label="Jira Board ID"
                  placeholder="1"
                  value={boardId}
                  onChange={(e) => setBoardId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void loadSprint();
                  }}
                />
                <Button
                  variant="contained"
                  fullWidth
                  disabled={!boardId || loading !== null}
                  onClick={loadSprint}
                >
                  {loading === 'sprint' ? 'Fetching...' : 'Fetch Active Sprint'}
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Issues Table */}
      <Card>
        <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
          <Stack
            direction="row"
            justifyContent="space-between"
            alignItems="center"
            sx={{ px: 2.5, py: 2, borderBottom: '1px solid rgba(148, 163, 184, 0.1)' }}
          >
            <Typography variant="h6">Retrieved Issues</Typography>
            <Chip
              size="small"
              label={`${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`}
              sx={{ bgcolor: 'rgba(148, 163, 184, 0.12)', color: 'text.secondary' }}
            />
          </Stack>

          {issues.length === 0 ? (
            <Box sx={{ py: 7, px: 3, textAlign: 'center' }}>
              <InboxOutlinedIcon sx={{ fontSize: 38, color: 'text.disabled', mb: 1 }} />
              <Typography variant="subtitle2" gutterBottom>
                No issues loaded yet
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Use one of the query cards above to fetch assigned tickets, look up an issue key, or inspect an active sprint.
              </Typography>
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Key</TableCell>
                    <TableCell>Summary</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Priority</TableCell>
                    <TableCell>Assignee</TableCell>
                    <TableCell>Type</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {issues.map((i) => (
                    <TableRow key={i.key} hover>
                      <TableCell>
                        <IssueKeyBadge issueKey={i.key} />
                      </TableCell>
                      <TableCell sx={{ maxWidth: 420 }}>
                        <Typography variant="body2" fontWeight={500}>
                          {i.summary}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <StatusPill label={i.status} tone={issueStatusTone(i.status_category)} />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {i.priority ?? '—'}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        {i.assignee ? (
                          <Stack direction="row" spacing={1} alignItems="center">
                            <UserAvatar name={i.assignee} size={22} />
                            <Typography variant="body2">{i.assignee}</Typography>
                          </Stack>
                        ) : (
                          <Typography variant="body2" color="text.disabled">
                            Unassigned
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={i.issue_type ?? 'Task'}
                          sx={{ bgcolor: 'rgba(148, 163, 184, 0.1)', color: 'text.secondary' }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>
    </Stack>
  );
}
