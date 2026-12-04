import React, { useImperativeHandle, useRef, useState } from 'react';
import { Bot, Play, RotateCcw, Square } from 'lucide-react';
import { FreeViewRigMode } from '../types';

export interface MultiAxisTestRigHandle {
  updateVisual: (normX: number, normY?: number) => void;
}

interface MultiAxisTestRigProps {
  mode: FreeViewRigMode;
  onModeChange: (mode: FreeViewRigMode) => void;
  onInput: (normX: number, normY: number, dragging: boolean) => void;
  onRecenter: () => void;
  onStartSweep: () => void;
  onStopSweep: () => void;
  sweepActive: boolean;
  sweepProgress: number;
  sweepLabel: string;
  coveragePct: number;
  hasPendingPatch: boolean;
  onOpenAILab: () => void;
  uiOpacity: number;
  zenMode: boolean;
  dockCollapsed: boolean;
}

type PrimaryModeTab = 'slide_x' | 'slide_y' | 'spin_x' | 'spin_y' | 'xy';

const MODE_META: Record<
  FreeViewRigMode,
  {
    colorBg: string;
    colorText: string;
    colorBorder: string;
    fillClass: string;
    thumbClass: string;
    activeGlow: string;
    hint: string;
    symbol: string;
    isVerticalSingle: boolean;
    isDualPad: boolean;
  }
> = {
  slide_x: {
    colorBg: 'bg-cyan-500/28',
    colorText: 'text-cyan-200',
    colorBorder: 'border-cyan-400/55',
    fillClass: 'bg-cyan-400/80',
    thumbClass: 'bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.55)]',
    activeGlow: 'rgba(34, 211, 238, 0.62)',
    hint: 'Seret kiri/kanan laju untuk uji sway sisi X',
    symbol: '⇄',
    isVerticalSingle: false,
    isDualPad: false,
  },
  slide_y: {
    colorBg: 'bg-emerald-500/28',
    colorText: 'text-emerald-200',
    colorBorder: 'border-emerald-400/55',
    fillClass: 'bg-emerald-400/80',
    thumbClass: 'bg-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.55)]',
    activeGlow: 'rgba(52, 211, 153, 0.62)',
    hint: 'Seret untuk angkat/jatuh menegak Y (uji graviti & bounce)',
    symbol: '⇅',
    isVerticalSingle: true,
    isDualPad: false,
  },
  spin_x: {
    colorBg: 'bg-rose-500/28',
    colorText: 'text-rose-200',
    colorBorder: 'border-rose-400/55',
    fillClass: 'bg-rose-400/80',
    thumbClass: 'bg-rose-300 shadow-[0_0_8px_rgba(251,113,133,0.55)]',
    activeGlow: 'rgba(251, 113, 133, 0.62)',
    hint: 'Pusing model 360° melintang (uji daya emparan & lag)',
    symbol: '↻',
    isVerticalSingle: false,
    isDualPad: false,
  },
  spin_y: {
    colorBg: 'bg-amber-500/28',
    colorText: 'text-amber-200',
    colorBorder: 'border-amber-400/55',
    fillClass: 'bg-amber-400/80',
    thumbClass: 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.55)]',
    activeGlow: 'rgba(251, 191, 36, 0.62)',
    hint: 'Flip model 360° menegak Y (uji graviti terbalik & koyak)',
    symbol: '⟲',
    isVerticalSingle: true,
    isDualPad: false,
  },
  xy_spin: {
    colorBg: 'bg-fuchsia-500/28',
    colorText: 'text-fuchsia-200',
    colorBorder: 'border-fuchsia-400/55',
    fillClass: 'bg-fuchsia-400/80',
    thumbClass: 'bg-fuchsia-300 shadow-[0_0_8px_rgba(232,121,249,0.55)]',
    activeGlow: 'rgba(232, 121, 249, 0.62)',
    hint: 'Pad 2D: Pusing 360° X + Y serentak',
    symbol: '⊕',
    isVerticalSingle: false,
    isDualPad: true,
  },
  xy_slide: {
    colorBg: 'bg-sky-500/28',
    colorText: 'text-sky-200',
    colorBorder: 'border-sky-400/55',
    fillClass: 'bg-sky-400/80',
    thumbClass: 'bg-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.55)]',
    activeGlow: 'rgba(56, 189, 248, 0.62)',
    hint: 'Pad 2D: Goncang X + Y serentak',
    symbol: '✛',
    isVerticalSingle: false,
    isDualPad: true,
  },
};

export const MultiAxisTestRig = React.forwardRef<MultiAxisTestRigHandle, MultiAxisTestRigProps>(
  (
    {
      mode,
      onModeChange,
      onInput,
      onRecenter,
      onStartSweep,
      onStopSweep,
      sweepActive,
      sweepProgress,
      sweepLabel,
      coveragePct,
      hasPendingPatch,
      onOpenAILab,
      uiOpacity,
      zenMode,
      dockCollapsed,
    },
    ref
  ) => {
    const trackRef = useRef<HTMLDivElement | null>(null);
    const thumbRef = useRef<HTMLDivElement | null>(null);
    const fillRef = useRef<HTMLDivElement | null>(null);
    const padRef = useRef<HTMLDivElement | null>(null);
    const padDotRef = useRef<HTMLDivElement | null>(null);
    const padLineRef = useRef<SVGLineElement | null>(null);
    const readoutRef = useRef<HTMLSpanElement | null>(null);
    const pointerIdRef = useRef<number>(-1);
    const [active, setActive] = useState(false);
    const [xySubMode, setXySubMode] = useState<'xy_spin' | 'xy_slide'>('xy_spin');

    const meta = MODE_META[mode];
    const primaryTab: PrimaryModeTab =
      mode === 'xy_spin' || mode === 'xy_slide' ? 'xy' : mode;

    const applyVisuals = (rawX: number, rawY = 0) => {
      const cx = Math.max(-1, Math.min(1, rawX));
      const cy = Math.max(-1, Math.min(1, rawY));

      if (meta.isDualPad) {
        const px = (cx * 0.5 + 0.5) * 100;
        const py = (-cy * 0.5 + 0.5) * 100;
        if (padDotRef.current) {
          padDotRef.current.style.left = `calc(${px.toFixed(2)}% - 8px)`;
          padDotRef.current.style.top = `calc(${py.toFixed(2)}% - 8px)`;
        }
        if (padLineRef.current) {
          padLineRef.current.setAttribute('x2', px.toFixed(1));
          padLineRef.current.setAttribute('y2', py.toFixed(1));
        }
        if (readoutRef.current) {
          if (mode === 'xy_spin') {
            readoutRef.current.textContent = `${Math.round(cx * 180)}° / ${Math.round(cy * 180)}°`;
          } else {
            readoutRef.current.textContent = `${Math.round(cx * 100)} / ${Math.round(cy * 100)}`;
          }
        }
      } else {
        const v = meta.isVerticalSingle ? cy : cx;
        const pct = (v * 0.5 + 0.5) * 100;
        if (thumbRef.current) {
          thumbRef.current.style.left = `calc(${pct.toFixed(2)}% - 7px)`;
        }
        if (fillRef.current) {
          if (v >= 0) {
            fillRef.current.style.left = '50%';
            fillRef.current.style.width = `${(v * 50).toFixed(2)}%`;
          } else {
            fillRef.current.style.left = `${(50 + v * 50).toFixed(2)}%`;
            fillRef.current.style.width = `${(-v * 50).toFixed(2)}%`;
          }
        }
        if (readoutRef.current) {
          if (Math.abs(v) < 0.02) {
            readoutRef.current.textContent = meta.symbol;
          } else if (mode === 'spin_x' || mode === 'spin_y') {
            readoutRef.current.textContent = `${Math.round(v * 180)}°`;
          } else {
            readoutRef.current.textContent = `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
          }
        }
      }
    };

    useImperativeHandle(ref, () => ({
      updateVisual: applyVisuals,
    }));

    const selectTab = (tab: PrimaryModeTab) => {
      if (tab === 'xy') {
        if (primaryTab === 'xy') {
          onRecenter();
          applyVisuals(0, 0);
        } else {
          onModeChange(xySubMode);
          applyVisuals(0, 0);
        }
        return;
      }
      if (mode === tab) {
        onRecenter();
      } else {
        onModeChange(tab);
      }
      applyVisuals(0, 0);
    };

    const handleSingleSliderNorm = (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const v = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
      if (meta.isVerticalSingle) {
        applyVisuals(0, v);
        onInput(0, v, true);
      } else {
        applyVisuals(v, 0);
        onInput(v, 0, true);
      }
    };

    const handlePadPointer = (clientX: number, clientY: number) => {
      const rect = padRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, -(((clientY - rect.top) / rect.height) * 2 - 1)));
      applyVisuals(nx, ny);
      onInput(nx, ny, true);
    };

    const positionClass = zenMode
      ? 'flex bottom-[calc(16px+env(safe-area-inset-bottom))]'
      : dockCollapsed
      ? 'flex bottom-[calc(92px+env(safe-area-inset-bottom))] md:bottom-[62px]'
      : 'hidden md:flex md:bottom-[62px]';

    const bgColor = `rgba(9, 13, 22, ${Math.min(0.92, Math.max(0.55, uiOpacity * 0.94))})`;
    const borderColor = active
      ? meta.activeGlow
      : sweepActive
      ? 'rgba(34, 211, 238, 0.58)'
      : `rgba(255, 255, 255, ${(0.09 + uiOpacity * 0.08).toFixed(3)})`;

    const tabs: { id: PrimaryModeTab; label: string; title: string; activeCls: string }[] = [
      {
        id: 'slide_x',
        label: 'X',
        title: 'Slide paksi X (kiri/kanan)',
        activeCls: 'bg-cyan-500/28 text-cyan-200 border-cyan-400/55',
      },
      {
        id: 'slide_y',
        label: 'Y',
        title: 'Slide paksi Y (atas/bawah graviti)',
        activeCls: 'bg-emerald-500/28 text-emerald-200 border-emerald-400/55',
      },
      {
        id: 'spin_x',
        label: '360X',
        title: 'Pusing 360° melintang X',
        activeCls: 'bg-rose-500/28 text-rose-200 border-rose-400/55',
      },
      {
        id: 'spin_y',
        label: '360Y',
        title: 'Flip 360° menegak Y (terbalik)',
        activeCls: 'bg-amber-500/28 text-amber-200 border-amber-400/55',
      },
      {
        id: 'xy',
        label: 'XY',
        title: 'Pad 2D gabungan penuh X + Y',
        activeCls:
          mode === 'xy_slide'
            ? 'bg-sky-500/28 text-sky-200 border-sky-400/55'
            : 'bg-fuchsia-500/28 text-fuchsia-200 border-fuchsia-400/55',
      },
    ];

    return (
      <div
        className={`fixed left-1/2 -translate-x-1/2 z-20 flex-col items-center gap-1.5 pointer-events-none select-none ${positionClass}`}
      >
        {/* Expandable compact 2D Dual-Axis XY Pad when XY mode is selected */}
        {meta.isDualPad && (
          <div
            style={{ backgroundColor: bgColor, borderColor }}
            className="pointer-events-auto rounded-xl border p-2 shadow-2xl w-[156px]"
          >
            <div className="flex items-center justify-between gap-1 mb-1.5">
              <div className="flex items-center bg-white/[0.06] rounded-md p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setXySubMode('xy_spin');
                    onModeChange('xy_spin');
                    applyVisuals(0, 0);
                  }}
                  className={`h-4.5 px-1.5 rounded text-[9px] font-medium whitespace-nowrap transition-colors ${
                    mode === 'xy_spin'
                      ? 'bg-fuchsia-500/30 text-fuchsia-100'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  360° XY
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setXySubMode('xy_slide');
                    onModeChange('xy_slide');
                    applyVisuals(0, 0);
                  }}
                  className={`h-4.5 px-1.5 rounded text-[9px] font-medium whitespace-nowrap transition-colors ${
                    mode === 'xy_slide'
                      ? 'bg-sky-500/30 text-sky-100'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Slide XY
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onRecenter();
                  applyVisuals(0, 0);
                }}
                title="Center model"
                className="w-5 h-5 rounded bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
              >
                <RotateCcw className="w-2.5 h-2.5" />
              </button>
            </div>
            <div
              ref={padRef}
              onPointerDown={(e) => {
                e.stopPropagation();
                pointerIdRef.current = e.pointerId;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
                setActive(true);
                handlePadPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.pointerId !== pointerIdRef.current) return;
                e.stopPropagation();
                handlePadPointer(e.clientX, e.clientY);
              }}
              onPointerUp={(e) => {
                if (e.pointerId !== pointerIdRef.current) return;
                e.stopPropagation();
                pointerIdRef.current = -1;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                setActive(false);
                onInput(0, 0, false);
              }}
              onPointerCancel={(e) => {
                if (e.pointerId !== pointerIdRef.current) return;
                pointerIdRef.current = -1;
                setActive(false);
                onInput(0, 0, false);
              }}
              onDoubleClick={() => {
                onRecenter();
                applyVisuals(0, 0);
              }}
              className="relative w-full h-[116px] rounded-lg bg-white/[0.04] border border-white/10 overflow-hidden cursor-crosshair touch-none"
            >
              {/* Crosshair + orbital ring guides */}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="0.7"
                />
                <line x1="50" y1="0" x2="50" y2="100" stroke="rgba(255,255,255,0.10)" strokeWidth="0.7" />
                <line x1="0" y1="50" x2="100" y2="50" stroke="rgba(255,255,255,0.10)" strokeWidth="0.7" />
                <line
                  ref={padLineRef}
                  x1="50"
                  y1="50"
                  x2="50"
                  y2="50"
                  stroke={mode === 'xy_slide' ? 'rgba(56,189,248,0.65)' : 'rgba(232,121,249,0.65)'}
                  strokeWidth="1.4"
                />
              </svg>
              <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[8px] font-mono-tabular text-slate-500 pointer-events-none">
                {mode === 'xy_spin' ? '+180°Y' : '+Y'}
              </span>
              <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 text-[8px] font-mono-tabular text-slate-500 pointer-events-none">
                {mode === 'xy_spin' ? '-180°Y' : '-Y'}
              </span>
              <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[8px] font-mono-tabular text-slate-500 pointer-events-none">
                -X
              </span>
              <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[8px] font-mono-tabular text-slate-500 pointer-events-none">
                +X
              </span>
              <div
                ref={padDotRef}
                style={{ left: 'calc(50% - 8px)', top: 'calc(50% - 8px)' }}
                className={`absolute w-4 h-4 rounded-full border-2 border-[#080b12] pointer-events-none transition-transform duration-75 ${
                  meta.thumbClass
                } ${active ? 'scale-125 bg-white' : ''}`}
              />
            </div>
            <div className="mt-1 flex items-center justify-between text-[9px] text-slate-400 font-mono-tabular">
              <span>{mode === 'xy_spin' ? 'Yaw / Pitch' : 'Offset X / Y'}</span>
              <span ref={readoutRef} className="text-slate-200">
                {mode === 'xy_spin' ? '0° / 0°' : '0 / 0'}
              </span>
            </div>
          </div>
        )}

        {/* Slim Compact Multi-Axis Control Strip */}
        <div
          style={{ backgroundColor: bgColor, borderColor }}
          className="pointer-events-auto relative flex flex-col gap-1 px-1.5 py-1 rounded-xl border shadow-lg w-[min(94vw,430px)] overflow-hidden"
        >
          {/* Auto-sweep slim progress bar at top edge */}
          {sweepActive && (
            <div className="absolute left-0 right-0 top-0 h-[2px] bg-white/10">
              <div
                className="h-full bg-cyan-400 transition-transform duration-75 origin-left"
                style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, sweepProgress))})` }}
              />
            </div>
          )}

          {/* Row 1: Axis Mode Tabs + Auto-Sweep + AI Lab quick trigger */}
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center bg-white/[0.05] rounded-lg p-0.5 gap-0.5">
              {tabs.map((t) => {
                const isSelected = primaryTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => selectTab(t.id)}
                    title={t.title}
                    className={`h-5 px-1.5 rounded-md text-[9.5px] font-mono-tabular font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                      isSelected
                        ? t.activeCls
                        : 'text-slate-400 hover:text-white border-transparent'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={sweepActive ? onStopSweep : onStartSweep}
                title={
                  sweepActive
                    ? 'Hentikan Auto 360° Sweep'
                    : 'Jalankan ujian automatik 6 saat merentasi X, Y, 360°X, 360°Y & XY'
                }
                className={`h-5 px-1.5 rounded-md text-[9.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 border transition-colors ${
                  sweepActive
                    ? 'bg-rose-500/25 border-rose-400/55 text-rose-100'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-slate-200'
                }`}
              >
                {sweepActive ? (
                  <>
                    <Square className="w-2.5 h-2.5 fill-current" />
                    <span className="max-w-[74px] truncate">{sweepLabel || 'Stop'}</span>
                  </>
                ) : (
                  <>
                    <Play className="w-2.5 h-2.5 fill-current" />
                    <span>Auto</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onOpenAILab}
                title="Buka seksyen AI Lab & Copy Patch"
                className={`h-5 px-1.5 rounded-md text-[9.5px] font-mono-tabular font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 border transition-colors ${
                  hasPendingPatch
                    ? 'bg-emerald-500/25 border-emerald-400/55 text-emerald-200'
                    : coveragePct >= 20
                    ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                    : 'bg-white/[0.05] hover:bg-white/[0.12] border-white/10 text-slate-300'
                }`}
              >
                <Bot className="w-3 h-3" />
                <span>{hasPendingPatch ? 'Patch' : coveragePct > 0 ? `${coveragePct}%` : 'AI'}</span>
              </button>
            </div>
          </div>

          {/* Row 2: Slim Auto-Centering Single-Axis Slider (hidden when 2D XY pad is active) */}
          {!meta.isDualPad && (
            <div className="flex items-center gap-1.5 h-5 px-0.5">
              <div
                ref={trackRef}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  pointerIdRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {}
                  setActive(true);
                  handleSingleSliderNorm(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (e.pointerId !== pointerIdRef.current) return;
                  e.stopPropagation();
                  handleSingleSliderNorm(e.clientX);
                }}
                onPointerUp={(e) => {
                  if (e.pointerId !== pointerIdRef.current) return;
                  e.stopPropagation();
                  pointerIdRef.current = -1;
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {}
                  setActive(false);
                  onInput(0, 0, false);
                }}
                onPointerCancel={(e) => {
                  if (e.pointerId !== pointerIdRef.current) return;
                  pointerIdRef.current = -1;
                  setActive(false);
                  onInput(0, 0, false);
                }}
                onDoubleClick={() => {
                  onRecenter();
                  applyVisuals(0, 0);
                }}
                title={`${meta.hint} · Automatik balik tengah bila lepas`}
                className="relative flex-1 h-5 flex items-center cursor-ew-resize touch-none"
              >
                <div className="relative w-full h-1.5 rounded-full bg-white/14 overflow-hidden">
                  <div
                    ref={fillRef}
                    style={{ left: '50%', width: '0%' }}
                    className={`absolute top-0 bottom-0 rounded-full ${meta.fillClass}`}
                  />
                </div>
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-0.5 h-3 rounded-full bg-white/35 pointer-events-none" />
                <div
                  ref={thumbRef}
                  style={{ left: 'calc(50% - 7px)' }}
                  className={`absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-[#080b12] pointer-events-none transition-transform duration-75 ${
                    meta.thumbClass
                  } ${active ? 'scale-125 bg-white' : ''}`}
                />
              </div>
              <span
                ref={readoutRef}
                className="w-8 text-right text-[9.5px] font-mono-tabular text-slate-300 shrink-0 leading-none"
              >
                {meta.symbol}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }
);

MultiAxisTestRig.displayName = 'MultiAxisTestRig';
