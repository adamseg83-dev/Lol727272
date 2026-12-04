import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  History,
  Info,
  Loader2,
  Play,
  RotateCcw,
  Sliders,
  Square,
  Undo2,
  Zap,
} from 'lucide-react';
import {
  FreeViewRigMode,
  JellyConfigPatch,
  JellyPhysicsConfig,
  PhysicsAnalysisResult,
  PhysicsFindingSeverity,
  PhysicsTestAxis,
} from '../types';
import { ALL_TEST_AXES, AXIS_DISPLAY_LABELS } from '../mmd/PhysicsAnalyzer';

export interface TelemetrySummaryView {
  totalSamples: number;
  overallCoveragePct: number;
  axes: Record<
    PhysicsTestAxis,
    {
      coveragePct: number;
      samples: number;
      peakStretch: number;
      peakAngleDeg: number;
      warning: boolean;
    }
  >;
}

interface PhysicsAILabPanelProps {
  activeModelName: string;
  rigMode: FreeViewRigMode;
  onSelectRigMode: (mode: FreeViewRigMode) => void;
  telemetry: TelemetrySummaryView;
  liveAlertsEnabled: boolean;
  onToggleLiveAlerts: () => void;
  autoAnalyzeAfterSweep: boolean;
  onToggleAutoAnalyzeAfterSweep: () => void;
  sweepActive: boolean;
  sweepProgress: number;
  sweepLabel: string;
  onStartSweep: () => void;
  onStopSweep: () => void;
  onResetTelemetry: () => void;
  userNote: string;
  onUserNoteChange: (note: string) => void;
  includeSnapshot: boolean;
  onToggleIncludeSnapshot: () => void;
  analyzing: boolean;
  analysisError: string | null;
  onRunGeminiAnalysis: () => void;
  onRunLocalAudit: () => void;
  currentResult: PhysicsAnalysisResult | null;
  history: PhysicsAnalysisResult[];
  onSelectHistory: (result: PhysicsAnalysisResult) => void;
  currentJellyConfig: JellyPhysicsConfig;
  canRevertTune: boolean;
  onApplyLiveTune: (patch: JellyConfigPatch) => void;
  onRevertLiveTune: () => void;
  onCopyPatchText: (text: string) => Promise<boolean>;
}

const AXIS_TO_RIG_MODE: Record<PhysicsTestAxis, FreeViewRigMode> = {
  x: 'slide_x',
  y: 'slide_y',
  spin_x: 'spin_x',
  spin_y: 'spin_y',
  xy: 'xy_spin',
  tap: 'slide_x',
};

const QUICK_NOTE_TAGS = [
  'Boob koyak / stretch',
  'Dada clip tengah',
  'Pelbagai flip Y pelik',
  'Pinggul terlalu liar',
  'Getaran halus (jitter)',
  'Terlalu kaku',
];

const PATCH_FIELD_LABELS: Record<string, string> = {
  chestFrequency: 'Chest Freq (Hz)',
  chestDamping: 'Chest Damping',
  chestAmplitude: 'Chest Amp',
  chestSoftness: 'Chest Softness',
  hipFrequency: 'Ass Freq (Hz)',
  hipDamping: 'Ass Damping',
  hipAmplitude: 'Ass Amp',
  hipSoftness: 'Ass Softness',
  assUpwardLift: 'Ass Up-Lift',
  thighAmplitude: 'Thigh Amp',
  gravity: 'Gravity',
  hairSkirtSway: 'Hair/Skirt Sway',
  centrifugalWhip: 'Spin Whip',
};

function severityMeta(sev: PhysicsFindingSeverity) {
  if (sev === 'severe') {
    return {
      text: 'text-rose-300',
      label: 'Tinggi',
      icon: <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />,
    };
  }
  if (sev === 'moderate') {
    return {
      text: 'text-amber-300',
      label: 'Sederhana',
      icon: <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />,
    };
  }
  if (sev === 'mild') {
    return {
      text: 'text-cyan-300',
      label: 'Ringan',
      icon: <Info className="w-3 h-3 text-cyan-400 shrink-0" />,
    };
  }
  return {
    text: 'text-emerald-300',
    label: 'Stabil',
    icon: <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />,
  };
}

export const PhysicsAILabPanel: React.FC<PhysicsAILabPanelProps> = ({
  activeModelName,
  rigMode,
  onSelectRigMode,
  telemetry,
  liveAlertsEnabled,
  onToggleLiveAlerts,
  autoAnalyzeAfterSweep,
  onToggleAutoAnalyzeAfterSweep,
  sweepActive,
  sweepProgress,
  sweepLabel,
  onStartSweep,
  onStopSweep,
  onResetTelemetry,
  userNote,
  onUserNoteChange,
  includeSnapshot,
  onToggleIncludeSnapshot,
  analyzing,
  analysisError,
  onRunGeminiAnalysis,
  onRunLocalAudit,
  currentResult,
  history,
  onSelectHistory,
  currentJellyConfig,
  canRevertTune,
  onApplyLiveTune,
  onRevertLiveTune,
  onCopyPatchText,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [tuneAppliedId, setTuneAppliedId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const patchTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleCopy = async () => {
    if (!currentResult) return;
    let ok = await onCopyPatchText(currentResult.developerPatchPrompt);
    if (!ok && patchTextareaRef.current) {
      patchTextareaRef.current.focus();
      patchTextareaRef.current.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedId(currentResult.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const appendNoteTag = (tag: string) => {
    if (userNote.toLowerCase().includes(tag.toLowerCase())) return;
    const trimmed = userNote.trim();
    onUserNoteChange(trimmed ? `${trimmed}, ${tag}` : tag);
  };

  const patchEntries = currentResult
    ? Object.entries(currentResult.suggestedConfigPatch || {}).filter(
        ([k, v]) =>
          typeof v === 'number' &&
          Math.abs(v - Number((currentJellyConfig as unknown as Record<string, unknown>)[k] ?? v)) >= 0.01
      )
    : [];

  return (
    <div className="space-y-3 text-slate-200">
      {/* Header Metadata & Live Alert Toggle */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-white truncate">{activeModelName}</div>
          <div className="text-[10px] text-slate-400 font-mono-tabular flex items-center gap-1.5">
            <span>{telemetry.overallCoveragePct}% 360°</span>
            <span aria-hidden="true">·</span>
            <span>{telemetry.totalSamples} sampel</span>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleLiveAlerts}
            title="Hidupkan/matikan notifikasi pop-up amaran fizik semasa seret slider"
            className={`h-6 px-2 rounded-md text-[9.5px] font-medium border transition-colors whitespace-nowrap ${
              liveAlertsEnabled
                ? 'bg-cyan-500/18 border-cyan-400/45 text-cyan-200'
                : 'bg-white/5 border-white/12 text-slate-400'
            }`}
          >
            Pop-up: {liveAlertsEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={onResetTelemetry}
            title="Reset data sampel ujian"
            className="w-6 h-6 rounded-md bg-white/5 hover:bg-white/12 border border-white/10 flex items-center justify-center text-slate-300"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Slim Coverage Progress Bar */}
      <div className="space-y-1.5">
        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full bg-cyan-400 transition-all duration-200"
            style={{ width: `${Math.max(2, telemetry.overallCoveragePct)}%` }}
          />
        </div>

        {/* 6-Axis Interactive Selector Grid (tap to jump rig straight to that axis) */}
        <div className="grid grid-cols-3 gap-1">
          {ALL_TEST_AXES.map((axis) => {
            const st = telemetry.axes[axis];
            const targetRig = AXIS_TO_RIG_MODE[axis];
            const isSelected =
              axis === 'xy'
                ? rigMode === 'xy_spin' || rigMode === 'xy_slide'
                : axis !== 'tap' && rigMode === targetRig;
            return (
              <button
                key={axis}
                type="button"
                onClick={() => onSelectRigMode(targetRig)}
                className={`px-2 py-1.5 rounded-lg text-left border transition-colors ${
                  isSelected
                    ? 'bg-cyan-500/15 border-cyan-400/50'
                    : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/8'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-semibold text-slate-100 whitespace-nowrap">
                    {AXIS_DISPLAY_LABELS[axis]}
                  </span>
                  {st.warning ? (
                    <AlertTriangle className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                  ) : st.coveragePct >= 70 ? (
                    <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                  ) : null}
                </div>
                <div className="text-[9.5px] font-mono-tabular text-slate-400 mt-0.5 flex items-center justify-between">
                  <span>{st.coveragePct}%</span>
                  <span>{st.samples > 0 ? `${st.peakAngleDeg}°` : '—'}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Auto 360° Multi-Axis Stress Sweep */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={sweepActive ? onStopSweep : onStartSweep}
          className={`flex-1 h-8 px-3 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors whitespace-nowrap ${
            sweepActive
              ? 'bg-rose-500/22 border-rose-400/55 text-rose-100'
              : 'bg-white/[0.07] hover:bg-white/[0.13] border-white/15 text-white'
          }`}
        >
          {sweepActive ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              <span>Stop · {sweepLabel} ({Math.round(sweepProgress * 100)}%)</span>
            </>
          ) : (
            <>
              <Play className="w-3 h-3 fill-current" />
              <span>Auto 360° Test (6s)</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onToggleAutoAnalyzeAfterSweep}
          title="Automatik jalankan analisis AI selepas Auto Test tamat"
          className={`h-8 px-2 rounded-lg text-[9.5px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
            autoAnalyzeAfterSweep
              ? 'bg-emerald-500/18 border-emerald-400/45 text-emerald-200'
              : 'bg-white/5 border-white/12 text-slate-400'
          }`}
        >
          Auto AI: {autoAnalyzeAfterSweep ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* User Visual Observation Input ("With the help of users") */}
      <div className="space-y-1.5 pt-2 border-t border-white/10">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="physics-user-note" className="text-[10.5px] font-semibold text-slate-200">
            Nota Pemerhatian Kau (Pilihan)
          </label>
          <button
            type="button"
            onClick={onToggleIncludeSnapshot}
            title="Sertakan screenshot 3D semasa supaya AI nampak masalah secara visual"
            className={`h-5 px-1.5 rounded text-[9.5px] font-medium flex items-center gap-1 border transition-colors whitespace-nowrap ${
              includeSnapshot
                ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                : 'bg-white/5 border-white/12 text-slate-400'
            }`}
          >
            <Camera className="w-2.5 h-2.5" />
            <span>Snapshot: {includeSnapshot ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        <textarea
          id="physics-user-note"
          rows={2}
          value={userNote}
          onChange={(e) => onUserNoteChange(e.target.value)}
          placeholder="Cth: masa flip 360°Y dada kanan nampak tertarik, atau boob langgar tengah bila goncang X..."
          className="w-full rounded-lg bg-black/40 border border-white/12 focus:border-cyan-400/60 focus:outline-none px-2.5 py-1.5 text-[10.5px] text-slate-100 placeholder:text-slate-500 resize-none"
        />

        {/* 1-tap observation quick-add buttons */}
        <div className="flex flex-wrap gap-1">
          {QUICK_NOTE_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => appendNoteTag(tag)}
              className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-[9.5px] text-slate-300 transition-colors"
            >
              + {tag}
            </button>
          ))}
        </div>
      </div>

      {/* Primary Analyze Actions */}
      <div className="grid grid-cols-[1.35fr_1fr] gap-1.5">
        <button
          type="button"
          disabled={analyzing || sweepActive}
          onClick={onRunGeminiAnalysis}
          className="h-9 px-3 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/35 disabled:opacity-50 border border-cyan-400/55 text-cyan-100 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
        >
          {analyzing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Menganalisis...</span>
            </>
          ) : (
            <>
              <Bot className="w-3.5 h-3.5" />
              <span>Analyze with AI</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={analyzing || sweepActive}
          onClick={onRunLocalAudit}
          title="Laporan fizik pantas 100% offline tanpa internet / kuota API"
          className="h-9 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 border border-white/14 text-slate-200 text-[10.5px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
        >
          <Zap className="w-3 h-3 text-amber-300" />
          <span>Local Audit</span>
        </button>
      </div>

      {analysisError && (
        <div className="rounded-lg border border-rose-400/45 bg-rose-500/12 px-2.5 py-2 text-[10px] text-rose-200 leading-snug flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
          <span>{analysisError}</span>
        </div>
      )}

      {/* Results & Dedicated Copy-Paste Code Patch Section */}
      {currentResult ? (
        <div className="space-y-3 pt-2.5 border-t border-white/12">
          {/* Result Header */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11.5px] font-semibold text-white">
                {currentResult.cutePopupTitle}
              </div>
              <div className="text-[9.5px] text-slate-400 font-mono-tabular flex items-center gap-1.5 mt-0.5">
                <span>{currentResult.source === 'gemini' ? 'Gemini AI' : 'Offline Audit'}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    currentResult.healthScore >= 85
                      ? 'text-emerald-300'
                      : currentResult.healthScore >= 65
                      ? 'text-amber-300'
                      : 'text-rose-300'
                  }
                >
                  Skor {currentResult.healthScore}/100
                </span>
                {currentResult.includedScreenshot && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-cyan-300">Vision</span>
                  </>
                )}
              </div>
            </div>
            {history.length > 1 && (
              <button
                type="button"
                onClick={() => setShowHistory((s) => !s)}
                className="h-6 px-2 rounded-md bg-white/5 hover:bg-white/12 border border-white/10 text-[9.5px] text-slate-300 flex items-center gap-1 shrink-0"
              >
                <History className="w-3 h-3" />
                <span>{history.length}</span>
              </button>
            )}
          </div>

          {showHistory && history.length > 1 && (
            <div className="space-y-1 pb-2 border-b border-white/10">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectHistory(item);
                    setShowHistory(false);
                  }}
                  className={`w-full px-2 py-1 rounded text-left text-[9.5px] flex items-center justify-between transition-colors ${
                    item.id === currentResult.id
                      ? 'bg-cyan-500/20 text-cyan-100'
                      : 'bg-white/[0.03] hover:bg-white/[0.08] text-slate-300'
                  }`}
                >
                  <span className="truncate pr-2">
                    {item.source === 'gemini' ? 'AI' : 'Local'} · {item.modelName}
                  </span>
                  <span className="font-mono-tabular shrink-0">{item.healthScore}/100</span>
                </button>
              ))}
            </div>
          )}

          <p className="text-[10.5px] text-slate-300 leading-relaxed">{currentResult.summary}</p>

          {/* Optional Live Parameter Auto-Tune Preview */}
          {(patchEntries.length > 0 || canRevertTune) && (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-cyan-200 flex items-center gap-1">
                  <Sliders className="w-3 h-3" />
                  <span>Preview Live Auto-Tune</span>
                </span>
                <div className="flex items-center gap-1">
                  {canRevertTune && (
                    <button
                      type="button"
                      onClick={onRevertLiveTune}
                      className="h-5 px-1.5 rounded bg-white/6 hover:bg-white/14 border border-white/12 text-[9px] text-slate-200 flex items-center gap-1"
                    >
                      <Undo2 className="w-2.5 h-2.5" />
                      <span>Revert</span>
                    </button>
                  )}
                  {patchEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyLiveTune(currentResult.suggestedConfigPatch);
                        setTuneAppliedId(currentResult.id);
                      }}
                      className="h-5 px-2 rounded bg-cyan-500/22 hover:bg-cyan-500/32 border border-cyan-400/50 text-[9.5px] font-semibold text-cyan-100"
                    >
                      {tuneAppliedId === currentResult.id ? 'Applied' : 'Test Live Fix'}
                    </button>
                  )}
                </div>
              </div>
              {patchEntries.length > 0 && (
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[9.5px] font-mono-tabular text-slate-300">
                  {patchEntries.map(([key, nextVal]) => {
                    const prevVal = Number(
                      (currentJellyConfig as unknown as Record<string, unknown>)[key] ?? 0
                    );
                    return (
                      <div key={key} className="flex items-center justify-between">
                        <span className="text-slate-400 truncate pr-1">
                          {PATCH_FIELD_LABELS[key] || key}
                        </span>
                        <span className="shrink-0">
                          {prevVal.toFixed(2)} → <strong className="text-cyan-200">{Number(nextVal).toFixed(2)}</strong>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Findings List (clean hairline separation, zero nested pill cards) */}
          {currentResult.findings.length > 0 && (
            <div className="pt-2 border-t border-white/10 divide-y divide-white/8">
              {currentResult.findings.map((f, idx) => {
                const sm = severityMeta(f.severity);
                return (
                  <div key={`${f.axis}_${f.part}_${idx}`} className="py-1.5 first:pt-0 last:pb-0 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {sm.icon}
                        <span className="font-semibold text-slate-100 truncate">
                          {f.axis} · {f.part}
                        </span>
                      </div>
                      <span className={`text-[9.5px] font-medium shrink-0 ${sm.text}`}>
                        {sm.label}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-200 leading-snug">{f.symptom}</p>
                    <p className="text-[9.5px] text-slate-400 leading-snug">
                      Punca: {f.rootCause}
                    </p>
                    <p className="text-[9.5px] text-cyan-200/90 leading-snug">
                      Fix: {f.mathFix}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Dedicated Copy-Paste Code Patch Section */}
          <div className="pt-2.5 border-t border-emerald-400/30 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold text-emerald-200">
                Code Patch — Copy & Paste ke Chat
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className={`h-6 px-2.5 rounded-md text-[10px] font-semibold flex items-center gap-1 border transition-colors whitespace-nowrap ${
                  copiedId === currentResult.id
                    ? 'bg-emerald-500/30 border-emerald-400/65 text-emerald-100'
                    : 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/50 text-emerald-200'
                }`}
              >
                {copiedId === currentResult.id ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy Entire Patch</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-[9.5px] text-slate-400 leading-snug">
              Salin keseluruhan blok ini dan paste terus ke chat supaya kod enjin sebenar boleh dibina & dibaiki dengan tepat.
            </p>
            <textarea
              ref={patchTextareaRef}
              readOnly
              value={currentResult.developerPatchPrompt}
              onClick={(e) => e.currentTarget.select()}
              rows={7}
              className="w-full rounded-lg bg-[#050810] border border-white/12 px-2.5 py-2 text-[9.5px] font-mono-tabular text-emerald-100/90 leading-relaxed resize-y studio-scroll focus:outline-none focus:border-emerald-400/50"
            />
          </div>
        </div>
      ) : (
        <div className="pt-2.5 border-t border-white/10 text-[10px] text-slate-400 leading-relaxed">
          Seret slider <strong className="text-slate-200">X, Y, 360X, 360Y</strong> atau pad{' '}
          <strong className="text-slate-200">XY</strong> di skrin Free View (atau tekan{' '}
          <strong className="text-slate-200">Auto 360° Test</strong>), kemudian tekan{' '}
          <strong className="text-cyan-200">Analyze with AI</strong> untuk jana patch kod siap copy-paste.
        </div>
      )}
    </div>
  );
};
