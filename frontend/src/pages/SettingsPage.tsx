import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Chip,
  Grid2 as Grid,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import { api } from '../services/api';
import type { HealthStatus, Participant } from '../types';

interface Props {
  health: HealthStatus | null;
}

export function SettingsPage({ health }: Props) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [jiraAccountId, setJiraAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);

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

  const handleAdd = async () => {
    if (!name.trim()) return;
    setError(null);
    try {
      await api.createParticipant({
        display_name: name.trim(),
        email: email.trim() || null,
        jira_account_id: jiraAccountId.trim() || null,
      });
      setName('');
      setEmail('');
      setJiraAccountId('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleDelete = async (id: number) => {
    setError(null);
    try {
      await api.deleteParticipant(id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Stack spacing={3}>
      <Typography variant="h5" fontWeight={700}>
        Settings &amp; Integrations
      </Typography>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 5 }}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Integration Status
              </Typography>
              <Stack spacing={1.5}>
                <Stack direction="row" justifyContent="space-between">
                  <Typography>Jira Cloud (REST v3)</Typography>
                  <Chip
                    size="small"
                    label={health?.jira_configured ? 'Connected (Read-Only)' : 'Not Configured'}
                    color={health?.jira_configured ? 'success' : 'default'}
                  />
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography>Teams Voice Adapter (.NET)</Typography>
                  <Chip
                    size="small"
                    label={health?.teams_adapter_configured ? 'Configured' : 'Not Configured'}
                    color={health?.teams_adapter_configured ? 'info' : 'default'}
                  />
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography>AI Extraction</Typography>
                  <Chip size="small" label={health?.ai ?? 'rule-based'} color="secondary" />
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography>Report Persistence (Compliance)</Typography>
                  <Chip
                    size="small"
                    label={health?.persist_reports ? 'DB Persistence ON' : 'Memory Only (Safe Default)'}
                    color={health?.persist_reports ? 'warning' : 'success'}
                  />
                </Stack>
              </Stack>

              <Alert severity="warning" sx={{ mt: 2 }}>
                <strong>Teams Privacy Constraint:</strong> Microsoft Cloud Communications API terms restrict persisting
                meeting media or speech-derived data. Keep <code>DSA_PERSIST_REPORTS=false</code> until your Microsoft
                365 administrator approves retention.
              </Alert>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 7 }}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Participant &amp; Jira Mapping
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} mb={2}>
                <TextField size="small" label="Display Name" value={name} onChange={(e) => setName(e.target.value)} />
                <TextField size="small" label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <TextField
                  size="small"
                  label="Jira Account ID"
                  placeholder="5b10ac8d..."
                  value={jiraAccountId}
                  onChange={(e) => setJiraAccountId(e.target.value)}
                />
                <Button variant="contained" startIcon={<PersonAddIcon />} onClick={handleAdd}>
                  Add
                </Button>
              </Stack>

              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell>Jira Account ID</TableCell>
                    <TableCell align="right">Remove</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {participants.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell><strong>{p.display_name}</strong></TableCell>
                      <TableCell>{p.email ?? '-'}</TableCell>
                      <TableCell>{p.jira_account_id ?? '-'}</TableCell>
                      <TableCell align="right">
                        <IconButton size="small" color="error" onClick={() => void handleDelete(p.id)}>
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Stack>
  );
}
