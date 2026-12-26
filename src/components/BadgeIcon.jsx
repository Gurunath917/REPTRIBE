import { CalendarCheck2, Footprints, RotateCcw, Trophy, Zap } from 'lucide-react';

const ICON_MAP = {
  'first-step': Footprints,
  'first-pulse': Zap,
  'seven-day-consistency': CalendarCheck2,
  'comeback-champion': RotateCcw,
  'squad-champion': Trophy,
};

export function BadgeIcon({ id, unlocked, size = 56 }) {
  const Icon = ICON_MAP[id] || Trophy;

  return (
    <div
      style={{ width: `${size}px`, height: `${size}px` }}
      className="relative flex items-center justify-center shrink-0"
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M32 4L55 17.2V46.8L32 60L9 46.8V17.2L32 4Z"
          fill={unlocked ? '#162414' : '#0D120E'}
          stroke={unlocked ? '#B7FF00' : 'rgba(255,255,255,0.14)'}
          strokeWidth={unlocked ? '2' : '1.4'}
        />
        {unlocked && (
          <path
            d="M32 10L49.5 20.1V43.9L32 54L14.5 43.9V20.1L32 10Z"
            fill="rgba(183,255,0,0.08)"
            stroke="rgba(183,255,0,0.28)"
            strokeWidth="1"
          />
        )}
      </svg>
      <Icon
        className={`absolute w-5 h-5 ${unlocked ? 'text-[#B7FF00]' : 'text-[#A4AEA5]/50'}`}
        strokeWidth={unlocked ? 2.2 : 1.7}
      />
    </div>
  );
}
