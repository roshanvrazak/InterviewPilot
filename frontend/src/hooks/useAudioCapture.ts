import { useRef, useCallback, useState, useEffect } from 'react';

export function useAudioCapture(onAudioChunk: (data: ArrayBuffer) => void) {
  const callback = useRef(onAudioChunk);
  callback.current = onAudioChunk;
  const generation = useRef(0);
  const pending = useRef<Promise<void> | null>(null);
  const release = useRef<() => void>(() => {});
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const stop = useCallback(() => {
    generation.current++;
    pending.current = null;
    release.current();
    release.current = () => {};
    setAnalyser(null);
    setStream(null);
  }, []);

  const start = useCallback((): Promise<void> => {
    if (pending.current) return pending.current;
    const current = ++generation.current;
    let media: MediaStream | undefined;
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let worklet: AudioWorkletNode | undefined;
    let output: GainNode | undefined;
    const cleanup = () => {
      if (worklet) { worklet.port.onmessage = null; worklet.disconnect(); }
      output?.disconnect();
      source?.disconnect();
      media?.getTracks().forEach(track => track.stop());
      if (context && context.state !== 'closed') void context.close();
    };
    release.current = cleanup;
    const check = () => {
      if (current !== generation.current) {
        cleanup();
        throw new DOMException('Capture cancelled', 'AbortError');
      }
    };
    const task = (async () => {
      try {
        media = await navigator.mediaDevices.getUserMedia({
          audio: { sampleRate: 48000, channelCount: 1, echoCancellation: true, noiseSuppression: true },
        });
        check();
        context = new AudioContext({ sampleRate: 48000 });
        await context.audioWorklet.addModule('/pcm-processor.js');
        check();
        await context.resume();
        check();
        source = context.createMediaStreamSource(media);
        const node = context.createAnalyser();
        node.fftSize = 256;
        worklet = new AudioWorkletNode(context, 'pcm-processor');
        worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
          if (current === generation.current) callback.current(event.data);
        };
        source.connect(node);
        node.connect(worklet);
        // Keep the worklet in the browser's render graph without echoing the
        // microphone back to the Candidate.
        output = context.createGain();
        output.gain.value = 0;
        worklet.connect(output);
        output.connect(context.destination);
        setAnalyser(node);
        setStream(media);
      } catch (error) {
        cleanup();
        if (current === generation.current) { pending.current = null; setStream(null); setAnalyser(null); }
        throw error;
      }
    })();
    pending.current = task;
    return task;
  }, []);

  useEffect(() => stop, [stop]);
  return { start, stop, analyser, stream };
}
