import { Check, Flame, Moon, Share2, Sparkles, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgeIcon } from '../components/BadgeIcon';
import { ShareRecapSheet } from '../components/ShareRecapSheet';
import { BADGE_DEFINITIONS } from '../constants/designTokens';
import { useLiveFitness } from '../hooks/useLiveFitness';
import { useLiveSquad } from '../hooks/useLiveSquad';
import { buildWeeklyRecapShareData } from '../utils/recapShare';

export function LiveProgressScreen() {
  const navigate = useNavigate();
  const { squad } = useLiveSquad();
  const {
    todayKey,
    weekLabel,
    weekDays,
    historyStatusMap,
    stats,
    batteryPercentage,
    weeklyRecap,
    historyLoading,
    claimedTrophies,
    eligibleTrophyClaims,
    claimPendingId,
    claimError,
    submitClaimSquadTrophy,
    weekDoc,
    weekCompleted,
    weekTarget,
    showLiveToast,
  } = useLiveFitness();

  const [shareOpen, setShareOpen] = useState(false);

  const hasActiveSquad = Boolean(squad && squad.status === 'active');
  const unlockedSet = new Set(stats.unlockedBadgeIds || []);
  if (Array.isArray(claimedTrophies) && claimedTrophies.length > 0) {
    unlockedSet.add('squad-champion');
  }
  const nextTrophyClaim = eligibleTrophyClaims?.[0] || null;
  const unlockedCount = BADGE_DEFINITIONS.filter((b) => unlockedSet.has(b.id)).length;

  const recapData = useMemo(() => {
    const completedThisWeek = weekDays.filter((d) => historyStatusMap?.[d.key] === 'completed').length;
    const restThisWeek = weekDays.filter((d) => historyStatusMap?.[d.key] === 'rest').length;
    return buildWeeklyRecapShareData({
      mode: 'live',
      weekLabel,
      squadName: hasActiveSquad ? squad.name : null,
      weekCompleted: hasActiveSquad ? weekCompleted : 0,
      weekTarget: hasActiveSquad ? weekTarget : 0,
      batteryPercentage: hasActiveSquad ? batteryPercentage : 0,
      trophyUnlocked: hasActiveSquad && Boolean(weekDoc?.trophyUnlocked),
      currentStreak: stats.currentStreak,
      completedThisWeek,
      restThisWeek,
      badgesUnlockedCount: unlockedCount,
      totalBadges: BADGE_DEFINITIONS.length,
    });
  }, [
    weekDays,
    historyStatusMap,
    weekLabel,
    hasActiveSquad,
    squad?.name,
    weekCompleted,
    weekTarget,
    batteryPercentage,
    weekDoc?.trophyUnlocked,
    stats.currentStreak,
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
            {weekLabel} · Live Mode · IST
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="text-[12px] font-semibold text-[#B7FF00] hover:underline min-h-[36px] flex items-center cursor-pointer shrink-0"
        >
          Edit profile
        </button>
      </header>

      {/* Personal Streak Hero Card */}
      <section className="rep-card p-5 flex items-center justify-between gap-4">
        <div>
          <p className="text-[12.5px] text-[#A4AEA5] font-medium">Current personal streak</p>
          <div className="flex items-baseline gap-2 mt-1">
            <span
              className="text-[44px] leading-none font-extrabold text-[#F4F7F2] tracking-[-0.04em] tabular-nums"
              data-testid="live-current-streak"
            >
              {historyLoading ? '—' : stats.currentStreak}
            </span>
            <span className="text-[16px] font-bold text-[#B7FF00]">
              {!historyLoading && stats.currentStreak === 1 ? 'day' : 'days'}
            </span>
          </div>
          <p className="text-[12.5px] text-[#A4AEA5] mt-1.5">
            Longest: {stats.longestStreak} day{stats.longestStreak === 1 ? '' : 's'} · Protected on rest days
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
          <span className="text-[11.5px] text-[#A4AEA5]">Starts Monday (IST)</span>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center">
          {weekDays.map((day) => {
            const status = historyStatusMap?.[day.key];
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
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none" data-testid="live-stat-missions">
            {stats.totalCompletedMissions}
          </div>
          <div className="text-[12.5px] text-[#A4AEA5] mt-1.5">Completed missions</div>
        </div>
        <div className="rep-card p-4">
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none" data-testid="live-stat-contributions">
            {stats.totalSquadContributions}
          </div>
          <div className="text-[12.5px] text-[#A4AEA5] mt-1.5">Squad contributions</div>
        </div>
        <div className="rep-card p-4">
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none" data-testid="live-stat-pulses">
            {(Number(stats.pulsesSent) || 0) + (Number(stats.pulsesReceived) || 0)}
          </div>
          <div className="text-[12.5px] text-[#A4AEA5] mt-1.5">Pulses exchanged</div>
        </div>
        <div className="rep-card p-4">
          <div className="text-[28px] font-extrabold text-[#F4F7F2] tabular-nums leading-none" data-testid="live-stat-comebacks">
            {stats.comebacks}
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
          {hasActiveSquad && (
            <span className="text-[11.5px] text-[#A4AEA5] tabular-nums">
              Battery {batteryPercentage}%
            </span>
          )}
        </div>
        <p className="text-[14px] text-[#F4F7F2] font-semibold leading-relaxed">
          {weeklyRecap.highlightText}
        </p>
        <p className="text-[12.5px] text-[#A4AEA5] leading-snug">
          {weeklyRecap.topMoment}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            data-testid="live-share-recap-btn"
            onClick={() => setShareOpen(true)}
            className="rep-btn-secondary px-3.5 min-h-[38px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-[#B7FF00]" aria-hidden="true" />
            <span>Share recap</span>
          </button>
          {!hasActiveSquad && (
            <button
              type="button"
              onClick={() => navigate('/squad')}
              className="rep-pill-action px-4 min-h-[38px] text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Create or Join Squad</span>
            </button>
          )}
        </div>
      </section>

      {/* Achievement Collection */}
      <section className="space-y-3" aria-label="Achievements">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-[16px] font-bold text-[#F4F7F2]">Achievements</h2>
          <span className="text-[12px] text-[#A4AEA5] tabular-nums" data-testid="live-badges-count">
            {unlockedCount}/{BADGE_DEFINITIONS.length} unlocked
          </span>
        </div>

        <div className="space-y-2.5">
          {BADGE_DEFINITIONS.map((badge) => {
            const unlocked = unlockedSet.has(badge.id);
            const showClaimAction = badge.id === 'squad-champion' && Boolean(nextTrophyClaim);
            const isClaimingThis = showClaimAction && claimPendingId === nextTrophyClaim.claimId;
            return (
              <div
                key={badge.id}
                data-testid={`live-badge-${badge.id}`}
                data-unlocked={unlocked ? 'true' : 'false'}
                className={`rep-card p-3.5 flex items-center gap-3.5 ${
                  unlocked || showClaimAction ? '' : 'opacity-70'
                }`}
              >
                <BadgeIcon id={badge.id} unlocked={unlocked} size={52} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[14.5px] font-bold text-[#F4F7F2] truncate">
                      {badge.title}
                    </h3>
                    {showClaimAction ? (
                      <button
                        type="button"
                        data-testid="claim-squad-champion-btn"
                        disabled={Boolean(claimPendingId)}
                        onClick={() => submitClaimSquadTrophy(nextTrophyClaim)}
                        className="rep-pill-action px-3 min-h-[30px] text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {isClaimingThis
                          ? 'Syncing…'
                          : nextTrophyClaim.isLegacyReconcileHint
                            ? 'Sync badge'
                            : unlocked
                              ? 'Claim +1'
                              : 'Claim'}
                      </button>
                    ) : (
                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          unlocked ? 'text-[#B7FF00]' : 'text-[#A4AEA5]'
                        }`}
                      >
                        {unlocked ? 'Unlocked' : 'Locked'}
                      </span>
                    )}
                  </div>
                  <p className="text-[12.5px] text-[#A4AEA5] mt-0.5 leading-snug">
                    {showClaimAction
                      ? `Eligible from week of ${nextTrophyClaim.weekStartKey} (${nextTrophyClaim.squadName}).`
                      : badge.description}
                  </p>
                  {badge.id === 'squad-champion' && claimError && (
                    <p
                      className="text-[11.5px] text-[#F4F7F2] mt-1 leading-snug"
                      role="alert"
                    >
                      {claimError}
                    </p>
                  )}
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
        onNotify={showLiveToast}
      />
    </div>
  );
}
