import { Check, Copy, Share2, Sparkles, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { shareWeeklyRecapText } from '../utils/recapShare';
import { BottomSheet } from './BottomSheet';

export function ShareRecapSheet({ open, onClose, recapData, onNotify }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (open) {
      setCopied(false);
      setBusy(false);
      setFeedback('');
    }
  }, [open]);

  if (!recapData) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleAction = async (clipboardOnly = false) => {
    if (busy) return;
    setBusy(true);
    setFeedback('');
    const result = await shareWeeklyRecapText({
      title: recapData.title,
      text: recapData.shareText,
      preferClipboardOnly: clipboardOnly,
    });
    setBusy(false);

    if (result.method === 'share') {
      setFeedback('Recap shared.');
      if (onNotify) onNotify('Weekly recap shared.', 'lime');
    } else if (result.method === 'clipboard' || result.method === 'fallback') {
      setCopied(true);
      setFeedback('Copied recap text to clipboard.');
      if (onNotify) onNotify('Weekly recap copied.', 'lime');
      window.setTimeout(() => setCopied(false), 2400);
    } else if (result.method === 'cancelled') {
      setFeedback('');
    } else {
      setFeedback('Copy not supported here. You can select the text below.');
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Share weekly recap"
      subtitle={
        recapData.isDemo
          ? 'Demo preview summary — never includes live data.'
          : 'Share your progress without emails, invite codes, or private details.'
      }
    >
      <div className="space-y-4">
        {/* Visual Recap Preview Card */}
        <div
          data-testid="share-recap-preview"
          className="rounded-[20px] p-5 bg-gradient-to-br from-[#172817] via-[#101A11] to-[#0B100C] border border-[#B7FF00]/35 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#B7FF00]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              REPTRIBE Recap{recapData.isDemo ? ' · Demo' : ''}
            </span>
            <span className="text-[11.5px] text-[#A4AEA5] tabular-nums">{recapData.weekLabel}</span>
          </div>

          {recapData.hasSquad ? (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[20px] font-extrabold text-[#F4F7F2] truncate">
                  {recapData.squadName}
                </h3>
                <span className="text-[18px] font-extrabold text-[#B7FF00] tabular-nums shrink-0">
                  {recapData.batteryPercentage}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-[#B7FF00]"
                  style={{ width: `${recapData.batteryPercentage}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[12px] text-[#A4AEA5]">
                <span className="tabular-nums">
                  {recapData.weekCompleted}/{recapData.weekTarget} equal missions
                </span>
                {recapData.trophyUnlocked && (
                  <span className="inline-flex items-center gap-1 text-[#B7FF00] font-semibold">
                    <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                    Trophy won
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <h3 className="text-[20px] font-extrabold text-[#F4F7F2]">Solo Week Summary</h3>
              <p className="text-[12.5px] text-[#A4AEA5]">
                Consistent small steps build lasting momentum.
              </p>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/[0.08] text-center">
            <div>
              <div className="text-[19px] font-extrabold text-[#F4F7F2] tabular-nums">
                {recapData.completedThisWeek}
              </div>
              <div className="text-[11px] text-[#A4AEA5]">Active days</div>
            </div>
            <div className="border-x border-white/[0.08]">
              <div className="text-[19px] font-extrabold text-[#B7FF00] tabular-nums">
                {recapData.currentStreak}d
              </div>
              <div className="text-[11px] text-[#A4AEA5]">Streak</div>
            </div>
            <div>
              <div className="text-[19px] font-extrabold text-[#F4F7F2] tabular-nums">
                {recapData.restThisWeek}
              </div>
              <div className="text-[11px] text-[#A4AEA5]">Rest days</div>
            </div>
          </div>

          <p className="text-[11.5px] text-[#A4AEA5] text-center">
            {recapData.badgesUnlockedCount}/{recapData.totalBadges} badges · Different fitness levels. One shared goal.
          </p>
        </div>

        {/* Selectable plain-text fallback box */}
        <pre
          data-testid="share-recap-text"
          className="text-[12px] text-[#C8D1C9] bg-[#0B100C] border border-white/[0.09] rounded-[12px] p-3 whitespace-pre-wrap break-words font-sans leading-relaxed select-all"
        >
          {recapData.shareText}
        </pre>

        {feedback && (
          <p className="text-[12.5px] text-[#B7FF00] text-center font-medium" role="status" aria-live="polite">
            {feedback}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy}
            data-testid="share-recap-native-btn"
            onClick={() => handleAction(false)}
            className="rep-btn-primary min-h-[46px] text-[14.5px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Share2 className="w-4 h-4" />
            <span>{canNativeShare ? 'Share Recap' : 'Share / Copy'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="copy-recap-btn"
            onClick={() => handleAction(true)}
            className="rep-btn-secondary min-h-[46px] text-[14.5px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {copied ? <Check className="w-4 h-4 text-[#B7FF00]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied' : 'Copy Text'}</span>
          </button>
        </div>

        <p className="text-[11px] text-[#A4AEA5] text-center leading-snug">
          No invite codes, emails, or personal identifiers are included.
        </p>
      </div>
    </BottomSheet>
  );
}
