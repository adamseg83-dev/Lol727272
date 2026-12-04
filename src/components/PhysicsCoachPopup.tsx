import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, Copy, X } from 'lucide-react';
import { PhysicsCoachPopupState } from '../types';

interface PhysicsCoachPopupProps {
  popup: PhysicsCoachPopupState | null;
  onDismiss: () => void;
  onOpenAILab: () => void;
  onCopyPatch?: () => Promise<boolean> | boolean;
}

const MascotAvatar: React.FC<{ mood: PhysicsCoachPopupState['mood'] }> = ({ mood }) => {
  const accent =
    mood === 'done'
      ? '#34d399'
      : mood === 'warning'
      ? '#fbbf24'
      : mood === 'analyzing'
      ? '#38bdf8'
      : mood === 'sweep'
      ? '#f472b6'
      : '#22d3ee';

  return (
    <motion.div
      animate={
        mood === 'done'
          ? { y: [0, -3, 0], rotate: [0, -5, 5, 0] }
          : mood === 'analyzing' || mood === 'sweep'
          ? { y: [0, -2, 0] }
          : mood === 'warning'
          ? { x: [0, -2, 2, -1, 0] }
          : { y: 0 }
      }
      transition={{
        duration: mood === 'done' ? 1.1 : mood === 'warning' ? 0.45 : 1.5,
        repeat: mood === 'analyzing' || mood === 'sweep' ? Infinity : mood === 'done' ? 1 : 0,
        ease: 'easeInOut',
      }}
      className="w-9 h-9 shrink-0 flex items-center justify-center"
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" className="w-9 h-9 overflow-visible">
        {/* Cute little antenna */}
        <line x1="20" y1="7" x2="20" y2="3.5" stroke={accent} strokeWidth="2" strokeLinecap="round" />
        <circle cx="20" cy="2.5" r="2.2" fill={accent} />
        {/* Side ear nubs */}
        <rect x="3" y="17" width="3.5" height="8" rx="1.75" fill="#1e293b" stroke={accent} strokeWidth="1" />
        <rect x="33.5" y="17" width="3.5" height="8" rx="1.75" fill="#1e293b" stroke={accent} strokeWidth="1" />
        {/* Rounded head shell */}
        <rect x="6" y="8" width="28" height="25" rx="11" fill="#0f172a" stroke={accent} strokeWidth="1.6" />
        {/* Inner visor face */}
        <rect x="9.5" y="12.5" width="21" height="15.5" rx="7" fill="#070b14" />

        {/* Expressive Eyes based on mood */}
        {mood === 'done' && (
          <>
            {/* Happy curved ^_^ eyes */}
            <path d="M13 20.5 Q15.5 17 18 20.5" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" />
            <path d="M22 20.5 Q24.5 17 27 20.5" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" />
            {/* Cute blush cheeks */}
            <ellipse cx="12.5" cy="23.2" rx="1.9" ry="1.1" fill="#fb7185" opacity="0.65" />
            <ellipse cx="27.5" cy="23.2" rx="1.9" ry="1.1" fill="#fb7185" opacity="0.65" />
            {/* Tiny smile */}
            <path d="M18.2 23.2 Q20 25 21.8 23.2" fill="none" stroke="#e2e8f0" strokeWidth="1.3" strokeLinecap="round" />
          </>
        )}

        {mood === 'warning' && (
          <>
            <circle cx="15.5" cy="19.5" r="2.1" fill={accent} />
            <circle cx="24.5" cy="19.5" r="2.1" fill={accent} />
            <path d="M18 24.2 Q20 22.8 22 24.2" fill="none" stroke="#fde68a" strokeWidth="1.4" strokeLinecap="round" />
          </>
        )}

        {(mood === 'analyzing' || mood === 'sweep') && (
          <>
            <motion.circle
              cx="15.5"
              cy="19.8"
              r="2.1"
              fill={accent}
              animate={{ cx: [14.5, 16.5, 14.5] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.circle
              cx="24.5"
              cy="19.8"
              r="2.1"
              fill={accent}
              animate={{ cx: [23.5, 25.5, 23.5] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
            />
            <path d="M17.8 24 L22.2 24" stroke="#94a3b8" strokeWidth="1.3" strokeLinecap="round" />
          </>
        )}

        {mood === 'watching' && (
          <>
            <circle cx="15.5" cy="19.8" r="2" fill={accent} />
            <circle cx="24.5" cy="19.8" r="2" fill={accent} />
            <path d="M18.2 23.5 Q20 24.8 21.8 23.5" fill="none" stroke="#cbd5e1" strokeWidth="1.3" strokeLinecap="round" />
          </>
        )}
      </svg>
    </motion.div>
  );
};

export const PhysicsCoachPopup: React.FC<PhysicsCoachPopupProps> = ({
  popup,
  onDismiss,
  onOpenAILab,
  onCopyPatch,
}) => {
  const [copied, setCopied] = useState(false);

  const borderTone =
    popup?.mood === 'done'
      ? 'border-emerald-400/45'
      : popup?.mood === 'warning'
      ? 'border-amber-400/45'
      : popup?.mood === 'sweep'
      ? 'border-fuchsia-400/45'
      : 'border-cyan-400/40';

  const titleTone =
    popup?.mood === 'done'
      ? 'text-emerald-200'
      : popup?.mood === 'warning'
      ? 'text-amber-200'
      : popup?.mood === 'sweep'
      ? 'text-fuchsia-200'
      : 'text-cyan-200';

  return (
    <div className="fixed top-12 left-1/2 -translate-x-1/2 z-40 pointer-events-none px-3 w-full max-w-[360px] flex justify-center">
      <AnimatePresence mode="wait">
        {popup && (
          <motion.div
            key={popup.id}
            initial={{ opacity: 0, y: -16, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 430, damping: 26, mass: 0.7 }}
            className={`pointer-events-auto w-full rounded-2xl border ${borderTone} bg-[#0a0f1c]/95 shadow-2xl px-3 py-2.5 flex items-start gap-2.5`}
          >
            <MascotAvatar mood={popup.mood} />

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className={`text-[11.5px] font-semibold leading-tight ${titleTone}`}>
                  {popup.title}
                </p>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Tutup notifikasi"
                  className="text-slate-400 hover:text-white p-0.5 -mr-1 -mt-0.5 rounded transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[10.5px] text-slate-200/90 leading-snug mt-0.5">
                {popup.message}
              </p>

              {(popup.hasPatch || popup.mood === 'warning') && (
                <div className="flex items-center gap-1.5 mt-2">
                  {popup.hasPatch && onCopyPatch && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await onCopyPatch();
                        if (ok) {
                          setCopied(true);
                          window.setTimeout(() => setCopied(false), 1800);
                        }
                      }}
                      className={`h-6 px-2.5 rounded-lg text-[10px] font-semibold flex items-center gap-1 border transition-colors whitespace-nowrap ${
                        copied
                          ? 'bg-emerald-500/30 border-emerald-400/60 text-emerald-100'
                          : 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/45 text-emerald-200'
                      }`}
                    >
                      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copied ? 'Copied!' : 'Copy Patch'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onOpenAILab();
                      onDismiss();
                    }}
                    className="h-6 px-2.5 rounded-lg text-[10px] font-medium flex items-center gap-1 bg-white/8 hover:bg-white/15 border border-white/15 text-slate-100 transition-colors whitespace-nowrap"
                  >
                    <span>{popup.hasPatch ? 'Lihat Patch' : 'Buka AI Lab'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
