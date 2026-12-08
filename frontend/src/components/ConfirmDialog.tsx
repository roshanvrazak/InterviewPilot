import { useEffect, useRef } from 'react';

export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel }: {
  title: string; children: React.ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { dialog.current?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={dialog} aria-labelledby="confirmation-title"
    className="surface fixed inset-0 m-auto rounded-lg p-6 max-w-lg w-[calc(100%_-_2rem)] max-h-[calc(100dvh_-_2rem)] overflow-y-auto"
    onCancel={event => { event.preventDefault(); onCancel(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const buttons = dialog.current!.querySelectorAll('button');
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }}>
    <h2 id="confirmation-title" className="text-xl mb-3">{title}</h2>
    <p>{children}</p>
    <div className="flex flex-wrap gap-3 mt-6">
      <button autoFocus className="btn-secondary" onClick={onCancel}>Keep practicing</button>
      <button className="btn-primary" onClick={onConfirm}>{confirmLabel}</button>
    </div>
  </dialog>;
}
