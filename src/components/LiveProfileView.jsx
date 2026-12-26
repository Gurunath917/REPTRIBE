import { AlertCircle, ArrowLeft, CheckCircle2, Cloud, Loader2, RefreshCw, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLogo, MemberAvatar } from './BrandLogo';
import { ExperienceModeSwitch } from './ExperienceModeSwitch';
import {
  EXPERIENCE_OPTIONS,
  LOCATION_OPTIONS,
  MISSION_DURATION_OPTIONS,
} from '../constants/designTokens';
import { useAuth } from '../hooks/useAuth';
import { useLiveFitness } from '../hooks/useLiveFitness';
import {
  AVATAR_OPTIONS,
  generateGuestNickname,
  getAvatarOption,
  getInitialsFromNickname,
  NICKNAME_MAX_LENGTH,
  validateProfileInput,
} from '../utils/profileValidation';

export function LiveProfileView() {
  const {
    authStatus,
    profileStatus,
    user,
    profile,
    suggestedRecovery,
    error,
    projectMeta,
    setExperienceMode,
    retryLiveConnection,
    saveLiveProfile,
    repairInvalidProfile,
  } = useAuth();
  const navigate = useNavigate();
  const { showLiveToast: showToast } = useLiveFitness();

  const [form, setForm] = useState({
    nickname: '',
    avatarId: AVATAR_OPTIONS[0].id,
    experienceLevel: 'beginner',
    preferredEnvironment: 'hostel',
    preferredDuration: 5,
  });
  const [formErrors, setFormErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Hydrate form from Firestore profile or recovery suggestion
  useEffect(() => {
    const source = profile || suggestedRecovery;
    if (!source) return;
    setForm({
      nickname: source.nickname,
      avatarId: source.avatarId,
      experienceLevel: source.experienceLevel,
      preferredEnvironment: source.preferredEnvironment,
      preferredDuration: source.preferredDuration,
    });
    setFormErrors({});
    setSubmitError('');
  }, [profile, suggestedRecovery]);

  const activeAvatar = getAvatarOption(form.avatarId);
  const hasChanges =
    Boolean(profile) &&
    (form.nickname.trim().replace(/\s+/g, ' ') !== profile.nickname ||
      form.avatarId !== profile.avatarId ||
      form.experienceLevel !== profile.experienceLevel ||
      form.preferredEnvironment !== profile.preferredEnvironment ||
      Number(form.preferredDuration) !== Number(profile.preferredDuration));

  const handleFieldChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setSaveSuccess(false);
    setSubmitError('');
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleGenerateNickname = () => {
    handleFieldChange('nickname', generateGuestNickname());
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const check = validateProfileInput(form);
    if (!check.valid) {
      setFormErrors(check.errors);
      setSubmitError(Object.values(check.errors)[0] || 'Please fix the highlighted fields.');
      return;
    }

    setSaving(true);
    setSubmitError('');
    setSaveSuccess(false);

    try {
      if (profileStatus === 'invalid') {
        await repairInvalidProfile(check.data);
        showToast('Live profile repaired and saved.', 'lime');
      } else {
        await saveLiveProfile(check.data);
        showToast('Live profile saved to Firestore.', 'lime');
      }
      setSaveSuccess(true);
    } catch (err) {
      setSubmitError(err?.message || 'Could not save your profile right now.');
    } finally {
      setSaving(false);
    }
  };

  const isLoading = authStatus === 'loading' || (authStatus === 'ready' && profileStatus === 'loading');
  const isError = authStatus === 'error' || profileStatus === 'error';

  return (
    <div className="px-4 pt-3 pb-32 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label="Back to Home"
            className="w-10 h-10 rounded-full border border-white/[0.1] bg-[#0E1410]/85 flex items-center justify-center text-[#F4F7F2] hover:border-white/25 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <BrandLogo />
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#B7FF00] shrink-0">
          <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
          Live Guest
        </span>
      </header>

      <ExperienceModeSwitch />

      {/* Title */}
      <section className="space-y-1">
        <h1 className="text-[24px] leading-[1.15] font-extrabold tracking-[-0.03em] text-[#F4F7F2]">
          Your Live Profile
        </h1>
        <p className="text-[13px] text-[#A4AEA5] leading-snug">
          Automatic guest identity saved to Cloud Firestore. No email, password, or login required.
        </p>
      </section>

      {/* Loading State */}
      {isLoading && (
        <section className="rep-card p-6 text-center space-y-3" role="status" aria-live="polite">
          <Loader2 className="w-7 h-7 text-[#B7FF00] animate-spin mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-[16px] font-bold text-[#F4F7F2]">
              {authStatus === 'loading' ? 'Starting guest session…' : 'Syncing your profile…'}
            </h2>
            <p className="text-[12.5px] text-[#A4AEA5]">
              Restoring your anonymous ID from Firebase without creating duplicate accounts.
            </p>
          </div>
        </section>
      )}

      {/* Honest Error State (never silently falls back to Demo Mode) */}
      {!isLoading && isError && (
        <section className="rep-card p-5 space-y-4 border-red-400/25" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <h2 className="text-[16px] font-bold text-[#F4F7F2]">
                Live Mode unavailable
              </h2>
              <p className="text-[13px] text-[#A4AEA5] leading-relaxed" data-testid="live-error-message">
                {error?.message || 'Unable to connect to Firebase right now.'}
              </p>
              {error?.needsConsoleSetup && (
                <p className="text-[12px] text-[#B7FF00]/90 pt-1 leading-relaxed">
                  Open your Firebase Console{projectMeta?.projectId ? ` (${projectMeta.projectId})` : ''}, enable the Anonymous provider under Authentication → Sign-in method, then tap Retry.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={retryLiveConnection}
              className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Live Connection</span>
            </button>
            <button
              type="button"
              onClick={() => setExperienceMode('demo')}
              className="rep-btn-secondary w-full text-[14px] cursor-pointer"
            >
              Explore Demo Squad Instead
            </button>
          </div>
        </section>
      )}

      {/* Ready / Invalid-Repairable Profile Form */}
      {!isLoading && !isError && user && (profileStatus === 'ready' || profileStatus === 'invalid') && (
        <>
          {/* Guest Identity Card */}
          <section className="rep-card p-4 flex items-center gap-3.5" aria-label="Guest identity">
            <MemberAvatar
              initials={getInitialsFromNickname(form.nickname)}
              color={activeAvatar.bg}
              textColor={activeAvatar.fg}
              size={50}
              name={form.nickname || 'Guest'}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#B7FF00]">
                <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Anonymous guest restored</span>
              </div>
              <p className="text-[17px] font-extrabold text-[#F4F7F2] truncate" data-testid="live-nickname-display">
                {profile?.nickname || form.nickname}
              </p>
              <p
                className="text-[11.5px] text-[#A4AEA5] font-mono truncate"
                data-testid="live-uid"
                title={user.uid}
              >
                UID: {user.uid}
              </p>
            </div>
          </section>

          {profileStatus === 'invalid' && (
            <div className="rounded-[14px] bg-amber-500/10 border border-amber-400/30 px-4 py-3 text-[12.5px] text-amber-100 leading-relaxed">
              Your saved profile document had missing or unexpected fields. Review the defaults below and tap <strong>Repair & Save Profile</strong> to fix it safely.
            </div>
          )}

          {/* Editable Non-PII Profile Form */}
          <form onSubmit={handleSubmit} className="rep-card p-4 space-y-4">
            {/* Nickname */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="live-nickname-input" className="text-[13.5px] font-bold text-[#F4F7F2]">
                  Nickname
                </label>
                <button
                  type="button"
                  onClick={handleGenerateNickname}
                  className="text-[12px] font-semibold text-[#B7FF00] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  Generate
                </button>
              </div>
              <input
                id="live-nickname-input"
                type="text"
                value={form.nickname}
                maxLength={NICKNAME_MAX_LENGTH}
                onChange={(e) => handleFieldChange('nickname', e.target.value)}
                placeholder="e.g., QuietMover24"
                autoComplete="off"
                className="w-full min-h-[48px] px-4 rounded-[14px] bg-[#111812] border border-white/[0.12] text-[#F4F7F2] placeholder:text-[#A4AEA5]/60 focus:outline-none focus:border-[#B7FF00]"
              />
              {formErrors.nickname ? (
                <p className="text-[12px] text-red-300">{formErrors.nickname}</p>
              ) : (
                <p className="text-[11.5px] text-[#A4AEA5]">
                  No real name, email, or phone needed (2–24 characters).
                </p>
              )}
            </div>

            {/* Avatar preset picker */}
            <div className="space-y-2">
              <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Avatar style</span>
              <div className="grid grid-cols-6 gap-2">
                {AVATAR_OPTIONS.map((option) => {
                  const selected = form.avatarId === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleFieldChange('avatarId', option.id)}
                      aria-label={option.label}
                      aria-pressed={selected}
                      className={`aspect-square rounded-full flex items-center justify-center text-[12px] font-extrabold transition-all cursor-pointer border-2 focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
                        selected ? 'border-[#B7FF00] scale-105' : 'border-white/[0.12] hover:border-white/35'
                      }`}
                      style={{ backgroundColor: option.bg, color: option.fg }}
                    >
                      {getInitialsFromNickname(form.nickname)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Experience Level */}
            <div className="space-y-2">
              <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Fitness experience</span>
              <div className="grid grid-cols-3 gap-2">
                {EXPERIENCE_OPTIONS.map((opt) => {
                  const active = form.experienceLevel === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleFieldChange('experienceLevel', opt.value)}
                      aria-pressed={active}
                      className={`min-h-[44px] px-2 rounded-[12px] border text-[12.5px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#B7FF00]/14 border-[#B7FF00]/75 text-[#B7FF00]'
                          : 'bg-[#111812] border-white/[0.09] text-[#A4AEA5] hover:text-[#F4F7F2]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Environment */}
            <div className="space-y-2">
              <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Preferred environment</span>
              <div className="grid grid-cols-2 gap-2">
                {LOCATION_OPTIONS.map((opt) => {
                  const active = form.preferredEnvironment === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleFieldChange('preferredEnvironment', opt.value)}
                      aria-pressed={active}
                      className={`min-h-[44px] px-3 rounded-[12px] border text-[13px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#B7FF00]/14 border-[#B7FF00]/75 text-[#B7FF00]'
                          : 'bg-[#111812] border-white/[0.09] text-[#A4AEA5] hover:text-[#F4F7F2]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Duration */}
            <div className="space-y-2">
              <span className="text-[13.5px] font-bold text-[#F4F7F2] block">Preferred mission duration</span>
              <div className="grid grid-cols-4 gap-2">
                {MISSION_DURATION_OPTIONS.map((opt) => {
                  const active = Number(form.preferredDuration) === Number(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleFieldChange('preferredDuration', opt.value)}
                      aria-pressed={active}
                      className={`min-h-[44px] rounded-[12px] border text-[13px] font-bold cursor-pointer transition-colors tabular-nums ${
                        active
                          ? 'bg-[#B7FF00]/14 border-[#B7FF00]/75 text-[#B7FF00]'
                          : 'bg-[#111812] border-white/[0.09] text-[#A4AEA5] hover:text-[#F4F7F2]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {submitError && (
              <p className="text-[12.5px] text-red-300 leading-snug" role="alert">
                {submitError}
              </p>
            )}

            {saveSuccess && !hasChanges && (
              <p className="text-[12.5px] text-[#B7FF00] inline-flex items-center gap-1.5" role="status">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                Saved in Cloud Firestore.
              </p>
            )}

            <button
              type="submit"
              disabled={saving || (profileStatus === 'ready' && !hasChanges)}
              className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>
                {profileStatus === 'invalid'
                  ? 'Repair & Save Profile'
                  : saving
                    ? 'Saving…'
                    : hasChanges
                      ? 'Save Profile'
                      : 'Profile Synced'}
              </span>
            </button>
          </form>

          {/* Honest Privacy & Scope Card */}
          <section className="rep-card-soft p-4 space-y-2 text-[12px] text-[#A4AEA5] leading-relaxed">
            <div className="flex items-center gap-1.5 font-bold text-[#F4F7F2]">
              <ShieldCheck className="w-4 h-4 text-[#B7FF00] shrink-0" aria-hidden="true" />
              <span>Private guest profile</span>
            </div>
            <p>
              Only your nickname, avatar style, and mission preferences are saved to your account. Demo Squad records always stay local.
            </p>
            <p>
              Clearing browser storage or switching devices creates a new guest ID. Your squad membership stays tied to this profile.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
