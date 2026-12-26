import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Send, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useLiveFitness } from '../hooks/useLiveFitness';
import { useLiveSquad } from '../hooks/useLiveSquad';
import { useRepTribe } from '../hooks/useRepTribe';
import { normalizeFitnessError } from '../services/liveFitnessService';
import { canSendLivePulse, PRESET_PULSE_MESSAGES } from '../utils/liveFitnessLogic';
import { getAvatarOption, getInitialsFromNickname } from '../utils/profileValidation';
import { canSendPulse } from '../utils/squadLogic';
import { BottomSheet } from './BottomSheet';
import { MemberAvatar } from './BrandLogo';

const DEMO_PRESET_NOTES = [
  'Cheering for your next small win!',
  'Even two quiet minutes counts today.',
  'Keeping our battery glowing together.',
];

function PassThePulseSheet({
  open,
  onClose,
  mode,
  sender,
  squadKey,
  eligibleMembers,
  noteOptions,
  alreadySent,
  validateRecipient,
  onSubmitPulse,
  footerHint,
  successText,
}) {
  const prefersReducedMotion = useReducedMotion();
  const [selectedId, setSelectedId] = useState(null);
  const [noteIdx, setNoteIdx] = useState(0);
  const [stage, setStage] = useState('select'); // 'select' | 'already-sent' | 'sending' | 'done'
  const [sentRecipient, setSentRecipient] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const timerRef = useRef(null);

  const activeRecipientId = selectedId || eligibleMembers[0]?.id || null;
  const activeNote = noteOptions[noteIdx] || noteOptions[0];
  const pulseCheck = validateRecipient(activeRecipientId);

  const clearPendingTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    if (open) {
      clearPendingTimer();
      setStage(alreadySent ? 'already-sent' : 'select');
      setSelectedId(eligibleMembers[0]?.id || null);
      setNoteIdx(0);
      setSentRecipient(null);
      setErrorMsg('');
    } else {
      clearPendingTimer();
    }
    return clearPendingTimer;
  }, [open, squadKey]);

  const handleClose = () => {
    if (stage === 'sending' && mode === 'live') return;
    clearPendingTimer();
    onClose();
  };

  const handleSend = async () => {
    if (stage !== 'select') return;
    const recipient = eligibleMembers.find((m) => m.id === activeRecipientId);
    if (!recipient) return;

    const check = validateRecipient(recipient.id);
    if (!check.allowed) {
      setErrorMsg(check.reason || 'Pulse is not available right now.');
      return;
    }

    setErrorMsg('');
    setStage('sending');
    setSentRecipient(recipient);

    if (mode === 'live') {
      const minAnimMs = prefersReducedMotion ? 160 : 700;
      const start = Date.now();
      try {
        await onSubmitPulse(recipient, activeNote);
        const elapsed = Date.now() - start;
        const wait = Math.max(0, minAnimMs - elapsed);
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setStage('done');
        }, wait);
      } catch (err) {
        setErrorMsg(normalizeFitnessError(err, 'Could not send pulse right now.'));
        setStage('select');
      }
      return;
    }

    const delayMs = prefersReducedMotion ? 160 : 900;
    clearPendingTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const result = onSubmitPulse(recipient, activeNote);
      if (result?.sent) {
        setStage('done');
      } else {
        setErrorMsg(result?.reason || 'Could not send pulse.');
        setStage('select');
      }
    }, delayMs);
  };

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title="Pass the Pulse"
      subtitle="Share one quiet spark of encouragement after today’s mission. No penalties if ignored."
    >
      <AnimatePresence mode="wait">
        {stage === 'already-sent' && (
          <motion.div
            key="already-sent"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="py-5 flex flex-col items-center text-center space-y-4"
          >
            <div className="w-14 h-14 rounded-full bg-[#B7FF00]/12 border border-[#B7FF00]/40 flex items-center justify-center">
              <Zap className="w-6 h-6 text-[#B7FF00]" fill="#B7FF00" />
            </div>
            <div>
              <h3 className="text-[19px] font-bold text-[#F4F7F2]">
                Today’s pulse is already sent
              </h3>
              <p className="text-[13.5px] text-[#A4AEA5] mt-1.5 max-w-[280px]">
                One outgoing pulse is unlocked per credited daily mission. Complete tomorrow’s mission to send another.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="rep-btn-primary w-full text-[15px] cursor-pointer"
            >
              Got it
            </button>
          </motion.div>
        )}

        {stage === 'select' && (
          <motion.div
            key="select"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="space-y-5"
          >
            {eligibleMembers.length === 0 ? (
              <div className="rep-card-soft p-5 text-center">
                <p className="text-[14px] text-[#A4AEA5]">
                  Invite at least one friend to your squad to pass a pulse.
                </p>
              </div>
            ) : (
              <>
                <div>
                  <p className="text-[13px] font-semibold text-[#F4F7F2] mb-2.5">
                    Pick a squad friend
                  </p>
                  <div className="space-y-2">
                    {eligibleMembers.map((member) => {
                      const active = activeRecipientId === member.id;
                      return (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => setSelectedId(member.id)}
                          aria-pressed={active}
                          data-testid={`pulse-recipient-${member.id}`}
                          className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-[15px] border transition-colors cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
                            active
                              ? 'bg-[#B7FF00]/10 border-[#B7FF00]/60'
                              : 'bg-[#101711] border-white/[0.08] hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <MemberAvatar
                              initials={member.initials}
                              color={member.color}
                              textColor={member.textColor}
                              size={38}
                              name={member.name}
                            />
                            <div className="min-w-0">
                              <div className="text-[15px] font-bold text-[#F4F7F2] truncate">
                                {member.name}
                              </div>
                              <div className="text-[12px] text-[#A4AEA5] truncate">
                                {member.subtitle}
                              </div>
                            </div>
                          </div>
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 ${
                              active
                                ? 'bg-[#B7FF00] border-[#B7FF00] text-[#101800]'
                                : 'border-white/20'
                            }`}
                          >
                            {active && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-[13px] font-semibold text-[#F4F7F2] mb-2">
                    Pick a supportive note
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {noteOptions.map((preset, idx) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setNoteIdx(idx)}
                        aria-pressed={noteIdx === idx}
                        className={`text-left px-3.5 py-2.5 rounded-[12px] text-[13px] border transition-colors cursor-pointer ${
                          noteIdx === idx
                            ? 'bg-[#182419] border-[#B7FF00]/45 text-[#F4F7F2]'
                            : 'bg-transparent border-white/[0.08] text-[#A4AEA5] hover:text-[#F4F7F2]'
                        }`}
                      >
                        “{preset.text}”
                      </button>
                    ))}
                  </div>
                </div>

                {(errorMsg || !pulseCheck.allowed) && (
                  <p className="text-[12.5px] text-[#FFD9A8] bg-[#231B12] border border-[#FFB86B]/30 rounded-[12px] px-3.5 py-2.5">
                    {errorMsg || pulseCheck.reason}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!pulseCheck.allowed}
                  data-testid="confirm-send-pulse-btn"
                  className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                  <span>Send Pulse</span>
                </button>
                <p className="text-[11.5px] text-center text-[#A4AEA5]">
                  {footerHint}
                </p>
              </>
            )}
          </motion.div>
        )}

        {stage === 'sending' && sentRecipient && (
          <motion.div
            key="sending"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="py-10 flex flex-col items-center text-center"
          >
            <div className="w-full max-w-[280px] flex items-center justify-between gap-3 px-2 mb-6">
              <MemberAvatar
                initials={sender.initials}
                color={sender.color}
                textColor={sender.textColor}
                size={48}
                name={sender.name}
              />

              {/* GPU-composited energy transfer beam */}
              <div className="flex-1 h-10 relative flex items-center overflow-hidden" aria-hidden="true">
                <div className="w-full border-t-2 border-dashed border-[#B7FF00]/30" />
                <motion.div
                  className="absolute left-0 w-4 h-4 rounded-full bg-[#B7FF00] shadow-[0_0_18px_rgba(183,255,0,0.85)]"
                  initial={{ x: 0, opacity: 0.9 }}
                  animate={
                    prefersReducedMotion
                      ? { x: 64, opacity: 1 }
                      : { x: [0, 128], opacity: [0.85, 1, 0.9] }
                  }
                  transition={{ duration: prefersReducedMotion ? 0.1 : 0.85, ease: 'easeInOut' }}
                />
              </div>

              <MemberAvatar
                initials={sentRecipient.initials}
                color={sentRecipient.color}
                textColor={sentRecipient.textColor}
                size={48}
                name={sentRecipient.name}
              />
            </div>

            <h3 className="text-[18px] font-bold text-[#F4F7F2]">
              Passing energy to {sentRecipient.name}…
            </h3>
            <p className="text-[13px] text-[#A4AEA5] mt-1">
              {mode === 'live' ? 'Delivering to your live squad…' : 'Every small cheer keeps the squad going.'}
            </p>
          </motion.div>
        )}

        {stage === 'done' && sentRecipient && (
          <motion.div
            key="done"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            data-testid="pulse-sent-success"
            className="py-6 flex flex-col items-center text-center space-y-4"
          >
            <div className="w-16 h-16 rounded-full bg-[#B7FF00]/15 border border-[#B7FF00]/50 flex items-center justify-center">
              <Zap className="w-7 h-7 text-[#B7FF00]" fill="#B7FF00" />
            </div>
            <div>
              <h3 className="text-[22px] font-extrabold text-[#F4F7F2] tracking-[-0.02em]">
                Pulse passed!
              </h3>
              <p className="text-[14px] text-[#A4AEA5] mt-1.5 max-w-[280px]">
                {successText(sentRecipient.name)}
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="rep-btn-primary w-full text-[15px] mt-2 cursor-pointer"
            >
              Done
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </BottomSheet>
  );
}

export function PassThePulseModal({ open, onClose }) {
  const { state, sendPulse } = useRepTribe();
  const eligibleMembers = state.squad.members
    .filter((m) => !m.isCurrentUser)
    .map((m) => ({
      id: m.id,
      name: m.name,
      initials: m.initials,
      color: m.color,
      textColor: m.textColor,
      subtitle: `${m.level} · ${m.status}`,
    }));

  const noteOptions = DEMO_PRESET_NOTES.map((text, idx) => ({
    id: `demo-${idx}`,
    text,
  }));

  return (
    <PassThePulseSheet
      open={open}
      onClose={onClose}
      mode="demo"
      sender={{
        name: state.user.name,
        initials: state.user.initials,
        color: state.user.avatarColor,
        textColor: state.user.avatarTextColor,
      }}
      squadKey={state.squad.id}
      eligibleMembers={eligibleMembers}
      noteOptions={noteOptions}
      alreadySent={state.dailyLog.pulseSentToday}
      validateRecipient={(recipientId) => canSendPulse(state, recipientId)}
      onSubmitPulse={(recipient, noteObj) => sendPulse(recipient.id, noteObj.text)}
      footerHint="Simulated local Demo Squad event · 1 outgoing pulse per credited mission"
      successText={(name) => `${name} received your encouragement in the Demo Squad activity feed.`}
    />
  );
}

export function LivePassThePulseModal({ open, onClose }) {
  const { user, profile } = useAuth();
  const { squad, members } = useLiveSquad();
  const { todayDoc, submitLivePulse } = useLiveFitness();

  const nickname = profile?.nickname || 'Mover';
  const av = getAvatarOption(profile?.avatarId);

  const eligibleMembers = members
    .filter((m) => m.uid !== user?.uid)
    .map((m) => {
      const mAv = getAvatarOption(m.avatarId);
      return {
        id: m.uid,
        name: m.nickname,
        initials: getInitialsFromNickname(m.nickname),
        color: mAv.bg,
        textColor: mAv.fg,
        subtitle: m.role === 'owner' ? 'Squad Lead' : 'Squad member',
      };
    });

  return (
    <PassThePulseSheet
      open={open}
      onClose={onClose}
      mode="live"
      sender={{
        name: nickname,
        initials: getInitialsFromNickname(nickname),
        color: av.bg,
        textColor: av.fg,
      }}
      squadKey={squad?.id || 'none'}
      eligibleMembers={eligibleMembers}
      noteOptions={PRESET_PULSE_MESSAGES}
      alreadySent={Boolean(todayDoc?.pulseSent)}
      validateRecipient={(recipientUid) =>
        canSendLivePulse({
          senderUid: user?.uid,
          squadId: squad?.id,
          dailyDoc: todayDoc,
          recipientUid,
          members,
        })
      }
      onSubmitPulse={(recipient, noteObj) =>
        submitLivePulse({ recipientUid: recipient.id, messageId: noteObj.id })
      }
      footerHint="1 outgoing pulse per credited day · Expires in 24 hours · Zero guilt if ignored"
      successText={(name) => `${name} can see your encouragement live right now.`}
    />
  );
}
