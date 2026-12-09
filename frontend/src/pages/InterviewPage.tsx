import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { Terminal, Cpu, Activity } from 'lucide-react';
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
        return [...prev, { ...msg, timestamp: Date.now() }];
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
    if (!terminal.current && !isMuted && status === 'active' && connected && startSent.current) send(audioData);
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

  const getGlobalState = (): VisualizerState => {
    if (status === 'connecting' || status === 'idle') return 'Connecting';
    if (status === 'ending') return 'Thinking';
    const isAISpeaking = playbackAnalyser && status === 'active'; 
    if (isAISpeaking) return 'Speaking';
    return isMuted ? 'Idle' : 'Listening';
  };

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
      <div className="relative min-h-[calc(100dvh-56px)] flex flex-col items-center justify-center p-6 bg-black font-mono">
        {/* Grid Background */}
        <div className="absolute inset-0 opacity-10 pointer-events-none" 
          style={{ backgroundImage: 'linear-gradient(var(--border-primary) 1px, transparent 1px), linear-gradient(90deg, var(--border-primary) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
        
        <div className="relative z-10 text-center max-w-2xl animate-fade-in border border-[var(--border-primary)] p-12 bg-black">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-[var(--accent-surface)] border border-[var(--border-primary)] mb-8">
            <Terminal size={14} className="text-[var(--accent-primary)]" />
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--accent-primary)]">Industrial Mainframe v1.0</span>
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tighter mb-6 text-white uppercase">
            Initialize_Session?
          </h1>
          <p className="text-[var(--text-secondary)] text-sm mb-12 max-w-md mx-auto leading-relaxed border-l-2 border-[var(--border-primary)] pl-6 text-left">
            {">"} Establishing high-precision voice-link.<br/>
            {">"} Calibrating acoustic sensors.<br/>
            {">"} Ready for input.
          </p>
          <button 
            onClick={handleStart} 
            className="btn-primary flex items-center gap-3 px-12 py-4 text-sm font-bold tracking-[0.2em] cursor-pointer w-full justify-center"
          >
            [ EXECUTE: START_INTERVIEW ]
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-[calc(100dvh-56px)] bg-black flex flex-col font-mono overflow-hidden">
      {/* Grid Background */}
      <div className="absolute inset-0 opacity-5 pointer-events-none" 
        style={{ backgroundImage: 'linear-gradient(var(--border-primary) 1px, transparent 1px), linear-gradient(90deg, var(--border-primary) 1px, transparent 1px)', backgroundSize: '32px 32px' }} />

      {/* System Status Bar (Header) */}
      <header className="relative z-20 flex items-center justify-between px-6 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <Cpu size={16} className="text-[var(--border-primary)]" />
            <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--text-muted)]">SYSTEM_ID: {roleId.toUpperCase()}</span>
          </div>
          <div className="hidden md:flex items-center gap-2">
            <Activity size={16} className="text-[var(--border-primary)]" />
            <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--text-muted)]">DIFF_LVL: {difficulty.toUpperCase()}</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1 border border-[var(--border-primary)] bg-black/50">
            <div className={`w-1.5 h-1.5 ${status === 'active' ? 'bg-[var(--success)] animate-pulse' : 'bg-zinc-600'}`} />
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--border-primary)]">
              {status.toUpperCase()}
            </span>
          </div>
          <button 
            onClick={() => setIsDrawerOpen(true)}
            className="flex items-center gap-2 px-3 py-1 border border-[var(--border-primary)] text-[var(--border-primary)] hover:bg-[var(--border-primary)] hover:text-black transition-all cursor-pointer"
          >
            <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Open_Log</span>
          </button>
        </div>
      </header>

      {/* Main Console Stage */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center p-4">
        <div className="relative p-8">
            <AudioVisualizer 
                analyser={getActiveAnalyser()} 
                state={getGlobalState()} 
                size={visualizerSize}
                theme={theme}
            />
            
            {/* Scanline Overlay effect */}
            <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.1)_50%),linear-gradient(90deg,rgba(255,0,0,0.02),rgba(0,255,0,0.01),rgba(0,0,255,0.02))] bg-[length:100%_2px,3px_100%]" />
        </div>
        
        {/* Active Metadata Readout */}
        <div className="mt-8 grid grid-cols-2 gap-x-12 gap-y-2 border-t border-[var(--border-subtle)] pt-6 opacity-60">
           <div className="flex flex-col">
              <span className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest">Active_Interviewer</span>
              <span className="text-[12px] text-white font-bold">{selectedVoice.toUpperCase()}</span>
           </div>
           <div className="flex flex-col">
              <span className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest">Acoustic_Feed</span>
              <span className="text-[12px] text-white font-bold">{status === 'active' ? 'STREAMING' : 'READY'}</span>
           </div>
        </div>
      </main>

      {/* Industrial Command Bar */}
      <ControlDock 
        isMuted={isMuted}
        onToggleMute={toggleMute}
        onFinish={handleFinishAnswer}
        onEnd={handleEnd}
        status={connected ? status : status === 'ending' ? 'ending' : 'disconnected'}
      />

      {/* Log Feed */}
      <TranscriptDrawer 
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        transcripts={transcripts}
      />
    </div>
  );
};
