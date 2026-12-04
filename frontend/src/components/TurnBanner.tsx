import { useEffect, useState } from 'react';
import { Alert, LinearProgress, Typography } from '@mui/material';
import type { LiveEvent } from '../hooks/useMeetingSocket';

type Who = 'bot' | 'user' | 'thinking' | 'silent' | 'waiting';

const LOOK: Record<Who, { title: string; severity: 'info' | 'success' | 'warning' }> = {
  bot: { title: 'Bot is speaking — wait', severity: 'info' },
  waiting: { title: 'Your turn — speak now', severity: 'success' },
  user: { title: 'Hearing you…', severity: 'success' },
  thinking: { title: 'Thinking — wait for the reply', severity: 'warning' },
  silent: { title: 'The bot could not speak this line', severity: 'warning' },
};

/** Shows whose turn it is, driven by the "turn" events from the backend. */
export function TurnBanner({ event }: { event: LiveEvent | null }) {
  const [who, setWho] = useState<Who | null>(null);
  const [line, setLine] = useState('');

  useEffect(() => {
    if (!event) {
      setWho(null);
      setLine('');
      return;
    }
    const next = event.who as Who;
    const text = typeof event.text === 'string' ? event.text : '';
    setWho(next);
    if (text) setLine(text);
    if (next !== 'bot') return;
    // Recall does not report when playback ends, so estimate it from the length of the line.
    const ms = (text.split(/\s+/).length / 2.5 + 1.5) * 1000;
    const timer = setTimeout(() => setWho('waiting'), ms);
    return () => clearTimeout(timer);
  }, [event]);

  if (!who) return null;
  return (
    <Alert severity={LOOK[who].severity} variant="filled">
      <Typography fontWeight={700}>{LOOK[who].title}</Typography>
      {line && <Typography variant="body2">Bot: {line}</Typography>}
      {(who === 'bot' || who === 'thinking') && <LinearProgress color="inherit" sx={{ mt: 1 }} />}
    </Alert>
  );
}
