import { Home, TrendingUp, Users } from 'lucide-react';
import { NavLink } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/squad', label: 'Squad', icon: Users, end: false },
  { to: '/progress', label: 'Progress', icon: TrendingUp, end: false },
];

export function BottomNav() {
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-32px)] max-w-[398px] pointer-events-none">
      <nav
        aria-label="Primary navigation"
        className="rep-glass-nav rounded-full px-2.5 py-1.5 flex items-center justify-between gap-1 pointer-events-auto"
      >
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
                isActive
                  ? 'bg-[#B7FF00]/12 text-[#B7FF00]'
                  : 'text-[#A4AEA5] hover:text-[#F4F7F2]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon className="w-[19px] h-[19px]" strokeWidth={isActive ? 2.4 : 1.9} aria-hidden="true" />
                <span className={`text-[11px] leading-none tracking-[0.01em] ${isActive ? 'font-bold' : 'font-medium'}`}>
                  {label}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
