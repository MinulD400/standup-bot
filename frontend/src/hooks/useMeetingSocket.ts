import { useEffect, useState } from 'react';
import type { SessionSnapshot } from '../types';

export interface LiveEvent {
  type: string;
  [key: string]: unknown;
}

export function useMeetingSocket(meetingId: string | null, onEvent?: (event: LiveEvent) => void) {
  const [connected, setConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);

  useEffect(() => {
    if (!meetingId) {
      setConnected(false);
      setSnapshot(null);
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/meetings/${meetingId}`);

    ws.onopen = () => setConnected(true);
    ws.onclose = () => setConnected(false);
    ws.onerror = () => setConnected(false);
    ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data) as LiveEvent;
        if (data.type === 'state') {
          setSnapshot(data as unknown as SessionSnapshot);
        }
        onEvent?.(data);
      } catch {
        // ignore malformed frames
      }
    };

    return () => {
      ws.close();
    };
  }, [meetingId]);

  return { connected, snapshot };
}
