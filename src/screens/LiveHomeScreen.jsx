import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Moon,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '../components/BottomSheet';
import { BrandLogo, MemberAvatar } from '../components/BrandLogo';
import { ExperienceModeSwitch } from '../components/ExperienceModeSwitch';
import { LivingSquadBattery } from '../components/LivingSquadBattery';
import { useAuth } from '../hooks/useAuth';
import { useLiveFitness } from '../hooks/useLiveFitness';
import { useLiveSquad } from '../hooks/useLiveSquad';
import { getGreetingForKolkata } from '../utils/dateUtils';
import { formatPulseTimeRemaining, formatRelativeTimestamp } from '../utils/liveFitnessLogic';
import { getAvatarOption, getInitialsFromNickname } from '../utils/profileValidation';

export function LiveHomeScreen() {
  const navigate = useNavigate();
  const { authStatus, profile, profileStatus, user } = useAuth();
  const { squad, members, isLoading: squadLoading } = useLiveSquad();
  const {
    todayDoc,
    missionCredited,
    restDayTaken,
    pulseSentToday,
    stats,
    weekDoc,
    weekCompleted,
    weekTarget,
    pendingNextWeekTarget,
    pulseClockMs,
    batteryPercentage,
    remainingToTrophy,
    incomingPulses,
    activityFeed,
    comebackAvailable,
    currentMission,
    liveError,
    historyLoading,
    launchMission,
    launchComebackMission,
    submitLiveRestDay,
    submitAcknowledgePulse,
    setPulseModalOpen,
  } = useLiveFitness();

  const [restConfirmOpen, setRestConfirmOpen] = useState(false);
  const [restBusy, setRestBusy] = useState(false);

  const greeting = getGreetingForKolkata();
  const nickname = profile?.nickname || 'Mover';
  const avatarOpt = getAvatarOption(profile?.avatarId);
  const initials = getInitialsFromNickname(nickname);

  const hasActiveSquad = Boolean(squad && squad.status === 'active');
  const eligiblePulseFriends = members.filter((m) => m.uid !== user?.uid);
  const canPassPulseNow =
    hasActiveSquad &&
    missionCredited &&
    Boolean(todayDoc?.squadCreditGranted && todayDoc?.squadId === squad?.id) &&
    !pulseSentToday &&
    eligiblePulseFriends.length > 0;

  const batterySquadProp = hasActiveSquad
    ? {
        name: squad.name,
        weeklyContributions: weekCompleted,
        weeklyTarget: weekTarget,
        members: members.map((m) => {
          const av = getAvatarOption(m.avatarId);
          return {
            id: m.uid,
            name: m.nickname,
            initials: getInitialsFromNickname(m.nickname),
            color: av.bg,
            textColor: av.fg,
          };
        }),
      }
    : null;

  const handleStartToday = () => {
    launchMission(currentMission);
    navigate('/player');
  };

  const handleStartComeback = () => {
    launchComebackMission();
    navigate('/player');
  };

  const handleConfirmRest = async () => {
    setRestBusy(true);
    await submitLiveRestDay();
    setRestBusy(false);
    setRestConfirmOpen(false);
  };

  const isConnecting = authStatus === 'loading' || (authStatus === 'ready' && profileStatus === 'loading');

  return (
    <div className="px-4 pt-3 pb-32 space-y-3.5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <BrandLogo />
        <button
          type="button"
          onClick={() => navigate('/profile')}
          aria-label="Open guest profile settings"
          data-testid="live-profile-btn"
          className="flex items-center gap-2 rounded-full pl-2.5 pr-1 py-1 border border-white/[0.1] bg-[#0E1410]/85 hover:border-white/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
        >
          <span className="text-[12px] font-semibold text-[#F4F7F2] max-w-[92px] truncate">
            {nickname}
          </span>
          <MemberAvatar
            initials={initials}
            color={avatarOpt.bg}
            textColor={avatarOpt.fg}
            size={32}
            name={nickname}
          />
        </button>
      </header>

      {/* Demo / Live Switcher */}
      <ExperienceModeSwitch />

      {/* Personal Greeting */}
      <section className="pt-0.5">
        <h1 className="text-[24px] leading-[1.15] font-extrabold tracking-[-0.03em] text-[#F4F7F2]">
          {greeting}, {nickname}
        </h1>
        <p className="text-[13.5px] text-[#A4AEA5] mt-1 leading-snug">
          Every rep moves you forward.
        </p>
      </section>

      {liveError && (
        <div
          role="alert"
          className="rounded-[14px] border border-[#FFB86B]/35 bg-[#231B12] px-3.5 py-2.5 text-[12.5px] text-[#FFD9A8]"
        >
          {liveError}
        </div>
      )}

      {/* Living Squad Battery OR Honest Solo Create/Join CTA */}
      {isConnecting || squadLoading ? (
        <div className="rep-card p-5 space-y-3 animate-pulse" aria-label="Loading live squad">
          <div className="h-4 w-32 rounded bg-white/10" />
          <div className="h-12 w-full rounded-xl bg-white/[0.06]" />
          <div className="h-3 w-48 rounded bg-white/10" />
        </div>
      ) : hasActiveSquad && batterySquadProp ? (
        <div className="space-y-1.5">
          <LivingSquadBattery
            squad={batterySquadProp}
            percentage={batteryPercentage}
            remaining={remainingToTrophy}
            onOpenSquad={() => navigate('/squad')}
            modeLabel="Live Squad"
            trophyUnlocked={Boolean(weekDoc?.trophyUnlocked)}
          />
          {pendingNextWeekTarget !== null && (
            <p
              className="text-[11.5px] text-[#A4AEA5] text-center px-2"
              data-testid="home-scheduled-target-note"
            >
              This week stays locked at <span className="text-[#F4F7F2] font-semibold tabular-nums">{weekTarget}</span> · Next week starts Monday at{' '}
              <span className="text-[#B7FF00] font-semibold tabular-nums">{pendingNextWeekTarget}</span>
            </p>
          )}
        </div>
      ) : (
        <section
          aria-label="Join or create a squad"
          className="rep-card p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-[#B7FF00]">Solo right now</p>
              <h2 className="text-[19px] font-extrabold text-[#F4F7F2] tracking-[-0.02em] mt-0.5">
                Better together.
              </h2>
              <p className="text-[13px] text-[#A4AEA5] mt-1 leading-snug">
                Complete personal missions today, or start a live squad with up to 6 friends.
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#162415] border border-[#B7FF00]/30 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5 text-[#B7FF00]" aria-hidden="true" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/squad')}
              className="rep-btn-primary min-h-[44px] px-3 text-[13.5px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Create Squad</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/squad')}
              className="rep-btn-secondary min-h-[44px] px-3 text-[13.5px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Join Squad</span>
            </button>
          </div>
        </section>
      )}

      {/* Incoming Real Pulse Notification */}
      {incomingPulses.slice(0, 1).map((pulse) => (
        <motion.section
          key={pulse.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          data-testid="live-incoming-pulse"
          className="rounded-[18px] p-4 bg-[#142015] border border-[#B7FF00]/40 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#F4F7F2]">
                <Zap className="w-3.5 h-3.5 text-[#B7FF00] shrink-0" fill="#B7FF00" />
                <span>{pulse.senderNickname} sent you a pulse</span>
              </div>
              <p className="text-[13px] text-[#A4AEA5] mt-1 leading-relaxed">
                “{pulse.messageText}”
              </p>
            </div>
            <span className="text-[11px] text-[#A4AEA5] shrink-0">
              {formatRelativeTimestamp(pulse.createdAt, pulseClockMs)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[#A4AEA5]" data-testid="live-pulse-remaining">
              Live encouragement · {formatPulseTimeRemaining(pulse, pulseClockMs)}
            </span>
            <button
              type="button"
              onClick={() => submitAcknowledgePulse(pulse.id)}
              data-testid="ack-pulse-btn"
              className="rep-pill-action px-4 min-h-[36px] text-[12.5px] cursor-pointer whitespace-nowrap"
            >
              Cheer
            </button>
          </div>
        </motion.section>
      ))}

      {/* Genuine Live Comeback Spark (2+ missed active days) */}
      {comebackAvailable && !missionCredited && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-[18px] p-4 bg-[#141F15] border border-[#B7FF00]/35 space-y-3"
          aria-label="Comeback Spark"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-[#B7FF00]">Comeback Spark</p>
              <h3 className="text-[18px] font-bold text-[#F4F7F2] tracking-[-0.015em] mt-0.5">
                Welcome back. Let’s start small.
              </h3>
              <p className="text-[13px] text-[#A4AEA5] mt-1 leading-snug">
                No catching up needed. Try an optional 90-second restart to ease back in.
              </p>
            </div>
            <RotateCcw className="w-5 h-5 text-[#B7FF00] shrink-0 mt-1" aria-hidden="true" />
          </div>
          <button
            type="button"
            onClick={handleStartComeback}
            className="rep-pill-action px-4 min-h-[42px] text-[13.5px] inline-flex items-center gap-2 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" fill="#101800" />
            <span>Start 90-second Comeback</span>
          </button>
        </motion.section>
      )}

      {/* Today's Mission Card */}
      <section className="rep-card p-4 space-y-3.5" aria-label="Today's Mission">
        {historyLoading && !todayDoc ? (
          <div className="py-4 space-y-2.5 animate-pulse">
            <div className="h-3.5 w-28 rounded bg-white/10" />
            <div className="h-7 w-48 rounded bg-white/10" />
            <div className="h-12 w-full rounded-[14px] bg-white/[0.06]" />
          </div>
        ) : missionCredited ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] font-semibold text-[#B7FF00]">
                  {todayDoc?.squadCreditGranted
                    ? 'Today complete · +1 squad credit'
                    : 'Today complete · Personal streak saved'}
                </p>
                <h2 className="text-[22px] font-extrabold text-[#F4F7F2] tracking-[-0.02em] mt-1">
                  {todayDoc?.missionTitle || currentMission.title}
                </h2>
                <p className="text-[13.5px] text-[#A4AEA5] mt-1.5 leading-snug">
                  {todayDoc?.squadCreditGranted && hasActiveSquad
                    ? `You charged ${squad.name} today. One credited mission per IST day keeps everyone equal.`
                    : 'Your mission is saved for today. One core contribution is counted per IST day.'}
                </p>
              </div>
              <CheckCircle2 className="w-7 h-7 text-[#B7FF00] shrink-0" aria-hidden="true" />
            </div>

            {canPassPulseNow ? (
              <button
                type="button"
                onClick={() => setPulseModalOpen(true)}
                data-testid="live-pass-pulse-btn"
                className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15.5px] cursor-pointer"
              >
                <Zap className="w-[18px] h-[18px]" fill="#101800" />
                <span>Pass the Pulse</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/progress')}
                className="rep-btn-secondary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
              >
                <span>{pulseSentToday ? 'Today’s Pulse Sent · View Progress' : 'View Your Progress'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/setup')}
              className="w-full text-[13px] font-semibold text-[#A4AEA5] hover:text-[#F4F7F2] py-1.5 cursor-pointer"
            >
              Adjust tomorrow’s mission
            </button>
          </>
        ) : restDayTaken ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] font-semibold text-[#A4AEA5]">
                  Recovery Day · Streak protected
                </p>
                <h2 className="text-[22px] font-extrabold text-[#F4F7F2] tracking-[-0.02em] mt-1">
                  Resting is part of showing up
                </h2>
                <p className="text-[13.5px] text-[#A4AEA5] mt-1.5 leading-snug">
                  No points added today and zero guilt. Your {stats.currentStreak}-day streak stays safe. If you move later today, it upgrades cleanly to +1.
                </p>
              </div>
              <Moon className="w-6 h-6 text-[#B7FF00] shrink-0" aria-hidden="true" />
            </div>
            <button
              type="button"
              onClick={handleStartToday}
              className="rep-btn-secondary w-full text-[14.5px] cursor-pointer"
            >
              Start a gentle mission anyway
            </button>
          </>
        ) : (
          <>
            <div>
              <p className="text-[12px] font-semibold text-[#B7FF00]">
                Today’s mission
              </p>
              <h2 className="text-[24px] font-extrabold text-[#F4F7F2] tracking-[-0.025em] mt-1">
                {currentMission.title}
              </h2>
              <p className="text-[13px] text-[#A4AEA5] mt-1.5 leading-relaxed">
                {currentMission.tags.join(' · ')}
              </p>
            </div>

            <button
              type="button"
              onClick={handleStartToday}
              data-testid="live-start-mission-btn"
              className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15.5px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B7FF00]"
            >
              <Play className="w-4 h-4" fill="#101800" />
              <span>Start Today’s Mission</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => navigate('/setup')}
                className="rep-btn-secondary px-3 text-[13.5px] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>Adapt Mission</span>
              </button>
              <button
                type="button"
                onClick={() => setRestConfirmOpen(true)}
                data-testid="live-rest-day-btn"
                className="rep-btn-secondary px-3 text-[13.5px] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Moon className="w-3.5 h-3.5 shrink-0" />
                <span>Take a Rest Day</span>
              </button>
            </div>
          </>
        )}
      </section>

      {/* Real Squad Activity Feed */}
      {hasActiveSquad && (
        <section className="space-y-2.5" aria-label="Squad activity">
          <div className="flex items-baseline justify-between px-1">
            <h3 className="text-[15px] font-bold text-[#F4F7F2]">Squad Activity</h3>
            <span className="text-[11.5px] text-[#A4AEA5]">Live · {squad.name}</span>
          </div>

          <div className="rep-card divide-y divide-white/[0.07] px-4" data-testid="live-activity-feed">
            {activityFeed.length === 0 ? (
              <p className="py-5 text-center text-[13px] text-[#A4AEA5]">
                No activity yet this week. Complete a mission to light up the battery.
              </p>
            ) : (
              activityFeed.slice(0, 6).map((item) => {
                const Icon =
                  item.type === 'pulse'
                    ? Zap
                    : item.type === 'trophy' || item.type === 'comeback'
                      ? Trophy
                      : item.type === 'join'
                        ? Users
                        : CheckCircle2;

                return (
                  <div key={item.id} className="py-3.5 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#151F16] border border-white/[0.08] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[#B7FF00]" strokeWidth={2} />
                    </div>
                    <p className="text-[13.5px] text-[#F4F7F2] flex-1 min-w-0 leading-snug">
                      {item.summary}
                    </p>
                    <span className="text-[11.5px] text-[#A4AEA5] shrink-0 whitespace-nowrap">
                      {formatRelativeTimestamp(item.createdAt)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      <p className="text-[11.5px] text-center text-[#A4AEA5] px-4 pt-1">
        Progress is self-reported. Move safely at your own pace.
      </p>

      <ConfirmDialog
        open={restConfirmOpen}
        onCancel={() => setRestConfirmOpen(false)}
        onConfirm={handleConfirmRest}
        title="Take a rest day?"
        description="Recovery protects consistency. Your streak stays safe today with zero guilt. No squad contribution point is added on a rest day."
        confirmLabel={restBusy ? 'Saving…' : 'Confirm Rest Day'}
        cancelLabel="Back to Home"
      />
    </div>
  );
}
