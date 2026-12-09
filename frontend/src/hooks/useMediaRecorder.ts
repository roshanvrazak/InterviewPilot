// frontend/src/hooks/useMediaRecorder.ts
import { useRef, useCallback, useState, useEffect } from 'react';

export function useMediaRecorder() {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const stopped = useRef<Promise<Blob | null> | null>(null);

  const start = useCallback((stream: MediaStream) => {
    // A retry may have no recorder at all. Never reuse a previous attempt's
    // blob/promise when construction or start fails.
    mediaRecorderRef.current = null;
    stopped.current = null;
    setAudioBlob(null);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream);
    let complete: (blob: Blob | null) => void = () => {};
    stopped.current = new Promise(resolve => { complete = resolve; });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) {
        chunks.push(e.data);
      }
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      if (mediaRecorderRef.current === recorder) setAudioBlob(blob);
      complete(blob.size ? blob : null);
    };
    recorder.onerror = () => complete(null);
    recorder.start();
    mediaRecorderRef.current = recorder;
  }, []);

  const stop = useCallback(() => {
    if (mediaRecorderRef.current?.state !== 'inactive') mediaRecorderRef.current?.stop();
    return stopped.current || Promise.resolve(null);
  }, []);
  useEffect(() => () => { void stop(); }, [stop]);

  return { start, stop, audioBlob };
}
