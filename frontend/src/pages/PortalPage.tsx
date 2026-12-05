import { useCallback, useEffect, useRef, useState } from 'react';
import { CircularProgress, Alert, Avatar, Backdrop, Box, Button, Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import CallEndIcon from '@mui/icons-material/CallEnd';
import CheckIcon from '@mui/icons-material/Check';
import MicIcon from '@mui/icons-material/Mic';
import MicOffIcon from '@mui/icons-material/MicOff';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import { fetchRetry, type RetryOptions } from '../services/retry';
import { useVoice } from '../services/voice';

type Person = { id: number; display_name: string };

type RoomView = {
  phase: 'waiting' | 'running' | 'done';
  busy: boolean;
  seq: number;
  line: string;
  parts: string[]; // the line cut into pieces for speech
  speaker: string | null;
  steps: { text: string; seconds: number | null }[];
  captions: { who: string; text: string }[];
  members: { id: string; name: string; host: boolean; talking: boolean }[];
  you: { id: string; name: string; host: boolean; your_turn: boolean };
};

const SILENCE_MS = 3000; // pause that ends your turn; long enough to stop and think
const LOUDNESS = 0.02; // microphone level that counts as speech
const NO_ANSWER_MS = 20000; // silence on your turn after which the question is asked again
const MAX_REPEATS = 2;

// Ring that pulses around whoever is talking.
const glow = keyframes`
  0%, 100% { box-shadow: 0 0 0 4px #7b83eb, 0 0 18px 6px rgba(123, 131, 235, 0.6); }
  50% { box-shadow: 0 0 0 7px #7b83eb, 0 0 40px 18px rgba(123, 131, 235, 0.85); }
`;

// Browsers ship several voices; the "natural" or online ones sound far less robotic than the default.
function bestVoice(): SpeechSynthesisVoice | null {
  const english = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  return (
    english.find((v) => /natural/i.test(v.name)) ??
    english.find((v) => /google (us|uk) english/i.test(v.name)) ??
    english.find((v) => !v.localService) ??
    null
  );
}

function browserSay(text: string, notice = false): Promise<void> {
  return new Promise((resolve) => {
    const voice = new SpeechSynthesisUtterance(text);
    voice.lang = 'en-US';
    // An installed voice starts at once; the nicer online ones take a moment, which a short notice cannot spare.
    voice.voice = notice
      ? (window.speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith('en')) ?? null)
      : bestVoice();
    // Some browsers never fire "end", so give up after a generous estimate.
    const fallback = setTimeout(resolve, text.split(/\s+/).length * 600 + 5000);
    voice.onend = voice.onerror = () => {
      clearTimeout(fallback);
      resolve();
    };
    if (!notice) window.speechSynthesis.cancel();
    window.speechSynthesis.speak(voice);
  });
}

const SPEECH_QUIET = 0.01; // sound in a clip below this level is silence
const LEAD = 0.05; // seconds of silence kept before a piece
const TAIL = 0.12; // and after it, so that sentences do not run together
const FADE = 0.01; // seconds, to stop clicks where pieces join

const playing = new Set<AudioBufferSourceNode>(); // pieces playing or waiting their turn
let speechRun = 0; // bumped to abandon whatever is being said
let naturalVoiceOffUntil = 0; // set when the server has no natural voice to give
let announcement: Promise<void> = Promise.resolve(); // a short notice being spoken by the browser

function stopPieces() {
  playing.forEach((source) => source.stop());
  playing.clear();
}

function stopSpeaking() {
  speechRun += 1;
  stopPieces();
  window.speechSynthesis.cancel();
}

// Starts a piece at the given time, without the long silences around it.
function schedule(ctx: AudioContext, buffer: AudioBuffer, from: number): { end: number; done: Promise<void> } {
  const samples = buffer.getChannelData(0);
  const loud = (s: number) => Math.abs(s) > SPEECH_QUIET;
  const first = Math.max(0, samples.findIndex(loud));
  let last = samples.length - 1;
  while (last > first && !loud(samples[last])) last -= 1;
  const offset = Math.max(0, first / buffer.sampleRate - LEAD);
  const length = Math.min(buffer.duration, last / buffer.sampleRate + TAIL) - offset;
  const at = Math.max(from, ctx.currentTime + 0.02);
  const end = at + length;
  const fade = Math.min(FADE, length / 2);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(1, at + fade);
  gain.gain.setValueAtTime(1, end - fade);
  gain.gain.linearRampToValueAtTime(0, end);
  gain.connect(ctx.destination);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(gain);
  playing.add(source);
  const done = new Promise<void>((resolve) => {
    source.onended = () => {
      playing.delete(source);
      gain.disconnect();
      resolve();
    };
  });
  source.start(at, offset, length);
  return { end, done };
}

// The server cuts the line into pieces, so that it can make their audio before we ask.
async function say(ctx: AudioContext | null, token: string, parts: string[]): Promise<void> {
  speechRun += 1; // abandon the previous line
  const run = speechRun;
  stopPieces();
  await announcement; // let a short notice finish first
  if (run !== speechRun) return;
  // A browser can pause sound by itself; if it will not start again, its own voice speaks.
  if (ctx && ctx.state !== 'running') {
    await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 500))]);
    if (run !== speechRun) return;
  }
  if (!ctx || ctx.state !== 'running' || Date.now() < naturalVoiceOffUntil) return browserSay(parts.join(' '));
  const clips = parts.map((part) =>
    fetchRetry(
      '/api/room/speak',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Room-Token': token },
        body: JSON.stringify({ text: part }),
      },
      { tries: 1, timeoutMs: 10000 }
    )
      .then(async (res) => {
        if (res.status === 204) naturalVoiceOffUntil = Date.now() + 5 * 60 * 1000;
        return res.status === 200 ? await ctx.decodeAudioData(await res.arrayBuffer()) : null;
      })
      .catch(() => null)
  );
  // Each piece is lined up as soon as it arrives, to follow the one before without a gap.
  let last = { end: 0, done: Promise.resolve() };
  for (let i = 0; i < parts.length; i += 1) {
    const clip = await clips[i];
    if (run !== speechRun) return;
    if (!clip) {
      await last.done;
      if (run !== speechRun) return;
      return browserSay(parts.slice(i).join(' '));
    }
    last = schedule(ctx, clip, last.end);
  }
  await last.done;
}

// One colour for each person, dark enough for white text.
const ASSISTANT_COLOR = '#5b5fc7';
const PERSON_COLORS = ['#0f766e', '#b45309', '#be185d', '#1d4ed8', '#15803d', '#7e22ce', '#b91c1c', '#0e7490', '#4d7c0f', '#a21caf'];

function Tile({ name, active, note, picture, color }: { name: string; active: boolean; note: string; picture?: string; color?: string }) {
  return (
    <Paper
      sx={{
        flex: 1,
        minHeight: 220,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1.5,
        bgcolor: '#292929',
        color: '#fff',
      }}
    >
      <Avatar
        src={picture}
        alt={name}
        sx={{
          width: 96,
          height: 96,
          fontSize: 36,
          bgcolor: picture ? '#fff' : color,
          animation: active ? `${glow} 1.1s ease-in-out infinite` : 'none',
          '@media (prefers-reduced-motion: reduce)': { animation: 'none', boxShadow: active ? '0 0 0 5px #7b83eb' : 'none' },
        }}
      >{name.slice(0, 1).toUpperCase()}</Avatar>
      <Typography fontWeight={600}>{name}</Typography>
      <Typography variant="caption" sx={{ opacity: 0.7 }}>{note}</Typography>
    </Paper>
  );
}

// What the assistant is doing, step by step, so a wait is never unexplained.
function Steps({ steps }: { steps: { text: string; seconds: number | null }[] }) {
  if (!steps.length) return null;
  return (
    <Stack spacing={0.5} alignSelf="center" aria-live="polite" sx={{ color: '#d6d6d6' }}>
      {steps.map((s, i) => (
        <Stack key={i} direction="row" spacing={1} alignItems="center">
          {s.seconds === null ? <CircularProgress size={14} color="inherit" /> : <CheckIcon sx={{ fontSize: 16, color: '#6bd47a' }} />}
          <Typography variant="body2">
            {s.text}
            {s.seconds !== null && ` (${s.seconds}s)`}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

// Lets the server recognise a repeated join from this tab.
const clientId = Math.random().toString(36).slice(2) + Date.now().toString(36);

async function call<T>(path: string, token: string, init: RequestInit = {}, retry?: RetryOptions): Promise<T> {
  const res = await fetchRetry(path, { ...init, headers: { ...(init.headers || {}), 'X-Room-Token': token } }, retry);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.detail || `HTTP ${res.status}`), { status: res.status });
  return data as T;
}

export function PortalPage({ roomName }: { roomName: string }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [personId, setPersonId] = useState<number | ''>('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false); // the assistant's voice is playing here
  const [played, setPlayed] = useState(0); // number of the last line this browser finished playing
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [talking, setTalking] = useState(false); // your voice is being picked up
  const [retry, setRetry] = useState(0);
  const [joining, setJoining] = useState(false);
  const [acting, setActing] = useState<'start' | 'skip' | null>(null);

  const tokenRef = useRef('');
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number>(0);
  const startedSeq = useRef(0);
  const line = useRef<string[]>([]); // the assistant's latest line, in pieces
  const repeats = useRef(0); // times it has been asked again
  const socket = useRef<WebSocket | null>(null);
  const quietMic = useRef(false); // your microphone is switched off at the moment
  const announcedSpeaker = useRef('');
  const waitSaid = useRef(false);
  const [notices, setNotices] = useState(0); // short notices being spoken here
  const [countdown, setCountdown] = useState<{ name: string; n: number } | null>(null); // shown as a turn begins

  useEffect(() => {
    let again = 0;
    const loadPeople = () =>
      fetchRetry('/api/room/config')
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((config) => {
          setPeople(config.people);
          setNeedsPassword(config.password_required);
          setError(null);
        })
        .catch((e: Error) => {
          setError(`Could not load the names (${e.message}). Trying again…`);
          again = window.setTimeout(loadPeople, 3000);
        });
    void loadPeople();
    return () => {
      window.clearTimeout(again);
      leave();
    };
  }, []);

  const announcing = notices > 0;
  // By place in the list of names, which is the same in every browser.
  const colorOf = (name: string) => {
    const place = people.findIndex((p) => p.display_name === name);
    return place < 0 ? ASSISTANT_COLOR : PERSON_COLORS[place % PERSON_COLORS.length];
  };
  // During the standup the assistant gives the floor: only the person whose turn it is has a live
  // microphone, and not while the assistant is working or talking. Before and after, everyone can talk.
  const inStandup = room?.phase === 'running';
  const hasFloor = !inStandup || Boolean(room?.you.your_turn && !room.busy && !sending);
  const micLive = hasFloor && !muted && !speaking && !announcing;
  quietMic.current = !micLive;

  // Spoken by the browser itself, so it starts at once and needs no server.
  // The assistant's next line, and so the microphone, waits for this and anything already being waited for.
  function hold(wait: Promise<unknown>) {
    setNotices((n) => n + 1);
    announcement = Promise.all([announcement, wait]).then(() => setNotices((n) => n - 1));
  }

  function announce(text: string) {
    hold(browserSay(text, true));
  }

  // 3, 2, 1, Start, then it goes away.
  useEffect(() => {
    if (!countdown) return;
    const wait = window.setTimeout(
      () => setCountdown(countdown.n > 0 ? { ...countdown, n: countdown.n - 1 } : null),
      countdown.n > 0 ? 1000 : 700
    );
    return () => window.clearTimeout(wait);
  }, [countdown]);

  // Say why there is a wait, but only when Jira really is slow, and in words that fit what it is doing.
  const slowStep = room?.busy ? room.steps?.find((s) => s.seconds === null && /^(Finding|Searching|Looking up)/.test(s.text)) : undefined;
  const searching = Boolean(slowStep);
  useEffect(() => {
    if (!room?.busy) waitSaid.current = false;
  }, [room?.busy]);
  useEffect(() => {
    if (!searching || speaking || waitSaid.current) return;
    const lines = slowStep!.text.startsWith('Looking up')
      ? ['Let me check that ticket.', 'One second, opening it.', 'Checking that one now.']
      : ['One moment, getting your tickets.', 'Just a second.', 'Bear with me a moment.'];
    // A quick answer needs no notice.
    const wait = window.setTimeout(() => {
      waitSaid.current = true;
      announce(lines[Math.floor(Math.random() * lines.length)]);
    }, 1800);
    return () => window.clearTimeout(wait);
  }, [searching, speaking]);

  const voice = useVoice(
    token,
    stream,
    audio,
    (frame) => {
      const ws = socket.current;
      // On a slow upload, drop sound instead of letting it fall further and further behind.
      if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < voice.maxUnsent) ws.send(frame);
    },
    micLive
  );

  // While in the room, show everyone when your microphone picks up speech (only that fact is sent, not audio).
  useEffect(() => {
    if (!token || !stream.current || !audio.current) return;
    const analyser = audio.current.createAnalyser();
    const source = audio.current.createMediaStreamSource(stream.current);
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let heardAt = 0;
    let toldAt = 0;
    const watch = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
      const now = Date.now();
      if (level > LOUDNESS && !quietMic.current) heardAt = now;
      const on = now - heardAt < 500 && !quietMic.current; // stays lit between words
      setTalking(on);
      if (on && now - toldAt > 900 && socket.current?.readyState === WebSocket.OPEN) {
        toldAt = now;
        socket.current.send(JSON.stringify({ type: 'talking' }));
      }
    }, 100);
    return () => {
      window.clearInterval(watch);
      source.disconnect();
      setTalking(false);
    };
  }, [token]);

  function stopRecording(send: boolean) {
    window.clearInterval(timer.current);
    setRecording(false);
    const active = recorder.current;
    recorder.current = null;
    if (!active || active.state === 'inactive') return;
    if (!send) active.onstop = null;
    active.stop();
  }

  function leave() {
    const leaving = tokenRef.current;
    tokenRef.current = '';
    stopRecording(false);
    stopSpeaking();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audio.current?.close();
    audio.current = null;
    if (leaving) void call('/api/room/leave', leaving, { method: 'POST' }).catch(() => undefined);
    setToken('');
    setRoom(null);
    setSpeaking(false);
    setSending(false);
    setPlayed(0);
    startedSeq.current = 0;
    announcedSpeaker.current = '';
    setCountdown(null);
  }

  const refresh = useCallback(async () => {
    const current = tokenRef.current;
    if (!current) return;
    try {
      const view = await call<RoomView>('/api/room', current);
      if (current === tokenRef.current) setRoom(view);
    } catch (e) {
      if (current === tokenRef.current && (e as { status?: number }).status === 401) {
        leave();
        setError((e as Error).message);
      }
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let again = 0;
    const connect = () => {
      const ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/room`);
      socket.current = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => ws.send(JSON.stringify({ token }));
      ws.onmessage = (event) => {
        if (token !== tokenRef.current) return;
        if (event.data instanceof ArrayBuffer) return voice.onAudio(event.data);
        const message = JSON.parse(event.data);
        if (message.type === 'room') setRoom(message.room);
        else if (message.type === 'gone') {
          leave();
          setError('You are no longer in the room. Please join again.');
        }
      };
      ws.onclose = () => {
        if (!stopped) again = window.setTimeout(connect, 2000);
      };
    };
    connect();
    // Free the name at once when the tab is closed or reloaded.
    const bye = () => void fetch('/api/room/leave', { method: 'POST', headers: { 'X-Room-Token': token }, keepalive: true });
    window.addEventListener('pagehide', bye);
    return () => {
      stopped = true;
      window.clearTimeout(again);
      socket.current?.close();
      socket.current = null;
      window.removeEventListener('pagehide', bye);
    };
  }, [token]);

  // Tell everyone when the turn passes. The server says who is next before their greeting is ready.
  // (Declared before the effect below, so the notice comes before the assistant's line.)
  useEffect(() => {
    const next = room?.speaker ?? '';
    if (next && next !== announcedSpeaker.current) {
      stopSpeaking(); // anything still being said belongs to the previous turn
      announce(next === room?.you.name ? `${next}, it is your turn.` : `Now it is ${next}'s turn.`);
      setCountdown({ name: next, n: 3 });
      hold(new Promise((resolve) => window.setTimeout(resolve, 3700))); // as long as the countdown shows
    }
    announcedSpeaker.current = next;
  }, [room?.speaker]);

  // Play each new line from the assistant once.
  useEffect(() => {
    if (!room || !room.seq || !room.line || room.seq === startedSeq.current) return;
    const seq = room.seq;
    startedSeq.current = seq;
    line.current = room.parts;
    repeats.current = 0;
    stopRecording(false);
    setSpeaking(true);
    void say(audio.current, tokenRef.current, room.parts).then(() => {
      if (startedSeq.current !== seq) return;
      setSpeaking(false);
      setPlayed(seq);
    });
  }, [room?.seq]);

  // Hang up by itself once the closing words have been heard.
  useEffect(() => {
    if (room?.phase !== 'done' || speaking || announcing || played !== room.seq) return;
    leave();
    setError('The call has ended. Thank you.');
  }, [room?.phase, speaking, announcing, played]);

  // Open the microphone only on your own turn, after the assistant has finished.
  const myTurn = Boolean(
    room && room.phase === 'running' && room.you.your_turn && !room.busy && !speaking && !announcing && !sending && played === room.seq
  );
  useEffect(() => {
    if (myTurn) listen();
    else stopRecording(false);
  }, [myTurn, retry]);

  // Repeats the question when no answer arrived. The microphone closes meanwhile and reopens afterwards.
  function askAgain() {
    if (repeats.current >= MAX_REPEATS || !line.current.length) return;
    repeats.current += 1;
    const seq = startedSeq.current;
    stopRecording(false);
    setSpeaking(true);
    // A short nudge, not the whole question again.
    const nudge = repeats.current === 1 ? "Sorry, I didn't catch that." : 'Take your time. Just say it when you are ready.';
    void browserSay(nudge).then(() => {
      if (startedSeq.current === seq) setSpeaking(false);
    });
  }

  function listen() {
    if (!stream.current || !audio.current || recorder.current) return;
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream.current);
    recorder.current = rec;
    setRecording(true);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => void send(new Blob(chunks, { type: rec.mimeType }));
    rec.start();

    // End the turn after a pause that follows some speech.
    const analyser = audio.current.createAnalyser();
    audio.current.createMediaStreamSource(stream.current).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let spoke = false;
    let quietSince = Date.now();
    timer.current = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
      if (level > LOUDNESS) {
        spoke = true;
        quietSince = Date.now();
      } else if (spoke && Date.now() - quietSince > SILENCE_MS) {
        stopRecording(true);
      } else if (!spoke && !quietMic.current && repeats.current < MAX_REPEATS && Date.now() - quietSince > NO_ANSWER_MS) {
        askAgain();
      }
    }, 100);
  }

  async function send(clip: Blob) {
    if (!tokenRef.current) return;
    setSending(true);
    const seq = startedSeq.current;
    let heard = false;
    try {
      const answer = await call<{ heard: boolean; room?: RoomView }>(
        '/api/room/listen',
        tokenRef.current,
        {
          method: 'POST',
          // The same id on every try, so the server counts this answer once.
          headers: { 'Content-Type': clip.type || 'audio/webm', 'X-Clip-Id': `${clientId}-${Date.now()}` },
          body: clip,
        },
        // Safe to repeat (same id), so a lost request is not waited on for long.
        { tries: 6, timeoutMs: 8000, alsoRetry: [423] }
      );
      heard = answer.heard;
      if (answer.room) setRoom(answer.room);
      setError(null);
    } catch (e) {
      // 409: the turn moved on (for example, the host skipped) before this answer arrived.
      const late = (e as { status?: number }).status === 409;
      setError(late ? 'Your answer arrived after your turn had ended.' : `${(e as Error).message} Please say that again.`);
    }
    if (!heard) await refresh(); // an answer that arrived brings the new line with it
    setSending(false);
    // Nothing was understood, or it never got through: ask again (unless the standup has moved on).
    if (!heard && startedSeq.current === seq) askAgain();
    setRetry((n) => n + 1);
  }

  async function join() {
    setError(null);
    setJoining(true);
    // Phones only let the browser's own voice speak later if it is first used straight from a tap.
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      audio.current = new AudioContext();
      void audio.current.resume(); // allowed here, straight after the click on Join
      const res = await fetchRetry(
        '/api/room/join',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ participant_id: personId, password, client_id: clientId, room: roomName }),
        },
        // Joining is safe to repeat, so give up on an unanswered try quickly.
        { tries: 6, timeoutMs: 4000 }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      tokenRef.current = data.token;
      setMuted(false);
      setToken(data.token);
    } catch (e) {
      leave();
      setError((e as Error).message);
    }
    setJoining(false);
  }

  async function hostAction(action: 'start' | 'skip') {
    setError(null);
    setActing(action);
    try {
      // Start is safe to repeat (a second one is refused); Skip is not, as it could skip two people.
      const retry = action === 'start' ? { tries: 3, timeoutMs: 30000 } : { tries: 1, timeoutMs: 30000 };
      setRoom(await call<RoomView>(`/api/room/${action}`, tokenRef.current, { method: 'POST' }, retry));
    } catch (e) {
      setError((e as Error).message);
    }
    setActing(null);
  }

  function toggleMute() {
    const next = !muted;
    stream.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  }

  const host = room?.members.find((m) => m.host)?.name;
  let status = 'Joining…';
  if (room) {
    if (room.busy || sending) status = 'Got it. Assistant is thinking…';
    else if (speaking) status = 'Assistant is speaking';
    else if (room.phase === 'done') status = 'Standup complete. Thank you.';
    else if (room.phase === 'waiting')
      status = room.you.host
        ? 'You are the host. Press Start standup when everyone has joined.'
        : host
          ? `Waiting for ${host} to start the standup`
          : 'Waiting for the host to join';
    else status = room.you.your_turn ? 'Your turn — speak now' : `${room.speaker}'s turn — your mic is off`;
  }

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#1f1f1f', color: '#fff', display: 'flex', flexDirection: 'column', p: 2, gap: 2 }}>
      <Typography variant="h6">DSA Standup Room{roomName && ` · ${roomName}`}</Typography>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {countdown && (
        <Backdrop open sx={{ zIndex: 10, flexDirection: 'column', gap: 2, bgcolor: 'rgba(0, 0, 0, 0.85)', textAlign: 'center', p: 2 }}>
          <Typography variant="h4" fontWeight={700} role="status">
            {countdown.name === room?.you.name ? `${countdown.name}, your turn` : `${countdown.name}'s turn`}
          </Typography>
          <Typography sx={{ fontSize: 120, fontWeight: 700, lineHeight: 1 }}>{countdown.n || 'Start'}</Typography>
        </Backdrop>
      )}

      {!token ? (
        <Paper sx={{ m: 'auto', p: 3, width: '100%', maxWidth: 420 }}>
          <Stack spacing={2}>
            <Typography fontWeight={600}>Join the team standup</Typography>
            <TextField select label="Your name" value={personId} onChange={(e) => setPersonId(Number(e.target.value))}>
              {people.map((p) => (
                <MenuItem key={p.id} value={p.id}>{p.display_name}</MenuItem>
              ))}
            </TextField>
            {needsPassword && (
              <TextField type="password" label="Room code or password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
            <Typography variant="caption" color="text.secondary">
              Others hear you before and after the standup; during it, only while it is your turn. You will talk with an AI assistant. Your answers are sent to an AI provider to be converted to text, shown as
              captions to everyone in the room, and summarised for the organiser. Use headphones if you can.
            </Typography>
            <Button variant="contained" onClick={() => void join()} loading={joining} loadingPosition="start" disabled={!personId || (needsPassword && !password)}>
              {joining ? 'Joining…' : 'Join now'}
            </Button>
            {joining && (
              <Typography variant="caption" color="text.secondary">
                If this takes more than a few seconds, the connection is dropping requests. It keeps trying by itself.
              </Typography>
            )}
          </Stack>
        </Paper>
      ) : (
        <>
          <Typography align="center" fontWeight={700} role="status">{status}</Typography>
          <Steps
            steps={[
              // Until the server has the recording, the only step is the upload.
              ...(sending && !room?.busy
                ? [{ text: 'Sending your answer', seconds: null }]
                : (room?.steps ?? [])),
              ...(speaking ? [{ text: 'Assistant is speaking', seconds: null }] : []),
            ]}
          />
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} flex={1}>
            <Box sx={{ flex: 2, display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <Tile name="Assistant" picture="/logo.webp" active={speaking} note="AI" />
              {room?.members.map((m) => {
                const me = m.name === room.you.name;
                const turn = room.speaker === m.name;
                return (
                  <Tile
                    key={m.name}
                    name={m.name}
                    color={colorOf(m.name)}
                    active={me ? talking : m.talking}
                    note={[
                      me && 'You',
                      m.host && 'Host',
                      me && muted && 'Muted',
                      (me ? !muted && !micLive : inStandup && !turn) && 'Mic off',
                      turn && 'Their turn',
                    ].filter(Boolean).join(' · ')}
                  />
                );
              })}
            </Box>
            <Paper sx={{ flex: 1, p: 2, bgcolor: '#292929', color: '#fff', maxHeight: '60vh', overflowY: 'auto' }}>
              <Typography fontWeight={600} gutterBottom>Captions</Typography>
              {room?.captions.map((c, i) => (
                <Box key={i} sx={{ mb: 1.5 }}>
                  <Chip label={c.who} size="small" sx={{ bgcolor: colorOf(c.who), color: '#fff', fontWeight: 600, mb: 0.5 }} />
                  <Typography variant="body2">{c.text}</Typography>
                </Box>
              ))}
            </Paper>
          </Stack>
          <Stack direction="row" spacing={2} justifyContent="center" sx={{ position: 'sticky', bottom: 0, zIndex: 1, py: 1.5, bgcolor: '#1f1f1f' }}>
            {room?.you.host && room.phase !== 'running' && (
              <Button variant="contained" color="success" startIcon={<PlayArrowIcon />} loading={acting === 'start'} loadingPosition="start" disabled={room.busy || acting !== null} onClick={() => void hostAction('start')}>
                Start standup
              </Button>
            )}
            {room?.you.host && room.phase === 'running' && (
              <Button variant="outlined" color="inherit" startIcon={<SkipNextIcon />} loading={acting === 'skip'} loadingPosition="start" disabled={room.busy || acting !== null} onClick={() => void hostAction('skip')}>
                Skip person
              </Button>
            )}
            <Button variant="outlined" color="inherit" startIcon={muted || !micLive ? <MicOffIcon /> : <MicIcon />} onClick={toggleMute} disabled={inStandup && !room?.you.your_turn}>
              {inStandup && !room?.you.your_turn ? 'Mic off (not your turn)' : muted ? 'Unmute' : 'Mute'}
            </Button>
            <Button variant="contained" startIcon={<CheckIcon />} loading={sending} loadingPosition="start" disabled={!recording} onClick={() => stopRecording(true)}>
              {sending ? 'Sending…' : "I'm done"}
            </Button>
            <Button variant="contained" color="error" startIcon={<CallEndIcon />} onClick={leave}>
              Leave
            </Button>
          </Stack>
        </>
      )}
    </Box>
  );
}
