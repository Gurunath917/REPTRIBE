import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, RefreshCw, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { SquadEmblem } from '../components/SquadEmblem';
import { useAuth } from '../hooks/useAuth';
import { useLiveFitness } from '../hooks/useLiveFitness';
import { useLiveSquad } from '../hooks/useLiveSquad';
import { lookupInviteDetails, normalizeSquadError } from '../services/liveSquadService';
import { formatInviteCodeDisplay, normalizeInviteCode } from '../utils/liveSquadValidation';

export function JoinSquadScreen() {
  const { inviteCode: rawParam } = useParams();
  const navigate = useNavigate();
  const { isLiveMode, setExperienceMode, authStatus, profileStatus, error: authError, retryLiveConnection } = useAuth();
  const { squad: currentSquad, isLoading: squadLoading, joinSquadByCode, setPendingInviteCode, pendingAction } = useLiveSquad();
  const { showLiveToast: showToast } = useLiveFitness();

  const normalizedCode = normalizeInviteCode(rawParam);
  const [lookupState, setLookupState] = useState('loading'); // 'loading' | 'active' | 'error'
  const [inviteInfo, setInviteInfo] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [joinError, setJoinError] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  // Switch seamlessly to Live Mode and preserve the pending invite code across auth/profile setup.
  useEffect(() => {
    if (normalizedCode) {
      setPendingInviteCode(normalizedCode);
    }
    if (!isLiveMode) {
      setExperienceMode('live');
    }
  }, [normalizedCode, isLiveMode, setExperienceMode, setPendingInviteCode]);

  useEffect(() => {
    if (!isLiveMode || authStatus !== 'ready') return undefined;
    let cancelled = false;
    setLookupState('loading');
    setLookupError('');
    setJoinError('');

    lookupInviteDetails(normalizedCode)
      .then((res) => {
        if (cancelled) return;
        setInviteInfo(res);
        if (res.status === 'active') {
          setLookupState('active');
        } else {
          setLookupError(res.error || 'This invite code is not valid.');
          setLookupState('error');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLookupError(normalizeSquadError(err, 'Could not verify this invite link right now.'));
        setLookupState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [isLiveMode, authStatus, normalizedCode, retryTick]);

  const alreadyInSameSquad =
    Boolean(currentSquad && inviteInfo?.squad?.id && currentSquad.id === inviteInfo.squad.id);
  const alreadyInOtherSquad =
    Boolean(currentSquad && inviteInfo?.squad?.id && currentSquad.id !== inviteInfo.squad.id);

  const handleJoin = async () => {
    setJoinError('');
    try {
      await joinSquadByCode(normalizedCode);
      setPendingInviteCode(null);
      showToast('Welcome to the squad!', 'lime');
      navigate('/squad', { replace: true });
    } catch (err) {
      setJoinError(err?.message || 'Could not join this squad.');
    }
  };

  const authLoading = !isLiveMode || authStatus === 'loading' || (authStatus === 'ready' && profileStatus === 'loading');
  const authFailed = authStatus === 'error' || profileStatus === 'error';

  return (
    <div className="px-4 pt-3 pb-16 space-y-5">
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/squad')}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#A4AEA5] hover:text-[#F4F7F2] cursor-pointer min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
        <BrandLogo compact />
      </header>

      <section className="rep-card p-6 space-y-5">
        <div className="text-center space-y-1">
          <p className="text-[12px] font-bold text-[#B7FF00]">Squad Invite</p>
          <p className="text-[13px] font-mono text-[#A4AEA5] tracking-[0.12em]">
            {normalizedCode ? formatInviteCodeDisplay(normalizedCode) : 'INVALID'}
          </p>
        </div>

        {(authLoading || (!authFailed && (lookupState === 'loading' || squadLoading))) && (
          <div className="py-6 text-center space-y-3" role="status" aria-live="polite">
            <Loader2 className="w-7 h-7 text-[#B7FF00] animate-spin mx-auto" />
            <p className="text-[14px] font-semibold text-[#F4F7F2]">Checking squad invite…</p>
            <p className="text-[12.5px] text-[#A4AEA5]">Setting up your guest session automatically.</p>
          </div>
        )}

        {!authLoading && authFailed && (
          <div className="space-y-4 text-center" role="alert">
            <AlertCircle className="w-8 h-8 text-red-300 mx-auto" />
            <div className="space-y-1">
              <h1 className="text-[18px] font-bold text-[#F4F7F2]">Could not connect</h1>
              <p className="text-[13px] text-[#A4AEA5] leading-relaxed">
                {authError?.message || 'Check your connection and try again.'}
              </p>
            </div>
            <button
              type="button"
              onClick={retryLiveConnection}
              className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!authLoading && !authFailed && !squadLoading && lookupState === 'error' && (
          <div className="space-y-4 text-center" role="alert" data-testid="join-invite-error">
            <AlertCircle className="w-8 h-8 text-red-300 mx-auto" />
            <div className="space-y-1">
              <h1 className="text-[20px] font-extrabold text-[#F4F7F2]">Invite unavailable</h1>
              <p className="text-[13.5px] text-[#A4AEA5] leading-relaxed">{lookupError}</p>
            </div>
            <div className="space-y-2.5 pt-1">
              {inviteInfo?.status === 'demo-code' ? (
                <button
                  type="button"
                  onClick={() => {
                    setPendingInviteCode(null);
                    setExperienceMode('demo');
                    navigate('/squad', { replace: true });
                  }}
                  className="rep-btn-primary w-full text-[14.5px] cursor-pointer"
                >
                  Switch to Demo Mode
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="rep-btn-secondary w-full flex items-center justify-center gap-2 text-[14px] cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Check Again</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPendingInviteCode(null);
                  navigate('/squad', { replace: true });
                }}
                className="rep-btn-secondary w-full text-[14px] cursor-pointer"
              >
                Go to Squads
              </button>
            </div>
          </div>
        )}

        {!authLoading && !authFailed && !squadLoading && lookupState === 'active' && inviteInfo?.squad && (
          <div className="space-y-5 text-center" data-testid="join-invite-preview">
            <SquadEmblem emblemId={inviteInfo.squad.emblemId} size={60} className="mx-auto" />
            <div className="space-y-1.5">
              <h1 className="text-[24px] font-extrabold text-[#F4F7F2] tracking-[-0.025em]">
                {inviteInfo.squad.name}
              </h1>
              <p className="text-[13.5px] text-[#A4AEA5] inline-flex items-center gap-1.5 tabular-nums">
                <Users className="w-4 h-4 text-[#B7FF00]" aria-hidden="true" />
                {inviteInfo.squad.memberCount} of {inviteInfo.squad.maxMembers} members
                <span>·</span>
                {inviteInfo.squad.weeklyTarget} weekly goal
              </p>
            </div>

            {alreadyInSameSquad && (
              <div className="space-y-3">
                <p className="text-[13px] text-[#B7FF00] inline-flex items-center gap-1.5 justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                  You are already in this squad.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPendingInviteCode(null);
                    navigate('/squad', { replace: true });
                  }}
                  className="rep-btn-primary w-full text-[15px] cursor-pointer"
                >
                  Open My Squad
                </button>
              </div>
            )}

            {alreadyInOtherSquad && (
              <div className="space-y-3">
                <p className="text-[13px] text-[#A4AEA5] leading-relaxed">
                  You are already in <strong className="text-[#F4F7F2]">{currentSquad.name}</strong>. You can be in one active squad at a time. Leave your current squad first if you want to switch.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPendingInviteCode(null);
                    navigate('/squad', { replace: true });
                  }}
                  className="rep-btn-primary w-full text-[15px] cursor-pointer"
                >
                  View My Squad
                </button>
              </div>
            )}

            {!alreadyInSameSquad && !alreadyInOtherSquad && (
              <div className="space-y-3">
                {joinError && (
                  <p className="text-[12.5px] text-red-300 leading-snug" role="alert">
                    {joinError}
                  </p>
                )}
                <button
                  type="button"
                  disabled={Boolean(pendingAction)}
                  data-testid="confirm-join-link-btn"
                  onClick={handleJoin}
                  className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer disabled:opacity-50"
                >
                  {pendingAction === 'join' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{pendingAction === 'join' ? 'Joining…' : 'Join Squad'}</span>
                </button>
                <p className="text-[11.5px] text-[#A4AEA5]">
                  Every member contributes equally toward the weekly goal.
                </p>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
