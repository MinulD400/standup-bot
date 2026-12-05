import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Avatar,
  Backdrop,
  Box,
  Button,
  Chip,
  CircularProgress,
  CssBaseline,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  TextField,
  ThemeProvider,
  Typography,
} from "@mui/material";
import { alpha, keyframes } from "@mui/material/styles";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import CallEndIcon from "@mui/icons-material/CallEnd";
import CheckIcon from "@mui/icons-material/Check";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import HeadphonesOutlinedIcon from "@mui/icons-material/HeadphonesOutlined";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import SkipNextIcon from "@mui/icons-material/SkipNext";
import SubtitlesOutlinedIcon from "@mui/icons-material/SubtitlesOutlined";
import { fetchRetry, type RetryOptions } from "../services/retry";
import { useVoice } from "../services/voice";
import {
  CyclingMascot,
  LayerMascot,
  type MascotMood,
} from "../components/LayerMascot";
import { theme } from "../theme";

type Person = { id: number; display_name: string };

type RoomView = {
  phase: "waiting" | "running" | "done";
  busy: boolean;
  seq: number;
  line: string;
  parts: string[]; // the line cut into pieces for speech
  speaker: string | null;
  steps: { text: string; seconds: number | null }[];
  captions: { who: string; text: string }[];
  members: {
    id: string;
    name: string;
    host: boolean;
    talking: boolean;
    muted?: boolean;
  }[];
  you: { id: string; name: string; host: boolean; your_turn: boolean };
};

const SILENCE_MS = 3000; // pause that ends your turn; long enough to stop and think
const LOUDNESS = 0.02; // microphone level that counts as speech
const NO_ANSWER_MS = 7000; // silence on your turn after which the question is asked again
const NO_ANSWER_COUNTDOWN_S = 7; // visible 7..1 countdown before the assistant steps back in
const MAX_REPEATS = 2;
const GREETING_MS = 3500; // how long the assistant waves
const SLOW_STEP = /^(Finding|Searching|Looking up)/; // steps that mean Jira is being searched

// Ring that pulses around whoever is talking.
const glow = keyframes`
  0%, 100% { box-shadow: 0 0 0 3px var(--ring, #7c3aed), 0 0 22px 4px var(--ring-soft, rgba(124, 58, 237, 0.45)); }
  50% { box-shadow: 0 0 0 6px var(--ring, #7c3aed), 0 0 42px 14px var(--ring-soft, rgba(124, 58, 237, 0.72)); }
`;

const voiceBar = keyframes`
  0%, 100% { transform: scaleY(0.35); opacity: 0.6; }
  50% { transform: scaleY(1); opacity: 1; }
`;

// Starts at once and keeps clear gaps between words, but can sound mechanical.
function installedVoice(): SpeechSynthesisVoice | null {
  return (
    window.speechSynthesis
      .getVoices()
      .find((v) => v.localService && v.lang.startsWith("en")) ?? null
  );
}

// The most human voice this browser has, for when the server's voice fails. Not every browser has one.
function humanVoice(): SpeechSynthesisVoice | null {
  const english = window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.startsWith("en"));
  return (
    english.find((v) => /natural/i.test(v.name)) ??
    english.find((v) => /google (us|uk) english/i.test(v.name)) ??
    installedVoice()
  );
}

// A notice uses the installed voice, which starts at once. The assistant's own lines use the most human one.
function browserSay(
  text: string,
  notice = false,
  chosen = notice ? installedVoice() : humanVoice(),
): Promise<void> {
  return new Promise((resolve) => {
    const voice = new SpeechSynthesisUtterance(text);
    voice.lang = "en-US";
    voice.voice = chosen;
    // Some browsers never fire "end", so give up after a generous estimate.
    const fallback = setTimeout(resolve, text.split(/\s+/).length * 600 + 5000);
    voice.onend = () => {
      clearTimeout(fallback);
      resolve();
    };
    voice.onerror = (event) => {
      clearTimeout(fallback);
      // An online voice can fail where the installed one works. Being cut off on purpose is not a failure.
      const failed =
        event.error !== "canceled" && event.error !== "interrupted";
      if (failed && chosen && !chosen.localService)
        void browserSay(text, true, installedVoice()).then(resolve);
      else resolve();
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
function schedule(
  ctx: AudioContext,
  buffer: AudioBuffer,
  from: number,
): { end: number; done: Promise<void> } {
  const samples = buffer.getChannelData(0);
  const loud = (s: number) => Math.abs(s) > SPEECH_QUIET;
  const first = Math.max(0, samples.findIndex(loud));
  let last = samples.length - 1;
  while (last > first && !loud(samples[last])) last -= 1;
  const offset = Math.max(0, first / buffer.sampleRate - LEAD);
  const length =
    Math.min(buffer.duration, last / buffer.sampleRate + TAIL) - offset;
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

// Soft, cute 3-note bell chime (E5 -> G5 -> C6) played when someone joins the room.
function playJoinChime(ctx: AudioContext | null): void {
  if (!ctx) return;
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  const now = ctx.currentTime + 0.02;
  const notes = [659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    const start = now + idx * 0.085;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.13, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.3);
  });
}

// Piece by piece, because some online voices stop part-way through a long text.
async function browserLines(parts: string[], run: number): Promise<void> {
  for (const part of parts) {
    if (run !== speechRun) return;
    await browserSay(part);
  }
}

// The server cuts the line into pieces, so that it can make their audio before we ask.
async function say(
  ctx: AudioContext | null,
  token: string,
  parts: string[],
): Promise<void> {
  speechRun += 1; // abandon the previous line
  const run = speechRun;
  stopPieces();
  await announcement; // let a short notice finish first
  if (run !== speechRun) return;
  // A browser can pause sound by itself; if it will not start again, its own voice speaks.
  if (ctx && ctx.state !== "running") {
    await Promise.race([
      ctx.resume().catch(() => undefined),
      new Promise((r) => setTimeout(r, 500)),
    ]);
    if (run !== speechRun) return;
  }
  if (!ctx || ctx.state !== "running" || Date.now() < naturalVoiceOffUntil)
    return browserLines(parts, run);
  const clips = parts.map((part) =>
    fetchRetry(
      "/api/room/speak",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Room-Token": token },
        body: JSON.stringify({ text: part }),
      },
      { tries: 1, timeoutMs: 10000 },
    )
      .then(async (res) => {
        if (res.status === 204)
          naturalVoiceOffUntil = Date.now() + 5 * 60 * 1000;
        return res.status === 200
          ? await ctx.decodeAudioData(await res.arrayBuffer())
          : null;
      })
      .catch(() => null),
  );
  // Each piece is lined up as soon as it arrives, to follow the one before without a gap.
  let last = { end: 0, done: Promise.resolve() };
  for (let i = 0; i < parts.length; i += 1) {
    const clip = await clips[i];
    if (run !== speechRun) return;
    if (!clip) {
      await last.done;
      if (run !== speechRun) return;
      return browserLines(parts.slice(i), run);
    }
    last = schedule(ctx, clip, last.end);
  }
  await last.done;
}

// One colour for each person, dark enough for white text.
const ASSISTANT_COLOR = "#7c3aed";
const PERSON_COLORS = [
  "#0f766e",
  "#b45309",
  "#be185d",
  "#1d4ed8",
  "#15803d",
  "#0284c7",
  "#b91c1c",
  "#0e7490",
  "#4d7c0f",
  "#a21caf",
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2)
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function hashIndex(name: string, length: number): number {
  let h = 0;
  for (let i = 0; i < name.length; i += 1)
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % length;
}

function VoiceWave({ color }: { color: string }) {
  return (
    <Stack
      direction="row"
      spacing={0.4}
      alignItems="center"
      sx={{ height: 14 }}
      aria-hidden="true"
    >
      {[0, 0.14, 0.28, 0.1].map((delay, i) => (
        <Box
          key={i}
          sx={{
            width: 3,
            height: 12,
            borderRadius: 99,
            bgcolor: color,
            transformOrigin: "center",
            animation: `${voiceBar} 0.75s ease-in-out ${delay}s infinite`,
            "@media (prefers-reduced-motion: reduce)": { animation: "none" },
          }}
        />
      ))}
    </Stack>
  );
}

type TileBadge = { label: string; tone?: "default" | "turn" | "muted" | "ai" };

function Tile({
  name,
  active,
  badges = [],
  picture,
  color = ASSISTANT_COLOR,
  isAssistant = false,
  highlight = false,
  isMuted = false,
  mood = "idle",
}: {
  name: string;
  active: boolean;
  badges?: TileBadge[];
  picture?: string;
  color?: string;
  isAssistant?: boolean;
  highlight?: boolean;
  isMuted?: boolean;
  mood?: MascotMood;
}) {
  const mutedGray = !isAssistant && isMuted;
  const effectiveActive = mutedGray ? false : active;
  return (
    <Paper
      elevation={0}
      sx={{
        position: "relative",
        overflow: "hidden",
        aspectRatio: "1 / 1",
        width: "100%",
        p: 2.5,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 1.25,
        borderRadius: 4,
        bgcolor: mutedGray ? "#1c1f24" : isAssistant ? "#141229" : "#111827",
        border: "1px solid",
        borderColor: mutedGray
          ? "rgba(148, 163, 184, 0.22)"
          : effectiveActive
            ? alpha(color, 0.85)
            : highlight
              ? alpha(color, 0.5)
              : isAssistant
                ? alpha(ASSISTANT_COLOR, 0.35)
                : "rgba(148, 163, 184, 0.14)",
        backgroundImage: mutedGray
          ? "none"
          : isAssistant
            ? `radial-gradient(circle at 50% 0%, ${alpha(ASSISTANT_COLOR, effectiveActive ? 0.36 : 0.22)} 0%, transparent 72%)`
            : `radial-gradient(circle at 50% 0%, ${alpha(color, effectiveActive ? 0.26 : 0.12)} 0%, transparent 70%)`,
        boxShadow: effectiveActive
          ? `0 0 0 1px ${alpha(color, 0.45)}, 0 14px 36px -12px ${alpha(color, 0.45)}`
          : "0 8px 24px -16px rgba(0, 0, 0, 0.7)",
        opacity: mutedGray ? 0.82 : 1,
        transition:
          "border-color 200ms ease, box-shadow 200ms ease, background-color 200ms ease, opacity 200ms ease",
      }}
    >
      {isAssistant && (
        <Chip
          icon={
            <AutoAwesomeIcon
              sx={{ fontSize: 13, color: "#e9d5ff !important" }}
            />
          }
          label="AI Facilitator"
          size="small"
          sx={{
            position: "absolute",
            top: 12,
            left: 12,
            height: 24,
            fontSize: "0.7rem",
            fontWeight: 600,
            bgcolor: alpha(ASSISTANT_COLOR, 0.25),
            color: "#ede9fe",
            border: `1px solid ${alpha(ASSISTANT_COLOR, 0.45)}`,
          }}
        />
      )}
      {mutedGray ? (
        <Box
          aria-label="Muted"
          sx={{
            position: "absolute",
            top: 12,
            right: 12,
            width: 30,
            height: 30,
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            bgcolor: "rgba(239, 68, 68, 0.18)",
            border: "1px solid rgba(239, 68, 68, 0.4)",
            color: "#fca5a5",
          }}
        >
          <MicOffIcon sx={{ fontSize: 16 }} />
        </Box>
      ) : (
        effectiveActive && (
          <Box sx={{ position: "absolute", top: 14, right: 14 }}>
            <VoiceWave color={isAssistant ? "#c4b5fd" : color} />
          </Box>
        )
      )}
      {isAssistant ? (
        <LayerMascot mood={mood} talking={effectiveActive} size={200} />
      ) : (
        <Box sx={{ position: "relative" }}>
          <Box
            sx={{
              p: 0.6,
              borderRadius: "50%",
              background: mutedGray
                ? "linear-gradient(135deg, #64748b 0%, #334155 100%)"
                : `linear-gradient(135deg, ${color} 0%, ${alpha(color, 0.35)} 100%)`,
              "--ring": color,
              "--ring-soft": alpha(color, 0.55),
              animation: effectiveActive
                ? `${glow} 1.15s ease-in-out infinite`
                : "none",
              "@media (prefers-reduced-motion: reduce)": {
                animation: "none",
                boxShadow: effectiveActive ? `0 0 0 4px ${color}` : "none",
              },
            }}
          >
            <Avatar
              src={picture}
              alt={name}
              sx={{
                width: 88,
                height: 88,
                fontSize: 30,
                fontWeight: 700,
                letterSpacing: "0.02em",
                color: mutedGray ? "#cbd5e1" : "#fff",
                bgcolor: mutedGray ? "#374151" : picture ? "#0f172a" : color,
                border: "2px solid #0b1020",
              }}
            >
              {initials(name)}
            </Avatar>
          </Box>
          {mutedGray && (
            <Box
              aria-hidden="true"
              sx={{
                position: "absolute",
                right: 2,
                bottom: 2,
                width: 28,
                height: 28,
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                bgcolor: "#374151",
                border: "2px solid #1c1f24",
                color: "#f87171",
              }}
            >
              <MicOffIcon sx={{ fontSize: 15 }} />
            </Box>
          )}
        </Box>
      )}
      <Typography
        variant="subtitle1"
        fontWeight={700}
        sx={{ color: mutedGray ? "#94a3b8" : "#f8fafc", textAlign: "center" }}
      >
        {name}
      </Typography>
      {badges.length > 0 && (
        <Stack
          direction="row"
          spacing={0.75}
          flexWrap="wrap"
          justifyContent="center"
          useFlexGap
        >
          {badges.map((b, i) => (
            <Chip
              key={i}
              label={b.label}
              size="small"
              sx={{
                height: 22,
                fontSize: "0.7rem",
                fontWeight: 600,
                ...(b.tone === "turn"
                  ? {
                      bgcolor: alpha("#10b981", 0.2),
                      color: "#6ee7b7",
                      border: `1px solid ${alpha("#10b981", 0.45)}`,
                    }
                  : b.tone === "ai"
                    ? {
                        bgcolor: alpha(ASSISTANT_COLOR, 0.24),
                        color: "#ddd6fe",
                        border: `1px solid ${alpha(ASSISTANT_COLOR, 0.45)}`,
                      }
                    : b.tone === "muted"
                      ? {
                          bgcolor: "rgba(148, 163, 184, 0.12)",
                          color: "#94a3b8",
                        }
                      : {
                          bgcolor: alpha(color, 0.22),
                          color: "#f1f5f9",
                          border: `1px solid ${alpha(color, 0.35)}`,
                        }),
              }}
            />
          ))}
        </Stack>
      )}
    </Paper>
  );
}

// What the assistant is doing, step by step, so a wait is never unexplained.
function Steps({
  steps,
}: {
  steps: { text: string; seconds: number | null }[];
}) {
  if (!steps.length) return null;
  return (
    <Stack
      direction="row"
      spacing={1}
      flexWrap="wrap"
      justifyContent="center"
      useFlexGap
      aria-live="polite"
      sx={{ alignSelf: "center" }}
    >
      {steps.map((s, i) => (
        <Stack
          key={i}
          direction="row"
          spacing={0.8}
          alignItems="center"
          sx={{
            px: 1.5,
            py: 0.5,
            borderRadius: 99,
            bgcolor: "rgba(15, 23, 42, 0.85)",
            border: "1px solid rgba(148, 163, 184, 0.16)",
            color: "#cbd5e1",
          }}
        >
          {s.seconds === null ? (
            <CircularProgress size={13} sx={{ color: "#a78bfa" }} />
          ) : (
            <CheckIcon sx={{ fontSize: 15, color: "#34d399" }} />
          )}
          <Typography variant="caption" sx={{ fontWeight: 500 }}>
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

async function call<T>(
  path: string,
  token: string,
  init: RequestInit = {},
  retry?: RetryOptions,
): Promise<T> {
  const res = await fetchRetry(
    path,
    { ...init, headers: { ...(init.headers || {}), "X-Room-Token": token } },
    retry,
  );
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(new Error(data.detail || `HTTP ${res.status}`), {
      status: res.status,
    });
  return data as T;
}

export function PortalPage({ roomName }: { roomName: string }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [personId, setPersonId] = useState<number | "">("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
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
  const [acting, setActing] = useState<"start" | "skip" | null>(null);
  const [typedReply, setTypedReply] = useState("");
  const [micAvailable, setMicAvailable] = useState(true);
  const [micNotice, setMicNotice] = useState<string | null>(null);

  const tokenRef = useRef("");
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number>(0);
  const startedSeq = useRef(0);
  const line = useRef<string[]>([]); // the assistant's latest line, in pieces
  const repeats = useRef(0); // times it has been asked again
  const socket = useRef<WebSocket | null>(null);
  const quietMic = useRef(false); // your microphone is switched off at the moment
  const typingRef = useRef(false); // user is typing a reply, so don't auto-send or nudge
  const announcedSpeaker = useRef("");
  const knownMembers = useRef<Set<string> | null>(null);
  const waitSaid = useRef(false);
  const captionsEndRef = useRef<HTMLDivElement | null>(null);
  const [notices, setNotices] = useState(0); // short notices being spoken here
  const [countdown, setCountdown] = useState<{
    name: string;
    n: number;
  } | null>(null); // shown as a turn begins
  const [noResponseSec, setNoResponseSec] = useState<number | null>(null); // 7..1 before assistant steps back in
  const [greeting, setGreeting] = useState(false); // the assistant is waving hello
  const greetNext = useRef(false); // wave when the next line starts

  useEffect(() => {
    let again = 0;
    const loadPeople = () =>
      fetchRetry("/api/room/config")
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
    const clean = name.trim();
    if (!clean || clean.toLowerCase() === "assistant") return ASSISTANT_COLOR;
    const place = people.findIndex(
      (p) => p.display_name.trim().toLowerCase() === clean.toLowerCase(),
    );
    if (place >= 0) return PERSON_COLORS[place % PERSON_COLORS.length];
    return PERSON_COLORS[hashIndex(clean.toLowerCase(), PERSON_COLORS.length)];
  };

  useEffect(() => {
    captionsEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [room?.captions.length]);
  // During the standup the assistant gives the floor: only the person whose turn it is has a live
  // microphone, and not while the assistant is working or talking. Before and after, everyone can talk.
  const inStandup = room?.phase === "running";
  const hasFloor =
    !inStandup || Boolean(room?.you.your_turn && !room.busy && !sending);
  const micLive =
    micAvailable && hasFloor && !muted && !speaking && !announcing;
  quietMic.current = !micLive;
  typingRef.current = typedReply.trim().length > 0;

  // Spoken by the browser itself, so it starts at once and needs no server.
  // The assistant's next line, and so the microphone, waits for this and anything already being waited for.
  function hold(wait: Promise<unknown>) {
    setNotices((n) => n + 1);
    announcement = Promise.all([announcement, wait]).then(() =>
      setNotices((n) => n - 1),
    );
  }

  function announce(text: string) {
    hold(browserSay(text, true));
  }

  // 3, 2, 1, Start, then it goes away.
  useEffect(() => {
    if (!countdown) return;
    const wait = window.setTimeout(
      () =>
        setCountdown(
          countdown.n > 0 ? { ...countdown, n: countdown.n - 1 } : null,
        ),
      countdown.n > 0 ? 1000 : 700,
    );
    return () => window.clearTimeout(wait);
  }, [countdown]);

  // Say why there is a wait, but only when Jira really is slow, and in words that fit what it is doing.
  const slowStep = room?.busy
    ? room.steps?.find((s) => s.seconds === null && SLOW_STEP.test(s.text))
    : undefined;
  const searching = Boolean(slowStep);
  useEffect(() => {
    if (!room?.busy) waitSaid.current = false;
  }, [room?.busy]);
  useEffect(() => {
    if (!searching || speaking || waitSaid.current) return;
    const lines = slowStep!.text.startsWith("Looking up")
      ? [
          "Let me check that ticket.",
          "One second, opening it.",
          "Checking that one now.",
        ]
      : [
          "One moment, getting your tickets.",
          "Just a second.",
          "Bear with me a moment.",
        ];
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
      if (
        ws?.readyState === WebSocket.OPEN &&
        ws.bufferedAmount < voice.maxUnsent
      )
        ws.send(frame);
    },
    micLive,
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
      const level = Math.sqrt(
        samples.reduce((sum, s) => sum + s * s, 0) / samples.length,
      );
      const now = Date.now();
      if (level > LOUDNESS && !quietMic.current) heardAt = now;
      const on = now - heardAt < 500 && !quietMic.current; // stays lit between words
      setTalking(on);
      if (
        on &&
        now - toldAt > 900 &&
        socket.current?.readyState === WebSocket.OPEN
      ) {
        toldAt = now;
        socket.current.send(JSON.stringify({ type: "talking" }));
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
    setNoResponseSec(null);
    const active = recorder.current;
    recorder.current = null;
    if (!active || active.state === "inactive") return;
    if (!send) active.onstop = null;
    active.stop();
  }

  function leave() {
    const leaving = tokenRef.current;
    tokenRef.current = "";
    stopRecording(false);
    stopSpeaking();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audio.current?.close();
    audio.current = null;
    if (leaving)
      void call("/api/room/leave", leaving, { method: "POST" }).catch(
        () => undefined,
      );
    setToken("");
    setRoom(null);
    setSpeaking(false);
    setSending(false);
    setPlayed(0);
    startedSeq.current = 0;
    announcedSpeaker.current = "";
    knownMembers.current = null;
    setCountdown(null);
    setNoResponseSec(null);
    setTypedReply("");
    setMicAvailable(true);
    setMicNotice(null);
    setGreeting(false);
    greetNext.current = false;
  }

  const refresh = useCallback(async () => {
    const current = tokenRef.current;
    if (!current) return;
    try {
      const view = await call<RoomView>("/api/room", current);
      if (current === tokenRef.current) setRoom(view);
    } catch (e) {
      if (
        current === tokenRef.current &&
        (e as { status?: number }).status === 401
      ) {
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
      const ws = new WebSocket(
        `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws/room`,
      );
      socket.current = ws;
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        ws.send(JSON.stringify({ token }));
        ws.send(
          JSON.stringify({ type: "muted", muted: muted || !micAvailable }),
        );
      };
      ws.onmessage = (event) => {
        if (token !== tokenRef.current) return;
        if (event.data instanceof ArrayBuffer) return voice.onAudio(event.data);
        const message = JSON.parse(event.data);
        if (message.type === "room") setRoom(message.room);
        else if (message.type === "gone") {
          leave();
          setError("You are no longer in the room. Please join again.");
        }
      };
      ws.onclose = () => {
        if (!stopped) again = window.setTimeout(connect, 2000);
      };
    };
    connect();
    // Free the name at once when the tab is closed or reloaded.
    const bye = () =>
      void fetch("/api/room/leave", {
        method: "POST",
        headers: { "X-Room-Token": token },
        keepalive: true,
      });
    window.addEventListener("pagehide", bye);
    return () => {
      stopped = true;
      window.clearTimeout(again);
      socket.current?.close();
      socket.current = null;
      window.removeEventListener("pagehide", bye);
    };
  }, [token]);

  // Let everyone in the room see when you mute or unmute.
  useEffect(() => {
    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(
        JSON.stringify({ type: "muted", muted: muted || !micAvailable }),
      );
    }
  }, [muted, micAvailable]);

  // Play a cute chime whenever a new participant joins the room.
  const memberKey = room?.members.map((m) => m.name).join("|") ?? "";
  useEffect(() => {
    if (!room) return;
    const current = new Set(room.members.map((m) => m.name));
    const prev = knownMembers.current;
    if (prev !== null) {
      const hasNewJoiner = room.members.some((m) => !prev.has(m.name));
      if (hasNewJoiner) {
        playJoinChime(audio.current);
        setGreeting(true);
      }
    } else {
      setGreeting(true); // you have just come in
    }
    knownMembers.current = current;
  }, [memberKey]);

  // Tell everyone when the turn passes. The server says who is next before their greeting is ready.
  // (Declared before the effect below, so the notice comes before the assistant's line.)
  useEffect(() => {
    const next = room?.speaker ?? "";
    if (next && next !== announcedSpeaker.current) {
      stopSpeaking(); // anything still being said belongs to the previous turn
      announce(
        next === room?.you.name
          ? `${next}, it is your turn.`
          : `Now it is ${next}'s turn.`,
      );
      setCountdown({ name: next, n: 3 });
      greetNext.current = true;
      hold(new Promise((resolve) => window.setTimeout(resolve, 3700))); // as long as the countdown shows
    }
    announcedSpeaker.current = next;
  }, [room?.speaker]);

  // Wave as the assistant starts talking to the next person.
  useEffect(() => {
    if (!speaking || announcing || !greetNext.current) return;
    greetNext.current = false;
    setGreeting(true);
  }, [speaking, announcing]);

  useEffect(() => {
    if (!greeting) return;
    const wait = window.setTimeout(() => setGreeting(false), GREETING_MS);
    return () => window.clearTimeout(wait);
  }, [greeting]);

  // Play each new line from the assistant once.
  useEffect(() => {
    if (!room || !room.seq || !room.line || room.seq === startedSeq.current)
      return;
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
    if (room?.phase !== "done" || speaking || announcing || played !== room.seq)
      return;
    leave();
    setError("The call has ended. Thank you.");
  }, [room?.phase, speaking, announcing, played]);

  // Open the microphone only on your own turn, after the assistant has finished.
  const myTurn = Boolean(
    room &&
    room.phase === "running" &&
    room.you.your_turn &&
    !room.busy &&
    !speaking &&
    !announcing &&
    !sending &&
    played === room.seq,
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
    // Only the question itself, in the assistant's usual voice, not the remarks before it.
    const question = line.current
      .join(" ")
      .split(/(?<=[.?!])\s+/)
      .pop()!;
    void say(audio.current, tokenRef.current, [question]).then(() => {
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
      if (typingRef.current) {
        quietSince = Date.now();
        setNoResponseSec((prev) => (prev === null ? prev : null));
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      const level = Math.sqrt(
        samples.reduce((sum, s) => sum + s * s, 0) / samples.length,
      );
      if (level > LOUDNESS) {
        spoke = true;
        quietSince = Date.now();
        setNoResponseSec((prev) => (prev === null ? prev : null));
      } else if (spoke && Date.now() - quietSince > SILENCE_MS) {
        setNoResponseSec(null);
        stopRecording(true);
      } else if (!spoke && !quietMic.current && repeats.current < MAX_REPEATS) {
        const remainingMs = NO_ANSWER_MS - (Date.now() - quietSince);
        if (remainingMs <= 0) {
          setNoResponseSec(null);
          askAgain();
        } else if (remainingMs <= NO_ANSWER_COUNTDOWN_S * 1000) {
          const secs = Math.ceil(remainingMs / 1000);
          setNoResponseSec((prev) => (prev === secs ? prev : secs));
        } else {
          setNoResponseSec((prev) => (prev === null ? prev : null));
        }
      } else {
        setNoResponseSec((prev) => (prev === null ? prev : null));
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
        "/api/room/listen",
        tokenRef.current,
        {
          method: "POST",
          // The same id on every try, so the server counts this answer once.
          headers: {
            "Content-Type": clip.type || "audio/webm",
            "X-Clip-Id": `${clientId}-${Date.now()}`,
          },
          body: clip,
        },
        // Safe to repeat (same id), so a lost request is not waited on for long.
        { tries: 6, timeoutMs: 8000, alsoRetry: [423] },
      );
      heard = answer.heard;
      if (answer.room) setRoom(answer.room);
      setError(null);
    } catch (e) {
      // 409: the turn moved on (for example, the host skipped) before this answer arrived.
      const late = (e as { status?: number }).status === 409;
      setError(
        late
          ? "Your answer arrived after your turn had ended."
          : `${(e as Error).message} Please say that again.`,
      );
    }
    if (!heard) await refresh(); // an answer that arrived brings the new line with it
    setSending(false);
    // Nothing was understood, or it never got through: ask again (unless the standup has moved on).
    if (!heard && startedSeq.current === seq) askAgain();
    setRetry((n) => n + 1);
  }

  const canDraftText = Boolean(
    room && room.phase === "running" && room.you.your_turn,
  );
  const canSendText = Boolean(
    canDraftText && !room?.busy && !speaking && !announcing && !sending,
  );

  async function sendText() {
    const text = typedReply.trim();
    if (!text || !canSendText || !tokenRef.current) return;
    stopRecording(false);
    setSending(true);
    setTypedReply("");
    setError(null);
    try {
      const answer = await call<{ heard: boolean; room?: RoomView }>(
        "/api/room/text",
        tokenRef.current,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Clip-Id": `${clientId}-txt-${Date.now()}`,
          },
          body: JSON.stringify({ text }),
        },
        { tries: 4, timeoutMs: 10000, alsoRetry: [423] },
      );
      if (answer.room) setRoom(answer.room);
    } catch (e) {
      const late = (e as { status?: number }).status === 409;
      if (!late) setTypedReply(text);
      setError(
        late
          ? "Your reply arrived after your turn had ended."
          : `${(e as Error).message} Please try sending again.`,
      );
      await refresh();
    }
    setSending(false);
    setRetry((n) => n + 1);
  }

  async function join() {
    setError(null);
    setMicNotice(null);
    setJoining(true);
    // Phones only let the browser's own voice speak later if it is first used straight from a tap.
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(""));
    try {
      let hasMic = true;
      try {
        stream.current = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
      } catch {
        stream.current = null;
        hasMic = false;
      }
      audio.current = new AudioContext();
      void audio.current.resume(); // allowed here, straight after the click on Join
      const res = await fetchRetry(
        "/api/room/join",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            participant_id: personId,
            password,
            client_id: clientId,
            room: roomName,
          }),
        },
        // Joining is safe to repeat, so give up on an unanswered try quickly.
        { tries: 6, timeoutMs: 4000 },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      tokenRef.current = data.token;
      setMicAvailable(hasMic);
      setMuted(!hasMic);
      if (!hasMic)
        setMicNotice(
          "Microphone unavailable — you can still type your replies in the Captions panel.",
        );
      setToken(data.token);
    } catch (e) {
      leave();
      setError((e as Error).message);
    }
    setJoining(false);
  }

  async function hostAction(action: "start" | "skip") {
    setError(null);
    setActing(action);
    try {
      // Start is safe to repeat (a second one is refused); Skip is not, as it could skip two people.
      const retry =
        action === "start"
          ? { tries: 3, timeoutMs: 30000 }
          : { tries: 1, timeoutMs: 30000 };
      setRoom(
        await call<RoomView>(
          `/api/room/${action}`,
          tokenRef.current,
          { method: "POST" },
          retry,
        ),
      );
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
  let status = "Joining…";
  if (room) {
    if (room.busy || sending) status = "Got it. Assistant is thinking…";
    else if (speaking) status = "Assistant is speaking";
    else if (room.phase === "done") status = "Standup complete. Thank you.";
    else if (room.phase === "waiting")
      status = room.you.host
        ? "You are the host. Press Start standup when everyone has joined."
        : host
          ? `Waiting for ${host} to start the standup`
          : "Waiting for the host to join";
    else
      status = room.you.your_turn
        ? micAvailable && !muted
          ? "Your turn — speak or type below"
          : "Your turn — type your reply below"
        : `${room.speaker}'s turn — your mic is off`;
  }

  const statusTone =
    room?.phase === "running" && room.you.your_turn && !room.busy && !speaking
      ? "turn"
      : room?.busy || sending || speaking
        ? "ai"
        : "default";

  const working = Boolean(room?.busy || sending);
  let mood: MascotMood = "idle";
  if (room?.phase === "done") mood = "celebrating";
  else if (working)
    mood = room?.steps?.some(
      (s) => s.seconds === null && SLOW_STEP.test(s.text),
    )
      ? "searching"
      : "thinking";
  else if (greeting) mood = "greeting";
  else if (speaking)
    mood = room?.line.trim().endsWith("?") ? "asking" : "speaking";
  else if (noResponseSec !== null) mood = "asking";
  else if (room?.phase === "running") mood = "listening";
  else if (room && !host) mood = "sleeping";

  const moodLabels: Record<MascotMood, string> = {
    idle: "Ready",
    greeting: "Saying hello",
    speaking: "Speaking",
    asking: "Asking",
    listening: "Listening",
    thinking: "Thinking…",
    searching: "Searching Jira…",
    celebrating: "All done",
    sleeping: "Waiting for host",
  };
  const assistantBadges: TileBadge[] = [
    !speaking && !working && noResponseSec !== null
      ? { label: `Stepping in: ${noResponseSec}s`, tone: "ai" }
      : {
          label: moodLabels[mood],
          tone: mood === "idle" || mood === "sleeping" ? "muted" : "ai",
        },
  ];

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        sx={{
          minHeight: "100vh",
          bgcolor: "#090d16",
          backgroundImage:
            "radial-gradient(ellipse 80% 50% at 50% -20%, rgba(124, 58, 237, 0.16), transparent), radial-gradient(ellipse 60% 40% at 100% 100%, rgba(14, 165, 233, 0.08), transparent)",
          color: "#f8fafc",
          display: "flex",
          flexDirection: "column",
          px: { xs: 2, md: 3 },
          py: 2,
          gap: 2,
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          flexWrap="wrap"
          gap={1.5}
          sx={{
            pb: 1.5,
            borderBottom: "1px solid rgba(148, 163, 184, 0.12)",
          }}
        >
          <Stack direction="row" spacing={1.25} alignItems="center">
            <Avatar
              src="/mascot/idle.png"
              alt="DSA"
              sx={{
                width: 52,
                height: 52,
                bgcolor: "#1e1b4b",
                border: "1.5px solid rgba(124, 58, 237, 0.5)",
                "& img": {
                  objectFit: "contain",
                  transform: "scale(1.18)",
                },
              }}
            />
            <Box>
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography
                  variant="h6"
                  sx={{ fontWeight: 700, lineHeight: 1.2 }}
                >
                  DSA Standup Room
                </Typography>
                {roomName && (
                  <Chip
                    label={roomName}
                    size="small"
                    sx={{
                      height: 22,
                      fontSize: "0.72rem",
                      fontWeight: 600,
                      bgcolor: alpha(ASSISTANT_COLOR, 0.2),
                      color: "#ddd6fe",
                      border: `1px solid ${alpha(ASSISTANT_COLOR, 0.4)}`,
                    }}
                  />
                )}
              </Stack>
              <Typography variant="caption" sx={{ color: "#94a3b8" }}>
                AI-facilitated daily standup
              </Typography>
            </Box>
          </Stack>

          {room && (
            <Stack direction="row" spacing={1} alignItems="center">
              <Chip
                icon={<GroupsOutlinedIcon sx={{ fontSize: 15 }} />}
                label={`${room.members.length} ${room.members.length === 1 ? "participant" : "participants"}`}
                size="small"
                sx={{ bgcolor: "rgba(148, 163, 184, 0.12)", color: "#e2e8f0" }}
              />
              <Chip
                label={
                  room.phase === "running"
                    ? "Live"
                    : room.phase === "done"
                      ? "Completed"
                      : "Waiting"
                }
                size="small"
                sx={{
                  fontWeight: 700,
                  ...(room.phase === "running"
                    ? {
                        bgcolor: alpha("#10b981", 0.2),
                        color: "#6ee7b7",
                        border: `1px solid ${alpha("#10b981", 0.4)}`,
                      }
                    : room.phase === "done"
                      ? {
                          bgcolor: alpha("#38bdf8", 0.18),
                          color: "#7dd3fc",
                          border: `1px solid ${alpha("#38bdf8", 0.35)}`,
                        }
                      : {
                          bgcolor: alpha("#f59e0b", 0.18),
                          color: "#fcd34d",
                          border: `1px solid ${alpha("#f59e0b", 0.35)}`,
                        }),
                }}
              />
            </Stack>
          )}
        </Stack>

        {error && (
          <Alert
            severity="error"
            onClose={() => setError(null)}
            sx={{ maxWidth: 720, mx: "auto", width: "100%" }}
          >
            {error}
          </Alert>
        )}
        {token && micNotice && (
          <Alert
            severity="info"
            onClose={() => setMicNotice(null)}
            sx={{ maxWidth: 720, mx: "auto", width: "100%" }}
          >
            {micNotice}
          </Alert>
        )}

        {countdown && (
          <Backdrop
            open
            sx={{
              zIndex: 20,
              flexDirection: "column",
              gap: 2,
              bgcolor: "rgba(9, 13, 22, 0.88)",
              backdropFilter: "blur(10px)",
              textAlign: "center",
              p: 2,
            }}
          >
            <Chip
              label={
                countdown.name === room?.you.name ? "Your turn next" : "Up next"
              }
              sx={{
                bgcolor: colorOf(countdown.name),
                color: "#fff",
                fontWeight: 700,
                px: 1,
              }}
            />
            <Typography variant="h4" fontWeight={800} role="status">
              {countdown.name === room?.you.name
                ? `${countdown.name}, your turn`
                : `${countdown.name}'s turn`}
            </Typography>
            <Typography
              sx={{
                fontSize: { xs: 96, sm: 132 },
                fontWeight: 800,
                lineHeight: 1,
                color: "#fff",
                textShadow: `0 0 40px ${alpha(colorOf(countdown.name), 0.75)}`,
              }}
            >
              {countdown.n || "Start"}
            </Typography>
          </Backdrop>
        )}

        {!token ? (
          <Box
            sx={{
              position: "relative",
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "100%",
              overflow: "hidden",
            }}
          >
            <CyclingMascot size={360} />

            <Paper
              elevation={0}
              sx={{
                position: "relative",
                zIndex: 1,
                m: "auto",
                p: { xs: 3, sm: 4 },
                width: "100%",
                maxWidth: 440,
                borderRadius: 4,
                bgcolor: "rgba(17, 24, 39, 0.85)",
                backdropFilter: "blur(14px)",
                border: "1px solid rgba(148, 163, 184, 0.16)",
                boxShadow: "0 24px 60px -20px rgba(0, 0, 0, 0.75)",
              }}
            >
              <Stack spacing={2.5}>
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <Box
                    sx={{
                      p: 0.5,
                      borderRadius: "50%",
                      background:
                        "linear-gradient(135deg, #7c3aed 0%, #38bdf8 100%)",
                    }}
                  >
                    <Avatar
                      src="/mascot/idle.png"
                      alt="DSA"
                      sx={{
                        width: 64,
                        height: 64,
                        bgcolor: "#0f172a",
                        "& img": {
                          objectFit: "contain",
                          transform: "scale(1.16)",
                        },
                      }}
                    />
                  </Box>
                <Box>
                  <Typography variant="h6" fontWeight={700}>
                    Join the team standup
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Pick your name to enter the voice room
                  </Typography>
                </Box>
              </Stack>

              <TextField
                select
                fullWidth
                label="Your name"
                value={personId}
                onChange={(e) => setPersonId(Number(e.target.value))}
              >
                {people.map((p, idx) => (
                  <MenuItem key={p.id} value={p.id}>
                    <Stack direction="row" spacing={1.25} alignItems="center">
                      <Box
                        sx={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          bgcolor: PERSON_COLORS[idx % PERSON_COLORS.length],
                          flexShrink: 0,
                        }}
                      />
                      <span>{p.display_name}</span>
                    </Stack>
                  </MenuItem>
                ))}
              </TextField>

              {needsPassword && (
                <TextField
                  fullWidth
                  type="password"
                  label="Room code or password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}

              <Box
                sx={{
                  p: 1.75,
                  borderRadius: 2.5,
                  bgcolor: "rgba(15, 23, 42, 0.72)",
                  border: "1px solid rgba(148, 163, 184, 0.14)",
                }}
              >
                <Typography
                  variant="overline"
                  sx={{
                    display: "block",
                    mb: 1.25,
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "#94a3b8",
                    lineHeight: 1,
                  }}
                >
                  How this standup works
                </Typography>
                <Stack spacing={1.25}>
                  {[
                    {
                      icon: <MicIcon sx={{ fontSize: 16 }} />,
                      color: "#6366f1",
                      title: "Voice & turns",
                      body: "Everyone hears you before & after; during the standup, only on your turn (or reply by text).",
                    },
                    {
                      icon: <AutoAwesomeIcon sx={{ fontSize: 16 }} />,
                      color: "#8b5cf6",
                      title: "AI assistant & live captions",
                      body: "Your answers are sent to AI for transcription and shown as live captions to the room.",
                    },
                    {
                      icon: <DescriptionOutlinedIcon sx={{ fontSize: 16 }} />,
                      color: "#38bdf8",
                      title: "Saved standup report",
                      body: "Your work updates are summarised and saved in the report for the organiser.",
                    },
                    {
                      icon: <HeadphonesOutlinedIcon sx={{ fontSize: 16 }} />,
                      color: "#10b981",
                      title: "Use headphones if you can",
                      body: "Keeps audio crisp and prevents echo while the assistant speaks.",
                    },
                  ].map((item) => (
                    <Stack
                      key={item.title}
                      direction="row"
                      spacing={1.25}
                      alignItems="flex-start"
                    >
                      <Box
                        sx={{
                          width: 28,
                          height: 28,
                          borderRadius: 1.5,
                          flexShrink: 0,
                          mt: 0.15,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          bgcolor: alpha(item.color, 0.16),
                          border: `1px solid ${alpha(item.color, 0.32)}`,
                          color: item.color,
                        }}
                      >
                        {item.icon}
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography
                          variant="caption"
                          sx={{
                            display: "block",
                            fontWeight: 700,
                            color: "#e2e8f0",
                            lineHeight: 1.3,
                          }}
                        >
                          {item.title}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{
                            display: "block",
                            color: "#94a3b8",
                            lineHeight: 1.45,
                          }}
                        >
                          {item.body}
                        </Typography>
                      </Box>
                    </Stack>
                  ))}
                </Stack>
              </Box>

              <Button
                variant="contained"
                size="large"
                onClick={() => void join()}
                loading={joining}
                loadingPosition="start"
                disabled={!personId || (needsPassword && !password)}
                sx={{ py: 1.25, fontWeight: 700 }}
              >
                {joining ? "Joining…" : "Join now"}
              </Button>

              {joining && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  align="center"
                >
                  If this takes more than a few seconds, the connection is
                  dropping requests. It keeps trying by itself.
                </Typography>
              )}
            </Stack>
          </Paper>
          </Box>
        ) : (
          <>
            <Stack spacing={1} alignItems="center">
              <Box
                role="status"
                sx={{
                  px: 2.5,
                  py: 0.9,
                  borderRadius: 99,
                  fontWeight: 700,
                  fontSize: "0.92rem",
                  textAlign: "center",
                  border: "1px solid",
                  ...(statusTone === "turn"
                    ? {
                        bgcolor: alpha("#10b981", 0.16),
                        borderColor: alpha("#10b981", 0.45),
                        color: "#a7f3d0",
                      }
                    : statusTone === "ai"
                      ? {
                          bgcolor: alpha(ASSISTANT_COLOR, 0.18),
                          borderColor: alpha(ASSISTANT_COLOR, 0.45),
                          color: "#ede9fe",
                        }
                      : {
                          bgcolor: "rgba(17, 24, 39, 0.85)",
                          borderColor: "rgba(148, 163, 184, 0.18)",
                          color: "#e2e8f0",
                        }),
                }}
              >
                {status}
              </Box>
              {noResponseSec !== null && (
                <Stack
                  direction="row"
                  spacing={1.25}
                  alignItems="center"
                  role="timer"
                  aria-live="polite"
                  sx={{
                    px: 2,
                    py: 0.75,
                    borderRadius: 99,
                    bgcolor: alpha(ASSISTANT_COLOR, 0.22),
                    border: `1px solid ${alpha(ASSISTANT_COLOR, 0.55)}`,
                    color: "#f5f3ff",
                    boxShadow: `0 0 24px -6px ${alpha(ASSISTANT_COLOR, 0.65)}`,
                  }}
                >
                  <AutoAwesomeIcon sx={{ fontSize: 16, color: "#c4b5fd" }} />
                  <Typography variant="body2" fontWeight={600}>
                    No response — Assistant taking turn in
                  </Typography>
                  <Box
                    sx={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      bgcolor: ASSISTANT_COLOR,
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: "0.95rem",
                    }}
                  >
                    {noResponseSec}
                  </Box>
                </Stack>
              )}
              <Steps
                steps={[
                  // Until the server has the recording, the only step is the upload.
                  ...(sending && !room?.busy
                    ? [{ text: "Sending your answer", seconds: null }]
                    : (room?.steps ?? [])),
                  ...(speaking
                    ? [{ text: "Assistant is speaking", seconds: null }]
                    : []),
                ]}
              />
            </Stack>

            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={2.5}
              flex={1}
              sx={{ minHeight: 0 }}
            >
              <Box
                sx={{
                  flex: 2,
                  display: "grid",
                  gap: 2.5,
                  alignContent: "start",
                  justifyContent: { xs: "stretch", sm: "center" },
                  gridTemplateColumns: {
                    xs: "repeat(auto-fit, minmax(220px, 1fr))",
                    sm: "repeat(auto-fill, minmax(250px, 290px))",
                  },
                }}
              >
                <Tile
                  name="Assistant"
                  color={ASSISTANT_COLOR}
                  isAssistant
                  active={speaking}
                  mood={mood}
                  highlight={Boolean(
                    room?.busy || sending || noResponseSec !== null,
                  )}
                  badges={assistantBadges}
                />
                {room?.members.map((m) => {
                  const me = m.name === room.you.name;
                  const turn = room.speaker === m.name;
                  const memberMuted = me
                    ? muted || !micAvailable
                    : Boolean(m.muted);
                  const badges: TileBadge[] = [
                    ...(me ? [{ label: "You" }] : []),
                    ...(m.host ? [{ label: "Host" }] : []),
                    ...(turn
                      ? [
                          {
                            label: me ? "Your turn" : "Their turn",
                            tone: "turn" as const,
                          },
                        ]
                      : []),
                    ...(memberMuted
                      ? [{ label: "Muted", tone: "muted" as const }]
                      : []),
                    ...(!memberMuted && (me ? !micLive : inStandup && !turn)
                      ? [{ label: "Mic off", tone: "muted" as const }]
                      : []),
                  ];
                  return (
                    <Tile
                      key={m.name}
                      name={m.name}
                      color={colorOf(m.name)}
                      active={me ? talking : m.talking}
                      highlight={turn}
                      isMuted={memberMuted}
                      badges={badges}
                    />
                  );
                })}
              </Box>

              <Paper
                elevation={0}
                sx={{
                  flex: 1.25,
                  minWidth: { md: 360 },
                  maxWidth: { md: 480 },
                  display: "flex",
                  flexDirection: "column",
                  borderRadius: 4,
                  bgcolor: "#111827",
                  border: "1px solid rgba(148, 163, 184, 0.14)",
                  maxHeight: { xs: "55vh", md: "74vh" },
                  overflow: "hidden",
                }}
              >
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{
                    px: 2.25,
                    py: 1.5,
                    borderBottom: "1px solid rgba(148, 163, 184, 0.12)",
                    bgcolor: "rgba(15, 23, 42, 0.65)",
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center">
                    <SubtitlesOutlinedIcon
                      sx={{ fontSize: 18, color: "#a78bfa" }}
                    />
                    <Typography variant="subtitle2" fontWeight={700}>
                      Captions
                    </Typography>
                  </Stack>
                  <Chip
                    label={room?.captions.length ?? 0}
                    size="small"
                    sx={{
                      height: 20,
                      fontSize: "0.7rem",
                      bgcolor: "rgba(148, 163, 184, 0.14)",
                      color: "#cbd5e1",
                    }}
                  />
                </Stack>

                <Box
                  sx={{
                    p: 2.25,
                    overflowY: "auto",
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    gap: 1.75,
                  }}
                >
                  {!room?.captions.length ? (
                    <Typography
                      variant="body2"
                      sx={{
                        color: "#64748b",
                        m: "auto",
                        textAlign: "center",
                        py: 4,
                      }}
                    >
                      Live captions will appear here as each speaker talks.
                    </Typography>
                  ) : (
                    room.captions.map((c, i) => {
                      const speakerColor = colorOf(c.who);
                      return (
                        <Box
                          key={i}
                          sx={{
                            pl: 1.75,
                            py: 1.25,
                            pr: 1.5,
                            borderLeft: `3px solid ${speakerColor}`,
                            borderRadius: "0 12px 12px 0",
                            bgcolor: alpha(speakerColor, 0.1),
                          }}
                        >
                          <Chip
                            label={c.who}
                            size="small"
                            sx={{
                              backgroundColor: speakerColor,
                              color: "#fff",
                              fontWeight: 700,
                              fontSize: "0.75rem",
                              height: 24,
                              mb: 0.75,
                            }}
                          />
                          <Typography
                            variant="body2"
                            sx={{
                              color: "#f1f5f9",
                              fontSize: "0.92rem",
                              lineHeight: 1.65,
                            }}
                          >
                            {c.text}
                          </Typography>
                        </Box>
                      );
                    })
                  )}
                  <div ref={captionsEndRef} />
                </Box>

                <Box
                  component="form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendText();
                  }}
                  sx={{
                    p: 1.25,
                    borderTop: "1px solid rgba(148, 163, 184, 0.12)",
                    bgcolor: "rgba(15, 23, 42, 0.75)",
                    display: "flex",
                    alignItems: "flex-end",
                    gap: 1,
                  }}
                >
                  <TextField
                    fullWidth
                    size="small"
                    multiline
                    maxRows={3}
                    value={typedReply}
                    onChange={(e) => setTypedReply(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendText();
                      }
                    }}
                    disabled={!canDraftText || sending}
                    placeholder={
                      canSendText
                        ? "Type your reply… (Enter to send)"
                        : canDraftText
                          ? "Draft your reply… (send unlocks when assistant finishes)"
                          : room?.phase === "running"
                            ? `Waiting for ${room.speaker}'s turn…`
                            : room?.phase === "done"
                              ? "Standup complete"
                              : "Start the standup to reply by voice or text"
                    }
                    inputProps={{
                      "aria-label": "Type your reply to the assistant",
                      maxLength: 2000,
                    }}
                    sx={{
                      "& .MuiOutlinedInput-root": {
                        fontSize: "0.84rem",
                        borderRadius: 2.5,
                      },
                    }}
                  />
                  <IconButton
                    type="submit"
                    aria-label="Send reply"
                    disabled={!canSendText || !typedReply.trim()}
                    sx={{
                      width: 38,
                      height: 38,
                      flexShrink: 0,
                      borderRadius: 2.5,
                      bgcolor:
                        canSendText && typedReply.trim()
                          ? ASSISTANT_COLOR
                          : "rgba(148, 163, 184, 0.12)",
                      color: "#fff",
                      "&:hover": { bgcolor: "#6d28d9" },
                      "&.Mui-disabled": {
                        color: "rgba(148, 163, 184, 0.4)",
                        bgcolor: "rgba(148, 163, 184, 0.08)",
                      },
                    }}
                  >
                    {sending ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <SendRoundedIcon sx={{ fontSize: 18 }} />
                    )}
                  </IconButton>
                </Box>
              </Paper>
            </Stack>

            <Box
              sx={{
                position: "sticky",
                bottom: 12,
                zIndex: 5,
                display: "flex",
                justifyContent: "center",
                pt: 1,
              }}
            >
              <Stack
                direction="row"
                spacing={1.25}
                flexWrap="wrap"
                justifyContent="center"
                useFlexGap
                sx={{
                  px: 2,
                  py: 1.25,
                  borderRadius: 99,
                  bgcolor: "rgba(15, 23, 42, 0.88)",
                  backdropFilter: "blur(14px)",
                  border: "1px solid rgba(148, 163, 184, 0.18)",
                  boxShadow: "0 16px 40px -12px rgba(0, 0, 0, 0.8)",
                }}
              >
                {room?.you.host && room.phase !== "running" && (
                  <Button
                    variant="contained"
                    color="success"
                    startIcon={<PlayArrowIcon />}
                    loading={acting === "start"}
                    loadingPosition="start"
                    disabled={room.busy || acting !== null}
                    onClick={() => void hostAction("start")}
                    sx={{ borderRadius: 99 }}
                  >
                    Start standup
                  </Button>
                )}
                {room?.you.host && room.phase === "running" && (
                  <Button
                    variant="outlined"
                    color="inherit"
                    startIcon={<SkipNextIcon />}
                    loading={acting === "skip"}
                    loadingPosition="start"
                    disabled={room.busy || acting !== null}
                    onClick={() => void hostAction("skip")}
                    sx={{ borderRadius: 99 }}
                  >
                    Skip person
                  </Button>
                )}
                <Button
                  variant="outlined"
                  color="inherit"
                  startIcon={
                    !micAvailable || muted || !micLive ? (
                      <MicOffIcon />
                    ) : (
                      <MicIcon />
                    )
                  }
                  onClick={toggleMute}
                  disabled={
                    !micAvailable || (inStandup && !room?.you.your_turn)
                  }
                  sx={{ borderRadius: 99 }}
                >
                  {!micAvailable
                    ? "No mic (text mode)"
                    : inStandup && !room?.you.your_turn
                      ? "Mic off (not your turn)"
                      : muted
                        ? "Unmute"
                        : "Mute"}
                </Button>
                <Button
                  variant="contained"
                  startIcon={<CheckIcon />}
                  loading={sending}
                  loadingPosition="start"
                  disabled={!recording}
                  onClick={() => stopRecording(true)}
                  sx={{ borderRadius: 99 }}
                >
                  {sending ? "Sending…" : "I'm done"}
                </Button>
                <Button
                  variant="contained"
                  color="error"
                  startIcon={<CallEndIcon />}
                  onClick={leave}
                  sx={{ borderRadius: 99 }}
                >
                  Leave
                </Button>
              </Stack>
            </Box>
          </>
        )}
      </Box>
    </ThemeProvider>
  );
}
