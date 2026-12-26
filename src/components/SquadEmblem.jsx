import { Compass, Flame, Mountain, Shield, Sparkles, Zap } from 'lucide-react';

const EMBLEM_ICONS = {
  shield: Shield,
  flame: Flame,
  zap: Zap,
  compass: Compass,
  mountain: Mountain,
  sparkles: Sparkles,
};

export function SquadEmblem({ emblemId = 'shield', size = 48, className = '' }) {
  const Icon = EMBLEM_ICONS[emblemId] || Shield;
  const iconSize = Math.max(18, Math.round(size * 0.46));

  return (
    <div
      style={{ width: `${size}px`, height: `${size}px` }}
      className={`rounded-[15px] bg-[#162216] border border-[#B7FF00]/30 flex items-center justify-center shrink-0 text-[#B7FF00] ${className}`}
      aria-hidden="true"
    >
      <Icon style={{ width: `${iconSize}px`, height: `${iconSize}px` }} strokeWidth={2.2} />
    </div>
  );
}
