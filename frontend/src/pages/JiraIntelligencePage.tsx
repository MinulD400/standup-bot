import { useEffect, useState } from 'react';
import {
  Alert,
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
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { api } from '../services/api';
import type { JiraIssue, Participant } from '../types';

export function JiraIntelligencePage() {
  const [jiraConfigured, setJiraConfigured] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [boardId, setBoardId] = useState('');
  const [issues, setIssues] = useState<JiraIssue[]>([]);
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
    try {
      setIssues(await api.getUserJiraIssues(selectedAccount));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const lookupIssue = async () => {
    if (!issueKey.trim()) return;
    setError(null);
    try {
      const issue = await api.getJiraIssue(issueKey.trim());
      setIssues([issue]);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const loadSprint = async () => {
    const id = Number(boardId);
    if (!Number.isInteger(id) || id <= 0) return;
    setError(null);
    try {
      setIssues(await api.getSprintJiraIssues(id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Stack spacing={3}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="h5" fontWeight={700}>
          Jira Intelligence
        </Typography>
        <Chip
          label={jiraConfigured ? 'Connected · Read-Only (v3)' : 'Jira Not Configured'}
          color={jiraConfigured ? 'success' : 'warning'}
        />
      </Stack>

      {!jiraConfigured && (
        <Alert severity="info">
          Set <code>JIRA_BASE_URL</code>, <code>JIRA_EMAIL</code>, and <code>JIRA_API_TOKEN</code> in <code>.env</code>{' '}
          to query live Jira Cloud issues. Jira access is strictly read-only in v1.
        </Alert>
      )}
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={600} gutterBottom>
                Participant Open Issues
              </Typography>
              <Stack spacing={1.5}>
                <TextField
                  select
                  size="small"
                  label="Participant"
                  value={selectedAccount}
                  onChange={(e) => setSelectedAccount(e.target.value)}
                >
                  {participants
                    .filter((p) => p.jira_account_id)
                    .map((p) => (
                      <MenuItem key={p.id} value={p.jira_account_id || ''}>
                        {p.display_name} ({p.jira_account_id})
                      </MenuItem>
                    ))}
                </TextField>
                <Button variant="contained" disabled={!selectedAccount} onClick={loadUserIssues}>
                  Fetch Assigned Issues
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={600} gutterBottom>
                Verify Issue Key
              </Typography>
              <Stack spacing={1.5}>
                <TextField
                  size="small"
                  label="Jira Issue Key"
                  placeholder="PROJ-124"
                  value={issueKey}
                  onChange={(e) => setIssueKey(e.target.value)}
                />
                <Button variant="contained" startIcon={<SearchIcon />} onClick={lookupIssue}>
                  Lookup Issue
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={600} gutterBottom>
                Active Sprint Issues
              </Typography>
              <Stack spacing={1.5}>
                <TextField
                  size="small"
                  type="number"
                  label="Jira Board ID"
                  placeholder="1"
                  value={boardId}
                  onChange={(e) => setBoardId(e.target.value)}
                />
                <Button variant="contained" onClick={loadSprint}>
                  Fetch Active Sprint
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Issues ({issues.length})
          </Typography>
          {issues.length === 0 ? (
            <Typography color="text.secondary">No issues loaded yet.</Typography>
          ) : (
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
                  <TableRow key={i.key}>
                    <TableCell><strong>{i.key}</strong></TableCell>
                    <TableCell>{i.summary}</TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        label={i.status}
                        color={i.status_category === 'done' ? 'success' : i.status_category === 'indeterminate' ? 'info' : 'default'}
                      />
                    </TableCell>
                    <TableCell>{i.priority ?? '-'}</TableCell>
                    <TableCell>{i.assignee ?? '-'}</TableCell>
                    <TableCell>{i.issue_type ?? '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </Stack>
  );
}
