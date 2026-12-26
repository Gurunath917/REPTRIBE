import { Cloud, FlaskConical, User } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BrandLogo } from './BrandLogo';
import { ExperienceModeSwitch } from './ExperienceModeSwitch';
import { useAuth } from '../hooks/useAuth';

/**
 * Shown on /squad and /progress while in Live Mode so fictional Demo Squad
 * data is never presented as live Firestore records during Phase 2A.
 */
export function LivePlaceholderScreen({ section }) {
  const navigate = useNavigate();
  const { setExperienceMode, profile } = useAuth();

  const isSquad = section === 'squad';

  return (
    <div className="px-4 pt-3 pb-32 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <BrandLogo />
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#B7FF00]">
          <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
          Live Mode
        </span>
      </header>

      <ExperienceModeSwitch />

      <section className="rep-card p-5 space-y-4 mt-2">
        <div className="space-y-1.5">
          <p className="text-[12px] font-semibold text-[#B7FF00]">
            {isSquad ? 'Live Squads' : 'Live Progress · Coming Soon'}
          </p>
          <h1 className="text-[22px] font-extrabold text-[#F4F7F2] tracking-[-0.02em]">
            {isSquad ? 'Train together in real time' : 'Shared streaks & history are on the way'}
          </h1>
          <p className="text-[13.5px] text-[#A4AEA5] leading-relaxed">
            {isSquad
              ? 'Create a squad or join friends with an invite code. Demo Squad members always stay local.'
              : 'Your profile and live squad are ready. Daily mission credits, shared streaks, badges, and Pulses will appear here soon.'}
          </p>
        </div>

        {profile && (
          <div className="rounded-[14px] bg-[#101812] border border-white/[0.08] px-4 py-3 text-[12.5px] text-[#A4AEA5]">
            Signed in as <span className="text-[#F4F7F2] font-bold">{profile.nickname}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
          >
            <User className="w-4 h-4" />
            <span>Open Live Profile</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExperienceMode('demo');
              navigate(isSquad ? '/squad' : '/progress');
            }}
            className="rep-btn-secondary w-full flex items-center justify-center gap-2 text-[14px] cursor-pointer"
          >
            <FlaskConical className="w-4 h-4" />
            <span>Explore Demo {isSquad ? 'Squad' : 'Progress'}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
