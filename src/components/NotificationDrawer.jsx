import { CheckCircle2, Trophy, Zap } from 'lucide-react';
import { useRepTribe } from '../hooks/useRepTribe';
import { BottomSheet } from './BottomSheet';

export function NotificationDrawer({ open, onClose }) {
  const {
    state,
    acknowledgeIncomingPulse,
    dismissIncomingPulse,
    markAllNotificationsRead,
  } = useRepTribe();

  const incoming = state.incomingPulse;
  const hasUnread = state.notifications.some((n) => !n.read);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Squad Updates"
      subtitle="Simulated Demo Squad notifications · No penalties if you ignore a pulse."
    >
      <div className="space-y-4">
        {/* Highlighted incoming pulse demo flow */}
        {incoming && !incoming.acknowledged && (
          <div className="rounded-[18px] p-4 bg-[#142014] border border-[#B7FF00]/35">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2 text-[#B7FF00] text-[13px] font-bold">
                <Zap className="w-4 h-4" fill="#B7FF00" />
                <span>Incoming pulse from {incoming.fromName}</span>
              </div>
              <span className="text-[11px] text-[#A4AEA5]">{incoming.createdAtLabel}</span>
            </div>
            <p className="text-[14px] text-[#F4F7F2] leading-relaxed">
              “{incoming.note}”
            </p>
            <div className="mt-3.5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={acknowledgeIncomingPulse}
                className="rep-pill-action px-4 min-h-[38px] text-[13px] cursor-pointer"
              >
                Say thanks
              </button>
              <button
                type="button"
                onClick={dismissIncomingPulse}
                className="text-[13px] font-medium text-[#A4AEA5] hover:text-[#F4F7F2] px-3 min-h-[38px] cursor-pointer"
              >
                Maybe later
              </button>
            </div>
            <p className="text-[11px] text-[#A4AEA5] mt-2">
              Demo event · Optional encouragement
            </p>
          </div>
        )}

        {/* Notification list */}
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] font-semibold text-[#A4AEA5]">Recent</span>
          {hasUnread && (
            <button
              type="button"
              onClick={markAllNotificationsRead}
              className="text-[12.5px] font-semibold text-[#B7FF00] hover:underline cursor-pointer"
            >
              Mark all read
            </button>
          )}
        </div>

        <div className="divide-y divide-white/[0.07] rounded-[16px] border border-white/[0.08] bg-[#0F1510] px-4">
          {state.notifications.map((item) => {
            const Icon = item.kind === 'pulse' ? Zap : item.kind === 'badge' ? Trophy : CheckCircle2;
            return (
              <div key={item.id} className="py-3.5 flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-[#18221A] flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className={`w-4 h-4 ${item.read ? 'text-[#A4AEA5]' : 'text-[#B7FF00]'}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className={`text-[14px] font-bold truncate ${item.read ? 'text-[#F4F7F2]/85' : 'text-[#F4F7F2]'}`}>
                      {item.title}
                    </h4>
                    <span className="text-[11px] text-[#A4AEA5] shrink-0">{item.timeLabel}</span>
                  </div>
                  <p className="text-[13px] text-[#A4AEA5] mt-0.5 leading-snug">
                    {item.body}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
