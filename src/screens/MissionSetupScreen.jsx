import { ArrowLeft, Check, ShieldCheck, VolumeX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ENERGY_OPTIONS,
  EXPERIENCE_OPTIONS,
  LOCATION_OPTIONS,
  MISSION_DURATION_OPTIONS,
} from '../constants/designTokens';
import { useAuth } from '../hooks/useAuth';
import { useLiveFitness } from '../hooks/useLiveFitness';
import { useRepTribe } from '../hooks/useRepTribe';
import { buildPersonalizedMission } from '../utils/missionEngine';

function OptionGroup({ label, options, value, onChange, cols = 2 }) {
  return (
    <div className="space-y-2.5">
      <h2 className="text-[15px] font-bold text-[#F4F7F2]">{label}</h2>
      <div className={`grid gap-2.5 ${cols === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {options.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              aria-pressed={active}
              className={`p-3.5 rounded-[15px] border text-left transition-colors cursor-pointer min-h-[58px] focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
                active
                  ? 'bg-[#B7FF00]/12 border-[#B7FF00]/75 text-[#F4F7F2]'
                  : 'bg-[#0E1410] border-white/[0.09] text-[#A4AEA5] hover:border-white/25 hover:text-[#F4F7F2]'
              }`}
            >
              <div className={`text-[14.5px] font-bold leading-tight ${active ? 'text-[#B7FF00]' : 'text-[#F4F7F2]'}`}>
                {option.label}
              </div>
              <div className="text-[11.5px] text-[#A4AEA5] mt-1 leading-tight truncate">
                {option.subtitle}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function MissionSetupScreen() {
  const navigate = useNavigate();
  const { isLiveMode } = useAuth();
  const demo = useRepTribe();
  const live = useLiveFitness();

  const initialPrefs = isLiveMode ? live.missionPrefs : demo.state.preferences;

  const [prefs, setPrefs] = useState({
    durationMinutes: initialPrefs.durationMinutes,
    energy: initialPrefs.energy,
    location: initialPrefs.location,
    experience: initialPrefs.experience,
    hostelMode: initialPrefs.hostelMode,
  });

  const previewMission = useMemo(() => buildPersonalizedMission(prefs), [prefs]);

  const updateField = (key, val) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'location' && val === 'hostel') {
        next.hostelMode = true;
      }
      return next;
    });
  };

  const handleBuildAndStart = () => {
    if (isLiveMode) {
      live.saveMissionPreferences(prefs);
    } else {
      demo.saveMissionFromPreferences(prefs);
    }
    navigate('/player');
  };

  return (
    <div className="px-4 pt-4 pb-10 space-y-6">
      {/* Top Bar */}
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="w-11 h-11 rounded-full border border-white/[0.1] bg-[#0E1410]/85 flex items-center justify-center text-[#F4F7F2] hover:border-white/25 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-[20px] font-extrabold text-[#F4F7F2] tracking-[-0.02em]">
            Build Your Mission
          </h1>
          <p className="text-[12.5px] text-[#A4AEA5]">
            Rule-based recommendations · No equipment needed
          </p>
        </div>
      </header>

      {/* Question 1 */}
      <OptionGroup
        label="How much time do you have?"
        options={MISSION_DURATION_OPTIONS}
        value={prefs.durationMinutes}
        onChange={(v) => updateField('durationMinutes', v)}
      />

      {/* Question 2 */}
      <OptionGroup
        label="How’s your energy today?"
        options={ENERGY_OPTIONS}
        value={prefs.energy}
        onChange={(v) => updateField('energy', v)}
        cols={3}
      />

      {/* Question 3 */}
      <OptionGroup
        label="Where are you moving today?"
        options={LOCATION_OPTIONS}
        value={prefs.location}
        onChange={(v) => updateField('location', v)}
      />

      {/* Hostel Mode Toggle */}
      <button
        type="button"
        onClick={() => updateField('hostelMode', !prefs.hostelMode)}
        aria-pressed={prefs.hostelMode}
        className={`w-full p-4 rounded-[18px] border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
          prefs.hostelMode
            ? 'bg-[#142014] border-[#B7FF00]/55'
            : 'bg-[#0E1410] border-white/[0.09]'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              prefs.hostelMode ? 'bg-[#B7FF00]/18 text-[#B7FF00]' : 'bg-white/[0.06] text-[#A4AEA5]'
            }`}
          >
            <VolumeX className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-[#F4F7F2]">Hostel Mode</div>
            <p className="text-[12.5px] text-[#A4AEA5] mt-0.5 leading-snug">
              Quiet movements · No jumping · No equipment · Small floor space
            </p>
          </div>
        </div>
        <div
          className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 flex items-center ${
            prefs.hostelMode ? 'bg-[#B7FF00] justify-end' : 'bg-white/15 justify-start'
          }`}
          aria-hidden="true"
        >
          <div className="w-5 h-5 rounded-full bg-[#0A0F0B] shadow-sm" />
        </div>
      </button>

      {/* Question 4 */}
      <OptionGroup
        label="Experience level"
        options={EXPERIENCE_OPTIONS}
        value={prefs.experience}
        onChange={(v) => updateField('experience', v)}
        cols={3}
      />

      {/* Deterministic Preview Card */}
      <section className="rep-card p-5 space-y-3" aria-live="polite">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[#B7FF00]">
            Recommended match
          </span>
          <span className="text-[12px] text-[#A4AEA5] tabular-nums">
            {previewMission.steps.length} gentle steps
          </span>
        </div>

        <h3 className="text-[21px] font-extrabold text-[#F4F7F2] tracking-[-0.02em]">
          {previewMission.title}
        </h3>

        <p className="text-[13.5px] text-[#A4AEA5] leading-relaxed">
          {previewMission.explanation}
        </p>

        {previewMission.isLowImpact && (
          <div
            data-testid="setup-safety-row"
            className="flex items-center gap-2 text-[12px] font-medium text-[#B7FF00] bg-[#142014] border border-[#B7FF00]/25 rounded-[12px] px-3 py-2"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {prefs.experience === 'beginner'
                ? 'Low-impact · No jumping · Beginner-safe'
                : 'Low-impact · No jumping'}
            </span>
          </div>
        )}

        <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
          {previewMission.steps.slice(0, 4).map((step, i) => (
            <div key={step.id} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="text-[#F4F7F2] flex items-center gap-2 min-w-0 truncate">
                <Check className="w-3.5 h-3.5 text-[#B7FF00] shrink-0" />
                <span className="truncate">
                  {i + 1}. {step.name}
                </span>
              </span>
              <span className="text-[#A4AEA5] tabular-nums shrink-0">{step.durationSec}s</span>
            </div>
          ))}
          {previewMission.steps.length > 4 && (
            <p className="text-[12px] text-[#A4AEA5] pl-5.5">
              +{previewMission.steps.length - 4} more step{previewMission.steps.length - 4 === 1 ? '' : 's'}
            </p>
          )}
        </div>
      </section>

      {/* Primary Action */}
      <div className="pt-1 space-y-2.5">
        <button
          type="button"
          onClick={handleBuildAndStart}
          className="rep-btn-primary w-full text-[16px] cursor-pointer"
        >
          Build My Mission
        </button>
        <p className="text-[11.5px] text-center text-[#A4AEA5] leading-snug" data-testid="setup-safety-guidance">
          {previewMission.safetyGuidance || 'Move at your own comfort. Not medical advice.'}
        </p>
      </div>
    </div>
  );
}
