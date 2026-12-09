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
      {/* Mic Toggle */}
      <button
        onClick={onToggleMute}
        className="btn-secondary"
        aria-pressed={isMuted}
        title={isMuted ? "Unmute" : "Mute"}
        aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
        disabled={status !== 'active'}
      >
        {isMuted ? <MicOff size={18} className="md:w-5 md:h-5" /> : <Mic size={18} className="md:w-5 md:h-5" />}
        <span>{isMuted ? 'Unmute microphone' : 'Mute microphone'}</span>
      </button>

      {/* Finish Answer - Primary Action */}
      <button
        onClick={onFinish}
        className="btn-primary flex items-center justify-center"
        title="Finish Answer"
        aria-label="Finish answer"
        disabled={status !== 'active'}
      >
        <Check size={20} strokeWidth={3} className="md:w-6 md:h-6 group-active:scale-90 transition-transform" />
        <span>Finish answer</span>
      </button>

      {/* End Interview */}
      <button
        onClick={onEnd}
        className="btn-secondary"
        title="End Interview"
        aria-label="End interview"
        disabled={status === 'ending' || status === 'connecting'}
      >
        <X size={18} className="md:w-5 md:h-5" />
        <span>End interview</span>
      </button>
    </div>
  );
};

export default ControlDock;
