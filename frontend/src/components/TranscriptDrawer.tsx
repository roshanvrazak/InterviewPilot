import { useRef, useEffect } from 'react';
import { X } from 'lucide-react';

export interface TranscriptItem {
  speaker: 'interviewer' | 'candidate';
  text: string;
  timestamp?: number;
}

// History contains the same raw chunks as the live stream. Never infer questions
// or remove repeated speech; only coalesce adjacent chunks from the same speaker.
export function appendTranscript(items: TranscriptItem[], item: TranscriptItem, boundary = false): TranscriptItem[] {
  const last = items.at(-1);
  if (!boundary && last?.speaker === item.speaker) {
    return [...items.slice(0, -1), { ...last, text: last.text + item.text }];
  }
  return [...items, item];
}

function TranscriptContent({ transcripts }: { transcripts: TranscriptItem[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    if (following.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [transcripts]);
  return (
    <div ref={scrollRef} className="transcript-scroll" tabIndex={0} aria-label="Transcript messages"
      onScroll={event => {
        const node = event.currentTarget;
        following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
      }}>
      {transcripts.length === 0 ? <p className="text-[var(--text-secondary)]">Speech will appear here as the conversation begins.</p> :
        transcripts.map((item, index) => (
          <div key={index} className="transcript-turn">
            <p className="speaker-label">{item.speaker === 'interviewer' ? 'AI interviewer' : 'Candidate'}</p>
            <p className="whitespace-pre-wrap break-words">{item.text}</p>
          </div>
        ))}
    </div>
  );
}

export function TranscriptPanel({ transcripts }: { transcripts: TranscriptItem[] }) {
  return (
    <section aria-label="Full transcript" className="surface transcript-panel">
      <h2 className="text-lg font-bold p-4 border-b border-[var(--border-subtle)]">Transcript</h2>
      <TranscriptContent transcripts={transcripts} />
    </section>
  );
}

export function TranscriptDrawer({ isOpen, onClose, transcripts }: {
  isOpen: boolean; onClose: () => void; transcripts: TranscriptItem[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    close.current?.focus();
    return () => {
      dialog.current?.close();
      previous?.focus();
    };
  }, [isOpen]);
  return (
    <dialog ref={dialog} className="transcript-dialog" aria-labelledby="transcript-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>('button, [tabindex="0"]');
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}>
      <div className="flex items-center justify-between p-4 border-b border-[var(--border-subtle)]">
        <h2 id="transcript-title" className="text-lg font-bold">Transcript</h2>
        <button ref={close} className="btn-secondary" onClick={onClose} aria-label="Close transcript"><X size={18} /></button>
      </div>
      {isOpen && <TranscriptContent transcripts={transcripts} />}
    </dialog>
  );
}
