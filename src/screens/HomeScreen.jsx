import { motion } from 'framer-motion';
import { Bell, CheckCircle2, Moon, Play, RotateCcw, SlidersHorizontal, Trophy, Zap } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '../components/BottomSheet';
import { BrandLogo, MemberAvatar } from '../components/BrandLogo';
import { ExperienceModeSwitch } from '../components/ExperienceModeSwitch';
import { LivingSquadBattery } from '../components/LivingSquadBattery';
import { useRepTribe } from '../hooks/useRepTribe';
import { getGreetingForKolkata } from '../utils/dateUtils';

export function HomeScreen() {
  const navigate = useNavigate();
  const {
    state,
    batteryPercentage,
    remainingToTrophy,
    comebackAvailable,
    unreadCount,
    launchMission,
    launchComebackMission,
    takeRestDay,
    setPulseModalOpen,
    setNotificationsOpen,
    acknowledgeIncomingPulse,
    dismissIncomingPulse,
  } = useRepTribe();

  const [restConfirmOpen, setRestConfirmOpen] = useState(false);

  const greeting = getGreetingForKolkata();
  const mission = state.currentMission;
  const { missionCredited, restDayTaken, pulseSentToday } = state.dailyLog;
  const incomingPulse = state.incomingPulse && !state.incomingPulse.acknowledged
    ? state.incomingPulse
    : null;

  const handleStartToday = () => {
    launchMission(mission);
    navigate('/player');
  };

  const handleStartComeback = () => {
    launchComebackMission();
    navigate('/player');
  };

  const handleConfirmRest = () => {
    takeRestDay();
    setRestConfirmOpen(false);
  };

  return (
    <div className="px-4 pt-3 pb-32 space-y-3.5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <BrandLogo />
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setNotificationsOpen(true)}
            aria-label={unreadCount > 0 ? `Open notifications (${unreadCount} unread)` : 'Open notifications'}
            className="relative w-11 h-11 rounded-full border border-white/[0.1] bg-[#0E1410]/85 flex items-center justify-center text-[#F4F7F2] hover:border-white/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
          >
            <Bell className="w-[19px] h-[19px]" strokeWidth={1.9} />
            {unreadCount > 0 && (
              <span
                className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#B7FF00] text-[#101800] text-[10px] font-extrabold flex items-center justify-center leading-none ring-2 ring-[#050706]"
                aria-hidden="true"
              >
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => navigate('/progress')}
            aria-label="Open personal progress"
            className="rounded-full focus-visible:outline-2 focus-visible:outline-[#B7FF00] cursor-pointer"
          >
            <MemberAvatar
              initials={state.user.initials}
              color={state.user.avatarColor}
              textColor={state.user.avatarTextColor}
              size={40}
              name={state.user.name}
            />
          </button>
        </div>
      </header>

      {/* Demo / Live Experience Switcher */}
      <ExperienceModeSwitch />

      {/* Personal Greeting */}
      <section className="pt-0.5">
        <h1 className="text-[24px] leading-[1.15] font-extrabold tracking-[-0.03em] text-[#F4F7F2]">
          {greeting}, {state.user.name}
        </h1>
        <p className="text-[13.5px] text-[#A4AEA5] mt-1 leading-snug">
          One small win is enough today.
        </p>
      </section>

      {/* Signature Living Squad Battery */}
      <LivingSquadBattery
        squad={state.squad}
        percentage={batteryPercentage}
        remaining={remainingToTrophy}
        onOpenSquad={() => navigate('/squad')}
      />

      {/* Comeback Spark optional banner (shown after 2+ missed days or demo toggle) */}
      {comebackAvailable && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-[18px] p-4 bg-[#141F15] border border-[#B7FF00]/35 space-y-3"
          aria-label="Comeback Spark"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-[#B7FF00]">
                {state.comebackDemoActive ? 'Comeback Spark · Demo scenario' : 'Comeback Spark'}
              </p>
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
        {missionCredited ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] font-semibold text-[#B7FF00]">
                  Today complete · +1 equal credit
                </p>
                <h2 className="text-[22px] font-extrabold text-[#F4F7F2] tracking-[-0.02em] mt-1">
                  {state.dailyLog.creditedMissionTitle || mission.title}
                </h2>
                <p className="text-[13.5px] text-[#A4AEA5] mt-1.5 leading-snug">
                  You charged {state.squad.name} today. One credited mission per day keeps everyone equal.
                </p>
              </div>
              <CheckCircle2 className="w-7 h-7 text-[#B7FF00] shrink-0" aria-hidden="true" />
            </div>

            {!pulseSentToday ? (
              <button
                type="button"
                onClick={() => setPulseModalOpen(true)}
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
                <span>View Your Progress</span>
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
                  No points added today and zero guilt. Your {state.user.personalStreak}-day streak stays safe until you return.
                </p>
              </div>
              <Moon className="w-6 h-6 text-[#B7FF00] shrink-0" aria-hidden="true" />
            </div>
            <button
              type="button"
              onClick={() => navigate('/setup')}
              className="rep-btn-secondary w-full text-[14.5px] cursor-pointer"
            >
              Preview a light mission for tomorrow
            </button>
          </>
        ) : (
          <>
            <div>
              <p className="text-[12px] font-semibold text-[#B7FF00]">
                Today’s mission
              </p>
              <h2 className="text-[24px] font-extrabold text-[#F4F7F2] tracking-[-0.025em] mt-1">
                {mission.title}
              </h2>
              <p className="text-[13px] text-[#A4AEA5] mt-1.5 leading-relaxed">
                {mission.tags.join(' · ')}
              </p>
            </div>

            <button
              type="button"
              onClick={handleStartToday}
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
                className="rep-btn-secondary px-3 text-[13.5px] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Moon className="w-3.5 h-3.5 shrink-0" />
                <span>Take a Rest Day</span>
              </button>
            </div>
          </>
        )}
      </section>

      {/* Incoming simulated pulse banner (optional encouragement) */}
      {incomingPulse && (
        <section className="rep-card-soft p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#F4F7F2]">
                <Zap className="w-3.5 h-3.5 text-[#B7FF00] shrink-0" fill="#B7FF00" />
                <span>{incomingPulse.fromName} sent you a pulse</span>
              </div>
              <p className="text-[13px] text-[#A4AEA5] mt-1 leading-relaxed">
                “{incomingPulse.note}”
              </p>
            </div>
            <button
              type="button"
              onClick={dismissIncomingPulse}
              aria-label="Dismiss pulse note"
              className="text-[12px] text-[#A4AEA5] hover:text-[#F4F7F2] px-1.5 min-h-[34px] cursor-pointer shrink-0"
            >
              Hide
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[#A4AEA5]">Demo encouragement</span>
            <button
              type="button"
              onClick={acknowledgeIncomingPulse}
              className="rep-pill-action px-4 min-h-[36px] text-[12.5px] cursor-pointer whitespace-nowrap"
            >
              Cheer
            </button>
          </div>
        </section>
      )}

      {/* Demo Squad Activity Feed */}
      <section className="space-y-2.5" aria-label="Squad activity">
        <div className="flex items-baseline justify-between px-1">
          <h3 className="text-[15px] font-bold text-[#F4F7F2]">Squad Activity</h3>
          <span className="text-[11.5px] text-[#A4AEA5]">Demo Squad · Simulated</span>
        </div>

        <div className="rep-card divide-y divide-white/[0.07] px-4">
          {state.activityFeed.length === 0 ? (
            <p className="py-5 text-center text-[13px] text-[#A4AEA5]">
              No activity yet. Start a mission to charge the battery.
            </p>
          ) : (
            state.activityFeed.slice(0, 4).map((item) => {
              const Icon =
                item.type === 'pulse'
                  ? Zap
                  : item.type === 'badge' || item.type === 'comeback'
                    ? Trophy
                    : item.type === 'rest'
                      ? Moon
                      : CheckCircle2;

              return (
                <div key={item.id} className="py-3.5 flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-[#151F16] border border-white/[0.08] flex items-center justify-center shrink-0">
                    <Icon
                      className={`w-4 h-4 ${item.type === 'rest' ? 'text-[#A4AEA5]' : 'text-[#B7FF00]'}`}
                      strokeWidth={2}
                    />
                  </div>
                  <p className="text-[13.5px] text-[#F4F7F2] flex-1 min-w-0 leading-snug">
                    {item.text}
                  </p>
                  <span className="text-[11.5px] text-[#A4AEA5] shrink-0 whitespace-nowrap">
                    {item.timeLabel}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </section>

      <ConfirmDialog
        open={restConfirmOpen}
        onCancel={() => setRestConfirmOpen(false)}
        onConfirm={handleConfirmRest}
        title="Take a rest day?"
        description="Recovery protects consistency. Your streak stays safe today with zero guilt. No squad contribution point is added on a rest day."
        confirmLabel="Confirm Rest Day"
        cancelLabel="Back to Home"
      />
    </div>
  );
}
