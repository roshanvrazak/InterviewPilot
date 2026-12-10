import React, { useEffect, useRef, useState } from 'react';
import { feedbackData, record } from './feedbackData';
import { apiUrl } from '../api';
import './ScorecardPage.css';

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
      const response = await fetch(apiUrl('/api/export-pdf'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scorecard: feedback }), signal: controller.signal,
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) throw new Error('PDF unavailable');
      const blob = await response.blob();
      if (blob.size === 0) throw new Error('Empty PDF');
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'interviewpilot-feedback.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setExportState('success');
    } catch {
      if (!controller.signal.aborted) setExportState('error');
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (request.current === controller) request.current = null;
    }
  };

  return (
    <div className="feedback-workspace">
      <header>
        <h1 ref={heading} tabIndex={-1}>Practice feedback</h1>
        <p>Review the evaluation, then choose what to practice next.</p>
      </header>

      {(feedback.tailored_tips.length > 0 || feedback.gap_analysis.length > 0) && (
        <section className="surface feedback-section" aria-labelledby="priorities-heading">
          <h2 id="priorities-heading">Improvement priorities</h2>
          {feedback.tailored_tips.length > 0 && <>
            <h3>Try next time</h3>
            <ul>{feedback.tailored_tips.map((tip, index) => <li key={index}>{tip}</li>)}</ul>
          </>}
          {feedback.gap_analysis.length > 0 && <>
            <h3>Areas to improve</h3>
            <ul>{feedback.gap_analysis.map((gap, index) => <li key={index}>{gap}</li>)}</ul>
          </>}
        </section>
      )}

      {feedback.summary && <section className="surface feedback-section" aria-labelledby="summary-heading">
        <h2 id="summary-heading">Summary</h2>
        <p>{feedback.summary}</p>
      </section>}

      <section className="surface feedback-section" aria-labelledby="scores-heading">
        <h2 id="scores-heading">Scores and category feedback</h2>
        <p aria-label={feedback.overall_score === null ? 'Overall score unavailable' : `Overall score: ${feedback.overall_score} out of 10`}>
          <strong>Overall score: </strong>{feedback.overall_score === null ? 'Unavailable' : `${feedback.overall_score}/10`}
        </p>
        {Object.entries(feedback.categories).map(([name, category]) => (
          <div className="feedback-category" key={name}>
            <h3>{name.replaceAll('_', ' ')}</h3>
            <p aria-label={category.score === null ? `${name} score unavailable` : `${name} score: ${category.score} out of 10`}>
              {category.score === null ? 'Score unavailable' : `${category.score}/10`}
            </p>
            {category.feedback && <p>{category.feedback}</p>}
          </div>
        ))}
        {feedback.jd_match_score !== undefined && <p><strong>Job-description match: </strong>{feedback.jd_match_score}%</p>}
        <p className="feedback-note">Scores describe this Practice Interview, not a hiring outcome.</p>
      </section>

      <section className="surface feedback-section" aria-labelledby="recording-heading">
        <h2 id="recording-heading">Candidate microphone recording</h2>
        <p className="feedback-note">Your microphone only; the AI interviewer is not included. Available for this visit, not saved in history.</p>
        {audioUrl && !audioFailed
          ? <audio aria-label="Play Candidate microphone recording" controls preload="metadata" src={audioUrl} onError={() => setAudioFailed(true)} />
          : <p role="status">{audioFailed ? 'This recording could not be played. Your feedback and PDF are still available.' : 'No usable microphone recording is available. Your feedback and PDF are still available.'}</p>}
      </section>

      <div className="feedback-actions">
        <button className="btn-primary" onClick={onRestart}>Practice again</button>
        <button className="btn-secondary" onClick={downloadPDF} disabled={exportState === 'pending'} aria-busy={exportState === 'pending'}>
          {exportState === 'pending' ? 'Exporting PDF…' : 'Download PDF'}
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
