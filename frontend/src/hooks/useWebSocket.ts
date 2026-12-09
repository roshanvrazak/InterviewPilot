import { useRef, useCallback, useState, useEffect } from 'react';

// Transport only: the page owns explicit start/resume and retry policy.
export function useWebSocket(onAudio: (data: ArrayBuffer) => void, onJson: (msg: any) => void, onClose?: () => boolean) {
  const socket = useRef<WebSocket | null>(null);
  const callbacks = useRef({ onAudio, onJson, onClose });
  callbacks.current = { onAudio, onJson, onClose };
  const [connected, setConnected] = useState(false);
  const disconnect = useCallback(() => {
    const old = socket.current;
    socket.current = null;
    if (old) { old.onclose = null; old.onmessage = null; old.onopen = null; old.close(1000); }
    setConnected(false);
  }, []);
  const connect = useCallback((url: string) => {
    if (socket.current) return;
    const ws = new WebSocket(url);
    socket.current = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { if (socket.current === ws) setConnected(true); };
    ws.onerror = () => {}; // close supplies the observable failure; never lose the resume ID here.
    ws.onclose = () => {
      if (socket.current !== ws) return;
      socket.current = null;
      setConnected(false);
      callbacks.current.onClose?.();
    };
    ws.onmessage = event => {
      if (socket.current !== ws) return;
      if (event.data instanceof ArrayBuffer) callbacks.current.onAudio(event.data);
      else {
        try { callbacks.current.onJson(JSON.parse(event.data)); }
        catch { callbacks.current.onJson({ type: 'error', message: 'The server sent an invalid response.' }); }
      }
    };
  }, []);
  const send = useCallback((data: any) => {
    if (socket.current?.readyState === WebSocket.OPEN)
      socket.current.send(data instanceof ArrayBuffer ? data : JSON.stringify(data));
  }, []);
  useEffect(() => disconnect, [disconnect]);
  return { connect, send, connected, disconnect };
}
