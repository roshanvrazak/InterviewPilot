import React from 'react';
import { Mic, MicOff, Check, X } from 'lucide-react';

interface ControlDockProps {
  isMuted: boolean;
  onToggleMute: () => void;
  onFinish: () => void;
  onEnd: () => void;
  status?: string;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  isMuted,
  onToggleMute,
  onFinish,
  onEnd,
  status
}) => {
  return (
    <div className="flex flex-wrap justify-center items-center gap-3 p-4 surface mx-auto my-6 rounded-lg">
      {/* Status indicator if provided */}
      {status && (
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>{status}</span>
        </div>
      )}

      {/* Mic Toggle */}
      <button
        onClick={onToggleMute}
        className="btn-secondary"
        aria-pressed={isMuted}
        title={isMuted ? "Unmute" : "Mute"}
        aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
      >
        {isMuted ? <MicOff size={18} className="md:w-5 md:h-5" /> : <Mic size={18} className="md:w-5 md:h-5" />}
      </button>

      {/* Finish Answer - Primary Action */}
      <button
        onClick={onFinish}
        className="btn-primary flex items-center justify-center"
        title="Finish Answer"
        aria-label="Finish current answer"
      >
        <Check size={20} strokeWidth={3} className="md:w-6 md:h-6 group-active:scale-90 transition-transform" />
      </button>

      {/* End Interview */}
      <button
        onClick={onEnd}
        className="btn-secondary"
        title="End Interview"
        aria-label="End interview"
      >
        <X size={18} className="md:w-5 md:h-5" />
      </button>
    </div>
  );
};

export default ControlDock;
