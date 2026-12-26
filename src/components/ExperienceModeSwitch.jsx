import { FlaskConical, Radio } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

/**
 * Lightweight switcher separating the local Demo Squad experience
 * from the live Firebase Anonymous Auth + Firestore profile experience.
 */
export function ExperienceModeSwitch({ className = '' }) {
  const { mode, setExperienceMode } = useAuth();

  return (
    <div
      role="tablist"
      aria-label="Experience mode"
      className={`grid grid-cols-2 gap-1 p-1 rounded-[14px] bg-[#0B100C] border border-white/[0.08] ${className}`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'demo'}
        onClick={() => setExperienceMode('demo')}
        data-testid="mode-demo-btn"
        className={`min-h-[38px] rounded-[10px] px-2.5 flex items-center justify-center gap-1.5 text-[12.5px] font-bold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
          mode === 'demo'
            ? 'bg-[#172318] text-[#F4F7F2] border border-white/[0.12]'
            : 'text-[#A4AEA5] hover:text-[#F4F7F2] border border-transparent'
        }`}
      >
        <FlaskConical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Demo Squad</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={mode === 'live'}
        onClick={() => setExperienceMode('live')}
        data-testid="mode-live-btn"
        className={`min-h-[38px] rounded-[10px] px-2.5 flex items-center justify-center gap-1.5 text-[12.5px] font-bold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
          mode === 'live'
            ? 'bg-[#B7FF00] text-[#101800] border border-[#B7FF00]'
            : 'text-[#A4AEA5] hover:text-[#F4F7F2] border border-transparent'
        }`}
      >
        <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Live Mode</span>
      </button>
    </div>
  );
}
