import { motion } from 'framer-motion';
import { Trophy } from 'lucide-react';
import { MemberAvatar } from './BrandLogo';

const TOTAL_SEGMENTS = 12;

export function LivingSquadBattery({
  squad,
  percentage,
  remaining,
  onOpenSquad,
  modeLabel = 'Demo Squad',
  trophyUnlocked = false,
}) {
  const filledCount = Math.min(
    TOTAL_SEGMENTS,
    Math.max(0, Math.round((percentage / 100) * TOTAL_SEGMENTS))
  );
  const isFull = trophyUnlocked || percentage >= 100;

  return (
    <section
      aria-label="Living Squad Battery"
      className="rep-card p-4 relative overflow-hidden"
    >
      {/* Subtle top-right core glow proportional to battery charge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-12 w-48 h-48 rounded-full transition-opacity duration-700"
        style={{
          background:
            'radial-gradient(circle, rgba(183,255,0,0.22) 0%, rgba(183,255,0,0.04) 45%, rgba(0,0,0,0) 75%)',
          opacity: Math.max(0.35, percentage / 100),
        }}
      />

      {/* Header row */}
      <div className="flex items-start justify-between gap-3 relative z-10">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-[#A4AEA5] font-medium">
            <span>{modeLabel}</span>
            <span aria-hidden="true">·</span>
            <span>Living Battery</span>
          </div>
          <h2 className="text-[20px] font-bold text-[#F4F7F2] tracking-[-0.02em] mt-0.5 truncate">
            {squad.name}
          </h2>
        </div>

        <button
          type="button"
          onClick={onOpenSquad}
          className="text-[12px] font-semibold text-[#B7FF00] hover:text-[#d2ff5c] whitespace-nowrap shrink-0 min-h-[36px] px-1 flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B7FF00] rounded-lg"
        >
          View squad
        </button>
      </div>

      {/* Hero SVG Living Energy Battery */}
      <div className="mt-3.5 relative z-10">
        <div className="flex items-baseline justify-between mb-2">
          <div className="flex items-baseline gap-1.5">
            <motion.span
              key={percentage}
              initial={{ opacity: 0.6, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="text-[46px] leading-none font-extrabold tracking-[-0.04em] text-[#F4F7F2] tabular-nums"
              data-testid="battery-percentage"
            >
              {percentage}
            </motion.span>
            <span className="text-[20px] font-bold text-[#B7FF00]">%</span>
          </div>

          <div className="text-right">
            <div
              className="text-[20px] font-bold text-[#F4F7F2] tabular-nums leading-tight"
              data-testid="battery-ratio"
            >
              {squad.weeklyContributions}
              <span className="text-[#A4AEA5] font-semibold">/{squad.weeklyTarget}</span>
            </div>
            <div className="text-[12px] text-[#A4AEA5]">weekly missions</div>
          </div>
        </div>

        {/* Custom segmented energy core SVG */}
        <svg
          viewBox="0 0 360 88"
          className="w-full h-auto block"
          role="img"
          aria-label={`Squad battery at ${percentage} percent, ${squad.weeklyContributions} of ${squad.weeklyTarget} weekly missions completed`}
        >
          <defs>
            <linearGradient id="batteryShellGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#090D0A" />
              <stop offset="100%" stopColor="#121A13" />
            </linearGradient>
            <linearGradient id="segmentLimeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D3FF57" />
              <stop offset="55%" stopColor="#B7FF00" />
              <stop offset="100%" stopColor="#8FD400" />
            </linearGradient>
            <filter id="limeGlow" x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer precision casing */}
          <rect
            x="2"
            y="8"
            width="340"
            height="72"
            rx="16"
            fill="url(#batteryShellGrad)"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1.5"
          />

          {/* Subtle internal energy rail */}
          <line
            x1="16"
            y1="44"
            x2="328"
            y2="44"
            stroke="rgba(183,255,0,0.09)"
            strokeWidth="2"
            strokeDasharray="4 6"
          />

          {/* Terminal cap */}
          <rect
            x="345"
            y="29"
            width="11"
            height="30"
            rx="4.5"
            fill={isFull ? '#B7FF00' : 'rgba(183,255,0,0.28)'}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="1"
          />

          {/* 12 Living Lime Energy Segments */}
          {Array.from({ length: TOTAL_SEGMENTS }, (_, idx) => {
            const x = 15 + idx * 26.2;
            const active = idx < filledCount;
            const isLeadingEdge = active && idx === filledCount - 1;
            const segHeight = active ? 46 : 38;
            const segY = 44 - segHeight / 2;

            return (
              <g key={idx}>
                {active && (
                  <motion.rect
                    x={x}
                    y={segY}
                    width="20.5"
                    height={segHeight}
                    rx="5"
                    fill="url(#segmentLimeGrad)"
                    filter={isLeadingEdge || isFull ? 'url(#limeGlow)' : undefined}
                    initial={{ opacity: 0.2, scaleY: 0.4 }}
                    animate={{
                      opacity: isLeadingEdge ? [0.85, 1, 0.85] : 0.96,
                      scaleY: 1,
                    }}
                    transition={
                      isLeadingEdge
                        ? {
                            opacity: { duration: 2.2, repeat: Infinity, ease: 'easeInOut' },
                            scaleY: { duration: 0.4, delay: idx * 0.03 },
                          }
                        : { duration: 0.35, delay: idx * 0.03 }
                    }
                    style={{ transformOrigin: `${x + 10.25}px 44px` }}
                  />
                )}
                {!active && (
                  <rect
                    x={x}
                    y={segY}
                    width="20.5"
                    height={segHeight}
                    rx="5"
                    fill="rgba(255,255,255,0.045)"
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth="0.8"
                  />
                )}
              </g>
            );
          })}

          {/* Inner specular sheen */}
          <rect
            x="14"
            y="14"
            width="316"
            height="10"
            rx="5"
            fill="rgba(255,255,255,0.03)"
          />
        </svg>
      </div>

      {/* Footer row: 4 member avatars + trophy countdown */}
      <div className="mt-3 pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3 relative z-10">
        <div className="flex items-center gap-1.5 shrink-0">
          {squad.members.slice(0, 4).map((member) => (
            <MemberAvatar
              key={member.id}
              initials={member.initials}
              color={member.color}
              textColor={member.textColor}
              size={30}
              name={member.name}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 text-[12.5px] font-medium text-[#A4AEA5] text-right min-w-0">
          <Trophy
            className={`w-4 h-4 shrink-0 ${isFull ? 'text-[#B7FF00]' : 'text-[#A4AEA5]'}`}
            aria-hidden="true"
          />
          <span className="truncate">
            {isFull
              ? 'Trophy unlocked!'
              : `${remaining} left to trophy`}
          </span>
        </div>
      </div>
    </section>
  );
}
