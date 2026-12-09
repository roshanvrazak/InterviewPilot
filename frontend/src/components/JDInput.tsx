import React, { useState } from 'react';
import { Upload, FileText, Database } from 'lucide-react';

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
    <div className="border border-[var(--border-subtle)] bg-black p-8 font-mono">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3 text-[var(--border-primary)]">
           <Database size={16} />
           <label className="text-[11px] font-bold uppercase tracking-[0.25em]">
             Data_Input: JOB_DESCRIPTION
           </label>
        </div>
        <span className="text-[10px] font-bold px-2 py-0.5 border border-[var(--border-subtle)] text-[var(--text-muted)] uppercase tracking-widest">
          OPTIONAL_FIELD
        </span>
      </div>

      <div className="relative mb-6">
          <textarea
            className="w-full h-40 p-5 bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[13px] outline-none transition-all duration-200 resize-none text-white focus:bg-black"
            placeholder="[ PASTE_RAW_TEXT_HERE_FOR_TAILORED_DIAGNOSTICS ]"
            value={pastedJD}
            onChange={(e) => { setPastedJD(e.target.value); onJDChange(e.target.value); }}
          />
          {/* Decorative corner */}
          <div className="absolute top-0 right-0 w-2 h-2 border-t border-r border-[var(--border-primary)] opacity-50" />
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-6 p-4 border border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
        <div className="flex items-center gap-3 text-[var(--text-muted)]">
          <FileText size={16} />
          <span className="text-[11px] font-bold uppercase tracking-widest">
            EXTERNAL_DOC_UPLOAD
          </span>
        </div>
        
        <label className="group flex items-center gap-3 px-6 py-2 border border-[var(--border-primary)] text-[var(--border-primary)] hover:bg-[var(--border-primary)] hover:text-black transition-all cursor-pointer">
          <Upload size={14} />
          <span className="text-[11px] font-bold uppercase tracking-tighter">
            [ EXECUTE: FILE_IMPORT ]
          </span>
          <input type="file" accept=".pdf,.docx" onChange={handleFileUpload} disabled={loading} className="hidden" />
        </label>
      </div>

      {loading && (
        <div className="flex items-center gap-3 text-[11px] font-bold mt-6 text-[var(--border-primary)] animate-pulse uppercase tracking-[0.2em]">
          <div className="w-2 h-2 bg-[var(--border-primary)]" />
          SYSTEM_BUSY: PARSING_DATA_STREAM...
        </div>
      )}
    </div>
  );
};
