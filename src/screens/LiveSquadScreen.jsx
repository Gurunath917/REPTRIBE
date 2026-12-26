import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  Settings,
  Share2,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLogo, MemberAvatar } from '../components/BrandLogo';
import { BottomSheet, ConfirmDialog } from '../components/BottomSheet';
import { ExperienceModeSwitch } from '../components/ExperienceModeSwitch';
import { SquadEmblem } from '../components/SquadEmblem';
import { useAuth } from '../hooks/useAuth';
import { useLiveFitness } from '../hooks/useLiveFitness';
import { useLiveSquad } from '../hooks/useLiveSquad';
import { lookupInviteDetails, normalizeSquadError } from '../services/liveSquadService';
import {
  buildInviteUrl,
  formatInviteCodeDisplay,
  getNextWeeklyTargetHint,
  getSquadRoleLabel,
  MAX_SQUAD_MEMBERS,
  MAX_WEEKLY_TARGET,
  MIN_WEEKLY_TARGET,
  normalizeInviteCode,
  SQUAD_EMBLEM_OPTIONS,
  SQUAD_NAME_MAX_LENGTH,
  validateCreateSquadInput,
  validateInviteCodeInput,
} from '../utils/liveSquadValidation';
import { getAvatarOption, getInitialsFromNickname } from '../utils/profileValidation';

async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export function LiveSquadScreen() {
  const navigate = useNavigate();
  const { authStatus, profileStatus, user, profile, error: authError, retryLiveConnection } = useAuth();
  const {
    showLiveToast: showToast,
    weekTarget,
    pendingNextWeekTarget,
    weeklyTargetState,
  } = useLiveFitness();
  const {
    squad,
    members,
    inviteState,
    activeInviteCode,
    isOwner,
    isLoading,
    error,
    wasRemoved,
    clearRemovedNotice,
    pendingAction,
    pendingInviteCode,
    setPendingInviteCode,
    retrySync,
    createSquad,
    joinSquadByCode,
    updateSettings,
    regenerateInvite,
    revokeInvite,
    leaveSquad,
    removeMember,
    transferOwnership,
    closeSquad,
  } = useLiveSquad();

  // Sheets & dialogs
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmState, setConfirmState] = useState(null);

  // Create form
  const [createForm, setCreateForm] = useState({
    name: '',
    emblemId: 'shield',
    weeklyTarget: 3,
  });
  const [createError, setCreateError] = useState('');

  // Join form
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joinPreview, setJoinPreview] = useState(null);
  const [checkingCode, setCheckingCode] = useState(false);

  // Settings form
  const [settingsForm, setSettingsForm] = useState({
    name: '',
    emblemId: 'shield',
    weeklyTarget: 3,
  });
  const [settingsError, setSettingsError] = useState('');
  const [transferTargetUid, setTransferTargetUid] = useState('');

  // Copy feedback
  const [copiedField, setCopiedField] = useState(null);

  useEffect(() => {
    if (!squad || !settingsOpen) return;
    setSettingsForm({
      name: squad.name,
      emblemId: squad.emblemId,
      weeklyTarget: weeklyTargetState?.activeEditorTarget ?? squad.weeklyTarget,
    });
    setSettingsError('');
    setTransferTargetUid('');
  }, [squad, settingsOpen, weeklyTargetState?.activeEditorTarget]);

  useEffect(() => {
    if (pendingInviteCode && !squad) {
      setJoinCode(pendingInviteCode);
    }
  }, [pendingInviteCode, squad]);

  const inviteUrl = activeInviteCode ? buildInviteUrl(activeInviteCode) : '';
  const otherMembers = members.filter((m) => m.uid !== user?.uid);
  const ownerMember = members.find((m) => m.role === 'owner') || null;
  const authFailed = authStatus === 'error' || profileStatus === 'error';
  const showLoading = isLoading || (authStatus === 'ready' && profileStatus === 'loading');
  const busy = Boolean(pendingAction);

  const handleCopy = async (value, field) => {
    if (!value) return;
    const ok = await copyText(value);
    if (ok) {
      setCopiedField(field);
      showToast(field === 'link' ? 'Invite link copied.' : 'Invite code copied.', 'lime');
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } else {
      showToast('Copy failed. Select and copy manually.');
    }
  };

  const handleNativeShare = async () => {
    if (!inviteUrl) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${squad?.name || 'REPTRIBE'} Squad`,
          text: `Join my REPTRIBE squad "${squad?.name || ''}" with code ${activeInviteCode}:`,
          url: inviteUrl,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopy(inviteUrl, 'link');
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const check = validateCreateSquadInput(createForm);
    if (!check.valid) {
      setCreateError(Object.values(check.errors)[0] || 'Check your squad details.');
      return;
    }
    setCreateError('');
    try {
      await createSquad(check.data);
      setCreateOpen(false);
      setCreateForm({ name: '', emblemId: 'shield', weeklyTarget: 3 });
      showToast('Squad created. Share your invite link!', 'lime');
    } catch (err) {
      setCreateError(err?.message || 'Could not create your squad.');
    }
  };

  const handlePreviewCode = async (rawValue) => {
    const clean = normalizeInviteCode(rawValue);
    setJoinCode(clean);
    setJoinError('');
    setJoinPreview(null);

    if (clean.length < 4) return;
    const check = validateInviteCodeInput(clean);
    if (!check.valid) {
      if (check.isDemoCode || clean.length >= 8) {
        setJoinError(check.error);
      }
      return;
    }

    setCheckingCode(true);
    try {
      const result = await lookupInviteDetails(check.value);
      if (result.status !== 'active') {
        setJoinError(result.error);
      } else {
        setJoinPreview(result.squad);
      }
    } catch (err) {
      setJoinError(normalizeSquadError(err, 'Could not verify invite code right now.'));
    } finally {
      setCheckingCode(false);
    }
  };

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    const check = validateInviteCodeInput(joinCode);
    if (!check.valid) {
      setJoinError(check.error);
      return;
    }
    setJoinError('');
    try {
      await joinSquadByCode(check.value);
      setJoinOpen(false);
      setJoinCode('');
      setJoinPreview(null);
      setPendingInviteCode(null);
      showToast('You joined the squad!', 'lime');
    } catch (err) {
      setJoinError(err?.message || 'Could not join that squad.');
    }
  };

  const handleSettingsSave = async (e) => {
    e.preventDefault();
    const check = validateCreateSquadInput(settingsForm);
    if (!check.valid) {
      setSettingsError(Object.values(check.errors)[0] || 'Check your squad settings.');
      return;
    }
    setSettingsError('');
    try {
      const policy = await updateSettings(check.data);
      setSettingsOpen(false);
      showToast(policy?.message || 'Squad settings updated.', 'lime');
    } catch (err) {
      setSettingsError(err?.message || 'Could not update squad settings.');
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmState) return;
    const active = confirmState;
    setConfirmState(null);
    try {
      if (active.type === 'remove-member') {
        await removeMember(active.targetUid);
        showToast(`${active.targetName} was removed from the squad.`);
      } else if (active.type === 'leave') {
        await leaveSquad();
        showToast('You left the squad.');
      } else if (active.type === 'close') {
        await closeSquad();
        showToast('Squad closed.');
      } else if (active.type === 'regenerate-invite') {
        await regenerateInvite();
        showToast('New invite link generated. Previous code revoked.', 'lime');
      } else if (active.type === 'revoke-invite') {
        await revokeInvite();
        showToast('Invite link revoked.');
      } else if (active.type === 'transfer') {
        await transferOwnership(active.targetUid);
        setSettingsOpen(false);
        showToast(`${active.targetName} is now the Squad Lead.`, 'lime');
      }
    } catch (err) {
      showToast(err?.message || 'Action could not be completed.');
    }
  };

  const baselineTarget = weeklyTargetState?.activeEditorTarget ?? squad?.weeklyTarget ?? 3;
  const settingsChanged =
    Boolean(squad) &&
    (settingsForm.name.trim().replace(/\s+/g, ' ') !== squad.name ||
      settingsForm.emblemId !== squad.emblemId ||
      Number(settingsForm.weeklyTarget) !== Number(baselineTarget));

  return (
    <div className="px-4 pt-3 pb-32 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <BrandLogo />
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#B7FF00]">
          <Users className="w-3.5 h-3.5" aria-hidden="true" />
          Live Squad
        </span>
      </header>

      <ExperienceModeSwitch />

      {/* Loading */}
      {showLoading && (
        <section className="rep-card p-6 text-center space-y-3" role="status" aria-live="polite">
          <Loader2 className="w-7 h-7 text-[#B7FF00] animate-spin mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h1 className="text-[17px] font-bold text-[#F4F7F2]">Loading your squad…</h1>
            <p className="text-[12.5px] text-[#A4AEA5]">Syncing live membership securely.</p>
          </div>
        </section>
      )}

      {/* Auth / Profile error */}
      {!showLoading && authFailed && (
        <section className="rep-card p-5 space-y-4 border-red-400/25" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h1 className="text-[16px] font-bold text-[#F4F7F2]">Connection needed</h1>
              <p className="text-[13px] text-[#A4AEA5] leading-relaxed">
                {authError?.message || 'Unable to connect right now. Check your connection and try again.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={retryLiveConnection}
            className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </section>
      )}

      {/* Squad sync error (never falls back to Demo Squad) */}
      {!showLoading && !authFailed && error && !squad && (
        <section className="rep-card p-5 space-y-4 border-red-400/25" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h1 className="text-[16px] font-bold text-[#F4F7F2]">Could not load squad</h1>
              <p className="text-[13px] text-[#A4AEA5] leading-relaxed">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={retrySync}
            className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </section>
      )}

      {/* Empty State */}
      {!showLoading && !authFailed && !error && !squad && (
        <div className="space-y-4 pt-2">
          {wasRemoved && (
            <div
              role="status"
              className="rounded-[14px] bg-[#141D15] border border-white/[0.12] px-4 py-3 flex items-start justify-between gap-3"
            >
              <p className="text-[12.5px] text-[#F4F7F2] leading-snug">
                You are no longer part of your previous squad. Your personal profile is safe and unchanged.
              </p>
              <button
                type="button"
                onClick={clearRemovedNotice}
                className="text-[12px] font-bold text-[#B7FF00] shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {pendingInviteCode && (
            <button
              type="button"
              onClick={() => navigate(`/join/${pendingInviteCode}`)}
              className="w-full text-left rounded-[16px] bg-[#B7FF00]/10 border border-[#B7FF00]/35 px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-[#B7FF00]">Pending invite ready</p>
                <p className="text-[13px] text-[#F4F7F2] font-mono truncate">
                  {formatInviteCodeDisplay(pendingInviteCode)}
                </p>
              </div>
              <span className="text-[12.5px] font-bold text-[#B7FF00] shrink-0">Review</span>
            </button>
          )}

          <section className="rep-card p-6 space-y-5 text-center" data-testid="live-squad-empty">
            <div className="w-16 h-16 rounded-[20px] bg-[#162216] border border-[#B7FF00]/30 mx-auto flex items-center justify-center text-[#B7FF00]">
              <Users className="w-8 h-8" strokeWidth={2} aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h1 className="text-[26px] leading-[1.12] font-extrabold tracking-[-0.03em] text-[#F4F7F2]">
                Better together.
              </h1>
              <p className="text-[14px] text-[#A4AEA5] leading-relaxed max-w-[300px] mx-auto">
                Create a squad or join your friends. Every mission moves you forward together.
              </p>
            </div>

            {profile && (
              <p className="text-[12px] text-[#A4AEA5]">
                Ready as <span className="text-[#F4F7F2] font-semibold">{profile.nickname}</span>
              </p>
            )}

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                data-testid="open-create-squad"
                onClick={() => {
                  setCreateError('');
                  setCreateOpen(true);
                }}
                className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer"
              >
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                <span>Create Squad</span>
              </button>
              <button
                type="button"
                data-testid="open-join-squad"
                onClick={() => {
                  setJoinError('');
                  setJoinPreview(null);
                  setJoinOpen(true);
                }}
                className="rep-btn-secondary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Join with Code</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Active Squad Dashboard */}
      {!showLoading && !authFailed && squad && (
        <div className="space-y-4" data-testid="live-squad-dashboard">
          {/* Header Card */}
          <section className="rep-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <SquadEmblem emblemId={squad.emblemId} size={52} />
                <div className="min-w-0">
                  <h1
                    className="text-[22px] leading-[1.15] font-extrabold tracking-[-0.025em] text-[#F4F7F2] truncate"
                    data-testid="live-squad-name"
                  >
                    {squad.name}
                  </h1>
                  <p className="text-[12.5px] text-[#A4AEA5] mt-1 flex items-center gap-1.5 flex-wrap">
                    <span data-testid="live-squad-count" className="tabular-nums font-semibold text-[#F4F7F2]">
                      {members.length || squad.memberCount}/{MAX_SQUAD_MEMBERS} members
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums" data-testid="live-squad-current-target">
                      {weekTarget} this week
                    </span>
                    {pendingNextWeekTarget !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums text-[#B7FF00]" data-testid="scheduled-next-week-target">
                          {pendingNextWeekTarget} from Mon
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Squad settings"
                data-testid="open-squad-settings"
                onClick={() => setSettingsOpen(true)}
                className="w-10 h-10 rounded-full flex items-center justify-center border border-white/[0.12] bg-[#101812] text-[#A4AEA5] hover:text-[#F4F7F2] shrink-0 cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1 border-t border-white/[0.07] text-[12.5px]">
              <div className="flex items-center gap-1.5 text-[#A4AEA5] min-w-0">
                <Crown className="w-3.5 h-3.5 text-[#B7FF00] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Squad Lead:{' '}
                  <strong className="text-[#F4F7F2] font-semibold">
                    {ownerMember ? ownerMember.nickname : '—'}
                    {isOwner ? ' (You)' : ''}
                  </strong>
                </span>
              </div>
              <span className="text-[#B7FF00] font-semibold shrink-0">
                {getSquadRoleLabel(isOwner ? 'owner' : 'member')}
              </span>
            </div>

            <button
              type="button"
              data-testid="open-invite-sheet"
              onClick={() => setInviteOpen(true)}
              className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer"
            >
              <UserPlus className="w-4 h-4" strokeWidth={2.3} />
              <span>Invite Friends</span>
            </button>
          </section>

          {/* Inline sync error if a transient listener issue occurred */}
          {error && (
            <div
              role="alert"
              className="rounded-[14px] bg-red-500/10 border border-red-400/30 px-4 py-3 flex items-center justify-between gap-3"
            >
              <p className="text-[12.5px] text-red-100 leading-snug">{error}</p>
              <button
                type="button"
                onClick={retrySync}
                className="text-[12px] font-bold text-[#B7FF00] shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Real-time Member Roster */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[15px] font-bold text-[#F4F7F2]">Members</h2>
              <span className="text-[12px] text-[#A4AEA5] tabular-nums">
                {members.length} of {MAX_SQUAD_MEMBERS} spots filled
              </span>
            </div>

            <div className="space-y-2" data-testid="live-squad-members">
              {members.map((member) => {
                const avatar = getAvatarOption(member.avatarId);
                const isMe = member.uid === user?.uid;
                const memberIsOwner = member.role === 'owner';
                return (
                  <div
                    key={member.uid}
                    data-testid={`squad-member-${member.uid}`}
                    className="rep-card-soft px-3.5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MemberAvatar
                        initials={getInitialsFromNickname(member.nickname)}
                        color={avatar.bg}
                        textColor={avatar.fg}
                        size={42}
                        name={member.nickname}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[14.5px] font-bold text-[#F4F7F2] truncate">
                            {member.nickname}
                          </span>
                          {isMe && (
                            <span className="text-[11px] font-bold text-[#B7FF00] shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[#A4AEA5] flex items-center gap-1">
                          {memberIsOwner && (
                            <Crown className="w-3 h-3 text-[#B7FF00] shrink-0" aria-hidden="true" />
                          )}
                          <span>{getSquadRoleLabel(member.role)}</span>
                        </p>
                      </div>
                    </div>

                    {isOwner && !isMe && (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`remove-member-${member.uid}`}
                        onClick={() =>
                          setConfirmState({
                            type: 'remove-member',
                            targetUid: member.uid,
                            targetName: member.nickname,
                            title: `Remove ${member.nickname}?`,
                            description: `${member.nickname} will lose access to this squad right away. Their private profile stays safe.`,
                            confirmLabel: 'Remove Member',
                            destructive: true,
                          })
                        }
                        className="px-3 min-h-[36px] rounded-[10px] border border-red-400/25 bg-[#201616] text-[12px] font-semibold text-red-200 hover:bg-[#2B1B1B] shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}

              {members.length < MAX_SQUAD_MEMBERS && (
                <button
                  type="button"
                  onClick={() => setInviteOpen(true)}
                  className="w-full rounded-[16px] border border-dashed border-white/[0.14] px-4 py-3.5 flex items-center justify-between text-left hover:border-[#B7FF00]/45 transition-colors cursor-pointer"
                >
                  <span className="text-[13px] text-[#A4AEA5]">
                    {MAX_SQUAD_MEMBERS - members.length} open {MAX_SQUAD_MEMBERS - members.length === 1 ? 'spot' : 'spots'} for friends
                  </span>
                  <span className="text-[12.5px] font-bold text-[#B7FF00]">Invite</span>
                </button>
              )}
            </div>
          </section>

          {/* Clean scope note (no technical phase labels) */}
          <section className="rep-card-soft px-4 py-3.5 text-[12.5px] text-[#A4AEA5] leading-relaxed">
            Your squad roster, Living Squad Battery, daily missions, streaks, and Pulses sync live across every member.
          </section>

          {/* Leave / Close Squad Controls */}
          <section className="pt-1 space-y-2">
            {!isOwner && (
              <button
                type="button"
                disabled={busy}
                data-testid="leave-squad-btn"
                onClick={() =>
                  setConfirmState({
                    type: 'leave',
                    title: 'Leave this squad?',
                    description: 'You will leave the roster immediately. Your personal profile stays safe and you can join another squad anytime.',
                    confirmLabel: 'Leave Squad',
                    destructive: true,
                  })
                }
                className="rep-btn-secondary w-full flex items-center justify-center gap-2 text-[14px] text-red-200 border-red-400/25 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>Leave Squad</span>
              </button>
            )}

            {isOwner && members.length > 1 && (
              <div className="rounded-[14px] bg-[#101812] border border-white/[0.08] px-4 py-3 text-[12.5px] text-[#A4AEA5] leading-relaxed flex items-center justify-between gap-3">
                <span>Transfer ownership before leaving so your friends keep their squad.</span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[12.5px] font-bold text-[#B7FF00] shrink-0 cursor-pointer"
                >
                  Settings
                </button>
              </div>
            )}

            {isOwner && members.length <= 1 && (
              <button
                type="button"
                disabled={busy}
                data-testid="close-squad-btn"
                onClick={() =>
                  setConfirmState({
                    type: 'close',
                    title: 'Close this squad?',
                    description: 'Active invite links will be revoked and this squad will be marked closed. Your private profile remains untouched.',
                    confirmLabel: 'Close Squad',
                    destructive: true,
                  })
                }
                className="rep-btn-secondary w-full flex items-center justify-center gap-2 text-[14px] text-red-200 border-red-400/25 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>Close Squad</span>
              </button>
            )}
          </section>
        </div>
      )}

      {/* Create Squad Sheet */}
      <BottomSheet
        open={createOpen}
        onClose={() => !busy && setCreateOpen(false)}
        title="Create a squad"
        subtitle="Up to 6 friends. You start as Squad Lead and get an invite link right away."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="create-squad-name" className="text-[13.5px] font-bold text-[#F4F7F2] block">
              Squad name
            </label>
            <input
              id="create-squad-name"
              data-testid="create-squad-name-input"
              type="text"
              value={createForm.name}
              maxLength={SQUAD_NAME_MAX_LENGTH}
              onChange={(e) => {
                setCreateForm((prev) => ({ ...prev, name: e.target.value }));
                setCreateError('');
              }}
              placeholder="e.g., Morning Movers"
              autoComplete="off"
              className="w-full min-h-[48px] px-4 rounded-[14px] bg-[#111812] border border-white/[0.12] text-[#F4F7F2] placeholder:text-[#A4AEA5]/60 focus:outline-none focus:border-[#B7FF00]"
            />
            <p className="text-[11.5px] text-[#A4AEA5]">2–30 characters.</p>
          </div>

          <div className="space-y-2">
            <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Emblem</span>
            <div className="grid grid-cols-6 gap-2">
              {SQUAD_EMBLEM_OPTIONS.map((opt) => {
                const selected = createForm.emblemId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-label={opt.label}
                    aria-pressed={selected}
                    onClick={() => setCreateForm((prev) => ({ ...prev, emblemId: opt.id }))}
                    className={`rounded-[14px] p-1 flex items-center justify-center border-2 cursor-pointer transition-colors ${
                      selected ? 'border-[#B7FF00] bg-[#B7FF00]/10' : 'border-transparent hover:border-white/20'
                    }`}
                  >
                    <SquadEmblem emblemId={opt.id} size={42} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Weekly mission goal</span>
            <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[#111812] border border-white/[0.1] px-3 py-2">
              <button
                type="button"
                aria-label="Decrease weekly goal"
                onClick={() =>
                  setCreateForm((prev) => ({
                    ...prev,
                    weeklyTarget: Math.max(MIN_WEEKLY_TARGET, prev.weeklyTarget - 1),
                  }))
                }
                className="w-10 h-10 rounded-[10px] border border-white/[0.12] flex items-center justify-center text-[#F4F7F2] cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <div className="text-center">
                <span className="text-[20px] font-extrabold text-[#F4F7F2] tabular-nums">
                  {createForm.weeklyTarget}
                </span>
                <p className="text-[11.5px] text-[#A4AEA5]">missions / week</p>
              </div>
              <button
                type="button"
                aria-label="Increase weekly goal"
                onClick={() =>
                  setCreateForm((prev) => ({
                    ...prev,
                    weeklyTarget: Math.min(MAX_WEEKLY_TARGET, prev.weeklyTarget + 1),
                  }))
                }
                className="w-10 h-10 rounded-[10px] border border-white/[0.12] flex items-center justify-center text-[#F4F7F2] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11.5px] text-[#A4AEA5]">
              Adjust this anytime as friends join your squad.
            </p>
          </div>

          {createError && (
            <p className="text-[12.5px] text-red-300" role="alert">
              {createError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            data-testid="submit-create-squad"
            className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer disabled:opacity-50"
          >
            {pendingAction === 'create' && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{pendingAction === 'create' ? 'Creating…' : 'Create Squad'}</span>
          </button>
        </form>
      </BottomSheet>

      {/* Join with Code Sheet */}
      <BottomSheet
        open={joinOpen}
        onClose={() => !busy && setJoinOpen(false)}
        title="Join with code"
        subtitle="Paste the 8-character invite code your friend shared."
      >
        <form onSubmit={handleJoinSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="join-code-input" className="text-[13.5px] font-bold text-[#F4F7F2] block">
              Invite code
            </label>
            <input
              id="join-code-input"
              data-testid="join-code-input"
              type="text"
              value={joinCode}
              onChange={(e) => handlePreviewCode(e.target.value)}
              placeholder="e.g., K7MP4X2N"
              autoCapitalize="characters"
              autoComplete="off"
              className="w-full min-h-[52px] px-4 rounded-[14px] bg-[#111812] border border-white/[0.12] text-[#F4F7F2] font-mono text-[16px] tracking-[0.14em] uppercase placeholder:text-[#A4AEA5]/50 placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-[#B7FF00]"
            />
          </div>

          {checkingCode && (
            <p className="text-[12.5px] text-[#A4AEA5] flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B7FF00]" />
              Checking invite…
            </p>
          )}

          {joinPreview && (
            <div className="rounded-[14px] bg-[#121D13] border border-[#B7FF00]/30 p-3.5 flex items-center gap-3">
              <SquadEmblem emblemId={joinPreview.emblemId} size={42} />
              <div className="min-w-0">
                <p className="text-[14.5px] font-bold text-[#F4F7F2] truncate">{joinPreview.name}</p>
                <p className="text-[12px] text-[#A4AEA5] tabular-nums">
                  {joinPreview.memberCount}/{joinPreview.maxMembers} members · {joinPreview.weeklyTarget} weekly goal
                </p>
              </div>
            </div>
          )}

          {joinError && (
            <p className="text-[12.5px] text-red-300 leading-snug" role="alert">
              {joinError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || checkingCode}
            data-testid="submit-join-squad"
            className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer disabled:opacity-50"
          >
            {pendingAction === 'join' && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{pendingAction === 'join' ? 'Joining…' : 'Join Squad'}</span>
          </button>
        </form>
      </BottomSheet>

      {/* Invite Friends Sheet */}
      <BottomSheet
        open={inviteOpen}
        onClose={() => !busy && setInviteOpen(false)}
        title="Invite friends"
        subtitle="Share this code or link so friends can join your squad."
      >
        <div className="space-y-4">
          {activeInviteCode ? (
            <>
              <div className="rounded-[16px] bg-[#111812] border border-white/[0.1] p-4 space-y-2 text-center">
                <p className="text-[11.5px] font-semibold text-[#A4AEA5]">Squad invite code</p>
                <p
                  data-testid="active-invite-code"
                  className="text-[26px] font-extrabold tracking-[0.16em] text-[#B7FF00] font-mono select-all"
                >
                  {formatInviteCodeDisplay(activeInviteCode)}
                </p>
                <button
                  type="button"
                  onClick={() => handleCopy(activeInviteCode, 'code')}
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#F4F7F2] hover:text-[#B7FF00] cursor-pointer pt-1"
                >
                  {copiedField === 'code' ? (
                    <Check className="w-3.5 h-3.5 text-[#B7FF00]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedField === 'code' ? 'Copied' : 'Copy Code'}</span>
                </button>
              </div>

              <div className="rounded-[14px] bg-[#111812] border border-white/[0.08] px-3.5 py-3 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Link2 className="w-4 h-4 text-[#A4AEA5] shrink-0" aria-hidden="true" />
                  <span
                    data-testid="active-invite-url"
                    className="text-[12px] text-[#A4AEA5] truncate font-mono"
                  >
                    {inviteUrl}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(inviteUrl, 'link')}
                  className="text-[12.5px] font-bold text-[#B7FF00] shrink-0 cursor-pointer"
                >
                  {copiedField === 'link' ? 'Copied' : 'Copy'}
                </button>
              </div>

              <button
                type="button"
                onClick={handleNativeShare}
                className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Share Invite Link</span>
              </button>
            </>
          ) : (
            <div className="rounded-[16px] bg-[#111812] border border-white/[0.1] p-4 text-center space-y-1.5">
              <ShieldOff className="w-6 h-6 text-[#A4AEA5] mx-auto" aria-hidden="true" />
              <p className="text-[14px] font-bold text-[#F4F7F2]">Invites are paused</p>
              <p className="text-[12.5px] text-[#A4AEA5]">
                {inviteState?.status === 'revoked'
                  ? 'The previous invite link was revoked. Generate a new code when you are ready.'
                  : 'No active invite link right now.'}
              </p>
            </div>
          )}

          {isOwner && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
              <button
                type="button"
                disabled={busy}
                data-testid="regenerate-invite-btn"
                onClick={() =>
                  activeInviteCode
                    ? setConfirmState({
                        type: 'regenerate-invite',
                        title: 'Refresh invite code?',
                        description: 'Your current invite code and link will stop working right away and a brand-new code will replace them.',
                        confirmLabel: 'Refresh Code',
                      })
                    : regenerateInvite()
                        .then(() => showToast('New invite link generated.', 'lime'))
                        .catch((err) => showToast(err?.message || 'Could not generate invite code.'))
                }
                className="rep-btn-secondary w-full flex items-center justify-center gap-2 text-[14px] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{activeInviteCode ? 'Regenerate Invite Code' : 'Create New Invite Code'}</span>
              </button>

              {activeInviteCode && (
                <button
                  type="button"
                  disabled={busy}
                  data-testid="revoke-invite-btn"
                  onClick={() =>
                    setConfirmState({
                      type: 'revoke-invite',
                      title: 'Revoke invite link?',
                      description: 'Nobody will be able to join with the current code until you generate a new one.',
                      confirmLabel: 'Revoke Invite',
                      destructive: true,
                    })
                  }
                  className="w-full min-h-[42px] text-[13px] font-semibold text-red-200 hover:text-red-100 cursor-pointer disabled:opacity-50"
                >
                  Revoke Current Invite
                </button>
              )}
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Squad Settings Sheet */}
      <BottomSheet
        open={settingsOpen}
        onClose={() => !busy && setSettingsOpen(false)}
        title="Squad settings"
        subtitle={
          isOwner
            ? 'Manage your squad details, goal, and Squad Lead.'
            : 'Only the Squad Lead can change these settings.'
        }
      >
        {squad && (
          <div className="space-y-5">
            <form onSubmit={handleSettingsSave} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="settings-squad-name" className="text-[13.5px] font-bold text-[#F4F7F2] block">
                  Squad name
                </label>
                <input
                  id="settings-squad-name"
                  data-testid="settings-squad-name-input"
                  type="text"
                  disabled={!isOwner || busy}
                  value={settingsForm.name}
                  maxLength={SQUAD_NAME_MAX_LENGTH}
                  onChange={(e) => {
                    setSettingsForm((prev) => ({ ...prev, name: e.target.value }));
                    setSettingsError('');
                  }}
                  className="w-full min-h-[48px] px-4 rounded-[14px] bg-[#111812] border border-white/[0.12] text-[#F4F7F2] focus:outline-none focus:border-[#B7FF00] disabled:opacity-60"
                />
              </div>

              <div className="space-y-2">
                <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Emblem</span>
                <div className="grid grid-cols-6 gap-2">
                  {SQUAD_EMBLEM_OPTIONS.map((opt) => {
                    const selected = settingsForm.emblemId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!isOwner || busy}
                        aria-label={opt.label}
                        aria-pressed={selected}
                        onClick={() => setSettingsForm((prev) => ({ ...prev, emblemId: opt.id }))}
                        className={`rounded-[14px] p-1 flex items-center justify-center border-2 transition-colors ${
                          selected ? 'border-[#B7FF00] bg-[#B7FF00]/10' : 'border-transparent'
                        } ${isOwner ? 'cursor-pointer' : 'opacity-65 cursor-not-allowed'}`}
                      >
                        <SquadEmblem emblemId={opt.id} size={42} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Weekly mission goal</span>
                <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[#111812] border border-white/[0.1] px-3 py-2">
                  <button
                    type="button"
                    disabled={!isOwner || busy}
                    aria-label="Decrease weekly goal"
                    onClick={() =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        weeklyTarget: Math.max(MIN_WEEKLY_TARGET, prev.weeklyTarget - 1),
                      }))
                    }
                    className="w-10 h-10 rounded-[10px] border border-white/[0.12] flex items-center justify-center text-[#F4F7F2] disabled:opacity-45 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <div className="text-center">
                    <span className="text-[20px] font-extrabold text-[#F4F7F2] tabular-nums">
                      {settingsForm.weeklyTarget}
                    </span>
                    <p className="text-[11.5px] text-[#A4AEA5]">missions / week</p>
                  </div>
                  <button
                    type="button"
                    disabled={!isOwner || busy}
                    aria-label="Increase weekly goal"
                    onClick={() =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        weeklyTarget: Math.min(MAX_WEEKLY_TARGET, prev.weeklyTarget + 1),
                      }))
                    }
                    className="w-10 h-10 rounded-[10px] border border-white/[0.12] flex items-center justify-center text-[#F4F7F2] disabled:opacity-45 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1.5">
                  <p className="text-[11.5px] text-[#A4AEA5] leading-relaxed">
                    {getNextWeeklyTargetHint(members.length || squad.memberCount, settingsForm.weeklyTarget)}
                  </p>
                  {weeklyTargetState?.isLockedForCurrentWeek && (
                    <p
                      className="text-[11.5px] text-[#FFD9A8] leading-snug rounded-[10px] border border-[#FFB86B]/25 bg-[#231B12] px-3 py-2"
                      data-testid="settings-target-lock-notice"
                    >
                      This week’s goal is locked at {weekTarget} because progress is already underway. Any change applies starting Monday.
                      {pendingNextWeekTarget !== null && (
                        <> Currently scheduled for Monday: <strong className="text-[#F4F7F2]">{pendingNextWeekTarget} missions</strong>.</>
                      )}
                    </p>
                  )}
                </div>
              </div>

              {settingsError && (
                <p className="text-[12.5px] text-red-300" role="alert">
                  {settingsError}
                </p>
              )}

              {isOwner && (
                <button
                  type="submit"
                  disabled={busy || !settingsChanged}
                  data-testid="save-squad-settings-btn"
                  className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer disabled:opacity-50"
                >
                  {pendingAction === 'settings' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{settingsChanged ? 'Save Changes' : 'Up to date'}</span>
                </button>
              )}
            </form>

            {isOwner && otherMembers.length > 0 && (
              <div className="pt-4 border-t border-white/[0.08] space-y-3">
                <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-[#F4F7F2]">
                  <ArrowRightLeft className="w-4 h-4 text-[#B7FF00]" aria-hidden="true" />
                  <span>Transfer Squad Lead</span>
                </div>
                <p className="text-[12px] text-[#A4AEA5] leading-snug">
                  Hand over settings, invite controls, and member management to another member.
                </p>
                <div className="space-y-2">
                  {otherMembers.map((m) => {
                    const selected = transferTargetUid === m.uid;
                    return (
                      <button
                        key={m.uid}
                        type="button"
                        onClick={() => setTransferTargetUid(m.uid)}
                        data-testid={`transfer-pick-${m.uid}`}
                        className={`w-full rounded-[12px] px-3.5 py-2.5 border text-left flex items-center justify-between cursor-pointer ${
                          selected
                            ? 'border-[#B7FF00] bg-[#B7FF00]/10 text-[#F4F7F2]'
                            : 'border-white/[0.1] bg-[#111812] text-[#A4AEA5]'
                        }`}
                      >
                        <span className="text-[13.5px] font-semibold">{m.nickname}</span>
                        {selected && <Check className="w-4 h-4 text-[#B7FF00]" />}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={!transferTargetUid || busy}
                  data-testid="confirm-transfer-btn"
                  onClick={() => {
                    const target = otherMembers.find((m) => m.uid === transferTargetUid);
                    if (!target) return;
                    setConfirmState({
                      type: 'transfer',
                      targetUid: target.uid,
                      targetName: target.nickname,
                      title: `Make ${target.nickname} Squad Lead?`,
                      description: `You will become a regular member and ${target.nickname} will manage squad settings, invites, and members.`,
                      confirmLabel: 'Transfer Ownership',
                    });
                  }}
                  className="rep-btn-secondary w-full text-[14px] cursor-pointer disabled:opacity-45"
                >
                  Transfer Ownership
                </button>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(confirmState)}
        onCancel={() => setConfirmState(null)}
        onConfirm={handleConfirmAction}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        cancelLabel="Cancel"
        destructive={Boolean(confirmState?.destructive)}
      />
    </div>
  );
}
