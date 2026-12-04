// Live voice between the people in the room (WebRTC). Audio goes browser to browser; the server only
// passes the connection set-up messages, over the room's WebSocket.
import { useCallback, useEffect, useRef, useState } from 'react';

// A public server that tells a browser its own address, so others can reach it. No audio passes through it.
const CONFIG: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
type Peer = { pc: RTCPeerConnection; player: HTMLAudioElement; waiting: RTCIceCandidateInit[]; queue: Promise<void> };

export function useVoice(
  myId: string,
  otherIds: string[],
  microphone: { current: MediaStream | null },
  send: (to: string, data: Signal) => void,
  micOpen: boolean
) {
  const peers = useRef(new Map<string, Peer>());
  const track = useRef<MediaStreamTrack | null>(null); // a copy, so others can be cut off without stopping recording
  const open = useRef(micOpen);
  const self = useRef(myId);
  const sender = useRef(send);
  const [states, setStates] = useState<Record<string, RTCPeerConnectionState>>({});

  open.current = micOpen;
  self.current = myId;
  sender.current = send;

  useEffect(() => {
    if (track.current) track.current.enabled = micOpen;
  }, [micOpen]);

  const drop = useCallback((id: string) => {
    const peer = peers.current.get(id);
    if (!peer) return;
    peer.pc.close();
    peer.player.srcObject = null;
    peers.current.delete(id);
  }, []);

  const peerFor = useCallback(
    (id: string): Peer | null => {
      const found = peers.current.get(id);
      if (found) return found;
      const original = microphone.current?.getAudioTracks()[0];
      if (!original) return null;
      if (!track.current || track.current.readyState === 'ended') track.current = original.clone();
      track.current.enabled = open.current;

      const pc = new RTCPeerConnection(CONFIG);
      const player = new Audio();
      player.autoplay = true;
      const peer: Peer = { pc, player, waiting: [], queue: Promise.resolve() };
      peers.current.set(id, peer);

      pc.onicecandidate = (e) => e.candidate && sender.current(id, { candidate: e.candidate.toJSON() });
      pc.ontrack = (e) => {
        player.srcObject = e.streams[0] ?? new MediaStream([e.track]);
        void player.play().catch(() => undefined);
      };
      pc.onconnectionstatechange = () => setStates((s) => ({ ...s, [id]: pc.connectionState }));
      // Only one side starts the exchange, so the two never offer at the same moment.
      pc.onnegotiationneeded = async () => {
        if (self.current > id) return;
        await pc.setLocalDescription();
        sender.current(id, { description: pc.localDescription!.toJSON() });
      };
      pc.addTrack(track.current, new MediaStream([track.current]));
      return peer;
    },
    [microphone]
  );

  const onSignal = useCallback(
    (from: string, data: Signal) => {
      const peer = peerFor(from);
      if (!peer) return;
      const { pc } = peer;
      // Handled one at a time, in the order they arrive.
      peer.queue = peer.queue
        .then(async () => {
          if (data.description) {
            if (data.description.type === 'answer' && pc.signalingState !== 'have-local-offer') return;
            await pc.setRemoteDescription(data.description);
            for (const candidate of peer.waiting.splice(0)) await pc.addIceCandidate(candidate);
            if (data.description.type === 'offer') {
              await pc.setLocalDescription();
              sender.current(from, { description: pc.localDescription!.toJSON() });
            }
          } else if (data.candidate) {
            if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
            else peer.waiting.push(data.candidate);
          }
        })
        .catch(() => undefined);
    },
    [peerFor]
  );

  // Keep one connection for each other person in the room.
  const everyone = otherIds.join(',');
  useEffect(() => {
    const ids = everyone ? everyone.split(',') : [];
    for (const id of [...peers.current.keys()]) if (!ids.includes(id)) drop(id);
    if (myId) ids.forEach(peerFor);
  }, [everyone, myId, peerFor, drop]);

  // A set-up message can get lost on a poor link: try again until connected.
  useEffect(() => {
    const retry = window.setInterval(() => {
      peers.current.forEach(({ pc }, id) => {
        if (self.current > id || pc.connectionState === 'connected') return;
        if (pc.signalingState === 'have-local-offer') sender.current(id, { description: pc.localDescription!.toJSON() });
        else if (pc.connectionState !== 'connecting') pc.restartIce();
      });
    }, 8000);
    return () => window.clearInterval(retry);
  }, []);

  const stop = useCallback(() => {
    for (const id of [...peers.current.keys()]) drop(id);
    track.current?.stop();
    track.current = null;
    setStates({});
  }, [drop]);

  return { onSignal, states, stop };
}
