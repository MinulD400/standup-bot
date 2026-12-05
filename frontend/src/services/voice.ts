// Live voice between the people in the room. Each browser sends its microphone sound to the server over
// the room's WebSocket, and the server passes it to everyone else without storing it. This works
// wherever the room itself works, including networks that block direct browser-to-browser calls.
import { useCallback, useEffect, useRef } from 'react';

const RATE = 16000; // samples a second: clear enough for speech
const FRAME = 640; // 40 ms of sound in each message
const ID_LENGTH = 12; // each incoming message starts with the speaker's id
const QUIET = 0.005; // below this level nothing is sent
const HANGOVER = 12; // frames still sent after the last sound, so word endings are kept
const CUSHION = 0.15; // seconds held back to ride out uneven arrival
const MAX_LAG = 0.8; // seconds waiting to play before new sound is dropped to catch up
const MAX_UNSENT = 16000; // bytes stuck in the socket before new sound is dropped

// Runs on the audio thread: lowers the sample rate and cuts the sound into frames.
const WORKLET = `
registerProcessor('mic-frames', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / ${RATE};
    this.frame = new Float32Array(${FRAME});
    this.filled = 0; this.sum = 0; this.count = 0; this.position = 0;
  }
  process(inputs) {
    for (const sample of inputs[0][0] || []) {
      this.sum += sample; this.count += 1; this.position += 1;
      if (this.position < this.step) continue;
      this.position -= this.step;
      this.frame[this.filled++] = this.sum / this.count;
      this.sum = 0; this.count = 0;
      if (this.filled === ${FRAME}) { this.port.postMessage(this.frame.slice()); this.filled = 0; }
    }
    return true;
  }
});`;

// Mu-law: the telephone way of fitting each sample into one byte.
function encode(sample: number): number {
  const clipped = Math.max(-1, Math.min(1, sample));
  const size = Math.log1p(255 * Math.abs(clipped)) / Math.log(256);
  return (clipped < 0 ? 128 : 0) | Math.round(size * 127);
}

const DECODED = Float32Array.from({ length: 256 }, (_, byte) => {
  const size = Math.expm1(((byte & 127) / 127) * Math.log(256)) / 255;
  return byte & 128 ? -size : size;
});

export function useVoice(
  token: string,
  microphone: { current: MediaStream | null },
  context: { current: AudioContext | null },
  send: (frame: Uint8Array<ArrayBuffer>) => void,
  micOpen: boolean
) {
  const open = useRef(micOpen);
  const sender = useRef(send);
  const due = useRef(new Map<string, number>()); // speaker id -> when their next piece starts

  open.current = micOpen;
  sender.current = send;

  useEffect(() => {
    const ctx = context.current;
    const stream = microphone.current;
    if (!token || !ctx || !stream) return;
    let stopped = false;
    let source: MediaStreamAudioSourceNode | undefined;
    let node: AudioWorkletNode | undefined;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));

    let before: Uint8Array<ArrayBuffer> | null = null; // the last quiet frame, so word beginnings are kept
    let hang = 0;
    const take = (samples: Float32Array) => {
      if (!open.current) {
        before = null;
        hang = 0;
        return;
      }
      const level = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
      const frame = Uint8Array.from(samples, encode);
      if (level > QUIET) hang = HANGOVER;
      else if (hang > 0) hang -= 1;
      if (!hang) {
        before = frame;
        return;
      }
      if (before) sender.current(before);
      before = null;
      sender.current(frame);
    };

    void ctx.audioWorklet
      .addModule(url)
      .then(() => {
        if (stopped) return;
        source = ctx.createMediaStreamSource(stream);
        node = new AudioWorkletNode(ctx, 'mic-frames');
        node.port.onmessage = (e: MessageEvent<Float32Array>) => take(e.data);
        source.connect(node);
        node.connect(ctx.destination); // keeps it running; it puts out silence
      })
      .catch((e) => console.error('Could not start sending your voice', e))
      .finally(() => URL.revokeObjectURL(url));

    return () => {
      stopped = true;
      if (node) node.port.onmessage = null;
      source?.disconnect();
      node?.disconnect();
      due.current.clear();
    };
  }, [token, microphone, context]);

  // Play a piece of someone's voice straight after their previous one.
  const onAudio = useCallback(
    (data: ArrayBuffer) => {
      const ctx = context.current;
      if (!ctx || data.byteLength <= ID_LENGTH) return;
      if (ctx.state === 'suspended') void ctx.resume();
      const from = String.fromCharCode(...new Uint8Array(data, 0, ID_LENGTH));
      const bytes = new Uint8Array(data, ID_LENGTH);
      const buffer = ctx.createBuffer(1, bytes.length, RATE);
      const samples = buffer.getChannelData(0);
      bytes.forEach((byte, i) => (samples[i] = DECODED[byte]));

      let at = due.current.get(from) ?? 0;
      if (at < ctx.currentTime) at = ctx.currentTime + CUSHION;
      else if (at - ctx.currentTime > MAX_LAG) return;
      const player = ctx.createBufferSource();
      player.buffer = buffer;
      player.connect(ctx.destination);
      player.start(at);
      due.current.set(from, at + buffer.duration);
    },
    [context]
  );

  return { onAudio, maxUnsent: MAX_UNSENT };
}
