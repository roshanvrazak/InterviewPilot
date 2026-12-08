import React, { useEffect, useState, useCallback, useRef } from 'react';
import { AudioLines } from 'lucide-react';
import { useWebSocket } from '../hooks/useWebSocket';
import { useAudioCapture } from '../hooks/useAudioCapture';
import { useAudioPlayback } from '../hooks/useAudioPlayback';
import { useMediaRecorder } from '../hooks/useMediaRecorder';
import { ControlDock } from '../components/ControlDock';
import { TranscriptDrawer, TranscriptPanel, appendTranscript, type TranscriptItem } from '../components/TranscriptDrawer';
import { useAuth } from '../context/AuthContext';

interface InterviewPageProps {
  roleId: string;
  difficulty: string;
  jobDescription: string;
  onScorecard: (data: any) => void;
  selectedVoice: string;
  onBack: () => void;
}

export const InterviewPage: React.FC<InterviewPageProps> = ({ roleId, difficulty, jobDescription, onScorecard, selectedVoice, onBack }) => {
  const { token } = useAuth();
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([]);
  const turnBoundary = useRef(false);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'active' | 'ending'>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [distractionFree, setDistractionFree] = useState(false);
  
  const { init: initPlayback, playChunk, stop: stopPlayback, stopAll, isPlaying } = useAudioPlayback();
  const { start: startRecording, stop: stopRecording, audioBlob } = useMediaRecorder();

  const [segments, setSegments] = useState<{start: number, end: number}[]>([]);
  const interviewStartTimeRef = useRef<number>(0);
  const currentSegmentRef = useRef<{start: number} | null>(null);
  const [receivedScorecard, setReceivedScorecard] = useState<any>(null);
  const [hasReportedScorecard, setHasReportedScorecard] = useState(false);
  const [startError, setStartError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const startSent = useRef(false);
  const failStart = useRef<(message: string) => void>(() => {});
  
  const onAudio = useCallback((data: ArrayBuffer) => { playChunk(data); }, [playChunk]);

  const onJson = useCallback((msg: any) => {
    if (msg.type === 'transcript') {
      const boundary = turnBoundary.current;
      turnBoundary.current = false;
      setTranscripts(prev => {
        if (!boundary && prev.at(-1)?.speaker === msg.speaker) return appendTranscript(prev, msg);
        const now = performance.now() - interviewStartTimeRef.current;
        if (currentSegmentRef.current) {
          const start = currentSegmentRef.current.start;
          setSegments(s => [...s, { start, end: now }]);
        }
        currentSegmentRef.current = { start: now };
        return appendTranscript(prev, msg, boundary);
      });
    } else if (msg.type === 'history') {
      setTranscripts(msg.history.reduce((items: TranscriptItem[], item: TranscriptItem) => appendTranscript(items, item), []));
      turnBoundary.current = false;
      setStatus('active');
    } else if (msg.type === 'turn_complete') {
      turnBoundary.current = true;
    } else if (msg.type === 'interrupted') {
      stopAll();
      turnBoundary.current = true;
    } else if (msg.type === 'session_id') {
      setStatus('active');
    } else if (msg.type === 'scorecard') {
      setReceivedScorecard(msg.data);
    } else if (msg.type === 'error') {
      failStart.current('Could not start the interview. Your setup is saved. Retry or go back to review it.');
    }
  }, [stopAll]);

  useEffect(() => {
    if (audioBlob && receivedScorecard && !hasReportedScorecard) {
      setHasReportedScorecard(true);
      onScorecard({ ...receivedScorecard, audioBlob, segments });
    }
  }, [audioBlob, segments, receivedScorecard, onScorecard, hasReportedScorecard]);

  const wsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:8000/ws/interview';
  const { connect, send, connected, disconnect } = useWebSocket(onAudio, onJson, () => {
    if (status !== 'connecting') return false;
    failStart.current('The interview connection closed before it was ready. Your setup is saved. Retry or go back.');
    return true;
  });
  const connectRef = useRef(connect);
  connectRef.current = connect;
  
  const { start: startCapture, stop: stopCapture, stream } = useAudioCapture((audioData) => {
    if (!isMuted && status === 'active' && connected && startSent.current) send(audioData);
  });

  const toggleMute = () => setIsMuted(value => !value);

  const handleFinishAnswer = () => {
    stopAll();
    send({ type: 'client_turn_complete' });
  };

  failStart.current = (message: string) => {
    startSent.current = false;
    stopRecording();
    stopCapture();
    stopPlayback();
    disconnect();
    setStatus('idle');
    setStartError(message);
  };

  // One acquisition per mounted attempt. StrictMode's cancelled first effect
  // cannot connect after its asynchronous permission/worklet operation resolves.
  useEffect(() => {
    let cancelled = false;
    disconnect(); // This is an explicit new attempt, not an old saved session.
    startSent.current = false;
    setStartError('');
    setStatus('connecting');
    void (async () => {
      try {
        await startCapture();
        if (cancelled) return;
        await initPlayback();
        if (cancelled) return;
        connectRef.current(wsUrl);
      } catch {
        if (!cancelled) failStart.current('Could not start audio. Check microphone permission and device availability, then retry. Your setup is saved.');
      }
    })();
    return () => {
      cancelled = true;
      startSent.current = false;
      stopCapture();
      stopPlayback();
      disconnect();
    };
  }, [attempt, startCapture, initPlayback, wsUrl, stopCapture, stopPlayback, disconnect]);

  const handleEnd = () => {
    if (window.confirm("Are you sure you want to end the interview?")) {
      setStatus('ending');
      stopRecording();
      startSent.current = false;
      stopCapture();
      stopPlayback();
      if (currentSegmentRef.current) {
        const endTime = performance.now() - interviewStartTimeRef.current;
        setSegments(prev => [...prev, { ...currentSegmentRef.current!, end: endTime }]);
        currentSegmentRef.current = null;
      }
      if (connected) {
        send({ type: 'end' });
      } else {
        setStatus('idle');
        disconnect();
      }
    }
  };

  useEffect(() => {
    if (connected && stream && status === 'connecting' && !startSent.current) {
      startSent.current = true;
      interviewStartTimeRef.current = performance.now();
      startRecording(stream);
      send({ type: 'start', role_id: roleId, difficulty, job_description: jobDescription, token, voice_name: selectedVoice });
    }
  }, [connected, stream, status, startRecording, send, roleId, difficulty, jobDescription, token, selectedVoice]);

  useEffect(() => {
    if (status !== 'connecting') return;
    const timeout = window.setTimeout(() => failStart.current('The interview connection timed out. Your setup is saved. Retry or go back.'), 15000);
    return () => window.clearTimeout(timeout);
  }, [status, attempt]);

  // Stop buffered speech on connection loss. Recovery policy belongs to #9.
  useEffect(() => {
    if (!connected) stopAll();
  }, [connected, stopAll]);

  const captureLive = stream?.getAudioTracks().some(track => track.readyState === 'live');
  const audioStatus = status === 'ending' ? 'Preparing feedback — microphone off'
    : status === 'connecting' ? 'Connecting — microphone not transmitting'
    : !connected ? 'Disconnected — microphone not transmitting'
    : isPlaying ? 'AI interviewer speaking'
    : isMuted ? 'Microphone muted'
    : captureLive ? 'Listening — microphone on' : 'Microphone unavailable';
  const latestSpeech = [...transcripts].reverse().find(item => item.speaker === 'interviewer');

  if (status === 'idle') {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4">
        <h1 className="text-2xl font-bold">Starting interview</h1>
        {startError ? <>
          <p role="alert">{startError}</p>
          <div className="flex flex-wrap gap-3">
            <button className="btn-primary" onClick={() => setAttempt(value => value + 1)}>Retry start</button>
            <button className="btn-secondary" onClick={onBack}>Back to setup</button>
          </div>
        </> : <p role="status">Preparing audio…</p>}
      </div>
    );
  }

  return (
    <div className="live-workspace">
      <header className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl mb-2">Practice Interview</h1>
          <p className="text-[var(--text-secondary)]">{roleId.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())} · {difficulty}</p>
          <p className="text-sm text-[var(--text-secondary)]">
            {status === 'ending' ? 'Practice ended' : connected && status === 'active' ? 'Connected' : connected ? 'Waiting for interviewer' : 'Not connected'}
          </p>
        </div>
        <button className="btn-secondary" aria-pressed={distractionFree}
          onClick={() => setDistractionFree(value => !value)}>
          {distractionFree ? 'Exit distraction-free view' : 'Distraction-free view'}
        </button>
      </header>
      <div className={`live-layout ${distractionFree ? 'live-focused' : ''}`}>
        <section aria-label="Practice Interview" className="surface live-stage">
          <div className="flex items-center gap-3 text-[var(--accent-primary)]" role="status">
            <AudioLines size={24} aria-hidden="true" />
            <span>{audioStatus}</span>
          </div>
          {isMuted && isPlaying && <p className="text-sm mt-2">Microphone muted</p>}
          <section aria-label="Latest interviewer speech" className="latest-speech">
            <h2 className="speaker-label">AI interviewer</h2>
            <p className="text-xl leading-relaxed whitespace-pre-wrap break-words">
              {latestSpeech?.text || 'Interviewer speech will appear here when it arrives. You can listen and speak naturally.'}
            </p>
          </section>
          <p className="text-sm text-[var(--text-secondary)]">Finished speaking? Use Finish answer to invite the next response.</p>
        </section>
        {!distractionFree && <div className="desktop-transcript"><TranscriptPanel transcripts={transcripts} /></div>}
      </div>
      <div className={distractionFree ? 'mt-4' : 'mobile-transcript mt-4'}>
        <button className="btn-secondary" aria-haspopup="dialog" aria-expanded={isDrawerOpen}
          onClick={() => setIsDrawerOpen(true)}>Open transcript</button>
      </div>
      <ControlDock 
        isMuted={isMuted}
        onToggleMute={toggleMute}
        onFinish={handleFinishAnswer}
        onEnd={handleEnd}
        status={connected ? status : status === 'ending' ? 'ending' : 'disconnected'}
      />

      <TranscriptDrawer 
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        transcripts={transcripts}
      />
    </div>
  );
};
