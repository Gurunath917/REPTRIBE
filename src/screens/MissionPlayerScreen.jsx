import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Pause,
  Play,
  SkipForward,
  Square,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '../components/BottomSheet';
import { useAuth } from '../hooks/useAuth';
import { useLiveFitness } from '../hooks/useLiveFitness';
import { useLiveSquad } from '../hooks/useLiveSquad';
import { useRepTribe } from '../hooks/useRepTribe';
import { normalizeFitnessError } from '../services/liveFitnessService';
import { formatTimer, getKolkataDateKey } from '../utils/dateUtils';
import { calculateBatteryPercentage } from '../utils/squadLogic';

const CIRCLE_RADIUS = 104;
const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS;

export function MissionPlayerScreen() {
  const navigate = useNavigate();
  const { isLiveMode, user } = useAuth();
  const { squad, members } = useLiveSquad();
  const demo = useRepTribe();
  const live = useLiveFitness();

  const activeMission = isLiveMode ? live.activeMission : demo.activeMission;
  const fallbackMission = isLiveMode ? live.currentMission : demo.state.currentMission;
  const mission = activeMission || fallbackMission;
  const steps = mission?.steps || [];
  const loadedAfterRefresh = !activeMission;

  const [stepIndex, setStepIndex] = useState(0);
  const [phase, setPhase] = useState('exercise'); // 'exercise' | 'rest' | 'complete'
  const [secondsLeft, setSecondsLeft] = useState(steps[0]?.durationSec || 30);
  const [isRunning, setIsRunning] = useState(!loadedAfterRefresh && steps.length > 0);
  const [stopDialogOpen, setStopDialogOpen] = useState(false);
  const [completionInfo, setCompletionInfo] = useState(null);
  const [liveSyncStatus, setLiveSyncStatus] = useState('idle'); // 'idle' | 'pending' | 'success' | 'error' | 'rollover'
  const [liveSyncError, setLiveSyncError] = useState('');
  const creditedGuardRef = useRef(false);
  const startedDateKeyRef = useRef(isLiveMode ? live.todayKey : getKolkataDateKey());
  const endTimeRef = useRef(Date.now() + (steps[0]?.durationSec || 30) * 1000);
  const advanceLockRef = useRef(false);

  const currentStep = steps[stepIndex];
  const nextStep = steps[stepIndex + 1] || null;
  const phaseTotalSec = useMemo(() => {
    if (phase === 'rest') return Math.max(1, currentStep?.restAfterSec || 10);
    return Math.max(1, currentStep?.durationSec || 30);
  }, [phase, currentStep]);

  const progressRatio = Math.min(1, Math.max(0, 1 - secondsLeft / phaseTotalSec));
  const strokeDashoffset = CIRCLE_CIRCUMFERENCE * (1 - progressRatio);

  const syncEndTime = useCallback((durationSec) => {
    endTimeRef.current = Date.now() + Math.max(0, durationSec) * 1000;
  }, []);

  const runLiveCompletionSave = useCallback(async (forceNewDay = false) => {
    const currentDateKey = getKolkataDateKey();
    if (!forceNewDay && currentDateKey !== startedDateKeyRef.current) {
      live.refreshClock();
      setLiveSyncStatus('rollover');
      setLiveSyncError('A new IST day began while this mission was open. Tap below to record your equal +1 credit for today.');
      return;
    }
    startedDateKeyRef.current = currentDateKey;
    setLiveSyncStatus('pending');
    setLiveSyncError('');
    try {
      const result = await live.submitLiveMissionCompletion(mission, {
        expectedDateKey: currentDateKey,
      });
      setCompletionInfo(result);
      setLiveSyncStatus('success');
    } catch (err) {
      if (err?.code === 'stale-date') {
        live.refreshClock();
        setLiveSyncStatus('rollover');
        setLiveSyncError(normalizeFitnessError(err));
        return;
      }
      setLiveSyncError(normalizeFitnessError(err, 'Could not save your completion yet. Please retry.'));
      setLiveSyncStatus('error');
    }
  }, [live, mission]);

  const finishMission = useCallback(() => {
    if (steps.length === 0) return;
    setIsRunning(false);
    setPhase('complete');
    if (!creditedGuardRef.current) {
      creditedGuardRef.current = true;
      if (isLiveMode) {
        runLiveCompletionSave(false);
      } else {
        const result = demo.completeMission(mission);
        setCompletionInfo(result);
      }
    }
  }, [demo, isLiveMode, mission, runLiveCompletionSave, steps.length]);

  const advancePhase = useCallback(() => {
    if (advanceLockRef.current || phase === 'complete') return;
    advanceLockRef.current = true;

    if (phase === 'exercise') {
      const restSec = currentStep?.restAfterSec || 0;
      if (restSec > 0 && nextStep) {
        setPhase('rest');
        setSecondsLeft(restSec);
        syncEndTime(restSec);
      } else if (nextStep) {
        setStepIndex((i) => i + 1);
        setSecondsLeft(nextStep.durationSec);
        syncEndTime(nextStep.durationSec);
      } else {
        finishMission();
      }
    } else if (phase === 'rest') {
      if (nextStep) {
        setPhase('exercise');
        setStepIndex((i) => i + 1);
        setSecondsLeft(nextStep.durationSec);
        syncEndTime(nextStep.durationSec);
      } else {
        finishMission();
      }
    }

    setTimeout(() => {
      advanceLockRef.current = false;
    }, 150);
  }, [currentStep, finishMission, nextStep, phase, syncEndTime]);

  const handleToggleRun = () => {
    setIsRunning((prev) => {
      const next = !prev;
      if (next) {
        syncEndTime(secondsLeft);
      }
      return next;
    });
  };

  // Wall-clock accurate timer resilient to background-tab throttling
  useEffect(() => {
    if (!isRunning || phase === 'complete') return undefined;

    syncEndTime(secondsLeft);

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };

    const id = setInterval(tick, 250);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isRunning, phase, stepIndex]);

  // Trigger phase transition cleanly when timer hits 0
  useEffect(() => {
    if (isRunning && phase !== 'complete' && secondsLeft === 0) {
      advancePhase();
    }
  }, [secondsLeft, phase, isRunning, advancePhase]);

  const handleConfirmDiscard = () => {
    setStopDialogOpen(false);
    setIsRunning(false);
    if (isLiveMode) {
      live.clearActiveMission();
    } else {
      demo.clearActiveMission();
    }
    navigate('/');
  };

  if (steps.length === 0) {
    return (
      <div className="min-h-screen px-5 flex flex-col items-center justify-center text-center space-y-4">
        <h1 className="text-[22px] font-extrabold text-[#F4F7F2]">No steps found</h1>
        <p className="text-[14px] text-[#A4AEA5]">Build a personalized mission to get started.</p>
        <button
          type="button"
          onClick={() => navigate('/setup')}
          className="rep-btn-primary w-full max-w-[280px] text-[15px] cursor-pointer"
        >
          Build a Mission
        </button>
      </div>
    );
  }

  const hasLiveSquad = Boolean(isLiveMode && squad && squad.status === 'active');
  const updatedBatteryPct = isLiveMode
    ? live.batteryPercentage
    : calculateBatteryPercentage(demo.state.squad.weeklyContributions, demo.state.squad.weeklyTarget);
  const displayStreak = isLiveMode ? live.stats.currentStreak : demo.state.user.personalStreak;
  const pulseAlreadySent = isLiveMode ? live.pulseSentToday : demo.state.dailyLog.pulseSentToday;
  const canShowLivePulseBtn =
    hasLiveSquad &&
    liveSyncStatus === 'success' &&
    live.missionCredited &&
    Boolean(live.todayDoc?.squadCreditGranted && live.todayDoc?.squadId === squad?.id) &&
    !pulseAlreadySent &&
    members.some((m) => m.uid !== user?.uid);

  if (phase === 'complete') {
    const creditedNow = completionInfo?.credited ?? false;
    const isPendingLive = isLiveMode && liveSyncStatus === 'pending';
    const isErrorLive = isLiveMode && (liveSyncStatus === 'error' || liveSyncStatus === 'rollover');
    const isRolloverLive = isLiveMode && liveSyncStatus === 'rollover';

    return (
      <div className="min-h-screen px-5 pt-10 pb-10 flex flex-col justify-between">
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="flex-1 flex flex-col items-center justify-center text-center space-y-6"
        >
          {/* Celebration / Sync core graphic */}
          <div className="relative flex items-center justify-center">
            {!isPendingLive && !isErrorLive && (
              <motion.div
                initial={{ scale: 0.75, opacity: 0.55 }}
                animate={{ scale: 1.38, opacity: 0 }}
                transition={{ duration: 1.1, repeat: 2, ease: 'easeOut' }}
                className="w-28 h-28 rounded-full border-2 border-[#B7FF00]"
                aria-hidden="true"
              />
            )}
            <div
              className={`absolute w-24 h-24 rounded-full border-2 flex items-center justify-center ${
                isErrorLive
                  ? 'bg-[#2A1D12] border-[#FFB86B]'
                  : isPendingLive
                    ? 'bg-[#141E15] border-[#B7FF00]/50 animate-pulse'
                    : 'bg-[#B7FF00]/16 border-[#B7FF00]'
              }`}
            >
              <CheckCircle2
                className={`w-11 h-11 ${isErrorLive ? 'text-[#FFB86B]' : 'text-[#B7FF00]'}`}
                strokeWidth={2.2}
              />
            </div>
          </div>

          <div className="space-y-2 max-w-[320px]">
            <p className={`text-[12.5px] font-bold ${isErrorLive ? 'text-[#FFB86B]' : 'text-[#B7FF00]'}`}>
              {isPendingLive
                ? 'Saving to your live account…'
                : isRolloverLive
                  ? 'New IST day started'
                  : isErrorLive
                    ? 'Sync paused — no credit recorded yet'
                    : mission.isComeback
                      ? 'Comeback Spark complete'
                      : 'Mission complete'}
            </p>
            <h1 className="text-[30px] leading-[1.15] font-extrabold text-[#F4F7F2] tracking-[-0.03em]">
              {isPendingLive
                ? 'Recording your win…'
                : isRolloverLive
                  ? 'Ready to save for today?'
                  : isErrorLive
                    ? 'Let’s try saving again.'
                    : 'Every rep moves you forward.'}
            </h1>
            <p className="text-[14.5px] text-[#A4AEA5] leading-relaxed" data-testid="player-complete-message">
              {isPendingLive
                ? 'Confirming your equal daily credit before updating the squad battery.'
                : isErrorLive
                  ? liveSyncError
                  : isLiveMode
                    ? creditedNow
                      ? completionInfo?.squadCredited && hasLiveSquad
                        ? `You earned your equal +1 daily contribution and charged ${squad.name} to ${updatedBatteryPct}%.`
                        : 'Saved to your personal streak. Join or create a squad anytime to share weekly trophies.'
                      : 'Great extra movement! Your daily +1 contribution was already credited earlier today.'
                    : creditedNow
                      ? `You earned your equal +1 daily contribution and charged ${demo.state.squad.name} to ${updatedBatteryPct}%.`
                      : 'Great extra movement! Your daily +1 contribution was already credited earlier today.'}
            </p>
          </div>

          {/* Summary stat strip (only shown after confirmed save in Live Mode) */}
          {!isPendingLive && !isErrorLive && (
            <div className="w-full rep-card p-4 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[22px] font-extrabold text-[#F4F7F2] tabular-nums">
                  {creditedNow ? '+1' : 'Done'}
                </div>
                <div className="text-[11.5px] text-[#A4AEA5]">
                  {isLiveMode && !hasLiveSquad ? 'Personal win' : 'Squad credit'}
                </div>
              </div>
              <div className="border-x border-white/[0.08]">
                <div className="text-[22px] font-extrabold text-[#B7FF00] tabular-nums">
                  {isLiveMode && !hasLiveSquad ? 'Solo' : `${updatedBatteryPct}%`}
                </div>
                <div className="text-[11.5px] text-[#A4AEA5]">Battery</div>
              </div>
              <div>
                <div className="text-[22px] font-extrabold text-[#F4F7F2] tabular-nums">
                  {displayStreak}d
                </div>
                <div className="text-[11.5px] text-[#A4AEA5]">Streak</div>
              </div>
            </div>
          )}

          {isLiveMode && (
            <p className="text-[11.5px] text-[#A4AEA5]">
              Progress is self-reported. Move safely at your own pace.
            </p>
          )}
        </motion.div>

        <div className="space-y-2.5 pt-6">
          {isErrorLive ? (
            <button
              type="button"
              onClick={() => runLiveCompletionSave(isRolloverLive)}
              data-testid="retry-save-completion-btn"
              className="rep-btn-primary w-full text-[15.5px] cursor-pointer"
            >
              {isRolloverLive ? 'Record for Today' : 'Retry Saving Completion'}
            </button>
          ) : !isPendingLive && (isLiveMode ? canShowLivePulseBtn : !pulseAlreadySent) ? (
            <button
              type="button"
              onClick={() => (isLiveMode ? live.setPulseModalOpen(true) : demo.setPulseModalOpen(true))}
              data-testid="complete-pass-pulse-btn"
              className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15.5px] cursor-pointer"
            >
              <Zap className="w-4 h-4" fill="#101800" />
              <span>Pass the Pulse</span>
            </button>
          ) : null}
          <button
            type="button"
            disabled={isPendingLive}
            onClick={() => {
              if (isLiveMode) {
                live.clearActiveMission();
              } else {
                demo.clearActiveMission();
              }
              navigate('/');
            }}
            data-testid="complete-home-btn"
            className={`${
              !isPendingLive && !isErrorLive && (isLiveMode ? !canShowLivePulseBtn : pulseAlreadySent)
                ? 'rep-btn-primary'
                : 'rep-btn-secondary'
            } w-full text-[15px] cursor-pointer disabled:opacity-45`}
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 pt-4 pb-8 flex flex-col justify-between">
      {/* Top Bar */}
      <div>
        <header className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setStopDialogOpen(true)}
            aria-label="Leave active mission"
            className="w-11 h-11 rounded-full border border-white/[0.1] bg-[#0E1410]/85 flex items-center justify-center text-[#F4F7F2] hover:border-white/25 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="text-center min-w-0">
            <h1 className="text-[16px] font-bold text-[#F4F7F2] truncate">{mission.title}</h1>
            <p className="text-[12px] text-[#A4AEA5] tabular-nums">
              Step {stepIndex + 1} of {steps.length}
              {phase === 'rest' ? ' · Rest' : ` · ${currentStep?.focus || 'Move'}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStopDialogOpen(true)}
            aria-label="Stop mission"
            className="w-11 h-11 rounded-full border border-white/[0.1] bg-[#0E1410]/85 flex items-center justify-center text-[#A4AEA5] hover:text-[#F4F7F2] hover:border-white/25 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
          >
            <Square className="w-4 h-4" />
          </button>
        </header>

        {/* Friendly notice on direct route access / page refresh */}
        {loadedAfterRefresh && !isRunning && stepIndex === 0 && (
          <div className="mt-3 rounded-[12px] bg-[#141E15] border border-white/[0.09] px-3.5 py-2 text-center text-[12px] text-[#A4AEA5]">
            Session paused after refresh. Press Resume whenever you’re ready.
          </div>
        )}

        {/* Segmented step progress bar */}
        <div className="flex items-center gap-1.5 mt-4" aria-hidden="true">
          {steps.map((s, idx) => (
            <div
              key={s.id}
              className="h-1 flex-1 rounded-full overflow-hidden bg-white/10"
            >
              <div
                className="h-full bg-[#B7FF00] transition-all duration-300"
                style={{
                  width:
                    idx < stepIndex
                      ? '100%'
                      : idx === stepIndex
                        ? `${Math.max(8, Math.round(progressRatio * 100))}%`
                        : '0%',
                }}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Main Countdown & Instructions */}
      <AnimatePresence mode="wait">
        <motion.main
          key={`${phase}-${stepIndex}`}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2 }}
          className="flex-1 flex flex-col items-center justify-center py-6 space-y-6"
        >
          {/* Large Circular Animated Countdown */}
          <div className="relative flex items-center justify-center">
            <svg width="248" height="248" viewBox="0 0 248 248" className="-rotate-90">
              <circle
                cx="124"
                cy="124"
                r={CIRCLE_RADIUS}
                fill="rgba(14,20,16,0.65)"
                stroke="rgba(255,255,255,0.09)"
                strokeWidth="12"
              />
              <circle
                cx="124"
                cy="124"
                r={CIRCLE_RADIUS}
                fill="none"
                stroke={phase === 'rest' ? '#A4AEA5' : '#B7FF00'}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={CIRCLE_CIRCUMFERENCE}
                strokeDashoffset={strokeDashoffset}
                style={{ transition: 'stroke-dashoffset 0.25s linear' }}
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              <span className={`text-[12px] font-bold tracking-[0.04em] ${phase === 'rest' ? 'text-[#A4AEA5]' : 'text-[#B7FF00]'}`}>
                {phase === 'rest' ? 'Optional Rest' : 'Active'}
              </span>
              <span
                className="text-[54px] leading-none font-extrabold tracking-[-0.04em] text-[#F4F7F2] tabular-nums mt-1.5"
                data-testid="player-timer"
              >
                {formatTimer(secondsLeft)}
              </span>
              <span className="text-[12.5px] text-[#A4AEA5] mt-2">
                {isRunning ? 'Steady pace' : 'Paused'}
              </span>
            </div>
          </div>

          {/* Current Activity Copy */}
          <div className="text-center max-w-[330px] space-y-2 px-1">
            <h2 className="text-[24px] font-extrabold text-[#F4F7F2] tracking-[-0.02em] leading-tight">
              {phase === 'rest' ? 'Catch your breath' : currentStep?.name}
            </h2>
            <p className="text-[14px] text-[#A4AEA5] leading-relaxed">
              {phase === 'rest'
                ? `Drink a sip of water or shake out your arms. Next up: ${nextStep?.name}.`
                : currentStep?.instruction}
            </p>
            {phase !== 'rest' && currentStep?.safetyCue && (
              <p
                data-testid="player-safety-cue"
                className="text-[12px] text-[#A4AEA5]/90 leading-snug pt-0.5"
              >
                Safety cue: {currentStep.safetyCue}
              </p>
            )}
          </div>
        </motion.main>
      </AnimatePresence>

      {/* Bottom Controls */}
      <div className="space-y-3">
        {nextStep && (
          <div className="rep-card-soft px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11.5px] text-[#A4AEA5] block">Next up</span>
              <span className="text-[14px] font-bold text-[#F4F7F2] truncate block">
                {nextStep.name}
              </span>
            </div>
            <span className="text-[12.5px] text-[#A4AEA5] tabular-nums shrink-0">
              {nextStep.durationSec}s
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleToggleRun}
            className="rep-btn-secondary flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
          >
            {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{isRunning ? 'Pause' : 'Resume'}</span>
          </button>

          <button
            type="button"
            onClick={advancePhase}
            className="rep-btn-primary min-h-[46px] flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
          >
            {phase === 'rest' ? (
              <>
                <SkipForward className="w-4 h-4" />
                <span>Skip Rest</span>
              </>
            ) : nextStep ? (
              <>
                <Check className="w-4 h-4" strokeWidth={2.6} />
                <span>Done Step</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Complete</span>
              </>
            )}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={stopDialogOpen}
        onCancel={() => setStopDialogOpen(false)}
        onConfirm={handleConfirmDiscard}
        title="Stop this mission?"
        description="Stopping early carries zero penalty. Mission completion is only credited when you finish all steps."
        confirmLabel="Stop Without Penalty"
        cancelLabel="Keep Going"
      />
    </div>
  );
}
