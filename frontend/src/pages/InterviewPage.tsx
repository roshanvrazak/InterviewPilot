import React, { useEffect, useState, useCallback, useRef } from 'react';
import { AudioLines } from 'lucide-react';
import { useWebSocket } from '../hooks/useWebSocket';
import { useAudioCapture } from '../hooks/useAudioCapture';
import { useAudioPlayback } from '../hooks/useAudioPlayback';
import { useMediaRecorder } from '../hooks/useMediaRecorder';
import { ControlDock } from '../components/ControlDock';
import { TranscriptDrawer, TranscriptPanel, appendTranscript, type TranscriptItem } from '../components/TranscriptDrawer';
import { useAuth } from '../context/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface InterviewPageProps {
  roleId: string;
  difficulty: string;
  jobDescription: string;
  onScorecard: (data: any) => void;
  selectedVoice: string;
  onBack: () => void;
  onGuardChange?: (active: boolean) => void;
}

export const InterviewPage: React.FC<InterviewPageProps> = ({ roleId, difficulty, jobDescription, onScorecard, selectedVoice, onBack, onGuardChange }) => {
  const { token } = useAuth();
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([]);
  const turnBoundary = useRef(false);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'active' | 'ending' | 'disconnected' | 'reconnecting' | 'failed'>('idle');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const sessionId = useRef<string | null>(null);
  const retryCount = useRef(0);
  const [recoveryError, setRecoveryError] = useState('');
  const terminal = useRef(false);
  const endingRequested = useRef(false);
  const mounted = useRef(true);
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
  const candidateTurnOpen = useRef(false);
  const failStart = useRef<(message: string) => void>(() => {});
  
  const onAudio = useCallback((data: ArrayBuffer) => { playChunk(data); }, [playChunk]);

  const onJson = useCallback((msg: any) => {
    if (terminal.current) return;
    if (endingRequested.current && (msg.type === 'history' || msg.type === 'session_id')) return;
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
      if (msg.history.some((item: TranscriptItem) => item.speaker === 'interviewer')) candidateTurnOpen.current = true;
      setTranscripts(msg.history.reduce((items: TranscriptItem[], item: TranscriptItem) => appendTranscript(items, item), []));
      turnBoundary.current = false;
      setStatus('active');
    } else if (msg.type === 'turn_complete') {
      candidateTurnOpen.current = true;
      turnBoundary.current = true;
    } else if (msg.type === 'interrupted') {
      stopAll();
      candidateTurnOpen.current = true;
      turnBoundary.current = true;
    } else if (msg.type === 'session_id') {
      sessionId.current = msg.session_id;
      setStatus('active');
    } else if (msg.type === 'scorecard') {
      terminal.current = true;
      setReceivedScorecard({ ...msg.data, historySaved: msg.history_saved });
    } else if (msg.type === 'error') {
      failStart.current(msg.code === 'session_expired'
        ? 'This interview expired and cannot be resumed. Your setup is saved; start a new practice.'
        : msg.code === 'evaluation_failed' ? 'Feedback could not be completed. No completed feedback is available for this Practice Interview. This session cannot be retried; your setup is saved. Start a new practice.'
        : `Server error: ${msg.message || 'The interview could not continue.'} Your setup is saved.`);
    }
  }, [stopAll]);

  useEffect(() => {
    if (receivedScorecard && !hasReportedScorecard) {
      setHasReportedScorecard(true);
      // Recording completion and scorecard can arrive in either order. A broken
      // recorder must not block feedback; allow a bounded native stop flush.
      void Promise.race([stopRecording(), new Promise<null>(resolve => window.setTimeout(() => resolve(null), 1000))])
        .then(recording => {
          if (mounted.current) onScorecard({ ...receivedScorecard, audioBlob: recording || audioBlob, segments, hadJobDescription: Boolean(jobDescription.trim()) });
        });
    }
  }, [audioBlob, segments, receivedScorecard, onScorecard, hasReportedScorecard]);

  const wsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:8000/ws/interview';
  const { connect, send, connected, disconnect } = useWebSocket(onAudio, onJson, () => {
    if (terminal.current) return true;
    if (status === 'ending') {
      failStart.current('Feedback could not be completed after the Practice Interview ended. No completed feedback is available here; this session cannot be retried. Your setup is saved. Start a new practice.');
    } else if (sessionId.current) {
      startSent.current = false;
      setStatus('disconnected');
      setRecoveryError('The connection was lost. Your microphone is not transmitting. Try to resume this interview.');
    } else failStart.current('The interview connection closed before it was ready. Your setup is saved. Retry or go back.');
    return true;
  });
  const connectRef = useRef(connect);
  connectRef.current = connect;
  
  const { start: startCapture, stop: stopCapture, stream } = useAudioCapture((audioData) => {
    if (!terminal.current && !isMuted && candidateTurnOpen.current && status === 'active' && connected && startSent.current) send(audioData);
  });

  const toggleMute = () => setIsMuted(value => !value);

  const handleFinishAnswer = () => {
    candidateTurnOpen.current = false;
    stopAll();
    send({ type: 'client_turn_complete' });
  };

  failStart.current = (message: string) => {
    startSent.current = false;
    stopRecording();
    stopCapture();
    stopPlayback();
    disconnect();
    if (sessionId.current || status === 'ending') { terminal.current = true; setStatus('failed'); }
    else setStatus('idle');
    setStartError(message);
  };

  // One acquisition per mounted attempt. StrictMode's cancelled first effect
  // cannot connect after its asynchronous permission/worklet operation resolves.
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    disconnect(); // This is an explicit new attempt, not an old saved session.
    startSent.current = false;
    candidateTurnOpen.current = false;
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
      mounted.current = false;
      cancelled = true;
      startSent.current = false;
      stopCapture();
      stopPlayback();
      disconnect();
    };
  }, [attempt, startCapture, initPlayback, wsUrl, stopCapture, stopPlayback, disconnect]);

  const handleEnd = () => setConfirmEnd(true);
  const confirmFinish = () => {
    setConfirmEnd(false);
    if (terminal.current || status === 'ending') return;
    endingRequested.current = true;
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
      if (connected && sessionId.current) {
        send({ type: 'end' });
      } else {
        setStatus('failed');
        setStartError('The interview is disconnected and cannot be evaluated here. Start a new practice.');
        disconnect();
      }
  };

  useEffect(() => {
    if (connected && stream && (status === 'connecting' || status === 'reconnecting') && !startSent.current) {
      startSent.current = true;
      if (sessionId.current) { send({ type: 'reconnect', session_id: sessionId.current }); return; }
      interviewStartTimeRef.current = performance.now();
      try { startRecording(stream); } catch { /* Recording is optional; feedback must still work. */ }
      send({ type: 'start', role_id: roleId, difficulty, job_description: jobDescription, token, voice_name: selectedVoice });
    }
  }, [connected, stream, status, startRecording, send, roleId, difficulty, jobDescription, token, selectedVoice]);

  useEffect(() => {
    if (!['connecting', 'reconnecting', 'ending'].includes(status)) return;
    const timeout = window.setTimeout(() => {
      if (status === 'reconnecting') {
        disconnect(); startSent.current = false; setStatus('disconnected');
        setRecoveryError('Resume timed out. Try again, or leave and start a new practice.');
      } else failStart.current(status === 'ending'
         ? 'Feedback preparation timed out before it could be completed. No completed feedback is available here; this session cannot be retried. Your setup is saved. Start a new practice.'
        : 'The interview connection timed out. Your setup is saved. Retry or go back.');
    }, status === 'ending' ? 90000 : 15000);
    return () => window.clearTimeout(timeout);
  }, [status, attempt]);

  useEffect(() => {
    onGuardChange?.(status !== 'idle' && status !== 'failed');
    if (status === 'idle' || status === 'failed') return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [status, onGuardChange]);

  const retryResume = () => {
    if (status !== 'disconnected' || retryCount.current >= 3) return;
    retryCount.current += 1;
    startSent.current = false;
    setStatus('reconnecting');
    connect(wsUrl);
  };

  // Stop buffered speech on connection loss. Recovery policy belongs to #9.
  useEffect(() => {
    if (!connected) stopAll();
  }, [connected, stopAll]);

  const captureLive = stream?.getAudioTracks().some(track => track.readyState === 'live');
  const audioStatus = status === 'ending' ? 'Preparing feedback — microphone off'
    : status === 'connecting' ? 'Connecting — microphone not transmitting'
    : status === 'reconnecting' ? 'Reconnecting — microphone not transmitting'
    : !connected ? 'Disconnected — microphone not transmitting'
    : isPlaying ? 'AI interviewer speaking'
    : isMuted ? 'Microphone muted'
    : captureLive ? 'Listening — microphone on' : 'Microphone unavailable';
  const latestSpeech = [...transcripts].reverse().find(item => item.speaker === 'interviewer');

  if (status === 'idle' || status === 'failed') {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4">
        <h1 className="text-2xl font-bold">Starting interview</h1>
        {startError ? <>
          <p role="alert">{startError}</p>
          <div className="flex flex-wrap gap-3">
            {status === 'idle' && <button className="btn-primary" onClick={() => setAttempt(value => value + 1)}>Retry start</button>}
            <button className="btn-secondary" onClick={onBack}>Back to setup</button>
            {status === 'failed' && <button className="btn-primary" onClick={onBack}>Start new practice</button>}
          </div>
        </> : <p role="status">Preparing audio…</p>}
      </div>
    );
  }

  return (
    <div className="live-workspace">
      {confirmEnd && <ConfirmDialog title="End this Practice Interview?" confirmLabel="End and prepare feedback"
        onCancel={() => setConfirmEnd(false)} onConfirm={confirmFinish}>Your microphone will stop. Feedback preparation cannot be retried if it fails.</ConfirmDialog>}
      {(status === 'disconnected' || status === 'reconnecting') && <section className="surface p-4 mb-4" aria-label="Connection recovery">
        <p role="alert">{status === 'reconnecting' ? `Trying to resume (${retryCount.current}/3)…` : recoveryError}</p>
        <div className="flex flex-wrap gap-3 mt-3">
          <button className="btn-primary" disabled={status === 'reconnecting' || retryCount.current >= 3} onClick={retryResume}>Resume interview</button>
          <button className="btn-secondary" onClick={onBack}>Leave interview</button>
        </div>
        {retryCount.current >= 3 && status === 'disconnected' && <p>Resume attempts exhausted. Leave and start a new practice with your saved setup.</p>}
      </section>}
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
