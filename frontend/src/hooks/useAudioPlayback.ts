// frontend/src/hooks/useAudioPlayback.ts
import { useRef, useCallback, useState } from 'react';

export function useAudioPlayback() {
  const audioContextRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const init = useCallback(async () => {
    if (audioContextRef.current) return;
    // Create context here to ensure it's within a user gesture
    const ctx = new AudioContext({ sampleRate: 24000 });
    audioContextRef.current = ctx;
    
    const analyserNode = ctx.createAnalyser();
    analyserNode.fftSize = 256;
    analyserNode.connect(ctx.destination);
    setAnalyser(analyserNode);
    analyserRef.current = analyserNode;
    await ctx.resume();

    nextStartTimeRef.current = 0;
    sourcesRef.current = [];
  }, []);

  const playChunk = useCallback((pcmData: ArrayBuffer) => {
    const ctx = audioContextRef.current;
    const node = analyserRef.current;
    if (!ctx || !node || ctx.state !== 'running' || pcmData.byteLength < 2) return;

    const int16 = new Int16Array(pcmData);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 0x8000;
    }

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(node);
    
    sourcesRef.current.push(source);
    setIsPlaying(true);
    source.onended = () => {
      sourcesRef.current = sourcesRef.current.filter(s => s !== source);
      setIsPlaying(sourcesRef.current.length > 0);
    };

    const currentTime = ctx.currentTime;
    const startTime = Math.max(currentTime, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + buffer.duration;
  }, []);

  const stopAll = useCallback(() => {
    sourcesRef.current.forEach(s => {
      try {
        s.stop();
      } catch (e) {
        // Source might have already stopped
      }
    });
    sourcesRef.current = [];
    nextStartTimeRef.current = 0;
    setIsPlaying(false);
  }, []);

  const stop = useCallback(() => {
    stopAll();
    audioContextRef.current?.close();
    audioContextRef.current = null;
    setAnalyser(null);
    analyserRef.current = null;
    nextStartTimeRef.current = 0;
  }, [stopAll]);

  return { init, playChunk, stop, stopAll, analyser, isPlaying };
}
