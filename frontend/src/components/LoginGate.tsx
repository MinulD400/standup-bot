import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { fetchRetry } from '../services/retry';

// Shows the dashboard only after the organiser password, when one is set on the server.
export function LoginGate({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchRetry('/api/auth/status')
      .then((r) => r.json())
      .then((s) => setSignedIn(Boolean(s.signed_in)))
      .catch((e: Error) => setError(`${e.message} Reload the page.`));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetchRetry(
        '/api/auth/login',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) },
        { tries: 2 }
      );
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || `HTTP ${res.status}`);
      setSignedIn(true);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  if (signedIn) return <>{children}</>;
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', bgcolor: '#1f1f1f', p: 2 }}>
      <Paper component="form" onSubmit={submit} sx={{ m: 'auto', p: 3, width: '100%', maxWidth: 380 }}>
        <Stack spacing={2}>
          <Typography fontWeight={600}>Organiser sign in</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {signedIn === false && (
            <>
              <TextField type="password" label="Organiser password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
              <Button type="submit" variant="contained" loading={busy} loadingPosition="start" disabled={!password}>
                {busy ? 'Signing in…' : 'Sign in'}
              </Button>
              <Button href="/#portal">Go to the meeting room</Button>
            </>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}
