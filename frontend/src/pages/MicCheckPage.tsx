import React, { useEffect, useRef, useState } from 'react';
import { roles } from './HomePage';

interface MicCheckPageProps {
  roleId: string;
  difficulty: string;
  jobDescription: string;
  selectedVoice: string;
  onStartInterview: () => void;
  onBack: () => void;
}

export const MicCheckPage: React.FC<MicCheckPageProps> = ({ roleId, difficulty, jobDescription, selectedVoice, onStartInterview, onBack }) => {
  const [state, setState] = useState<'pending' | 'ready' | 'error' | 'starting'>('pending');
  const [volume, setVolume] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const release = useRef<() => void>(() => {});
  const starting = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let frame = 0;
    const cleanup = () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach(track => track.stop());
      if (context && context.state !== 'closed') void context.close();
    };
    release.current = cleanup;
    setState('pending');
    setVolume(0);
    void (async () => {
      try {
        const acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) { acquired.getTracks().forEach(track => track.stop()); return; }
        stream = acquired;
        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        context.createMediaStreamSource(stream).connect(analyser);
        await context.resume();
        if (cancelled) return;
        const data = new Uint8Array(analyser.frequencyBinCount);
        const update = () => {
          if (cancelled) return;
          analyser.getByteFrequencyData(data);
          setVolume(Math.min(100, Math.round(data.reduce((a, b) => a + b, 0) / data.length / 128 * 100)));
          frame = requestAnimationFrame(update);
        };
        update();
        setState('ready');
      } catch {
        if (cancelled) return;
        cleanup();
        setState('error');
      }
    })();
    return cleanup;
  }, [attempt]);

  const start = () => {
    if (starting.current || state !== 'ready') return;
    starting.current = true;
    setState('starting');
    release.current(); // The check never competes with interview capture.
    onStartInterview();
  };

  return (
    <div className="max-w-lg mx-auto px-4 py-10">
      <section className="surface-elevated rounded-xl p-6 space-y-5">
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold">Mic check</h1>
        <p>Speak normally to check your input level. Your microphone is used only here and during practice.</p>
        <dl className="space-y-2">
          <div><dt className="text-sm">Role</dt><dd className="font-semibold">{roles.find(role => role.id === roleId)?.name}</dd></div>
          <div><dt className="text-sm">Difficulty</dt><dd className="font-semibold">{difficulty}</dd></div>
          <div><dt className="text-sm">Job description</dt><dd>{jobDescription.trim() ? 'Included' : 'Not included'}</dd></div>
          <div><dt className="text-sm">Voice</dt><dd>{selectedVoice}</dd></div>
        </dl>
        <label htmlFor="mic-level" className="block">Microphone input level</label>
        <meter id="mic-level" min={0} max={100} value={volume} className="w-full h-5">{volume}%</meter>
        <p role="status">{state === 'pending' ? 'Requesting microphone access…' : state === 'starting' ? 'Starting interview…' : state === 'ready' ? (volume > 3 ? 'Microphone detected' : 'Microphone ready. Speak to test your mic.') : ''}</p>
        {state === 'error' && <>
          <p role="alert">Could not access your microphone. Allow microphone access in your browser site settings and check that a device is connected, then retry.</p>
          <button className="btn-secondary" onClick={() => setAttempt(value => value + 1)}>Retry microphone</button>
        </>}
        <div className="flex flex-wrap gap-3">
          <button className="btn-secondary" onClick={() => { release.current(); onBack(); }} disabled={state === 'starting'}>Back</button>
          <button className="btn-primary" onClick={start} disabled={state !== 'ready'}>Start interview</button>
        </div>
      </section>
    </div>
  );
};
