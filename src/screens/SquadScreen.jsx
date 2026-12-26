import {
  Check,
  CheckCircle2,
  Copy,
  LogOut,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BottomSheet, ConfirmDialog } from '../components/BottomSheet';
import { MemberAvatar } from '../components/BrandLogo';
import { useRepTribe } from '../hooks/useRepTribe';
import { isCurrentUserSquadOwner } from '../services/squadService';

export function SquadScreen() {
  const {
    state,
    batteryPercentage,
    remainingToTrophy,
    toggleComebackDemo,
    createSquad,
    joinSquad,
    updateSquadSettings,
    leaveSquad,
    resetDemoData,
    setPulseModalOpen,
    showToast,
  } = useRepTribe();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Forms state
  const [newSquadName, setNewSquadName] = useState('');
  const [newSquadTarget, setNewSquadTarget] = useState(9);
  const [createError, setCreateError] = useState('');

  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');

  const [editName, setEditName] = useState(state.squad.name);
  const [editTarget, setEditTarget] = useState(state.squad.weeklyTarget);
  const [settingsError, setSettingsError] = useState('');
  const copyTimerRef = useRef(null);

  const isOwner = isCurrentUserSquadOwner(state.squad);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const openSettings = () => {
    setEditName(state.squad.name);
    setEditTarget(state.squad.weeklyTarget);
    setSettingsError('');
    setSettingsOpen(true);
  };

  const handleCopyCode = async () => {
    const label = `${state.squad.inviteCode} (local demo code — not live yet)`;
    try {
      await navigator.clipboard.writeText(label);
      setCopied(true);
      showToast('Local demo invite code copied.', 'lime');
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(`Demo code: ${state.squad.inviteCode}`, 'neutral');
    }
  };

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    try {
      createSquad({ name: newSquadName, weeklyTarget: Number(newSquadTarget) });
      setNewSquadName('');
      setCreateError('');
      setCreateOpen(false);
    } catch (err) {
      setCreateError(err.message);
    }
  };

  const handleJoinSubmit = (e) => {
    e.preventDefault();
    try {
      joinSquad(joinCode);
      setJoinCode('');
      setJoinError('');
      setJoinOpen(false);
    } catch (err) {
      setJoinError(err.message);
    }
  };

  const handleSaveSettings = (e) => {
    e.preventDefault();
    try {
      updateSquadSettings({ name: editName, weeklyTarget: Number(editTarget) });
      setSettingsError('');
      setSettingsOpen(false);
    } catch (err) {
      setSettingsError(err.message);
    }
  };

  return (
    <div className="px-4 pt-4 pb-32 space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-extrabold text-[#F4F7F2] tracking-[-0.03em]">
            My Squad
          </h1>
          <p className="text-[12.5px] text-[#A4AEA5]">
            Demo Squad · Sample friends
          </p>
        </div>
        <button
          type="button"
          onClick={openSettings}
          aria-label="Open squad settings"
          className="w-11 h-11 rounded-full border border-white/[0.1] bg-[#0E1410]/85 flex items-center justify-center text-[#F4F7F2] hover:border-white/25 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
        >
          <Settings className="w-[19px] h-[19px]" />
        </button>
      </header>

      {/* Squad Emblem & Summary */}
      <section className="rep-card p-5 space-y-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#162415] border border-[#B7FF00]/40 flex items-center justify-center shrink-0">
            <Shield className="w-7 h-7 text-[#B7FF00]" strokeWidth={2} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] font-extrabold text-[#F4F7F2] tracking-[-0.02em] truncate">
              {state.squad.name}
            </h2>
            <p className="text-[12.5px] text-[#A4AEA5] mt-0.5 leading-snug">
              {state.squad.members.length} members · Target {state.squad.weeklyTarget}/week
            </p>
          </div>
        </div>

        {/* Weekly progress bar */}
        <div className="space-y-2">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-bold text-[#F4F7F2] tabular-nums">
              {state.squad.weeklyContributions}/{state.squad.weeklyTarget} missions
            </span>
            <span className="font-bold text-[#B7FF00] tabular-nums">{batteryPercentage}%</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#B7FF00] transition-all duration-500"
              style={{ width: `${batteryPercentage}%` }}
            />
          </div>
          <p className="text-[12px] text-[#A4AEA5]">
            {remainingToTrophy === 0
              ? 'Weekly squad trophy unlocked!'
              : `${remainingToTrophy} more equal contribution${remainingToTrophy === 1 ? '' : 's'} to unlock the weekly trophy.`}
          </p>
        </div>

        {/* Signature Invite pill row matching PDF design */}
        <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Friends</span>
            <span className="text-[12px] text-[#A4AEA5] block truncate">
              Code: {state.squad.inviteCode} (local demo)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="rep-pill-action px-4 min-h-[38px] text-[13px] cursor-pointer whitespace-nowrap shrink-0"
          >
            Invite
          </button>
        </div>
      </section>

      {/* Primary Action Pair: Create / Join */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="rep-btn-secondary flex items-center justify-center gap-1.5 text-[13.5px] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create Squad</span>
        </button>
        <button
          type="button"
          onClick={() => setJoinOpen(true)}
          className="rep-btn-secondary flex items-center justify-center gap-1.5 text-[13.5px] cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>Join Squad</span>
        </button>
      </div>

      {/* Members List */}
      <section className="space-y-2.5" aria-label="Squad members">
        <div className="flex items-baseline justify-between px-1">
          <h3 className="text-[15px] font-bold text-[#F4F7F2]">
            Members ({state.squad.members.length}/6)
          </h3>
          <span className="text-[11.5px] text-[#A4AEA5]">Equal mission credit</span>
        </div>

        <div className="rep-card divide-y divide-white/[0.07] px-4">
          {state.squad.members.map((member) => (
            <div key={member.id} className="py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MemberAvatar
                  initials={member.initials}
                  color={member.color}
                  textColor={member.textColor}
                  size={38}
                  name={member.name}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[14.5px] font-bold text-[#F4F7F2] truncate">
                      {member.name}
                    </span>
                    <span className="text-[11.5px] text-[#A4AEA5] shrink-0">
                      {member.isCurrentUser ? 'You' : member.level}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#A4AEA5] truncate">{member.status}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[15px] font-bold text-[#F4F7F2] tabular-nums">
                  {member.weeklyDone}
                </div>
                <div className="text-[11px] text-[#A4AEA5]">this week</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Pulse trigger card */}
      {state.dailyLog.missionCredited && !state.dailyLog.pulseSentToday && (
        <button
          type="button"
          onClick={() => setPulseModalOpen(true)}
          className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer"
        >
          <Zap className="w-4 h-4" fill="#101800" />
          <span>Pass the Pulse to a Friend</span>
        </button>
      )}

      {/* Recent Squad Activity */}
      <section className="space-y-2.5" aria-label="Recent squad activity">
        <div className="flex items-baseline justify-between px-1">
          <h3 className="text-[15px] font-bold text-[#F4F7F2]">Recent Activity</h3>
          <span className="text-[11.5px] text-[#A4AEA5]">Simulated locally</span>
        </div>
        <div className="rep-card divide-y divide-white/[0.07] px-4">
          {state.activityFeed.length === 0 ? (
            <p className="py-5 text-center text-[13px] text-[#A4AEA5]">
              No squad activity yet.
            </p>
          ) : (
            state.activityFeed.slice(0, 5).map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-[#B7FF00] shrink-0" />
                  <span className="text-[13px] text-[#F4F7F2] truncate">{item.text}</span>
                </div>
                <span className="text-[11px] text-[#A4AEA5] shrink-0">{item.timeLabel}</span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Local-only disclosure */}
      <p className="text-[11.5px] text-[#A4AEA5] text-center leading-relaxed px-2">
        Demo Squad runs locally in your browser with sample friends. Real multi-device squads arrive next—your Demo data is never uploaded to Firebase.
      </p>

      {/* INVITE SHEET */}
      <BottomSheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Friends"
        subtitle="Share this local demo code. Live cross-device invites arrive with real squads."
      >
        <div className="space-y-4">
          <div className="rounded-[16px] bg-[#101812] border border-[#B7FF00]/30 p-5 text-center space-y-1">
            <span className="text-[12px] text-[#A4AEA5]">Local squad invite code</span>
            <div className="text-[32px] font-extrabold tracking-[0.14em] text-[#B7FF00] tabular-nums">
              {state.squad.inviteCode}
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyCode}
            className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Code Copied' : 'Copy Invite Code'}</span>
          </button>

          <p className="text-[12px] text-center text-[#A4AEA5]">
            Works locally to test the join flow (2–6 members per squad).
          </p>
        </div>
      </BottomSheet>

      {/* CREATE SQUAD SHEET */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create a Squad"
        subtitle="Starts a local Demo Squad in this browser. You can reset to Hostel Warriors anytime."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div>
            <label htmlFor="squad-name-input" className="block text-[13px] font-semibold text-[#F4F7F2] mb-1.5">
              Squad name
            </label>
            <input
              id="squad-name-input"
              type="text"
              value={newSquadName}
              onChange={(e) => setNewSquadName(e.target.value)}
              placeholder="e.g., Block B Movers"
              maxLength={28}
              className="w-full min-h-[48px] px-4 rounded-[14px] bg-[#111812] border border-white/[0.12] text-[#F4F7F2] placeholder:text-[#A4AEA5]/60 focus:outline-none focus:border-[#B7FF00]"
            />
          </div>

          <div>
            <label htmlFor="squad-target-input" className="block text-[13px] font-semibold text-[#F4F7F2] mb-1.5">
              Weekly mission target ({newSquadTarget})
            </label>
            <input
              id="squad-target-input"
              type="range"
              min="4"
              max="24"
              value={newSquadTarget}
              onChange={(e) => setNewSquadTarget(e.target.value)}
              className="w-full accent-[#B7FF00]"
            />
          </div>

          {createError && <p className="text-[12.5px] text-red-300">{createError}</p>}

          <button type="submit" className="rep-btn-primary w-full text-[15px] cursor-pointer">
            Create Local Squad
          </button>
        </form>
      </BottomSheet>

      {/* JOIN SQUAD SHEET */}
      <BottomSheet
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        title="Join a Squad"
        subtitle="Try demo code HW-2026, MORNING7, or STEPS12."
      >
        <form onSubmit={handleJoinSubmit} className="space-y-4">
          <div>
            <label htmlFor="join-code-input" className="block text-[13px] font-semibold text-[#F4F7F2] mb-1.5">
              Invite code
            </label>
            <input
              id="join-code-input"
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="HW-2026"
              maxLength={12}
              className="w-full min-h-[48px] px-4 rounded-[14px] bg-[#111812] border border-white/[0.12] text-[#F4F7F2] tracking-[0.08em] placeholder:text-[#A4AEA5]/60 focus:outline-none focus:border-[#B7FF00]"
            />
          </div>

          {joinError && <p className="text-[12.5px] text-red-300">{joinError}</p>}

          <button type="submit" className="rep-btn-primary w-full text-[15px] cursor-pointer">
            Join Demo Squad
          </button>
        </form>
      </BottomSheet>

      {/* SETTINGS SHEET */}
      <BottomSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Squad & Demo Settings"
        subtitle="Adjust weekly target or test the Comeback Spark and demo reset."
      >
        <div className="space-y-5">
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div>
              <label htmlFor="edit-squad-name" className="block text-[13px] font-semibold text-[#F4F7F2] mb-1.5">
                Squad name
              </label>
              <input
                id="edit-squad-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                disabled={!isOwner}
                maxLength={28}
                className="w-full min-h-[46px] px-4 rounded-[14px] bg-[#111812] border border-white/[0.12] text-[#F4F7F2] focus:outline-none focus:border-[#B7FF00] disabled:opacity-50 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label htmlFor="edit-squad-target" className="block text-[13px] font-semibold text-[#F4F7F2] mb-1.5">
                Weekly mission target ({editTarget})
              </label>
              <input
                id="edit-squad-target"
                type="range"
                min={Math.max(2, state.squad.members.length * 2)}
                max={30}
                value={editTarget}
                disabled={!isOwner}
                onChange={(e) => setEditTarget(e.target.value)}
                className="w-full accent-[#B7FF00] disabled:opacity-50"
              />
            </div>

            {!isOwner && (
              <p className="text-[12px] text-[#A4AEA5]">
                Only the Squad Lead can edit squad name and weekly target.
              </p>
            )}

            {settingsError && <p className="text-[12.5px] text-red-300">{settingsError}</p>}

            <button
              type="submit"
              disabled={!isOwner}
              className="rep-btn-primary w-full text-[15px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Save Changes
            </button>
          </form>

          <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
            <p className="text-[12.5px] font-bold text-[#F4F7F2]">Demo Mode Controls</p>

            <button
              type="button"
              onClick={() => toggleComebackDemo(!state.comebackDemoActive)}
              className="rep-btn-secondary w-full px-4 flex items-center justify-between text-[13.5px] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-[#B7FF00]" />
                <span>Comeback Spark demo</span>
              </span>
              <span className={`text-[12px] font-bold ${state.comebackDemoActive ? 'text-[#B7FF00]' : 'text-[#A4AEA5]'}`}>
                {state.comebackDemoActive ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setResetConfirmOpen(true);
              }}
              className="rep-btn-secondary w-full px-4 flex items-center justify-center gap-2 text-[13.5px] cursor-pointer"
            >
              <Users className="w-4 h-4" />
              <span>Reset Demo Data</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setLeaveConfirmOpen(true);
              }}
              className="w-full min-h-[44px] rounded-[14px] border border-red-400/25 text-red-200 text-[13.5px] font-semibold flex items-center justify-center gap-2 hover:bg-red-500/10 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Leave Squad</span>
            </button>
          </div>
        </div>
      </BottomSheet>

      <ConfirmDialog
        open={leaveConfirmOpen}
        onCancel={() => setLeaveConfirmOpen(false)}
        onConfirm={() => {
          leaveSquad();
          setLeaveConfirmOpen(false);
        }}
        title={`Leave ${state.squad.name}?`}
        description="Your personal progress, streak, and unlocked badges stay completely safe. You can rejoin with code HW-2026 anytime."
        confirmLabel="Leave Squad"
        cancelLabel="Stay in Squad"
        destructive
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          resetDemoData();
          setResetConfirmOpen(false);
        }}
        title="Reset demo data?"
        description="Restores Hostel Warriors back to 9/12 (75%), clears today’s completion, and restores simulated sample events."
        confirmLabel="Reset Demo"
        cancelLabel="Cancel"
      />
    </div>
  );
}
