export function BrandLogo({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width={compact ? 26 : 28}
        height={compact ? 26 : 28}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1.5"
          y="1.5"
          width="29"
          height="29"
          rx="9"
          fill="#0E1510"
          stroke="rgba(183,255,0,0.45)"
          strokeWidth="1.5"
        />
        <path
          d="M6.5 17.5H10.5L13.2 10.5L17.2 21.5L20.3 14.5L22.1 17.5H25.5"
          stroke="#B7FF00"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!compact && (
        <span className="text-[15px] font-extrabold tracking-[0.12em] text-[#F4F7F2] whitespace-nowrap">
          REP<span className="text-[#B7FF00]">TRIBE</span>
        </span>
      )}
    </div>
  );
}

export function MemberAvatar({ initials, color = '#1F2C21', textColor = '#F4F7F2', size = 36, ring = false, name }) {
  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: color,
        color: textColor,
      }}
      className={`rounded-full flex items-center justify-center font-bold shrink-0 select-none tracking-tight ${
        ring ? 'ring-2 ring-[#0E1410]' : 'border border-white/10'
      }`}
      aria-label={name ? `${name} avatar` : undefined}
      title={name}
    >
      <span style={{ fontSize: `${Math.max(10, Math.round(size * 0.34))}px` }}>{initials}</span>
    </div>
  );
}
