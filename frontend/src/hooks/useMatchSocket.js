import { useEffect, useRef, useState } from 'react';
import { buildWsUrl } from '../api/client';

export function useMatchSocket(matchId, initialLastSeq, callbacks) {
  const [connectionState, setConnectionState] = useState('connecting');
  const lastSeqRef = useRef(initialLastSeq || 0);
  const initialLastSeqRef = useRef(initialLastSeq || 0);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  initialLastSeqRef.current = initialLastSeq || 0;

  useEffect(() => {
    if (!matchId) {
      lastSeqRef.current = 0;
      return undefined;
    }

    // Reset watermark to the newly selected match's loaded sequence before connecting
    lastSeqRef.current = initialLastSeqRef.current;

    let isUnmounted = false;
    let ws = null;
    let reconnectTimer = null;
    let attempt = 0;

    const connect = () => {
      if (isUnmounted) return;
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');

      const url = buildWsUrl(matchId, lastSeqRef.current);
      ws = new WebSocket(url);

      ws.onopen = () => {
        attempt = 0;
        if (!isUnmounted) setConnectionState('connected');
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'ball') {
            if (typeof payload.seq === 'number' && payload.seq > lastSeqRef.current) {
              lastSeqRef.current = payload.seq;
            }
            callbacksRef.current?.onBall?.(payload);
          } else if (payload.type === 'commentary') {
            callbacksRef.current?.onCommentary?.(payload);
          } else if (payload.type === 'chat') {
            callbacksRef.current?.onChat?.(payload);
          } else if (payload.type === 'prediction_scored') {
            callbacksRef.current?.onPredictionScored?.(payload);
          } else if (payload.type === 'sync') {
            if (typeof payload.lastSeq === 'number' && payload.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = payload.lastSeq;
            }
            callbacksRef.current?.onSync?.(payload);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (isUnmounted) return;
        setConnectionState('reconnecting');
        const delay = Math.min(5000, 600 * 2 ** Math.min(attempt, 4));
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [matchId]);

  return {
    connectionState,
    lastSeqRef
  };
}
