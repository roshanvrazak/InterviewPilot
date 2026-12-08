import React, { useEffect, useRef, useState } from 'react';

interface JDInputProps {
  value: string;
  status: string;
  onJDChange: (jd: string) => void;
  onStatusChange: (status: string) => void;
}

export const JDInput: React.FC<JDInputProps> = ({ value, status, onJDChange, onStatusChange }) => {
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const statusCallback = useRef(onStatusChange);
  statusCallback.current = onStatusChange;
  useEffect(() => () => {
    revision.current++;
    if (request.current) {
      request.current.abort();
      statusCallback.current('Upload cancelled. Choose a file again or paste the text below.');
    }
  }, []);

  const cancel = () => {
    revision.current++;
    request.current?.abort();
    request.current = null;
    setLoading(false);
  };
  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    cancel();
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      onStatusChange('Choose a PDF or DOCX file, or paste the job description below.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const current = revision.current;
    setLoading(true);
    onStatusChange(`Reading ${file.name}… You can still paste text instead.`);
    const form = new FormData();
    form.append('file', file);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:8000'}/api/parse-jd`, {
        method: 'POST', body: form, signal: controller.signal,
      });
      if (!response.ok) throw new Error('Upload failed');
      const data = await response.json();
      if (typeof data.text !== 'string' || !data.text.trim()) throw new Error('No text');
      if (current !== revision.current) return;
      onJDChange(data.text);
      onStatusChange(`Loaded ${file.name}. Review or edit the text below.`);
    } catch {
      if (current === revision.current) onStatusChange('Could not read this file. Try another PDF or DOCX, or paste the text below. Your choices are unchanged.');
    } finally {
      if (current === revision.current) { setLoading(false); request.current = null; }
    }
  };

  return (
    <div className="surface-elevated rounded-xl p-5">
      <label htmlFor="job-description" className="block font-semibold mb-2">JOB DESCRIPTION</label>
      <p id="jd-help" className="text-sm mb-3">Optional. Paste text or upload a PDF / DOCX. You can practice without one.</p>
      <textarea id="job-description" aria-describedby="jd-help jd-status" className="w-full h-28 p-3 rounded-xl mb-3"
        style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
        placeholder="Paste the job description here for tailored questions..." value={value}
        onChange={event => { cancel(); onStatusChange(''); onJDChange(event.target.value); }} />
      <label className="file-control btn-secondary inline-flex">
        Choose File
        <input type="file" accept=".pdf,.docx" onChange={upload} className="sr-only" />
      </label>
      <p id="jd-status" role="status" aria-busy={loading} className="text-sm mt-3">{status}</p>
    </div>
  );
};
