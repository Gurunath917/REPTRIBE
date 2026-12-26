import { Check, Flame, Moon, RotateCcw, Share2, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BadgeIcon } from '../components/BadgeIcon';
import { ShareRecapSheet } from '../components/ShareRecapSheet';
import { BADGE_DEFINITIONS } from '../constants/designTokens';
import { useRepTribe } from '../hooks/useRepTribe';
import { getKolkataDateKey, getWeekDays, getWeekStartKey } from '../utils/dateUtils';
import { buildWeeklyRecapShareData } from '../utils/recapShare';

export function ProgressScreen() {
  const { state, batteryPercentage, toggleComebackDemo, showToast } = useRepTribe();
  const [shareOpen, setShareOpen] = useState(false);
  const todayKey = getKolkataDateKey();
  const weekStartKey = getWeekStartKey(todayKey);
  const weekDays = useMemo(() => getWeekDays(weekStartKey), [weekStartKey]);

  const unlockedSet = new Set(state.user.unlockedBadgeIds || []);
  const unlockedCount = BADGE_DEFINITIONS.filter((b) => unlockedSet.has(b.id)).length;

  const recapData = useMemo(() => {
    const completedThisWeek = weekDays.filter((d) => state.personalHistory?.[d.key] === 'completed').length;
    const restThisWeek = weekDays.filter((d) => state.personalHistory?.[d.key] === 'rest').length;
    const hasSquad = Boolean(state.squad?.name && Number(state.squad?.weeklyTarget) > 0);
    return buildWeeklyRecapShareData({
      mode: 'demo',
      weekLabel: state.weeklyRecap.weekLabel,
      squadName: hasSquad ? state.squad.name : null,
      weekCompleted: state.squad.weeklyContributions,
      weekTarget: state.squad.weeklyTarget,
      batteryPercentage,
      trophyUnlocked: hasSquad && state.squad.weeklyContributions >= state.squad.weeklyTarget,
      currentStreak: state.user.personalStreak,
      completedThisWeek,
      restThisWeek,
      badgesUnlockedCount: unlockedCount,
      totalBadges: BADGE_DEFINITIONS.length,
    });
  }, [
    weekDays,
    state.personalHistory,
    state.weeklyRecap.weekLabel,
    state.squad.name,
    state.squad.weeklyContributions,
    state.squad.weeklyTarget,
    batteryPercentage,
    state.user.personalStreak,
    unlockedCount,
  ]);

  return (
    <div className="px-4 pt-4 pb-32 space-y-5">
      {/* Header */}
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-extrabold text-[#F4F7F2] tracking-[-0.03em]">
            Progress
          </h1>
          <p className="text-[12.5px] text-[#A4AEA5]">
            {state.weeklyRecap.weekLabel} · Demo Mode · IST
          </p>
        </div>
        {state.isDemoMode && (
          <button
            type="button"
            onClick={() => toggleComebackDemo(!state.comebackDemoActive)}
            className="text-[12px] font-semibold text-[#B7FF00] hover:underline min-h-[36px] flex items-center gap-1 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{state.comebackDemoActive ? 'Hide comeback' : 'Try comeback (Demo)'}</span>
          </button>
        )}
      </header>

      {/* Personal Streak Hero Card */}
      <section className="rep-card p-5 flex items-center justify-between gap-4">
        <div>
          <p className="text-[12.5px] text-[#A4AEA5] font-medium">Current personal streak</p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-[44px] leading-none font-extrabold text-[#F4F7F2] tracking-[-0.04em] tabular-nums">
              {state.user.personalStreak}
            </span>
            <span className="text-[16px] font-bold text-[#B7FF00]">days</span>
          </div>
          <p className="text-[12.5px] text-[#A4AEA5] mt-1.5">
            Protected on rest days · Zero guilt
          </p>
        </div>
        <div className="w-14 h-14 rounded-2xl bg-[#162415] border border-[#B7FF00]/35 flex items-center justify-center shrink-0">
          <Flame className="w-7 h-7 text-[#B7FF00]" strokeWidth={2.1} />
        </div>
      </section>

      {/* Monday–Sunday Weekly Calendar */}
      <section className="rep-card p-4 space-y-3" aria-label="Weekly calendar">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[15px] font-bold text-[#F4F7F2]">This Week</h2>
          <span className="text-[11.5px] text-[#A4AEA5]">Starts Monday</span>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center">
          {weekDays.map((day) => {
            const status = state.personalHistory?.[day.key];
            const isToday = day.key === todayKey;

            return (
              <div
                key={day.key}
                className={`rounded-[13px] py-2.5 px-1 border flex flex-col items-center gap-1.5 ${
                  status === 'completed'
                    ? 'bg-[#B7FF00]/14 border-[#B7FF00]/55'
                    : status === 'rest'
                      ? 'bg-[#172118] border-white/[0.16]'
                      : isToday
                        ? 'bg-[#131B14] border-[#B7FF00]/45'
                        : 'bg-[#0B100C] border-white/[0.06]'
                }`}
              >
                <span className={`text-[11px] font-semibold ${isToday ? 'text-[#B7FF00]' : 'text-[#A4AEA5]'}`}>
                  {day.letter}
                </span>
                <div className="w-6 h-6 rounded-full flex items-center justify-center">
                  {status === 'completed' ? (
                    <Check className="w-3.5 h-3.5 text-[#B7FF00]" strokeWidth={3} />
                  ) : status === 'rest' ? (
                    <Moon className="w-3.5 h-3.5 text-[#A4AEA5]" />
                  ) : (
                    <span className={`text-[12px] font-bold tabular-nums ${isToday ? 'text-[#F4F7F2]' : 'text-[#A4AEA5]/70'}`}>
                      {day.dayNum}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-center gap-4 text-[11.5px] text-[#A4AEA5] pt-1">
          <span className="inline-flex items-center gap-1">
            <Check className="w-3 h-3 text-[#B7FF00]" strokeWidth={3} /> Completed
          </span>
          <span className="inline-flex items-center gap-1">
            <Moon className="w-3 h-3 text-[#A4AEA5]" /> Rest day
          </span>
        </div>
      </section>

      {/* Personal Stats Grid */}
      <section className="grid grid-cols-2 gap-2.5" aria-label="Progress stats">
        <div className="rep-card p-4">
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none">
            {state.user.totalCompletedMissions}
          </div>
          <div className="text-[12.5px] text-[#A4AEA5] mt-1.5">Completed missions</div>
        </div>
        <div className="rep-card p-4">
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none">
            {state.user.totalSquadContributions}
          </div>
          <div className="text-[12.5px] text-[#A4AEA5] mt-1.5">Squad contributions</div>
        </div>
        <div className="rep-card p-4">
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none">
            {state.user.pulsesSent + state.user.pulsesReceived}
          </div>
          <div className="text-[12.5px] text-[#A4AEA5] mt-1.5">Pulses exchanged</div>
        </div>
        <div className="rep-card p-4">
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none">
            {state.user.comebacks}
          </div>
          <div className="text-[12.5px] text-[#A4AEA5] mt-1.5">Comebacks</div>
        </div>
      </section>

      {/* Weekly Recap Card */}
      <section className="rounded-[18px] p-5 bg-gradient-to-br from-[#162316] to-[#0D130E] border border-[#B7FF00]/25 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#B7FF00]">
            <Sparkles className="w-3.5 h-3.5" />
            Weekly Recap
          </span>
          <span className="text-[11.5px] text-[#A4AEA5] tabular-nums">
            Battery {batteryPercentage}%
          </span>
        </div>
        <p className="text-[14px] text-[#F4F7F2] font-semibold leading-relaxed">
          {state.weeklyRecap.highlightText}
        </p>
        <p className="text-[12.5px] text-[#A4AEA5] leading-snug">
          Highlight: {state.weeklyRecap.topMoment}
        </p>
        <div className="pt-1">
          <button
            type="button"
            data-testid="demo-share-recap-btn"
            onClick={() => setShareOpen(true)}
            className="rep-btn-secondary px-3.5 min-h-[38px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-[#B7FF00]" aria-hidden="true" />
            <span>Share recap</span>
          </button>
        </div>
      </section>

      {/* Achievement Collection */}
      <section className="space-y-3" aria-label="Achievements">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-[16px] font-bold text-[#F4F7F2]">Achievements</h2>
          <span className="text-[12px] text-[#A4AEA5] tabular-nums">
            {unlockedCount}/{BADGE_DEFINITIONS.length} unlocked
          </span>
        </div>

        <div className="space-y-2.5">
          {BADGE_DEFINITIONS.map((badge) => {
            const unlocked = unlockedSet.has(badge.id);
            return (
              <div
                key={badge.id}
                className={`rep-card p-3.5 flex items-center gap-3.5 ${
                  unlocked ? '' : 'opacity-70'
                }`}
              >
                <BadgeIcon id={badge.id} unlocked={unlocked} size={52} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[14.5px] font-bold text-[#F4F7F2] truncate">
                      {badge.title}
                    </h3>
                    <span
                      className={`text-[11px] font-bold shrink-0 ${
                        unlocked ? 'text-[#B7FF00]' : 'text-[#A4AEA5]'
                      }`}
                    >
                      {unlocked ? 'Unlocked' : 'Locked'}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[#A4AEA5] mt-0.5 leading-snug">
                    {badge.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <ShareRecapSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        recapData={recapData}
        onNotify={showToast}
      />
    </div>
  );
}
