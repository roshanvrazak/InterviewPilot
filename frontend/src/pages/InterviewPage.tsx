import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { MessageSquare } from 'lucide-react';
import { useWebSocket } from '../hooks/useWebSocket';
import { useAudioCapture } from '../hooks/useAudioCapture';
import { useAudioPlayback } from '../hooks/useAudioPlayback';
import { useMediaRecorder } from '../hooks/useMediaRecorder';
import { AudioVisualizer, VisualizerState } from '../components/AudioVisualizer';
import { ControlDock } from '../components/ControlDock';
import { TranscriptDrawer } from '../components/TranscriptDrawer';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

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
  const { theme } = useTheme();
  const [transcripts, setTranscripts] = useState<any[]>([]);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'active' | 'ending'>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  
  const { init: initPlayback, playChunk, stop: stopPlayback, stopAll, analyser: playbackAnalyser } = useAudioPlayback();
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
  
  // Track window size for responsive visualizer
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const visualizerSize = useMemo(() => {
    if (windowWidth < 640) return 120;
    return 144;
  }, [windowWidth]);

  const onAudio = useCallback((data: ArrayBuffer) => { playChunk(data); }, [playChunk]);

  const onJson = useCallback((msg: any) => {
    if (msg.type === 'transcript') {
      setStatus('active');
      setTranscripts(prev => {
        if (prev.length > 0 && prev[prev.length - 1].speaker === msg.speaker) {
          const last = prev[prev.length - 1];
          const newText = last.text.endsWith(' ') || msg.text.startsWith(' ') ? last.text + msg.text : last.text + " " + msg.text;
          return [...prev.slice(0, -1), { ...last, text: newText }];
        }
        const now = performance.now() - interviewStartTimeRef.current;
        if (currentSegmentRef.current) {
          const start = currentSegmentRef.current.start;
          setSegments(s => [...s, { start, end: now }]);
        }
        currentSegmentRef.current = { start: now };
        return [...prev, msg];
      });
    } else if (msg.type === 'history') {
      setTranscripts(msg.history);
      setStatus('active');
    } else if (msg.type === 'session_id') {
      setStatus('active');
    } else if (msg.type === 'scorecard') {
      setReceivedScorecard(msg.data);
    } else if (msg.type === 'error') {
      failStart.current('Could not start the interview. Your setup is saved. Retry or go back to review it.');
    }
  }, [setStatus]);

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
  
  const { start: startCapture, stop: stopCapture, analyser: captureAnalyser, stream } = useAudioCapture((audioData) => {
    if (!isMuted && startSent.current) send(audioData);
  });

  const toggleMute = () => setIsMuted(!isMuted);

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

  // Determine the global state for the single Aura visualizer
  const getGlobalState = (): VisualizerState => {
    if (status === 'connecting' || status === 'idle') return 'Connecting';
    if (status === 'ending') return 'Thinking';
    
    // If AI is playing back, it's 'Speaking'
    const isAISpeaking = playbackAnalyser && status === 'active'; // In real app, check if audio is actually playing
    if (isAISpeaking) return 'Speaking';
    
    // Default to 'Listening' when active
    return isMuted ? 'Idle' : 'Listening';
  };

  const getActiveAnalyser = () => {
    const state = getGlobalState();
    if (state === 'Speaking') return playbackAnalyser;
    return captureAnalyser;
  };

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
    <div className="relative min-h-[calc(100dvh-120px)] flex flex-col" style={{ background: 'var(--bg-primary)' }}>
      {/* Immersive Background */}
      <div className="nebula-bg" />
      <div className="nebula-blob nebula-blob-1" />
      <div className="nebula-blob nebula-blob-2" />
      <div className="nebula-blob nebula-blob-3" />

      {/* Header */}
      <header className="relative z-20 flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg surface">
            <div className={`w-1.5 h-1.5 rounded-full ${status === 'active' ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-500'}`} />
            <span className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {status === 'connecting' ? 'Establishing Connection' : 'Live Session'}
            </span>
          </div>
        </div>

        <button 
          onClick={() => setIsDrawerOpen(true)}
          className="btn-secondary"
          aria-label="Open transcript"
        >
          <MessageSquare size={20} />
        </button>
      </header>

      {/* Center Stage: The Aura */}
      <section aria-label="Practice Interview" className="relative z-10 flex-1 flex flex-col items-center justify-center p-4">
        <div className="relative">
          <AudioVisualizer 
            analyser={getActiveAnalyser()} 
            state={getGlobalState()} 
            size={visualizerSize}
            theme={theme}
          />
        </div>
        
        {/* Role Hint */}
        <div className="mt-12 text-center animate-fade-in delay-5">
          <h1 className="text-xl font-bold mb-2">Practice Interview</h1>
          <p className="text-lg font-medium">{roleId.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}</p>
        </div>
      </section>

      {/* Floating Control Dock */}
      <ControlDock 
        isMuted={isMuted}
        onToggleMute={toggleMute}
        onFinish={handleFinishAnswer}
        onEnd={handleEnd}
        status={status}
      />

      {/* Transcript Drawer */}
      <TranscriptDrawer 
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        transcripts={transcripts}
      />
    </div>
  );
};
