import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

export function BottomSheet({ open, onClose, title, subtitle, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[55] flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.button
            type="button"
            aria-label="Close panel"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 bg-black/80 cursor-pointer"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            className="relative z-10 w-full max-w-[430px] max-h-[88vh] overflow-y-auto no-scrollbar rounded-t-[26px] border-t border-x border-white/[0.11] bg-[#0B100C] px-5 pt-3 pb-7 shadow-[0_-18px_50px_rgba(0,0,0,0.65)]"
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4" aria-hidden="true" />

            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h2 className="text-[20px] font-bold text-[#F4F7F2] tracking-[-0.02em]">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[13px] text-[#A4AEA5] mt-1 leading-snug">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-10 h-10 rounded-full flex items-center justify-center border border-white/10 text-[#A4AEA5] hover:text-[#F4F7F2] hover:bg-white/5 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export function ConfirmDialog({ open, onCancel, onConfirm, title, description, confirmLabel = 'Confirm', cancelLabel = 'Keep going', destructive = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onCancel]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center px-5"
          role="alertdialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCancel}
            className="absolute inset-0 bg-black/82"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 w-full max-w-[360px] rep-card p-6 shadow-2xl"
          >
            <h3 className="text-[19px] font-bold text-[#F4F7F2] tracking-[-0.02em]">
              {title}
            </h3>
            <p className="text-[14px] text-[#A4AEA5] mt-2 leading-relaxed">
              {description}
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onConfirm}
                className={`w-full min-h-[48px] rounded-[14px] font-bold text-[15px] cursor-pointer transition-transform active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-[#B7FF00] ${
                  destructive
                    ? 'bg-[#2A1919] border border-red-400/35 text-red-200 hover:bg-[#361E1E]'
                    : 'rep-btn-primary'
                }`}
              >
                {confirmLabel}
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="rep-btn-secondary w-full text-[14px] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B7FF00]"
              >
                {cancelLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
