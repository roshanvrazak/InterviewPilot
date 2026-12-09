import React, { useRef, useMemo, useState } from 'react';
import { Terminal, Download, RotateCcw, ShieldCheck, AlertTriangle, Info } from 'lucide-react';

interface ScorecardPageProps {
  scorecard: unknown;
  onRestart: () => void;
  hadJobDescription?: boolean;
}

export const ScorecardPage: React.FC<ScorecardPageProps> = ({ scorecard, onRestart, hadJobDescription }) => {
  const source = record(scorecard);
  const feedback = feedbackData(source, hadJobDescription ?? source.hadJobDescription === true);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const [exportState, setExportState] = useState<'idle' | 'pending' | 'success' | 'error'>('idle');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioFailed, setAudioFailed] = useState(false);
  const audioBlob = source.audioBlob;

  useEffect(() => {
    heading.current?.focus();
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    setAudioUrl(null);
    setAudioFailed(false);
    if (!(audioBlob instanceof Blob) || audioBlob.size === 0) return;
    if (!audioBlob.type.startsWith('audio/') || !document.createElement('audio').canPlayType(audioBlob.type)) {
      setAudioFailed(true);
      return;
    }
    const url = URL.createObjectURL(audioBlob);
    setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [audioBlob]);

  const downloadPDF = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setExportState('pending');
    let url: string | undefined;
    try {
      const response = await fetch('http://localhost:8000/api/export-pdf', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scorecard: feedback }), signal: controller.signal,
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) throw new Error('PDF unavailable');
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'performance_diagnostic_report.pdf';
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      console.error("Download error:", error);
      alert("Failed to download diagnostic report.");
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (request.current === controller) request.current = null;
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8 sm:py-12 px-4 sm:px-6">
      {/* Score Header */}
      <div className="surface-elevated rounded-3xl p-8 sm:p-12 text-center relative overflow-hidden animate-fade-in-up mb-8 border border-[var(--border-subtle)]">
        {/* Cinematic Aura Background */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden" aria-hidden="true">
          <div className="absolute w-[300px] h-[300px] rounded-full opacity-20 blur-[100px] animate-pulse" 
            style={{ background: 'var(--accent-primary)', top: '10%', left: '20%' }} />
          <div className="absolute w-[250px] h-[250px] rounded-full opacity-10 blur-[80px] animate-pulse" 
            style={{ background: 'var(--accent-secondary)', bottom: '10%', right: '20%', animationDelay: '1s' }} />
        </div>

        <div className="relative z-10">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.3em] mb-10 opacity-70" style={{ color: 'var(--accent-primary)' }}>
            Performance Report
          </div>

          {/* Centered Large Radial Score */}
          <div className="flex flex-col items-center justify-center mb-10">
            <div className="relative inline-flex items-center justify-center group" role="img" aria-label={`Overall score: ${scorecard.overall_score} out of 10`}>
              {/* Outer Glow Ring */}
              <div className="absolute inset-0 rounded-full blur-xl opacity-20 group-hover:opacity-40 transition-opacity duration-700"
                style={{ background: 'var(--accent-primary)' }} />
              
              <svg className="w-48 h-48 sm:w-56 sm:h-56 transform -rotate-90 relative z-10">
                <circle cx="50%" cy="50%" r="45%" strokeWidth="1" fill="transparent" style={{ stroke: 'var(--border-subtle)' }} strokeDasharray="4 4" />
                <circle cx="50%" cy="50%" r="45%" strokeWidth="8" fill="transparent"
                  strokeDasharray={565} strokeDashoffset={565 - (565 * scorecard.overall_score) / 10}
                  strokeLinecap="round" style={{ stroke: 'var(--accent-primary)', transition: 'stroke-dashoffset 1.5s cubic-bezier(0.34, 1.56, 0.64, 1)' }}
                />
              </svg>
              
              <div className="absolute inset-0 flex flex-col items-center justify-center z-20">
                <span className="text-6xl sm:text-7xl font-black tracking-tighter" style={{ color: 'var(--text-primary)' }}>{scorecard.overall_score}</span>
                <span className="text-[12px] font-bold uppercase tracking-[0.2em] mt-1 opacity-50" style={{ color: 'var(--text-muted)' }}>Score</span>
              </div>
            </div>

            {/* Secondary Minimalist JD Match Gauge */}
            {scorecard.jd_match_score !== undefined && (
              <div className="mt-8 flex items-center gap-4 px-6 py-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 backdrop-blur-sm"
                   role="img" aria-label={`JD match score: ${scorecard.jd_match_score} percent`}>
                <div className="relative w-12 h-12 flex items-center justify-center">
                  <svg className="w-full h-full transform -rotate-90">
                    <circle cx="50%" cy="50%" r="40%" strokeWidth="2" fill="transparent" style={{ stroke: 'var(--border-subtle)' }} />
                    <circle cx="50%" cy="50%" r="40%" strokeWidth="2" fill="transparent"
                      strokeDasharray={100} strokeDashoffset={100 - (scorecard.jd_match_score)}
                      strokeLinecap="round" style={{ stroke: 'var(--success)', transition: 'stroke-dashoffset 1s ease-out' }}
                    />
                  </svg>
                  <span className="absolute text-[10px] font-bold" style={{ color: 'var(--text-primary)' }}>{scorecard.jd_match_score}%</span>
                </div>
                <div className="text-left">
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-50">JD Match</div>
                  <div className="text-[12px] font-semibold" style={{ color: 'var(--success)' }}>High Relevance</div>
                </div>
              </div>
            )}
          </div>

          {/* Summary */}
          <div className="max-w-xl mx-auto">
            <p className="text-[15px] leading-relaxed font-medium" style={{ color: 'var(--text-secondary)' }}>
              {scorecard.summary}
            </p>
          </div>
        </div>

        {/* Audio Interface */}
        {audioUrl && (
          <div className="mt-10 p-5 rounded-2xl relative z-10 border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/30 backdrop-blur-md">
            <div className="text-[10px] font-bold uppercase tracking-[0.2em] mb-4 flex items-center justify-center gap-2 opacity-50">
              <div className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] animate-pulse" />
              Recording Session
            </div>
            <audio ref={audioRef} controls src={audioUrl} className="w-full h-10 opacity-80 hover:opacity-100 transition-opacity" />
          </div>
        )}
      </div>

      {/* Category Diagnostics */}
      {scorecard.categories && (
        <div className="animate-fade-in-up delay-1 mb-12">
          <div className="flex items-center justify-between mb-6 px-1">
            <h3 className="text-[12px] font-bold uppercase tracking-[0.25em] opacity-40" style={{ color: 'var(--text-primary)' }}>
              Evaluation Breakdown
            </h3>
            <div className="h-[1px] flex-grow mx-4 bg-[var(--border-primary)] opacity-20" />
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {Object.entries(scorecard.categories).map(([key, value]: [string, any], index) => {
              // More dynamic bento sizing logic for a 12-column grid
              const spanClass = index % 5 === 0 ? 'md:col-span-8' : 
                                index % 5 === 1 ? 'md:col-span-4' : 
                                index % 5 === 2 ? 'md:col-span-4' :
                                index % 5 === 3 ? 'md:col-span-4' :
                                'md:col-span-4';
              
              return (
                <div 
                  key={key} 
                  className={`${spanClass} bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-[2rem] p-8 flex flex-col h-full bg-gradient-to-br from-[var(--bg-elevated)] via-[var(--bg-elevated)] to-[var(--bg-secondary)]/30 transition-all duration-500 hover:border-[var(--accent-primary)]/30 hover:shadow-[0_20px_40px_rgba(0,0,0,0.03)] group relative overflow-hidden`}
                >
                  <div className="flex justify-between items-start mb-6 relative z-10">
                    <div>
                      <h4 className="capitalize text-[15px] font-bold tracking-tight mb-1" style={{ color: 'var(--text-primary)' }}>
                        {key.replace('_', ' ')}
                      </h4>
                      <div className="h-1 w-6 rounded-full bg-gradient-to-r from-[var(--accent-primary)] to-transparent opacity-40 group-hover:w-10 transition-all duration-500" />
                    </div>
                    <div className="flex flex-col items-end">
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-black font-mono leading-none tracking-tighter" style={{ color: 'var(--accent-primary)' }}>
                          {value.score}
                        </span>
                        <span className="text-[10px] font-bold uppercase opacity-20">/ 10</span>
                      </div>
                    </div>
                  </div>
                  
                  <p className="text-[14px] leading-relaxed mb-8 flex-grow font-medium opacity-80" style={{ color: 'var(--text-secondary)' }}>
                    {value.feedback}
                  </p>
                  
                  {scorecard.segments && scorecard.segments[index] && (
                    <button
                      onClick={() => playSegment(scorecard.segments[index].start, scorecard.segments[index].end)}
                      className="mt-auto group/btn flex items-center gap-3 self-start py-2 px-1 rounded-full text-[11px] font-bold uppercase tracking-[0.15em] text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-all duration-300 cursor-pointer"
                      aria-label={`Replay your response for ${key.replace('_', ' ')}`}
                    >
                      <div className="w-8 h-8 rounded-full border border-[var(--border-primary)] flex items-center justify-center group-hover/btn:border-[var(--accent-primary)] group-hover/btn:bg-[var(--accent-surface)] transition-all duration-300">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3 fill-current" viewBox="0 0 20 20">
                          <path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" />
                        </svg>
                      </div>
                      <span>Replay</span>
                    </button>
                  )}
                  
                  {/* Decorative background element */}
                  <div className="absolute -bottom-6 -right-6 w-24 h-24 rounded-full bg-[var(--accent-primary)]/5 blur-3xl group-hover:bg-[var(--accent-primary)]/10 transition-colors duration-500" />
                </div>
              );
            })}
          </div>
        </div>
      )}


      {/* Gap Analysis + Tips */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6 animate-fade-in-up delay-2">
        {scorecard.gap_analysis && (
          <div className="border border-[var(--danger)] bg-black p-6">
            <h3 className="font-bold mb-6 flex items-center gap-3 text-[11px] text-[var(--danger)] uppercase tracking-widest">
              <AlertTriangle size={16} />
              Areas_To_Improve
            </h3>
            <ul className="space-y-4">
              {scorecard.gap_analysis.map((gap: string, i: number) => (
                <li key={i} className="flex gap-4 text-xs leading-relaxed text-[var(--text-secondary)]">
                  <span className="text-[var(--danger)] shrink-0 mt-0.5">!</span>
                  {gap}
                </li>
              ))}
            </ul>
          </div>
        )}

        {scorecard.tailored_tips && (
          <div className="border border-[var(--success)] bg-black p-6">
            <h3 className="font-bold mb-6 flex items-center gap-3 text-[11px] text-[var(--success)] uppercase tracking-widest">
              <ShieldCheck size={16} />
              Recommended_Optimizations
            </h3>
            <ul className="space-y-4">
              {scorecard.tailored_tips.map((tip: string, i: number) => (
                <li key={i} className="flex gap-4 text-xs leading-relaxed text-[var(--text-secondary)]">
                  <span className="text-[var(--success)] shrink-0 mt-0.5">+</span>
                  {tip}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Global Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          onClick={handleDownloadPDF}
          disabled={isDownloading}
          className="flex items-center justify-center gap-3 py-4 border border-[var(--border-primary)] text-sm font-bold uppercase tracking-[0.2em] text-[var(--border-primary)] hover:bg-[var(--border-primary)] hover:text-black disabled:opacity-50 transition-all cursor-pointer"
        >
          {isDownloading ? (
            <div className="flex items-center gap-2">
              <div className="flex gap-1">
                <div className="w-1 h-1 rounded-full bg-[var(--accent-primary)] animate-pulse" />
                <div className="w-1 h-1 rounded-full bg-[var(--accent-primary)] animate-pulse [animation-delay:0.2s]" />
                <div className="w-1 h-1 rounded-full bg-[var(--accent-primary)] animate-pulse [animation-delay:0.4s]" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-widest opacity-70">Exporting</span>
            </div>
          ) : (
            <>
              <Download size={18} />
              <span>[ EXPORT_DIAGNOSTICS_PDF ]</span>
            </>
          )}
        </button>
        <button 
           onClick={onRestart} 
           className="flex items-center justify-center gap-3 py-4 bg-[var(--border-primary)] text-black text-sm font-bold uppercase tracking-[0.2em] hover:bg-white transition-all cursor-pointer"
        >
          <RotateCcw size={18} />
          <span>[ INITIALIZE_NEW_SESSION ]</span>
        </button>
      </div>
      <p role={exportState === 'error' ? 'alert' : 'status'} className="feedback-export-status">
        {exportState === 'pending' && 'Preparing your PDF…'}
        {exportState === 'success' && 'PDF downloaded. You can export it again.'}
        {exportState === 'error' && 'PDF could not be downloaded. Check your connection and choose Download PDF to try again. Your feedback is still here.'}
      </p>
    </div>
  );
};
