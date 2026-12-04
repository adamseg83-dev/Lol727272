import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, FolderOpen, GripVertical, Pause, Play, SlidersHorizontal } from 'lucide-react';
import {
  ApplySettingsOptions,
  BodyProportions,
  BonePoseOffset,
  BuiltinMotionPreset,
  CachedAssetEntry,
  CameraPreset,
  CameraViewMode,
  CustomShader,
  DockTab,
  FreeViewRigMode,
  ImportedAudioTrack,
  ImportedStageState,
  JellyConfigPatch,
  JellyPhysicsConfig,
  LoadedMMDModel,
  ModelPartInfo,
  ParsedVMD,
  PhysicsAnalysisResult,
  PhysicsCoachPopupState,
  SavedModelState,
  SceneCharacterSummary,
  ShaderId,
  ShaderParams,
  StageBackdrop,
  StageEffectsConfig,
  StudioGlobalSettings,
  TapJiggleZone,
  VideoExportQuality,
} from './types';
import { MMDStageEngine } from './mmd/MMDStageEngine';
import { DEFAULT_STAGE_EFFECTS } from './mmd/StageEffects';
import {
  DEFAULT_BODY_PROPORTIONS,
  DEFAULT_PER_SHADER_PARAMS,
  createDefaultShaderSettingsMap,
  getDefaultShaderParams,
  hasCustomShaderDefault,
  isShaderCustomized,
  loadShaderSettingsMap,
  restoreFactoryShaderDefault,
  saveUserShaderPresets,
  setShaderAsDefault,
} from './mmd/ShaderLibrary';
import { DEFAULT_JELLY_CONFIG, normalizeEngineMode, saveUserJellyConfig } from './mmd/JellyJiggleEngine';
import { StudioDock } from './components/StudioDock';
import { MultiAxisTestRig, MultiAxisTestRigHandle } from './components/MultiAxisTestRig';
import { PhysicsCoachPopup } from './components/PhysicsCoachPopup';
import { PhysicsAILabPanel, TelemetrySummaryView } from './components/PhysicsAILabPanel';
import { requestGeminiPhysicsAnalysis, runLocalPhysicsAudit } from './mmd/PhysicsAnalyzer';
import { decodeTexturesFromCache, processImportedFiles, processImportedStageFile } from './mmd/AssetImporter';
import {
  CUSTOM_SHADERS_STORAGE_KEY,
  DEFAULT_STUDIO_SETTINGS,
  STUDIO_SETTINGS_KEY,
  exportSettingsToFile,
  importSettingsFromFile,
  loadStudioGlobalSettings,
  saveCustomShaders,
  saveStudioGlobalSettings,
} from './mmd/SettingsStorage';
import {
  deleteCachedAsset,
  deleteSavedModelChanges,
  findMatchingAudioAsset,
  getCachedAsset,
  getSavedModelChanges,
  linkMotionToAudio,
  listCachedAssets,
  listSavedModelChanges,
  saveModelChanges,
} from './mmd/AssetCache';
import { createBuiltinDanceVMD, parseVMD } from './mmd/VMDParser';
import { audioSyncManager } from './mmd/AudioSyncManager';
import { downloadFreeWebToAPKBundle, downloadFullSourceZip } from './mmd/ZipExporter';
import { isShirtPartName, isSkirtPartName } from './mmd/AutoTranslator';

const CUSTOM_SHADER_SWATCHES = [
  '#22d3ee',
  '#f472b6',
  '#a78bfa',
  '#fbbf24',
  '#34d399',
  '#fb7185',
  '#60a5fa',
  '#f97316',
];

function normalizeShaderSettingsRecord(
  incoming?: Record<string, ShaderParams>
): Record<ShaderId, ShaderParams> {
  const base = loadShaderSettingsMap();
  if (!incoming) return base;
  return {
    dlss5: { ...base.dlss5, ...(incoming.dlss5 || {}) },
    metallic: { ...base.metallic, ...(incoming.metallic || {}) },
  };
}

const FLOATING_PAUSE_POS_KEY = 'mmd_studio_floating_pause_pos_v1';
const UI_OPACITY_STORAGE_KEY = 'mmd_studio_ui_opacity_v1';
const AUTOSAVE_STORAGE_KEY = 'mmd_studio_autosave_v1';

function loadInitialAutoSave(): boolean {
  try {
    const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

function loadInitialUiOpacity(): number {
  try {
    const raw = localStorage.getItem(UI_OPACITY_STORAGE_KEY);
    if (raw !== null) {
      const n = parseFloat(raw);
      if (Number.isFinite(n)) return Math.min(0.95, Math.max(0.05, n));
    }
  } catch {
    // ignore
  }
  return 0.75;
}

interface DropFsEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (cb: (entries: DropFsEntry[]) => void, err?: (e: unknown) => void) => void };
}

async function readDropEntryFiles(entry: DropFsEntry): Promise<File[]> {
  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (f) => resolve([f]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const allEntries: DropFsEntry[] = [];
    // readEntries() only returns up to 100 items per batch on Chromium; loop until empty
    while (true) {
      const batch = await new Promise<DropFsEntry[]>((resolve) => {
        reader.readEntries(
          (items) => resolve(items),
          () => resolve([])
        );
      });
      if (!batch.length) break;
      allEntries.push(...batch);
    }
    const nested = await Promise.all(allEntries.map((child) => readDropEntryFiles(child)));
    return nested.flat();
  }
  return [];
}

async function extractDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  if (items.length > 0) {
    // Capture entries/files synchronously before any await clears DataTransferItemList
    const tasks: Promise<File[]>[] = [];
    for (const item of items) {
      if (item.kind !== 'file') continue;
      const getEntry = (item as DataTransferItem & { webkitGetAsEntry?: () => DropFsEntry | null }).webkitGetAsEntry;
      const entry = typeof getEntry === 'function' ? getEntry.call(item) : null;
      if (entry) {
        tasks.push(readDropEntryFiles(entry));
      } else {
        const f = item.getAsFile();
        if (f) tasks.push(Promise.resolve([f]));
      }
    }
    if (tasks.length > 0) {
      const collected = (await Promise.all(tasks)).flat();
      if (collected.length > 0) return collected;
    }
  }
  return Array.from(dataTransfer.files || []);
}

interface FloatingPauseProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
}

function getInitialFloatingPausePos(): { x: number; y: number } {
  const defaultX = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 132) : 240;
  const defaultY = 64;
  try {
    const raw = localStorage.getItem(FLOATING_PAUSE_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
        return { x: parsed.x, y: parsed.y };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { x: defaultX, y: defaultY };
}

const FloatingFreeViewPause = React.memo(function FloatingFreeViewPause({
  isPlaying,
  onTogglePlay,
}: FloatingPauseProps) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const initialPos = useMemo(() => getInitialFloatingPausePos(), []);
  const posRef = useRef<{ x: number; y: number }>(initialPos);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    startX: 0,
    startY: 0,
    moved: false,
  });

  const clampAndApply = useCallback((rawX: number, rawY: number) => {
    const el = btnRef.current;
    const w = el?.offsetWidth || 112;
    const h = el?.offsetHeight || 40;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(56, window.innerHeight - h - 8);
    const nx = Math.min(maxX, Math.max(8, rawX));
    const ny = Math.min(maxY, Math.max(56, rawY));
    posRef.current = { x: nx, y: ny };
    if (el) {
      el.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
    }
    return { x: nx, y: ny };
  }, []);

  useEffect(() => {
    clampAndApply(posRef.current.x, posRef.current.y);
    const onResize = () => {
      clampAndApply(posRef.current.x, posRef.current.y);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampAndApply]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: posRef.current.x,
      startY: posRef.current.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - ds.startClientX;
    const dy = e.clientY - ds.startClientY;
    if (!ds.moved && dx * dx + dy * dy >= 36) {
      ds.moved = true;
    }
    if (ds.moved) {
      clampAndApply(ds.startX + dx, ds.startY + dy);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    ds.active = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (ds.moved) {
      try {
        localStorage.setItem(FLOATING_PAUSE_POS_KEY, JSON.stringify(posRef.current));
      } catch {
        // ignore
      }
    } else if (e.type === 'pointerup') {
      onTogglePlay();
    }
  };

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label={isPlaying ? 'Pause animation (drag to move)' : 'Play animation (drag to move)'}
      title="Tap to Play/Pause · Drag to move"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
        touchAction: 'none',
      }}
      className="fixed top-0 left-0 z-30 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#05070c]/85 hover:bg-[#05070c]/95 border border-cyan-400/45 shadow-lg flex items-center gap-1.5 text-xs font-semibold neon-ui select-none cursor-grab active:cursor-grabbing"
    >
      <GripVertical className="w-3.5 h-3.5 opacity-55 shrink-0" />
      {isPlaying ? (
        <>
          <Pause className="w-4 h-4 neon-pink shrink-0" />
          <span className="neon-pink whitespace-nowrap">Pause</span>
        </>
      ) : (
        <>
          <Play className="w-4 h-4 neon-cyan shrink-0" />
          <span className="neon-cyan whitespace-nowrap">Play</span>
        </>
      )}
    </button>
  );
});

const FLOATING_REC_POS_KEY = 'mmd_studio_floating_rec_pos_v1';

function getInitialFloatingRecPos(): { x: number; y: number } {
  const defaultX = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 116) : 240;
  const defaultY = 16;
  try {
    const raw = localStorage.getItem(FLOATING_REC_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
        return { x: parsed.x, y: parsed.y };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { x: defaultX, y: defaultY };
}

const FloatingRecordingIndicator = React.memo(function FloatingRecordingIndicator({
  timerRef,
  onStopRecording,
}: {
  timerRef: React.RefObject<HTMLSpanElement | null>;
  onStopRecording: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const initialPos = useMemo(() => getInitialFloatingRecPos(), []);
  const posRef = useRef<{ x: number; y: number }>(initialPos);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    startX: 0,
    startY: 0,
    moved: false,
  });

  const clampAndApply = useCallback((rawX: number, rawY: number) => {
    const el = btnRef.current;
    const w = el?.offsetWidth || 96;
    const h = el?.offsetHeight || 36;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(12, window.innerHeight - h - 12);
    const nx = Math.min(maxX, Math.max(8, rawX));
    const ny = Math.min(maxY, Math.max(12, rawY));
    posRef.current = { x: nx, y: ny };
    if (el) {
      el.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
    }
    return { x: nx, y: ny };
  }, []);

  useEffect(() => {
    clampAndApply(posRef.current.x, posRef.current.y);
    const onResize = () => {
      clampAndApply(posRef.current.x, posRef.current.y);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampAndApply]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: posRef.current.x,
      startY: posRef.current.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - ds.startClientX;
    const dy = e.clientY - ds.startClientY;
    if (!ds.moved && dx * dx + dy * dy >= 36) {
      ds.moved = true;
    }
    if (ds.moved) {
      clampAndApply(ds.startX + dx, ds.startY + dy);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    ds.active = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (ds.moved) {
      try {
        localStorage.setItem(FLOATING_REC_POS_KEY, JSON.stringify(posRef.current));
      } catch {
        // ignore
      }
    } else if (e.type === 'pointerup') {
      onStopRecording();
    }
  };

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label="Stop recording (drag to move)"
      title="Tap to Stop Recording · Drag to move"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
        touchAction: 'none',
      }}
      className="fixed top-0 left-0 z-50 px-3.5 py-2 rounded-full bg-[#05070c]/80 hover:bg-[#05070c]/90 border border-red-500/45 shadow-lg flex items-center gap-2.5 select-none cursor-grab active:cursor-grabbing"
    >
      <span className="w-3.5 h-3.5 rounded-full bg-red-500 animate-pulse shadow-[0_0_12px_3px_rgba(239,68,68,0.9)] shrink-0" />
      <span ref={timerRef} className="font-mono-tabular text-xs font-semibold text-white tracking-wider whitespace-nowrap">
        00:00
      </span>
    </button>
  );
});

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MMDStageEngine | null>(null);
  const stopRecordingRef = useRef<(() => void) | null>(null);
  const countdownTimerRef = useRef<number>(0);
  const fpsTextRef = useRef<HTMLSpanElement>(null);
  const timelineTimeRef = useRef<HTMLSpanElement | null>(null);
  const timelineSliderRef = useRef<HTMLInputElement | null>(null);
  const recordingTimerRef = useRef<HTMLSpanElement | null>(null);
  const floatingRecTimerRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingTimelineRef = useRef(false);
  const durationRef = useRef(8);
  const timelineVisibleRef = useRef(true);

  const initialSettingsRef = useRef<StudioGlobalSettings | null>(null);
  if (!initialSettingsRef.current) {
    initialSettingsRef.current = loadStudioGlobalSettings();
  }
  const initialSettings = initialSettingsRef.current;

  const [zenMode, setZenMode] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(true);
  const [activeTab, setActiveTab] = useState<DockTab>('physics');
  const [uiOpacity, setUiOpacity] = useState<number>(() =>
    typeof initialSettings.uiOpacity === 'number'
      ? Math.min(0.95, Math.max(0.05, initialSettings.uiOpacity))
      : loadInitialUiOpacity()
  );
  const [showOpacityMenu, setShowOpacityMenu] = useState(false);
  const opacityMenuRef = useRef<HTMLDivElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const [autoSaveSettings, setAutoSaveSettings] = useState<boolean>(() => loadInitialAutoSave());
  const autoSaveRef = useRef(autoSaveSettings);
  autoSaveRef.current = autoSaveSettings;

  const handleToggleAutoSaveSettings = useCallback(() => {
    setAutoSaveSettings((prev) => {
      const next = !prev;
      autoSaveRef.current = next;
      try {
        localStorage.setItem(AUTOSAVE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleUiOpacityChange = useCallback((next: number) => {
    const clamped = Math.min(0.95, Math.max(0.05, Math.round(next * 100) / 100));
    setUiOpacity(clamped);
    if (autoSaveRef.current) {
      try {
        localStorage.setItem(UI_OPACITY_STORAGE_KEY, String(clamped));
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (!showOpacityMenu) return;
    const onPointerDownOutside = (e: PointerEvent) => {
      if (opacityMenuRef.current && !opacityMenuRef.current.contains(e.target as Node)) {
        setShowOpacityMenu(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDownOutside);
    return () => window.removeEventListener('pointerdown', onPointerDownOutside);
  }, [showOpacityMenu]);

  // Playback & Camera state
  const [isPlaying, setIsPlaying] = useState(true);
  const [duration, setDuration] = useState(8);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(() =>
    typeof initialSettings.playbackSpeed === 'number' ? initialSettings.playbackSpeed : 1.0
  );
  const [cameraMode, setCameraMode] = useState<CameraViewMode>(() =>
    initialSettings.cameraMode === 'vmd' ? 'free360' : initialSettings.cameraMode || 'free360'
  );
  const [autoOrbit360, setAutoOrbit360] = useState(false);
  const [gazeAtCamera, setGazeAtCamera] = useState<boolean>(() =>
    initialSettings.gazeAtCamera !== undefined ? initialSettings.gazeAtCamera : true
  );
  const handleToggleGazeAtCamera = useCallback(() => {
    setGazeAtCamera((prev) => {
      const next = !prev;
      engineRef.current?.setGazeAtCamera(next);
      return next;
    });
  }, []);

  // Multi-Model Cast & Motion state
  const [model, setModel] = useState<LoadedMMDModel | null>(null);
  const [cast, setCast] = useState<SceneCharacterSummary[]>([]);
  const [activeCharacterId, setActiveCharacterId] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'add'>('replace');
  const [modelParts, setModelParts] = useState<ModelPartInfo[]>([]);
  const [activeBuiltinModel, setActiveBuiltinModel] = useState<'aria_idol' | 'luna_cyber' | 'custom'>('aria_idol');
  const [activeVMD, setActiveVMD] = useState<ParsedVMD | null>(null);
  const activeVmdCacheIdRef = useRef<string | undefined>(undefined);
  activeVmdCacheIdRef.current = activeVMD?.cacheId;
  const [importStatus, setImportStatus] = useState('');
  const [cachedAssets, setCachedAssets] = useState<CachedAssetEntry[]>([]);

  // Saved Model Changes state
  const [savedModels, setSavedModels] = useState<SavedModelState[]>([]);
  const [saveStatus, setSaveStatus] = useState('');

  // Audio state
  const [audioTrack, setAudioTrack] = useState<ImportedAudioTrack | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.85);

  // Motion-Aware Physics 2 + Per-Part Toggles
  const [jellyConfig, setJellyConfig] = useState<JellyPhysicsConfig>(() => ({
    ...DEFAULT_JELLY_CONFIG,
    ...(initialSettings.jellyConfig || {}),
    engineMode: normalizeEngineMode(initialSettings.jellyConfig?.engineMode ?? DEFAULT_JELLY_CONFIG.engineMode),
    parts: {
      ...DEFAULT_JELLY_CONFIG.parts,
      ...(initialSettings.jellyConfig?.parts || {}),
    },
  }));

  // Shaders (each with independent settings + unlimited user custom shaders) & Stage
  const [shaderId, setShaderId] = useState<ShaderId>(() =>
    initialSettings.shaderId in DEFAULT_PER_SHADER_PARAMS ? initialSettings.shaderId : 'dlss5'
  );
  const [shaderSettings, setShaderSettings] = useState<Record<ShaderId, ShaderParams>>(() =>
    normalizeShaderSettingsRecord(initialSettings.shaderSettings)
  );
  const [customShaders, setCustomShaders] = useState<CustomShader[]>(() =>
    Array.isArray(initialSettings.customShaders) ? initialSettings.customShaders : []
  );
  const [activeCustomShaderId, setActiveCustomShaderId] = useState<string | null>(() => {
    const savedId = initialSettings.activeCustomShaderId ?? null;
    if (!savedId) return null;
    return initialSettings.customShaders?.some((c) => c.id === savedId) ? savedId : null;
  });
  const [customDefaultTick, setCustomDefaultTick] = useState(0);
  const initialShaderSettingsRef = useRef(shaderSettings);
  const shaderSaveTimerRef = useRef<number>(0);
  const globalSaveTimerRef = useRef<number>(0);
  const hasMountedEngineRef = useRef(false);

  // Free View tap-to-jiggle ripple indicator (direct DOM refs = ZERO React re-renders during rapid spam-tapping)
  const tapFeedbackRef = useRef<HTMLDivElement | null>(null);
  const tapRingRef = useRef<HTMLSpanElement | null>(null);
  const tapLabelRef = useRef<HTMLSpanElement | null>(null);
  const tapFeedbackTimerRef = useRef<number>(0);
  const multiAxisRigRef = useRef<MultiAxisTestRigHandle | null>(null);
  const [rigMode, setRigMode] = useState<FreeViewRigMode>('slide_x');
  const [telemetrySummary, setTelemetrySummary] = useState<TelemetrySummaryView>(() => ({
    totalSamples: 0,
    overallCoveragePct: 0,
    axes: {
      x: { coveragePct: 0, samples: 0, peakStretch: 0, peakAngleDeg: 0, warning: false },
      y: { coveragePct: 0, samples: 0, peakStretch: 0, peakAngleDeg: 0, warning: false },
      spin_x: { coveragePct: 0, samples: 0, peakStretch: 0, peakAngleDeg: 0, warning: false },
      spin_y: { coveragePct: 0, samples: 0, peakStretch: 0, peakAngleDeg: 0, warning: false },
      xy: { coveragePct: 0, samples: 0, peakStretch: 0, peakAngleDeg: 0, warning: false },
      tap: { coveragePct: 0, samples: 0, peakStretch: 0, peakAngleDeg: 0, warning: false },
    },
  }));
  const [liveAlertsEnabled, setLiveAlertsEnabled] = useState(true);
  const [autoAnalyzeAfterSweep, setAutoAnalyzeAfterSweep] = useState(true);
  const [sweepState, setSweepState] = useState({ active: false, progress: 0, label: '' });
  const [coachPopup, setCoachPopup] = useState<PhysicsCoachPopupState | null>(null);
  const coachPopupTimerRef = useRef<number>(0);
  const coachPopupSeqRef = useRef<number>(0);
  const [aiUserNote, setAiUserNote] = useState('');
  const [aiIncludeSnapshot, setAiIncludeSnapshot] = useState(true);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiHistory, setAiHistory] = useState<PhysicsAnalysisResult[]>(() => {
    try {
      const raw = localStorage.getItem('mmd_studio_ai_physics_history_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
      return [];
    }
  });
  const [aiResult, setAiResult] = useState<PhysicsAnalysisResult | null>(() => {
    try {
      const raw = localStorage.getItem('mmd_studio_ai_physics_history_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed[0] : null;
    } catch {
      return null;
    }
  });
  const [hasUnseenPatch, setHasUnseenPatch] = useState(false);
  const preTuneJellyRef = useRef<JellyPhysicsConfig | null>(null);
  const [canRevertTune, setCanRevertTune] = useState(false);
  const sweepCompleteRef = useRef<() => void>(() => {});

  const showCoachPopup = useCallback((next: Omit<PhysicsCoachPopupState, 'id'>) => {
    clearTimeout(coachPopupTimerRef.current);
    const id = ++coachPopupSeqRef.current;
    setCoachPopup({ ...next, id });
    if (next.autoHideMs && next.autoHideMs > 0) {
      coachPopupTimerRef.current = window.setTimeout(() => {
        setCoachPopup((cur) => (cur && cur.id === id ? null : cur));
      }, next.autoHideMs);
    }
  }, []);

  const dismissCoachPopup = useCallback(() => {
    clearTimeout(coachPopupTimerRef.current);
    setCoachPopup(null);
  }, []);

  const copyTextToClipboard = useCallback(async (text: string): Promise<boolean> => {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below for iframe / mobile WebView contexts
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }, []);

  const commitAnalysisResult = useCallback(
    (result: PhysicsAnalysisResult) => {
      setAiResult(result);
      setHasUnseenPatch(true);
      setAiHistory((prev) => {
        const next = [result, ...prev.filter((r) => r.id !== result.id)].slice(0, 6);
        try {
          localStorage.setItem('mmd_studio_ai_physics_history_v1', JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
      showCoachPopup({
        mood: 'done',
        title: result.cutePopupTitle,
        message: result.cutePopupMessage,
        hasPatch: true,
        autoHideMs: 14000,
      });
    },
    [showCoachPopup]
  );

  const handleRunLocalAudit = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setAiError(null);
    const report = engine.buildPhysicsTelemetryReport();
    if (!report) return;
    const res = runLocalPhysicsAudit(report, aiUserNote);
    commitAnalysisResult(res);
  }, [aiUserNote, commitAnalysisResult]);

  const handleRunGeminiAnalysis = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setAiError(null);
    setAiAnalyzing(true);
    showCoachPopup({
      mood: 'analyzing',
      title: 'Sedang Analisis Fizik 360°...',
      message: aiIncludeSnapshot
        ? 'Membaca telemetri semua paksi & snapshot 3D untuk sediakan patch kod...'
        : 'Membaca telemetri semua paksi untuk sediakan patch kod...',
    });
    try {
      const report = engine.buildPhysicsTelemetryReport();
      if (!report) throw new Error('Tiada model aktif untuk dianalisis.');
      const snapshot = aiIncludeSnapshot ? engine.captureViewportSnapshot(640) : null;
      const result = await requestGeminiPhysicsAnalysis(report, aiUserNote, snapshot);
      commitAnalysisResult(result);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal menghubungi pelayan analisis AI.';
      setAiError(message);
      showCoachPopup({
        mood: 'warning',
        title: 'Analisis AI Tidak Berjaya',
        message: 'Buka AI Lab untuk lihat ralat atau guna butang Local Audit (offline).',
        autoHideMs: 6500,
      });
    } finally {
      setAiAnalyzing(false);
    }
  }, [aiIncludeSnapshot, aiUserNote, commitAnalysisResult, showCoachPopup]);

  useEffect(() => {
    sweepCompleteRef.current = () => {
      if (autoAnalyzeAfterSweep) {
        void handleRunGeminiAnalysis();
      } else {
        showCoachPopup({
          mood: 'done',
          title: 'Ujian 360° Selesai!',
          message: 'Semua 5 paksi + tap siap direkod. Buka AI Lab untuk jana & copy patch kod!',
          autoHideMs: 8000,
        });
      }
    };
  }, [autoAnalyzeAfterSweep, handleRunGeminiAnalysis, showCoachPopup]);

  const handleOpenAILab = useCallback(() => {
    setZenMode(false);
    setActiveTab('ailab');
    setDockCollapsed(false);
    setHasUnseenPatch(false);
  }, []);

  const handleRigModeChange = useCallback((nextMode: FreeViewRigMode) => {
    setRigMode(nextMode);
    engineRef.current?.setFreeViewRigMode(nextMode);
  }, []);

  const handleStartSweep = useCallback(() => {
    setCameraMode('free360');
    engineRef.current?.startAutoPhysicsSweep();
    showCoachPopup({
      mood: 'sweep',
      title: 'Auto 360° Test Bermula!',
      message: 'Menguji X, Y, 360°X, 360°Y flip & XY serentak selama 6 saat...',
      autoHideMs: 3200,
    });
  }, [showCoachPopup]);

  const handleStopSweep = useCallback(() => {
    engineRef.current?.stopAutoPhysicsSweep();
  }, []);

  const handleToggleLiveAlerts = useCallback(() => {
    setLiveAlertsEnabled((prev) => {
      const next = !prev;
      engineRef.current?.setTelemetryOptions(true, next);
      return next;
    });
  }, []);

  const handleApplyLiveTune = useCallback(
    (patch: JellyConfigPatch) => {
      setJellyConfig((prev) => {
        if (!preTuneJellyRef.current) {
          preTuneJellyRef.current = { ...prev, parts: { ...prev.parts } };
        }
        const next: JellyPhysicsConfig = { ...prev, ...patch, parts: { ...prev.parts } };
        if (engineRef.current) {
          engineRef.current.jellyConfig = next;
        }
        return next;
      });
      setCanRevertTune(true);
      showCoachPopup({
        mood: 'watching',
        title: 'Live Auto-Tune Diaktifkan!',
        message: 'Cuba seret semula slider X / Y / 360°Y untuk rasa beza. Boleh Revert bila-bila masa.',
        autoHideMs: 4200,
      });
    },
    [showCoachPopup]
  );

  const handleRevertLiveTune = useCallback(() => {
    const prevCfg = preTuneJellyRef.current;
    if (!prevCfg) return;
    setJellyConfig(prevCfg);
    if (engineRef.current) {
      engineRef.current.jellyConfig = prevCfg;
    }
    preTuneJellyRef.current = null;
    setCanRevertTune(false);
  }, []);
  const [backdrop, setBackdrop] = useState<StageBackdrop>(() => initialSettings.backdrop || 'obsidian');
  const [importedStage, setImportedStage] = useState<ImportedStageState | null>(null);
  const [saveSettingsStatus, setSaveSettingsStatus] = useState('');

  // Bone & Morph Editor
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [selectedBone, setSelectedBone] = useState('腰');
  const [boneOffsets, setBoneOffsets] = useState<Record<string, BonePoseOffset>>({});
  const [morphValues, setMorphValues] = useState<Record<string, number>>({});

  // Export & APK
  const [exportQuality, setExportQuality] = useState<VideoExportQuality>('720p_60');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingCountdown, setRecordingCountdown] = useState<number | null>(null);
  const [transparentSnapshot, setTransparentSnapshot] = useState(false);
  const [exportStatus, setExportStatus] = useState('');

  useEffect(() => {
    timelineVisibleRef.current = !zenMode && !isRecording;
  }, [zenMode, isRecording]);

  const refreshCachedLibrary = useCallback(async () => {
    const items = await listCachedAssets();
    setCachedAssets(items);
  }, []);

  const refreshSavedModels = useCallback(async () => {
    const saves = await listSavedModelChanges();
    setSavedModels(saves);
  }, []);

  const syncFromSlot = useCallback((loaded: LoadedMMDModel | null, nextCast: SceneCharacterSummary[], activeId: string) => {
    setModel(loaded);
    setCast(nextCast);
    setActiveCharacterId(activeId);
    setModelParts(loaded ? loaded.parts.map((p) => ({ ...p })) : []);
    if (loaded) {
      setSelectedBone(loaded.boneNames.find((n) => n === '腰' || n.toLowerCase().includes('hip')) || loaded.boneNames[0] || '');
    }
    const slot = engineRef.current?.activeCharacter;
    if (slot) {
      const po: Record<string, BonePoseOffset> = {};
      slot.poseOverrides.forEach((v, k) => {
        po[k] = v;
      });
      setBoneOffsets(po);
      const mo: Record<string, number> = {};
      slot.morphOverrides.forEach((v, k) => {
        mo[k] = v;
      });
      setMorphValues(mo);
    } else {
      setBoneOffsets({});
      setMorphValues({});
    }
  }, []);

  const tryAutoApplySavedForSlot = useCallback(async (charId: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    const slot = engine.characters.find((c) => c.id === charId);
    if (!slot) return;
    const key = engine.getSaveKey(slot);
    const saved = await getSavedModelChanges(key);
    if (!saved) return;
    engine.applySavedModelState(saved, slot.id);
    if (saved.shaderId && saved.shaderId in DEFAULT_PER_SHADER_PARAMS) {
      const safeId = saved.shaderId;
      const mergedParams: ShaderParams = {
        ...DEFAULT_PER_SHADER_PARAMS[safeId],
        ...(saved.shaderParams || {}),
      };
      setShaderId(safeId);
      setShaderSettings((prev) => ({ ...prev, [safeId]: mergedParams }));
      engine.setShader(safeId, mergedParams);
    }
    if (saved.backdrop) {
      setBackdrop(saved.backdrop);
      engine.setBackdrop(saved.backdrop);
    }
    if (saved.jellyConfig) {
      const merged: JellyPhysicsConfig = {
        ...DEFAULT_JELLY_CONFIG,
        ...saved.jellyConfig,
        engineMode: normalizeEngineMode(saved.jellyConfig.engineMode),
        parts: { ...DEFAULT_JELLY_CONFIG.parts, ...(saved.jellyConfig.parts || {}) },
      };
      setJellyConfig(merged);
      engine.jellyConfig = merged;
    }
    setSaveStatus(`Loaded saved changes for ${saved.modelName}`);
  }, []);

  useEffect(() => {
    if (!canvasMountRef.current) return;

    const engine = new MMDStageEngine(canvasMountRef.current, {
      onTimeUpdate: (t, d) => {
        if (!timelineVisibleRef.current) return;
        const s = Math.max(0, Math.floor(t));
        const m = Math.floor(s / 60);
        const rem = s % 60;
        if (timelineTimeRef.current) {
          timelineTimeRef.current.textContent = `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
        }
        if (timelineSliderRef.current && !isScrubbingTimelineRef.current) {
          timelineSliderRef.current.value = String(Math.min(t, d));
        }
        if (Math.abs(durationRef.current - d) > 0.01) {
          durationRef.current = d;
          setDuration(d);
        }
      },
      onFpsUpdate: (measured) => {
        if (fpsTextRef.current) {
          fpsTextRef.current.textContent = `${measured} FPS`;
        }
      },
      onModelLoaded: (loaded, nextCast, activeId) => {
        syncFromSlot(loaded, nextCast, activeId);
      },
      onCastChanged: (nextCast, activeId, activeModel) => {
        syncFromSlot(activeModel, nextCast, activeId);
      },
      onCastSummaryChanged: (nextCast) => {
        setCast(nextCast);
      },

      onContextLost: (lost) => setContextLost(lost),
      onTapJiggle: (zone, label, clientX, clientY) => {
        const root = tapFeedbackRef.current;
        const ring = tapRingRef.current;
        const badge = tapLabelRef.current;
        if (!root || !ring || !badge) return;
        const isSoft =
          zone === 'chest_l' ||
          zone === 'chest_r' ||
          zone === 'chest' ||
          zone === 'ass_l' ||
          zone === 'ass_r' ||
          zone === 'hips' ||
          zone === 'thigh_l' ||
          zone === 'thigh_r' ||
          zone === 'belly';
        root.style.transform = `translate3d(${Math.round(clientX)}px, ${Math.round(clientY)}px, 0) translate(-50%, -50%)`;
        root.style.opacity = '1';
        ring.className = `block w-9 h-9 rounded-full border-2 will-change-transform ${
          isSoft ? 'border-rose-400' : 'border-cyan-300'
        }`;
        if (typeof ring.animate === 'function') {
          const prev = ring.getAnimations();
          for (let i = 0; i < prev.length; i++) prev[i].cancel();
          ring.animate(
            [
              { transform: 'scale(0.55)', opacity: 0.85 },
              { transform: 'scale(1.65)', opacity: 0 },
            ],
            { duration: 360, easing: 'ease-out', fill: 'forwards' }
          );
        }
        badge.className = `absolute left-1/2 -top-5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#070a12]/80 border text-[10px] font-medium whitespace-nowrap shadow-md ${
          isSoft ? 'border-rose-400/50 text-rose-200' : 'border-cyan-400/50 text-cyan-200'
        }`;
        if (badge.textContent !== label) badge.textContent = label;
        clearTimeout(tapFeedbackTimerRef.current);
        tapFeedbackTimerRef.current = window.setTimeout(() => {
          if (tapFeedbackRef.current) tapFeedbackRef.current.style.opacity = '0';
        }, 560);
      },
      onShakeOffsetUpdate: (normX, normY) => {
        multiAxisRigRef.current?.updateVisual(normX, normY ?? 0);
      },
      onTelemetrySummary: (summary) => {
        setTelemetrySummary(summary);
      },
      onLivePhysicsWarning: (warning) => {
        showCoachPopup({
          mood: 'warning',
          title: warning.title,
          message: warning.message,
          autoHideMs: 5200,
        });
      },
      onSweepProgress: (active, progress, mode, label) => {
        setSweepState({ active, progress, label });
        setRigMode(mode);
      },
      onSweepComplete: () => {
        sweepCompleteRef.current();
      },
    });

    engineRef.current = engine;
    const savedInit = initialSettingsRef.current || DEFAULT_STUDIO_SETTINGS;
    const safeShaderId: ShaderId =
      savedInit.shaderId in DEFAULT_PER_SHADER_PARAMS ? savedInit.shaderId : 'dlss5';
    const initCustom = savedInit.activeCustomShaderId
      ? savedInit.customShaders.find((c) => c.id === savedInit.activeCustomShaderId)
      : undefined;
    const initShaderParams = initCustom
      ? { ...DEFAULT_PER_SHADER_PARAMS[initCustom.baseShader], ...initCustom.params }
      : initialShaderSettingsRef.current[safeShaderId];
    engine.setShader(initCustom ? initCustom.baseShader : safeShaderId, initShaderParams);
    engine.setBackdrop(savedInit.backdrop || 'obsidian');
    engine.setGazeAtCamera(savedInit.gazeAtCamera !== undefined ? savedInit.gazeAtCamera : true);
    engine.playbackSpeed = typeof savedInit.playbackSpeed === 'number' ? savedInit.playbackSpeed : 1.0;
    if (savedInit.cameraMode && savedInit.cameraMode !== 'vmd') {
      engine.setCameraMode(savedInit.cameraMode);
    }
    engine.jellyConfig = {
      ...DEFAULT_JELLY_CONFIG,
      ...(savedInit.jellyConfig || {}),
      engineMode: normalizeEngineMode(savedInit.jellyConfig?.engineMode ?? DEFAULT_JELLY_CONFIG.engineMode),
      parts: {
        ...DEFAULT_JELLY_CONFIG.parts,
        ...(savedInit.jellyConfig?.parts || {}),
      },
    };
    if (engine.activeCharacterId) {
      if (savedInit.bodyProportions) {
        engine.setBodyProportions(engine.activeCharacterId, {
          ...DEFAULT_BODY_PROPORTIONS,
          ...savedInit.bodyProportions,
        });
      }
      if (savedInit.characterTransform) {
        engine.setCharacterTransform(
          engine.activeCharacterId,
          savedInit.characterTransform.posX ?? 0,
          savedInit.characterTransform.posZ ?? 0,
          savedInit.characterTransform.rotationY ?? 0
        );
      }
    }
    syncFromSlot(engine.model, engine.getCastSummaries(), engine.activeCharacterId || '');
    setActiveVMD(engine.activeVMD);
    hasMountedEngineRef.current = true;
    refreshCachedLibrary();
    refreshSavedModels();
    if (engine.activeCharacterId) {
      tryAutoApplySavedForSlot(engine.activeCharacterId);
    }

    const handleUnlockAudio = () => {
      audioSyncManager.unlock(engineRef.current?.isPlaying ?? false);
    };
    window.addEventListener('pointerdown', handleUnlockAudio, { passive: true });
    window.addEventListener('keydown', handleUnlockAudio, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handleUnlockAudio);
      window.removeEventListener('keydown', handleUnlockAudio);
      clearTimeout(shaderSaveTimerRef.current);
      clearTimeout(globalSaveTimerRef.current);
      clearInterval(countdownTimerRef.current);
      engine.dispose();
      engineRef.current = null;
      hasMountedEngineRef.current = false;
    };
  }, [refreshCachedLibrary, refreshSavedModels, syncFromSlot, tryAutoApplySavedForSlot]);

  useEffect(() => {
    if (!isRecording) return;
    let sec = 0;
    const updateLabel = () => {
      const m = Math.floor(sec / 60);
      const rem = sec % 60;
      const txt = `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
      if (recordingTimerRef.current) {
        recordingTimerRef.current.textContent = txt;
      }
      if (floatingRecTimerRef.current) {
        floatingRecTimerRef.current.textContent = txt;
      }
    };
    updateLabel();
    const id = window.setInterval(() => {
      sec += 1;
      updateLabel();
    }, 1000);
    return () => clearInterval(id);
  }, [isRecording]);

  const activeSummary = useMemo(
    () => cast.find((c) => c.id === activeCharacterId) ?? cast[0] ?? null,
    [cast, activeCharacterId]
  );

  const activeBodyProportions: BodyProportions = activeSummary?.proportions ?? DEFAULT_BODY_PROPORTIONS;
  const activeCharacterTransform = useMemo(
    () => ({
      posX: activeSummary?.posX ?? 0,
      posZ: activeSummary?.posZ ?? 0,
      rotationY: activeSummary?.rotationY ?? 0,
    }),
    [activeSummary]
  );

  const handleUploadFiles = useCallback(
    async (files: FileList | File[], forceMode?: 'replace' | 'add') => {
      const engine = engineRef.current;
      if (!engine) return;
      setImportStatus('Parsing MMD assets...');

      try {
        const res = await processImportedFiles(files);
        const loadMode = forceMode ?? importMode;

        if (res.modelFiles.length > 0) {
          for (let idx = 0; idx < res.modelFiles.length; idx++) {
            const mf = res.modelFiles[idx];
            const mode = idx === 0 ? loadMode : 'add';
            const loaded = engine.loadBinaryModel(mf.buffer, mf.name, mf.textures, mode, mf.cacheId);
            await tryAutoApplySavedForSlot(loaded.id);
          }
          setActiveBuiltinModel('custom');
        }

        let primaryVmdMeta: { cacheId: string; name: string } | null = null;
        if (res.vmdFiles.length > 0) {
          const parsedList = res.vmdFiles.map((vf) => {
            const parsed = parseVMD(vf.buffer, vf.name);
            parsed.cacheId = vf.cacheId;
            return { parsed, meta: vf };
          });
          const danceIdx = Math.max(0, parsedList.findIndex((item) => item.parsed.boneFrames.size > 0));
          const primaryVMD = parsedList[danceIdx].parsed;
          primaryVmdMeta = { cacheId: parsedList[danceIdx].meta.cacheId, name: parsedList[danceIdx].meta.name };
          for (let i = 0; i < parsedList.length; i++) {
            if (i === danceIdx) continue;
            const extra = parsedList[i].parsed;
            if (extra.hasCamera && !primaryVMD.hasCamera) {
              primaryVMD.cameraFrames = extra.cameraFrames;
              primaryVMD.hasCamera = true;
              primaryVMD.duration = Math.max(primaryVMD.duration, extra.duration);
            } else if (extra.boneFrames.size > 0 && primaryVMD.boneFrames.size === 0) {
              primaryVMD.boneFrames = extra.boneFrames;
              primaryVMD.morphFrames = extra.morphFrames;
              primaryVMD.hasFootIKMotion = extra.hasFootIKMotion;
              primaryVMD.duration = Math.max(primaryVMD.duration, extra.duration);
            }
          }
          engine.isPlaying = false;
          engine.setVMDMotion(primaryVMD);
          setActiveVMD(primaryVMD);
          setDuration(primaryVMD.duration);
          if (primaryVMD.hasCamera) {
            engine.setCameraMode('vmd');
            setCameraMode('vmd');
          }
        }

        let autoSyncedAudioName: string | null = null;
        let audioLoadError: string | null = null;
        let loadedImportedAudio = false;

        if (res.audioFiles.length > 0) {
          for (const af of res.audioFiles) {
            try {
              const track = await audioSyncManager.loadAudioFile(af.buffer, af.name, af.mimeType);
              setAudioTrack(track);
              if (audioMuted) {
                audioSyncManager.setMuted(false);
                setAudioMuted(false);
              }
              const targetVmdId = primaryVmdMeta?.cacheId || activeVmdCacheIdRef.current;
              if (targetVmdId) {
                linkMotionToAudio(targetVmdId, af.cacheId);
              }
              audioSyncManager.unlock(true);
              engine.restartMotion();
              engine.isPlaying = true;
              setIsPlaying(true);
              loadedImportedAudio = true;
              break;
            } catch (audioErr) {
              audioLoadError = audioErr instanceof Error ? audioErr.message : `Failed to load audio "${af.name}".`;
            }
          }
        }

        if (!loadedImportedAudio && primaryVmdMeta) {
          const matchedAudio = await findMatchingAudioAsset(
            primaryVmdMeta.name,
            primaryVmdMeta.cacheId
          );
          if (matchedAudio) {
            try {
              const track = await audioSyncManager.loadAudioFile(
                matchedAudio.buffer,
                matchedAudio.name,
                matchedAudio.mimeType
              );
              setAudioTrack(track);
              if (audioMuted) {
                audioSyncManager.setMuted(false);
                setAudioMuted(false);
              }
              linkMotionToAudio(primaryVmdMeta.cacheId, matchedAudio.id);
              autoSyncedAudioName = matchedAudio.name;
              audioSyncManager.unlock(true);
              engine.restartMotion();
              engine.isPlaying = true;
              setIsPlaying(true);
              audioLoadError = null;
            } catch {
              // Keep existing audioLoadError if fallback also fails
            }
          }
        }

        if (res.vmdFiles.length > 0 && !engine.isPlaying) {
          engine.restartMotion();
          engine.isPlaying = true;
          setIsPlaying(true);
        }

        const statusSuffix = autoSyncedAudioName
          ? ` · Audio: ${autoSyncedAudioName}`
          : audioLoadError
          ? ` · Audio skipped (${audioLoadError})`
          : '';
        setImportStatus(`${res.summary}${statusSuffix}`);
        await refreshCachedLibrary();
      } catch (err) {
        setImportStatus(err instanceof Error ? err.message : 'Failed to parse MMD file.');
      }
    },
    [audioMuted, importMode, refreshCachedLibrary, tryAutoApplySavedForSlot]
  );

  const handleUploadCameraVMD = useCallback(async (files: FileList | File[]) => {
    const engine = engineRef.current;
    if (!engine) return;
    const file = files[0];
    if (!file) return;
    setImportStatus('Loading camera motion...');
    try {
      const buf = await file.arrayBuffer();
      const vmd = parseVMD(buf, file.name);
      if (!vmd.hasCamera || vmd.cameraFrames.length === 0) {
        setImportStatus('Selected VMD has no camera keyframes.');
        return;
      }
      if (engine.activeVMD) {
        engine.activeVMD.cameraFrames = vmd.cameraFrames;
        engine.activeVMD.hasCamera = true;
        engine.activeVMD.duration = Math.max(engine.activeVMD.duration, vmd.duration);
        engine.setCameraMode('vmd');
        setCameraMode('vmd');
      } else {
        engine.setVMDMotion(vmd);
        engine.setCameraMode('vmd');
        setCameraMode('vmd');
        setActiveVMD(vmd);
        setDuration(vmd.duration);
      }
      setImportStatus(`Loaded camera motion: ${vmd.name}`);
    } catch (err: any) {
      setImportStatus(`Failed to load camera VMD: ${err?.message || err}`);
    }
  }, []);

  const handleLoadCachedAsset = async (entry: CachedAssetEntry) => {
    const engine = engineRef.current;
    if (!engine) return;
    const payload = await getCachedAsset(entry.id);
    if (!payload) return;

    if (payload.kind === 'model') {
      const texMap = await decodeTexturesFromCache(payload.textures || []);
      const loaded = engine.loadBinaryModel(payload.buffer, payload.name, texMap, importMode, entry.id);
      setActiveBuiltinModel('custom');
      await tryAutoApplySavedForSlot(loaded.id);
      setImportStatus(`${importMode === 'add' ? 'Added' : 'Loaded'} cached model: ${payload.name}`);
    } else if (payload.kind === 'motion') {
      const vmd = parseVMD(payload.buffer, payload.name);
      vmd.cacheId = entry.id;
      engine.isPlaying = false;
      engine.setVMDMotion(vmd);
      setActiveVMD(vmd);
      setDuration(vmd.duration);
      if (vmd.hasCamera) {
        engine.setCameraMode('vmd');
        setCameraMode('vmd');
      }

      const matchedAudio = await findMatchingAudioAsset(
        payload.name,
        entry.id,
        payload.linkedAudioId
      );
      if (matchedAudio) {
        const track = await audioSyncManager.loadAudioFile(
          matchedAudio.buffer,
          matchedAudio.name,
          matchedAudio.mimeType
        );
        setAudioTrack(track);
        if (audioMuted) {
          audioSyncManager.setMuted(false);
          setAudioMuted(false);
        }
        engine.restartMotion();
        engine.isPlaying = true;
        setIsPlaying(true);
        setImportStatus(`Loaded motion: ${payload.name} · Auto-synced audio: ${matchedAudio.name}`);
      } else {
        engine.restartMotion();
        engine.isPlaying = true;
        setIsPlaying(true);
        setImportStatus(`Loaded cached motion: ${payload.name}`);
      }
    } else if (payload.kind === 'audio') {
      const track = await audioSyncManager.loadAudioFile(payload.buffer, payload.name, payload.mimeType);
      setAudioTrack(track);
      if (audioMuted) {
        audioSyncManager.setMuted(false);
        setAudioMuted(false);
      }
      if (activeVmdCacheIdRef.current) {
        linkMotionToAudio(activeVmdCacheIdRef.current, entry.id);
      }
      engine.restartMotion();
      setImportStatus(`Synced cached audio: ${payload.name}`);
    }
  };

  const handleDeleteCachedAsset = async (id: string) => {
    await deleteCachedAsset(id);
    await refreshCachedLibrary();
  };

  const handleSaveModelChanges = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const state = engine.exportCharacterSaveState(activeCharacterId);
    if (!state) return;
    state.backdrop = backdrop;
    await saveModelChanges(state);
    await refreshSavedModels();
    setSaveStatus(`Saved changes for ${state.modelName}`);
  };

  const handleExportPMX = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const state = engine.exportCharacterSaveState(activeCharacterId);
    if (!state) return;
    state.backdrop = backdrop;
    state.shaderId = shaderId;
    state.shaderParams = shaderSettings[shaderId];
    state.jellyConfig = jellyConfig;
    const jsonStr = JSON.stringify(state, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.modelName || 'mmd-model'}-modified-export.pmx.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setSaveStatus(`Exported modified PMX model package for ${state.modelName}`);
  };

  const handleApplySavedChanges = async (key: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    const saved = await getSavedModelChanges(key);
    if (!saved) return;
    engine.applySavedModelState(saved, activeCharacterId);
    if (saved.shaderId && saved.shaderId in DEFAULT_PER_SHADER_PARAMS) {
      const safeId = saved.shaderId;
      const mergedParams: ShaderParams = {
        ...DEFAULT_PER_SHADER_PARAMS[safeId],
        ...(saved.shaderParams || {}),
      };
      setShaderId(safeId);
      setShaderSettings((prev) => ({ ...prev, [safeId]: mergedParams }));
      engine.setShader(safeId, mergedParams);
    }
    if (saved.backdrop) {
      setBackdrop(saved.backdrop);
      engine.setBackdrop(saved.backdrop);
    }
    if (saved.jellyConfig) {
      const merged: JellyPhysicsConfig = {
        ...DEFAULT_JELLY_CONFIG,
        ...saved.jellyConfig,
        engineMode: normalizeEngineMode(saved.jellyConfig.engineMode),
        parts: { ...DEFAULT_JELLY_CONFIG.parts, ...(saved.jellyConfig.parts || {}) },
      };
      setJellyConfig(merged);
      engine.jellyConfig = merged;
    }
    setSaveStatus(`Applied saved preset: ${saved.modelName}`);
  };

  const handleDeleteSavedChanges = async (key: string) => {
    await deleteSavedModelChanges(key);
    await refreshSavedModels();
    setSaveStatus('Removed saved model preset.');
  };

  const handleTogglePlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.isPlaying = !engine.isPlaying;
    setIsPlaying(engine.isPlaying);
  }, []);

  const handleSeek = useCallback((t: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.currentTime = t;
    const s = Math.max(0, Math.floor(t));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (timelineTimeRef.current) {
      timelineTimeRef.current.textContent = `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    if (timelineSliderRef.current && !isScrubbingTimelineRef.current) {
      timelineSliderRef.current.value = String(t);
    }
  }, []);

  const handleSpeedChange = useCallback((s: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.playbackSpeed = s;
    setPlaybackSpeed(s);
  }, []);

  const handleCameraModeChange = useCallback((mode: CameraViewMode) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setCameraMode(mode);
    setCameraMode(mode);
  }, []);

  const handleToggleAutoOrbit360 = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setAutoOrbit360((prev) => {
      const next = !prev;
      engine.setAutoOrbit360(next);
      if (next && engine.cameraMode === 'vmd') {
        engine.setCameraMode(engine.freeViewMode);
        setCameraMode(engine.freeViewMode);
      }
      return next;
    });
  }, []);

  const handleSelectCameraPreset = useCallback((preset: CameraPreset) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setCameraPreset(preset);
    setCameraMode(engine.cameraMode);
  }, []);

  const handleResetCamera = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.resetCameraView();
    setCameraMode(engine.cameraMode || 'free360');
  }, []);

  const handleJellyChange = useCallback((cfg: JellyPhysicsConfig) => {
    setJellyConfig(cfg);
    if (autoSaveRef.current) {
      saveUserJellyConfig(cfg);
    }
    if (engineRef.current) {
      engineRef.current.jellyConfig = cfg;
    }
  }, []);

  const handleSelectShader = useCallback((id: ShaderId) => {
    setActiveCustomShaderId(null);
    setShaderId(id);
    setShaderSettings((prev) => {
      const nextParams = prev[id] ?? getDefaultShaderParams(id);
      engineRef.current?.setShader(id, nextParams);
      return prev;
    });
  }, []);

  const handleShaderChange = useCallback((id: ShaderId, params: ShaderParams) => {
    setShaderId(id);
    setShaderSettings((prev) => {
      const next = { ...prev, [id]: params };
      clearTimeout(shaderSaveTimerRef.current);
      if (autoSaveRef.current) {
        shaderSaveTimerRef.current = window.setTimeout(() => {
          saveUserShaderPresets(next);
          setShaderAsDefault(id, params);
          setCustomDefaultTick((t) => t + 1);
        }, 200);
      }
      return next;
    });
    engineRef.current?.setShader(id, params);
  }, []);

  const handleResetShader = useCallback((id: ShaderId) => {
    const factoryParams = restoreFactoryShaderDefault(id);
    setActiveCustomShaderId(null);
    setShaderId(id);
    setShaderSettings((prev) => {
      const next = { ...prev, [id]: factoryParams };
      clearTimeout(shaderSaveTimerRef.current);
      saveUserShaderPresets(next);
      return next;
    });
    engineRef.current?.setShader(id, factoryParams);
    setCustomDefaultTick((t) => t + 1);
  }, []);

  const handleSetShaderAsDefault = useCallback((id: ShaderId) => {
    setShaderSettings((prev) => {
      const current = prev[id] ?? getDefaultShaderParams(id);
      setShaderAsDefault(id, current);
      return prev;
    });
    setCustomDefaultTick((t) => t + 1);
  }, []);

  const handleRestoreFactoryShader = useCallback((id: ShaderId) => {
    const factoryParams = restoreFactoryShaderDefault(id);
    setActiveCustomShaderId(null);
    setShaderId(id);
    setShaderSettings((prev) => {
      const next = { ...prev, [id]: factoryParams };
      clearTimeout(shaderSaveTimerRef.current);
      saveUserShaderPresets(next);
      return next;
    });
    engineRef.current?.setShader(id, factoryParams);
    setCustomDefaultTick((t) => t + 1);
  }, []);

  const handleCreateCustomShader = useCallback(
    (name: string, baseShader: ShaderId, params: ShaderParams) => {
      const safeBase: ShaderId = baseShader in DEFAULT_PER_SHADER_PARAMS ? baseShader : 'dlss5';
      const mergedParams: ShaderParams = {
        ...DEFAULT_PER_SHADER_PARAMS[safeBase],
        ...params,
      };
      const baseLabel = safeBase.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
      const swatch = CUSTOM_SHADER_SWATCHES[customShaders.length % CUSTOM_SHADER_SWATCHES.length];
      const created: CustomShader = {
        id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim() || `Custom Shader ${customShaders.length + 1}`,
        baseShader: safeBase,
        badge: `Custom · ${baseLabel}`,
        swatch,
        params: mergedParams,
        createdAt: Date.now(),
      };
      const next = [...customShaders, created];
      setCustomShaders(next);
      saveCustomShaders(next);
      setActiveCustomShaderId(created.id);
      setShaderId(safeBase);
      setShaderSettings((prev) => ({ ...prev, [safeBase]: mergedParams }));
      engineRef.current?.setShader(safeBase, mergedParams);
      setSaveSettingsStatus(`Saved custom shader "${created.name}" to device.`);
    },
    [customShaders]
  );

  const handleSelectCustomShader = useCallback(
    (id: string) => {
      const found = customShaders.find((c) => c.id === id);
      if (!found) return;
      const safeBase: ShaderId = found.baseShader in DEFAULT_PER_SHADER_PARAMS ? found.baseShader : 'dlss5';
      const mergedParams: ShaderParams = {
        ...DEFAULT_PER_SHADER_PARAMS[safeBase],
        ...found.params,
      };
      setActiveCustomShaderId(found.id);
      setShaderId(safeBase);
      setShaderSettings((prev) => ({ ...prev, [safeBase]: mergedParams }));
      engineRef.current?.setShader(safeBase, mergedParams);
    },
    [customShaders]
  );

  const handleUpdateCustomShader = useCallback((updated: CustomShader) => {
    setCustomShaders((prev) => {
      const next = prev.map((c) => (c.id === updated.id ? { ...updated, params: { ...updated.params } } : c));
      saveCustomShaders(next);
      return next;
    });
    setSaveSettingsStatus(`Updated custom shader "${updated.name}".`);
  }, []);

  const handleDeleteCustomShader = useCallback(
    (id: string) => {
      const target = customShaders.find((c) => c.id === id);
      const next = customShaders.filter((c) => c.id !== id);
      setCustomShaders(next);
      saveCustomShaders(next);
      setActiveCustomShaderId((curr) => (curr === id ? null : curr));
      if (target) {
        setSaveSettingsStatus(`Deleted custom shader "${target.name}".`);
      }
    },
    [customShaders]
  );

  const handleImportStageFile = useCallback(async (file: File) => {
    const engine = engineRef.current;
    if (!engine) return;
    setImportStatus(`Loading stage "${file.name}"...`);
    try {
      const res = await processImportedStageFile(file);
      if (res.type === '3d_mesh') {
        const state = engine.load3DStage(res.object, res.name, res.format);
        setImportedStage({ ...state });
        setImportStatus(`Loaded 3D stage: ${res.name} (.${res.format})`);
      } else {
        const state = engine.loadCustomBackdropTexture(res.texture, res.name);
        setImportedStage({ ...state });
        setImportStatus(`Loaded backdrop stage: ${res.name}`);
      }
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Failed to import stage file.');
    }
  }, []);

  const handleStageTransformChange = useCallback(
    (scale: number, posY: number, rotY: number, posX: number, posZ: number) => {
      engineRef.current?.setStageTransform(scale, posY, rotY, posX, posZ);
      setImportedStage((prev) =>
        prev ? { ...prev, scale, posY, rotY, posX, posZ } : prev
      );
    },
    []
  );

  const handleStageVisibleChange = useCallback((visible: boolean) => {
    engineRef.current?.setStageVisible(visible);
    setImportedStage((prev) => (prev ? { ...prev, visible } : prev));
  }, []);

  const handleStageEffectsChange = useCallback((partial: Partial<StageEffectsConfig>) => {
    const updated = engineRef.current?.setStageEffects(partial);
    setImportedStage((prev) =>
      prev
        ? {
            ...prev,
            effects: updated ?? { ...DEFAULT_STAGE_EFFECTS, ...prev.effects, ...partial },
          }
        : prev
    );
  }, []);

  const handleRemoveStage = useCallback(() => {
    engineRef.current?.removeStage();
    setImportedStage(null);
    setImportStatus('Removed imported stage.');
  }, []);

  const buildCurrentSettingsSnapshot = useCallback((): StudioGlobalSettings => {
    return {
      version: 2,
      bodyProportions: { ...DEFAULT_BODY_PROPORTIONS, ...activeBodyProportions },
      shaderId,
      activeCustomShaderId,
      customShaders,
      shaderSettings,
      backdrop,
      cameraMode: cameraMode === 'vmd' ? 'free360' : cameraMode,
      gazeAtCamera,
      jellyConfig,
      playbackSpeed,
      uiOpacity,
      characterTransform: { ...activeCharacterTransform },
      importedStageState: importedStage,
      lastSavedAt: Date.now(),
    };
  }, [
    activeBodyProportions,
    activeCharacterTransform,
    activeCustomShaderId,
    backdrop,
    cameraMode,
    customShaders,
    gazeAtCamera,
    importedStage,
    jellyConfig,
    playbackSpeed,
    shaderId,
    shaderSettings,
    uiOpacity,
  ]);

  const latestSettingsSnapshotRef = useRef<StudioGlobalSettings>(initialSettings);
  latestSettingsSnapshotRef.current = buildCurrentSettingsSnapshot();

  // Debounced auto-save to browser/phone storage whenever user adjusts any setting (when Auto-Save is ON)
  useEffect(() => {
    if (!hasMountedEngineRef.current || cast.length === 0 || !autoSaveSettings) return;
    clearTimeout(globalSaveTimerRef.current);
    globalSaveTimerRef.current = window.setTimeout(() => {
      saveStudioGlobalSettings(latestSettingsSnapshotRef.current);
    }, 350);
    return () => clearTimeout(globalSaveTimerRef.current);
  }, [
    autoSaveSettings,
    cast.length,
    activeBodyProportions,
    activeCharacterTransform,
    activeCustomShaderId,
    backdrop,
    cameraMode,
    customShaders,
    gazeAtCamera,
    importedStage,
    jellyConfig,
    playbackSpeed,
    shaderId,
    shaderSettings,
    uiOpacity,
  ]);

  // Flush settings immediately when mobile browser backgrounds or closes the tab (when Auto-Save is ON)
  useEffect(() => {
    const flushNow = () => {
      if (hasMountedEngineRef.current && autoSaveRef.current) {
        saveStudioGlobalSettings(latestSettingsSnapshotRef.current);
      }
    };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
    };
  }, []);

  const applySettingsSnapshotToLive = useCallback((restored: StudioGlobalSettings, persistExtras = false) => {
    const engine = engineRef.current;
    const safeShaderId: ShaderId =
      restored.shaderId in DEFAULT_PER_SHADER_PARAMS ? restored.shaderId : 'dlss5';
    const normalizedShaders = normalizeShaderSettingsRecord(restored.shaderSettings);
    const restoredCustom = Array.isArray(restored.customShaders) ? restored.customShaders : [];
    const activeCustom = restored.activeCustomShaderId
      ? restoredCustom.find((c) => c.id === restored.activeCustomShaderId)
      : undefined;
    const mergedJelly: JellyPhysicsConfig = {
      ...DEFAULT_JELLY_CONFIG,
      ...restored.jellyConfig,
      engineMode: normalizeEngineMode(restored.jellyConfig?.engineMode ?? DEFAULT_JELLY_CONFIG.engineMode),
      parts: {
        ...DEFAULT_JELLY_CONFIG.parts,
        ...(restored.jellyConfig?.parts || {}),
      },
    };
    const clampedOpacity = Math.min(0.95, Math.max(0.05, restored.uiOpacity ?? 0.75));
    const safeCamMode: CameraViewMode = restored.cameraMode === 'vmd' ? 'free360' : restored.cameraMode || 'free360';

    setCustomShaders(restoredCustom);
    setActiveCustomShaderId(activeCustom ? activeCustom.id : null);
    setShaderSettings(normalizedShaders);
    setShaderId(activeCustom ? activeCustom.baseShader : safeShaderId);
    setBackdrop(restored.backdrop || 'obsidian');
    setJellyConfig(mergedJelly);
    setPlaybackSpeed(restored.playbackSpeed ?? 1.0);
    setGazeAtCamera(restored.gazeAtCamera !== undefined ? restored.gazeAtCamera : true);
    setCameraMode(safeCamMode);
    setUiOpacity(clampedOpacity);

    if (persistExtras) {
      saveUserShaderPresets(normalizedShaders);
      saveUserJellyConfig(mergedJelly);
      try {
        localStorage.setItem(UI_OPACITY_STORAGE_KEY, String(clampedOpacity));
      } catch {
        // ignore
      }
    }

    if (engine) {
      const applyId = activeCustom ? activeCustom.baseShader : safeShaderId;
      const applyParams = activeCustom
        ? { ...DEFAULT_PER_SHADER_PARAMS[activeCustom.baseShader], ...activeCustom.params }
        : normalizedShaders[safeShaderId];
      engine.setShader(applyId, applyParams);
      engine.setBackdrop(restored.backdrop || 'obsidian');
      engine.jellyConfig = mergedJelly;
      engine.playbackSpeed = restored.playbackSpeed ?? 1.0;
      engine.setGazeAtCamera(restored.gazeAtCamera !== undefined ? restored.gazeAtCamera : true);
      engine.setCameraMode(safeCamMode);
      if (engine.activeCharacterId) {
        engine.setBodyProportions(engine.activeCharacterId, {
          ...DEFAULT_BODY_PROPORTIONS,
          ...restored.bodyProportions,
        });
        engine.setCharacterTransform(
          engine.activeCharacterId,
          restored.characterTransform?.posX ?? 0,
          restored.characterTransform?.posZ ?? 0,
          restored.characterTransform?.rotationY ?? 0
        );
      }
    }
    setCustomDefaultTick((t) => t + 1);
    return restoredCustom.length;
  }, []);

  const handleApplyCurrentChangesToSettings = useCallback(
    async (options: ApplySettingsOptions) => {
      const labels: string[] = [];
      const existing = loadStudioGlobalSettings();
      const next: StudioGlobalSettings = {
        ...existing,
        version: 2,
        lastSavedAt: Date.now(),
      };

      if (options.bodyShape) {
        next.bodyProportions = { ...DEFAULT_BODY_PROPORTIONS, ...activeBodyProportions };
        labels.push('Body Shape');
      }
      if (options.placement) {
        next.characterTransform = { ...activeCharacterTransform };
        labels.push('Position');
      }
      if (options.physics) {
        next.jellyConfig = {
          ...jellyConfig,
          parts: { ...jellyConfig.parts },
        };
        saveUserJellyConfig(next.jellyConfig);
        labels.push('Physics');
      }
      if (options.shaders) {
        let updatedCustomShaders = customShaders;
        if (activeCustomShaderId) {
          updatedCustomShaders = customShaders.map((c) =>
            c.id === activeCustomShaderId
              ? { ...c, baseShader: shaderId, params: { ...shaderSettings[shaderId] } }
              : c
          );
          setCustomShaders(updatedCustomShaders);
        }
        next.shaderId = shaderId;
        next.activeCustomShaderId = activeCustomShaderId;
        next.customShaders = updatedCustomShaders;
        next.shaderSettings = { ...shaderSettings };
        saveUserShaderPresets(shaderSettings);
        setShaderAsDefault(shaderId, shaderSettings[shaderId]);
        saveCustomShaders(updatedCustomShaders);
        setCustomDefaultTick((t) => t + 1);
        labels.push('Shaders');
      }
      if (options.stageAndCamera) {
        next.backdrop = backdrop;
        next.cameraMode = cameraMode === 'vmd' ? 'free360' : cameraMode;
        next.gazeAtCamera = gazeAtCamera;
        next.playbackSpeed = playbackSpeed;
        next.uiOpacity = uiOpacity;
        next.importedStageState = importedStage;
        try {
          localStorage.setItem(UI_OPACITY_STORAGE_KEY, String(uiOpacity));
        } catch {
          // ignore
        }
        labels.push('Stage & Cam');
      }

      if (labels.length === 0 && !options.modelPreset) {
        setSaveSettingsStatus('Pilih sekurang-kurangnya satu pilihan untuk disimpan.');
        return;
      }

      const ok = labels.length > 0 ? saveStudioGlobalSettings(next) : true;

      if (options.modelPreset) {
        const engine = engineRef.current;
        if (engine && activeCharacterId) {
          const modelState = engine.exportCharacterSaveState(activeCharacterId);
          if (modelState) {
            modelState.backdrop = backdrop;
            modelState.shaderId = shaderId;
            modelState.shaderParams = shaderSettings[shaderId];
            modelState.jellyConfig = jellyConfig;
            await saveModelChanges(modelState);
            await refreshSavedModels();
            setSaveStatus(`Applied & saved state for ${modelState.modelName}`);
            labels.push('Model State');
          }
        }
      }

      try {
        if (navigator.storage?.persist) {
          await navigator.storage.persist();
        }
      } catch {
        // ignore storage persist errors
      }

      const timeLabel = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setSaveSettingsStatus(
        ok
          ? `Applied to settings (${timeLabel}): ${labels.join(', ')}.`
          : 'Gagal simpan ke storan browser. Gunakan Export Backup (.json).'
      );
    },
    [
      activeBodyProportions,
      activeCharacterId,
      activeCharacterTransform,
      activeCustomShaderId,
      backdrop,
      cameraMode,
      customShaders,
      gazeAtCamera,
      importedStage,
      jellyConfig,
      playbackSpeed,
      refreshSavedModels,
      shaderId,
      shaderSettings,
      uiOpacity,
    ]
  );

  const handleSaveSettingsToDevice = useCallback(async () => {
    await handleApplyCurrentChangesToSettings({
      bodyShape: true,
      placement: true,
      physics: true,
      shaders: true,
      stageAndCamera: true,
      modelPreset: true,
    });
  }, [handleApplyCurrentChangesToSettings]);

  const handleReloadSavedSettings = useCallback(() => {
    const saved = loadStudioGlobalSettings();
    applySettingsSnapshotToLive(saved, false);
    const timeLabel = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setSaveSettingsStatus(`Dipulihkan semula daripada tetapan yang disimpan (${timeLabel}).`);
  }, [applySettingsSnapshotToLive]);

  const handleExportSettingsFile = useCallback(() => {
    const snapshot = buildCurrentSettingsSnapshot();
    saveStudioGlobalSettings(snapshot);
    exportSettingsToFile(snapshot);
    setSaveSettingsStatus('Backup fail (.json) telah dimuat turun ke storan telefon.');
  }, [buildCurrentSettingsSnapshot]);

  const handleImportSettingsFile = useCallback(
    async (file: File) => {
      try {
        const restored = await importSettingsFromFile(file);
        const customCount = applySettingsSnapshotToLive(restored, true);
        setSaveSettingsStatus(
          `Berjaya pulihkan tetapan daripada "${file.name}" (${customCount} custom shader).`
        );
      } catch (err) {
        setSaveSettingsStatus(
          err instanceof Error ? `Gagal muat backup: ${err.message}` : 'Fail backup .json tidak sah.'
        );
      }
    },
    [applySettingsSnapshotToLive]
  );

  const handleResetAllSettings = useCallback(() => {
    try {
      localStorage.removeItem(STUDIO_SETTINGS_KEY);
      localStorage.removeItem(CUSTOM_SHADERS_STORAGE_KEY);
      localStorage.removeItem(UI_OPACITY_STORAGE_KEY);
    } catch {
      // ignore
    }
    const factoryShaders = createDefaultShaderSettingsMap();
    (['dlss5', 'metallic'] as ShaderId[]).forEach((id) => {
      restoreFactoryShaderDefault(id);
    });
    saveUserShaderPresets(factoryShaders);
    const factoryJelly: JellyPhysicsConfig = {
      ...DEFAULT_JELLY_CONFIG,
      parts: { ...DEFAULT_JELLY_CONFIG.parts },
    };
    saveUserJellyConfig(factoryJelly);

    setCustomShaders([]);
    setActiveCustomShaderId(null);
    setShaderSettings(factoryShaders);
    setShaderId('dlss5');
    setBackdrop('obsidian');
    setJellyConfig(factoryJelly);
    setPlaybackSpeed(1.0);
    setGazeAtCamera(true);
    setCameraMode('free360');
    setUiOpacity(0.75);
    setCustomDefaultTick((t) => t + 1);

    const engine = engineRef.current;
    if (engine) {
      engine.setShader('dlss5', factoryShaders.dlss5);
      engine.setBackdrop('obsidian');
      engine.jellyConfig = factoryJelly;
      engine.playbackSpeed = 1.0;
      engine.setGazeAtCamera(true);
      engine.setCameraMode('free360');
      engine.removeStage();
      setImportedStage(null);
      if (engine.activeCharacterId) {
        engine.setBodyProportions(engine.activeCharacterId, { ...DEFAULT_BODY_PROPORTIONS });
        engine.setCharacterTransform(engine.activeCharacterId, 0, 0, 0);
      }
    }
    setSaveSettingsStatus('Semua tetapan telah ditetapkan semula ke asal (Factory Default).');
  }, []);

  const handleBackdropChange = useCallback((b: StageBackdrop) => {
    setBackdrop(b);
    engineRef.current?.setBackdrop(b);
  }, []);

  const handleBoneOffsetChange = useCallback((boneName: string, offset: BonePoseOffset) => {
    if (!boneName) return;
    setBoneOffsets((prev) => ({ ...prev, [boneName]: offset }));
    engineRef.current?.setBonePoseOffset(boneName, offset);
  }, []);

  const handleApplyPosePreset = useCallback((preset: 'idle' | 'model_pose' | 'hip_sway' | 't_pose') => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setVMDMotion(null);
    engine.isPlaying = false;
    setActiveVMD(null);
    setIsPlaying(false);
    engine.applyPosePreset(preset);
    setBoneOffsets({});
  }, []);

  const handleResetPose = useCallback(() => {
    engineRef.current?.clearPoseOverrides();
    setBoneOffsets({});
  }, []);

  const handleTogglePart = useCallback((partId: string, visible: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPartVisibility(partId, visible);
    setModelParts((prev) => prev.map((p) => (p.id === partId ? { ...p, visible } : p)));
  }, []);

  const handleTogglePartKeyword = useCallback((keyword: 'skirt' | 'shirt', visible: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    const matcher = keyword === 'skirt' ? isSkirtPartName : isShirtPartName;
    const slotParts = engine.activeCharacter?.model.parts || [];
    for (const p of slotParts) {
      if (matcher(p.rawName, p.name)) {
        engine.setPartVisibility(p.id, visible);
      }
    }
    setModelParts((prev) =>
      prev.map((p) => (matcher(p.rawName, p.name) ? { ...p, visible } : p))
    );
  }, []);

  const handleRestoreAllParts = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setAllPartsVisible(true);
    setModelParts((prev) => prev.map((p) => ({ ...p, visible: true })));
  }, []);

  const beginActualRecording = useCallback(
    (quality: VideoExportQuality) => {
      const engine = engineRef.current;
      if (!engine) return;
      const qLabel =
        quality === '1080p_60'
          ? '1080p 60FPS'
          : quality === '1080p_30'
          ? '1080p 30FPS'
          : quality === '720p_60'
          ? '720p 60FPS'
          : '720p 30FPS';
      setExportStatus(`Recording ${qLabel} video + synced audio...`);
      setIsRecording(true);
      stopRecordingRef.current = engine.start60FPSRecording(
        quality,
        (blob, ext) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `mmd-studio-${quality}-${Date.now()}.${ext}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          setExportStatus(`Saved ${qLabel} ${ext.toUpperCase()} (${(blob.size / (1024 * 1024)).toFixed(2)} MB)`);
        },
        (msg) => {
          setIsRecording(false);
          setExportStatus(msg);
        }
      );
    },
    []
  );

  const handleCancelCountdown = useCallback(() => {
    clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = 0;
    setRecordingCountdown(null);
    setExportStatus('Video recording cancelled.');
  }, []);

  const handleStopRecording = useCallback(() => {
    stopRecordingRef.current?.();
    stopRecordingRef.current = null;
    setIsRecording(false);
  }, []);

  const handleToggleRecording = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (isRecording) {
      handleStopRecording();
      return;
    }

    if (recordingCountdown !== null) {
      handleCancelCountdown();
      return;
    }

    const selectedQuality = exportQuality;
    let remaining = 3;
    setRecordingCountdown(remaining);
    clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setRecordingCountdown(remaining);
      } else {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = 0;
        setRecordingCountdown(null);
        beginActualRecording(selectedQuality);
      }
    }, 1000);
  }, [beginActualRecording, exportQuality, handleCancelCountdown, handleStopRecording, isRecording, recordingCountdown]);

  const handleCapturePNG = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const dataUrl = engine.capturePNG(transparentSnapshot);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `mmd-studio-render-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setExportStatus('Saved PNG snapshot to device.');
  }, [transparentSnapshot]);

  const handleDownloadAPKBundle = useCallback(async () => {
    setExportStatus('Compiling offline FreeWebToAPK HTML5 bundle...');
    try {
      const { fileCount } = await downloadFreeWebToAPKBundle();
      setExportStatus(`FreeWebToAPK .ZIP ready (${fileCount} compiled files) — upload directly to FreeWebToAPK.`);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'Failed to package FreeWebToAPK bundle.');
    }
  }, []);

  const handleDownloadSourceZip = useCallback(async () => {
    setExportStatus('Packaging WebFreeAPK-ready .zip + source/ folder...');
    try {
      const { fileCount } = await downloadFullSourceZip();
      setExportStatus(`Source .ZIP ready (${fileCount} files, compiled index.html at root + source/).`);
    } catch {
      setExportStatus('Failed to package source zip.');
    }
  }, []);

  const handleTabChange = useCallback((tab: DockTab) => {
    if (tab === 'ailab') {
      setHasUnseenPatch(false);
    }
    setActiveTab((prev) => {
      if (prev === tab) {
        setDockCollapsed((c) => !c);
      } else {
        setDockCollapsed(false);
      }
      return tab;
    });
  }, []);

  const handleToggleCollapse = useCallback(() => {
    setDockCollapsed((c) => !c);
  }, []);

  const handleToggleMute = useCallback(() => {
    setAudioMuted((prev) => {
      const next = !prev;
      audioSyncManager.setMuted(next);
      return next;
    });
  }, []);

  const handleVolumeChange = useCallback((v: number) => {
    setAudioVolume(v);
    audioSyncManager.setVolume(v);
  }, []);

  const handleClearAudio = useCallback(() => {
    audioSyncManager.clearExternalTrack();
    setAudioTrack(null);
  }, []);

  const handleSelectCharacter = useCallback((id: string) => {
    engineRef.current?.selectCharacter(id);
  }, []);

  const handleRemoveCharacter = useCallback((id: string) => {
    engineRef.current?.removeCharacter(id);
  }, []);

  const handleAddBuiltinModel = useCallback(async (v: 'aria_idol' | 'luna_cyber') => {
    const loaded = engineRef.current?.loadBuiltinModel(v, 'add');
    if (loaded) await tryAutoApplySavedForSlot(loaded.id);
  }, [tryAutoApplySavedForSlot]);

  const handleUploadExtraModelFiles = useCallback(
    (files: FileList | File[]) => handleUploadFiles(files, 'add'),
    [handleUploadFiles]
  );

  const handleBodyProportionsChange = useCallback(
    (p: BodyProportions) => {
      if (activeCharacterId) {
        engineRef.current?.setBodyProportions(activeCharacterId, p);
      }
    },
    [activeCharacterId]
  );

  const handleCharacterTransformChange = useCallback(
    (posX: number, posZ: number, rotationY: number) => {
      if (activeCharacterId) {
        engineRef.current?.setCharacterTransform(activeCharacterId, posX, posZ, rotationY);
      }
    },
    [activeCharacterId]
  );

  const handleSelectBuiltinModel = useCallback(
    async (v: 'aria_idol' | 'luna_cyber') => {
      const loaded = engineRef.current?.loadBuiltinModel(v, importMode);
      setActiveBuiltinModel(v);
      if (loaded) await tryAutoApplySavedForSlot(loaded.id);
    },
    [importMode, tryAutoApplySavedForSlot]
  );

  const handleSelectBuiltinVMD = useCallback((preset: BuiltinMotionPreset) => {
    const vmd = createBuiltinDanceVMD(preset);
    engineRef.current?.setVMDMotion(vmd);
    if (engineRef.current) engineRef.current.isPlaying = true;
    setActiveVMD(vmd);
    setDuration(vmd.duration);
    setIsPlaying(true);
  }, []);

  const handleClearVMD = useCallback(() => {
    engineRef.current?.setVMDMotion(null);
    setActiveVMD(null);
  }, []);

  const handleUploadPrimaryFiles = useCallback((files: FileList | File[]) => handleUploadFiles(files), [handleUploadFiles]);

  const handleTriggerImpulse = useCallback(
    (target: TapJiggleZone) => engineRef.current?.injectImpulseAll(target, 1.35),
    []
  );

  const handleToggleSkeleton = useCallback(() => {
    setShowSkeleton((prev) => {
      const next = !prev;
      engineRef.current?.setShowSkeleton(next);
      return next;
    });
  }, []);

  const handleMorphChange = useCallback((name: string, val: number) => {
    setMorphValues((prev) => ({ ...prev, [name]: val }));
    engineRef.current?.setMorphWeight(name, val);
  }, []);

  const handleToggleTransparentSnapshot = useCallback(() => {
    setTransparentSnapshot((t) => !t);
  }, []);

  const activeBoneOffset = useMemo(
    () => boneOffsets[selectedBone] || { rx: 0, ry: 0, rz: 0 },
    [boneOffsets, selectedBone]
  );

  const formattedVerts = useMemo(
    () => model?.vertexCount.toLocaleString() || '0',
    [model]
  );

  const customizedShaders = useMemo<Record<ShaderId, boolean>>(
    () => ({
      dlss5: isShaderCustomized('dlss5', shaderSettings.dlss5),
      metallic: isShaderCustomized('metallic', shaderSettings.metallic),
    }),
    // customDefaultTick ensures customized badge updates immediately after Set Default / Factory restore
    [shaderSettings, customDefaultTick]
  );

  const customDefaultShaders = useMemo<Record<ShaderId, boolean>>(
    () => ({
      dlss5: hasCustomShaderDefault('dlss5'),
      metallic: hasCustomShaderDefault('metallic'),
    }),
    [customDefaultTick]
  );

  const activeSaveKey = activeSummary?.saveKey || '';
  const hasSavedForActive = Boolean(activeSaveKey && savedModels.some((s) => s.key === activeSaveKey));

  return (
    <div
      className="relative w-full h-[100dvh] bg-[#0b0d12] overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDragActive(false);
        const droppedFiles = await extractDroppedFiles(e.dataTransfer);
        if (droppedFiles.length > 0) {
          setActiveTab('import');
          setDockCollapsed(false);
          handleUploadFiles(droppedFiles);
        }
      }}
    >
      {/* Isolated 3D WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Drag & Drop Overlay */}
      {dragActive && (
        <div className="fixed inset-0 z-40 bg-[#05070c]/15 border-2 border-dashed border-cyan-400 flex flex-col items-center justify-center pointer-events-none neon-ui">
          <FolderOpen className="w-12 h-12 neon-cyan mb-3" />
          <div className="font-display text-xl font-semibold neon-cyan">
            Drop PMX / PMD, VMD Motion, Audio, or ZIP
          </div>
          <div className="text-sm neon-ui opacity-85 mt-1">Instant offline loading with motion-aware jiggle physics</div>
        </div>
      )}

      {/* WebGL Context Lost Banner */}
      {contextLost && (
        <div className="fixed inset-0 z-50 bg-[#05070c]/85 flex flex-col items-center justify-center p-6 text-center neon-ui">
          <div className="font-display text-lg font-semibold neon-pink">WebGL Context Paused</div>
          <p className="text-sm neon-ui opacity-80 mt-1">Restoring 3D viewport cleanly without reloading...</p>
        </div>
      )}

      {/* 3-Second Pre-Recording Countdown Overlay (Only visible to user, never in video) */}
      {recordingCountdown !== null && (
        <div className="fixed inset-0 z-50 bg-[#05070c]/35 backdrop-blur-[2px] flex flex-col items-center justify-center gap-4 pointer-events-auto neon-ui">
          <div className="text-xs uppercase tracking-[0.25em] neon-cyan opacity-90">
            Recording Starts In
          </div>
          <div className="w-24 h-24 rounded-full bg-[#05070c]/75 border-2 border-cyan-400/70 shadow-[0_0_28px_rgba(34,211,238,0.45)] flex items-center justify-center font-display text-5xl font-bold neon-cyan">
            {recordingCountdown}
          </div>
          <button
            type="button"
            onClick={handleCancelCountdown}
            className="min-h-[34px] px-4 rounded-full bg-[#05070c]/70 hover:bg-rose-500/25 border border-white/20 hover:border-rose-400/60 text-xs font-medium text-white/85 hover:text-rose-200"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Full-Screen Recording Mode: ONLY floating moveable red glowing dot + elapsed time (not in footage) */}
      {isRecording && (
        <FloatingRecordingIndicator
          timerRef={floatingRecTimerRef}
          onStopRecording={handleStopRecording}
        />
      )}

      {/* Slim Non-Intrusive Top Bar (hidden during full-screen recording) */}
      {!isRecording && (
        <header
          style={{
            backgroundColor: `rgba(8, 11, 18, ${uiOpacity})`,
            borderColor: `rgba(255, 255, 255, ${(0.06 + uiOpacity * 0.08).toFixed(3)})`,
          }}
          className={`fixed top-0 left-0 right-0 z-30 h-10 px-3 sm:px-4 flex items-center justify-between gap-3 border-b pointer-events-auto text-slate-100 ${
            uiOpacity >= 0.25 ? 'backdrop-blur-md' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-display text-sm font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
              MMD Studio
            </span>
            <span className="hidden sm:inline text-white/25" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-xs text-slate-300 truncate max-w-[180px]">
              {model?.name || 'Loading...'}
            </span>
            {cast.length > 1 && (
              <span className="hidden md:inline text-xs text-slate-400 font-mono-tabular whitespace-nowrap shrink-0">
                · {cast.length} models
              </span>
            )}
            <span className="text-white/25" aria-hidden="true">·</span>
            <span ref={fpsTextRef} className="font-mono-tabular text-[11px] text-cyan-300/90 whitespace-nowrap shrink-0">
              60 FPS
            </span>
            <span className="hidden lg:inline font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap shrink-0">
              · {model?.bones.length || 0}b · {formattedVerts}v
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={handleToggleGazeAtCamera}
              className={`h-7 px-2 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                gazeAtCamera
                  ? 'bg-cyan-500/18 hover:bg-cyan-500/28 border-cyan-400/40 text-cyan-200'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-400'
              }`}
              title="Toggle Head/Gaze Lock toward camera"
            >
              <Eye className="w-3 h-3" />
              <span className="hidden sm:inline">Gaze</span>
            </button>
            <div ref={opacityMenuRef} className="relative">
              <button
                onClick={() => setShowOpacityMenu((o) => !o)}
                className={`h-7 px-2 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  showOpacityMenu
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-white/6 hover:bg-white/12 border-white/12 text-slate-200'
                }`}
                title="Adjust UI panel background opacity"
              >
                <SlidersHorizontal className="w-3 h-3 text-cyan-300" />
                <span className="font-mono-tabular">{Math.round(uiOpacity * 100)}%</span>
              </button>
              {showOpacityMenu && (
                <div className="absolute right-0 top-9 w-52 p-2.5 rounded-xl bg-[#090d16]/92 backdrop-blur-md border border-white/15 shadow-2xl space-y-1.5 z-40">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-200">UI Opacity</span>
                    <span className="font-mono-tabular text-cyan-300">{Math.round(uiOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.05}
                    value={uiOpacity}
                    onChange={(e) => handleUiOpacityChange(parseFloat(e.target.value))}
                    className="studio-slider w-full"
                  />
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    {[
                      { label: 'Glass', v: 0.15 },
                      { label: 'Soft', v: 0.45 },
                      { label: 'Clear', v: 0.75 },
                      { label: 'Solid', v: 0.95 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        onClick={() => handleUiOpacityChange(p.v)}
                        className={`flex-1 h-6 rounded text-[10px] font-medium border ${
                          Math.abs(uiOpacity - p.v) < 0.04
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                            : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => setZenMode((z) => !z)}
              className="h-7 px-2.5 rounded-md bg-white/8 hover:bg-white/14 border border-white/12 text-[11px] font-medium text-slate-200 flex items-center gap-1 whitespace-nowrap transition-colors"
              title="Hide all interface overlays"
            >
              {zenMode ? <Eye className="w-3 h-3 text-cyan-300" /> : <EyeOff className="w-3 h-3 text-slate-300" />}
              <span>{zenMode ? 'Show UI' : 'Zen'}</span>
            </button>
          </div>
        </header>
      )}

      {/* Subtle Free View Tap-to-Jiggle Feedback Ripple (zero-re-render persistent DOM node) */}
      <div
        ref={tapFeedbackRef}
        className={`fixed left-0 top-0 z-30 pointer-events-none select-none opacity-0 transition-opacity duration-150 will-change-transform ${
          isRecording ? 'hidden' : ''
        }`}
      >
        <span ref={tapRingRef} className="block w-9 h-9 rounded-full border-2 border-rose-400" />
        <span
          ref={tapLabelRef}
          className="absolute left-1/2 -top-5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#070a12]/80 border border-rose-400/50 text-rose-200 text-[10px] font-medium whitespace-nowrap shadow-md"
        />
      </div>

      {/* Cute Animated Reactive AI Physics Coach Popup */}
      {!isRecording && (
        <PhysicsCoachPopup
          popup={coachPopup}
          onDismiss={dismissCoachPopup}
          onOpenAILab={handleOpenAILab}
          onCopyPatch={
            aiResult
              ? () => copyTextToClipboard(aiResult.developerPatchPrompt)
              : undefined
          }
        />
      )}

      {/* Multi-Axis Auto-Centering Jiggle Test Rig: X, Y, 360°X, 360°Y, & Combined 2D XY Pad */}
      {!isRecording && cameraMode === 'free360' && (
        <MultiAxisTestRig
          ref={multiAxisRigRef}
          mode={rigMode}
          onModeChange={handleRigModeChange}
          onInput={(nx, ny, dragging) => {
            engineRef.current?.setFreeViewRigInput(nx, ny, dragging);
          }}
          onRecenter={() => {
            engineRef.current?.recenterFreeViewModel();
          }}
          onStartSweep={handleStartSweep}
          onStopSweep={handleStopSweep}
          sweepActive={sweepState.active}
          sweepProgress={sweepState.progress}
          sweepLabel={sweepState.label}
          coveragePct={telemetrySummary.overallCoveragePct}
          hasPendingPatch={hasUnseenPatch && Boolean(aiResult)}
          onOpenAILab={handleOpenAILab}
          uiOpacity={uiOpacity}
          zenMode={zenMode}
          dockCollapsed={dockCollapsed}
        />
      )}

      {/* Floating Moveable Play/Pause only in Zen mode (otherwise play/pause is in the slim bottom bar) */}
      {!isRecording && zenMode && (
        <FloatingFreeViewPause isPlaying={isPlaying} onTogglePlay={handleTogglePlay} />
      )}

      {/* Collapsible Bottom Studio Dock (kept mounted inside hidden wrapper during recording to preserve tab state) */}
      {!zenMode && (
        <div className={isRecording ? 'hidden' : 'contents'}>
          <StudioDock
          activeTab={activeTab}
          onTabChange={handleTabChange}
          collapsed={dockCollapsed}
          onToggleCollapse={handleToggleCollapse}
          isPlaying={isPlaying}
          onTogglePlay={handleTogglePlay}
          currentTime={0}
          duration={duration}
          onSeek={handleSeek}
          timelineTimeRef={timelineTimeRef}
          timelineSliderRef={timelineSliderRef}
          isScrubbingTimelineRef={isScrubbingTimelineRef}
          playbackSpeed={playbackSpeed}
          onSpeedChange={handleSpeedChange}
          cameraMode={cameraMode}
          hasVMDCamera={Boolean(activeVMD?.hasCamera)}
          onCameraModeChange={handleCameraModeChange}
          autoOrbit360={autoOrbit360}
          onToggleAutoOrbit360={handleToggleAutoOrbit360}
          onSelectCameraPreset={handleSelectCameraPreset}
          onResetCamera={handleResetCamera}
          audioTrack={audioTrack}
          audioMuted={audioMuted}
          onToggleMute={handleToggleMute}
          audioVolume={audioVolume}
          onVolumeChange={handleVolumeChange}
          onClearAudio={handleClearAudio}
          model={model}
          cast={cast}
          activeCharacterId={activeCharacterId}
          onSelectCharacter={handleSelectCharacter}
          onRemoveCharacter={handleRemoveCharacter}
          importMode={importMode}
          onImportModeChange={setImportMode}
          onAddBuiltinModel={handleAddBuiltinModel}
          onUploadExtraModelFiles={handleUploadExtraModelFiles}
          bodyProportions={activeBodyProportions}
          onBodyProportionsChange={handleBodyProportionsChange}
          characterTransform={activeCharacterTransform}
          onCharacterTransformChange={handleCharacterTransformChange}
          parts={modelParts}
          onTogglePart={handleTogglePart}
          onTogglePartKeyword={handleTogglePartKeyword}
          onRestoreAllParts={handleRestoreAllParts}
          activeBuiltinModel={activeBuiltinModel}
          onSelectBuiltinModel={handleSelectBuiltinModel}
          activeVMD={activeVMD}
          onSelectBuiltinVMD={handleSelectBuiltinVMD}
          onClearVMD={handleClearVMD}
          onUploadFiles={handleUploadPrimaryFiles}
          importStatus={importStatus}
          cachedAssets={cachedAssets}
          onLoadCachedAsset={handleLoadCachedAsset}
          onDeleteCachedAsset={handleDeleteCachedAsset}
          savedModels={savedModels}
          hasSavedForActive={hasSavedForActive}
          activeSaveKey={activeSaveKey}
          saveStatus={saveStatus}
          onSaveModelChanges={handleSaveModelChanges}
          onApplySavedChanges={handleApplySavedChanges}
          onDeleteSavedChanges={handleDeleteSavedChanges}
          onExportPMX={handleExportPMX}
          jellyConfig={jellyConfig}
          onJellyChange={handleJellyChange}
          onTriggerImpulse={handleTriggerImpulse}
          shaderId={shaderId}
          shaderParams={shaderSettings[shaderId]}
          customizedShaders={customizedShaders}
          customDefaultShaders={customDefaultShaders}
          onSelectShader={handleSelectShader}
          onShaderChange={handleShaderChange}
          onResetShader={handleResetShader}
          onSetShaderAsDefault={handleSetShaderAsDefault}
          onRestoreFactoryShader={handleRestoreFactoryShader}
          backdrop={backdrop}
          onBackdropChange={handleBackdropChange}
          showSkeleton={showSkeleton}
          onToggleSkeleton={handleToggleSkeleton}
          selectedBone={selectedBone}
          onSelectBone={setSelectedBone}
          boneOffset={activeBoneOffset}
          onBoneOffsetChange={handleBoneOffsetChange}
          onApplyPosePreset={handleApplyPosePreset}
          onResetPose={handleResetPose}
          morphValues={morphValues}
          onMorphChange={handleMorphChange}
          exportQuality={exportQuality}
          onExportQualityChange={setExportQuality}
          isRecording={isRecording}
          recordingTimerRef={recordingTimerRef}
          onToggleRecording={handleToggleRecording}
          transparentSnapshot={transparentSnapshot}
          onToggleTransparentSnapshot={handleToggleTransparentSnapshot}
          onCapturePNG={handleCapturePNG}
          onDownloadAPKBundle={handleDownloadAPKBundle}
          onDownloadSourceZip={handleDownloadSourceZip}
          exportStatus={exportStatus}
          gazeAtCamera={gazeAtCamera}
          onToggleGazeAtCamera={handleToggleGazeAtCamera}
          onUploadCameraVMD={handleUploadCameraVMD}
          uiOpacity={uiOpacity}
          onUiOpacityChange={handleUiOpacityChange}
          customShaders={customShaders}
          activeCustomShaderId={activeCustomShaderId}
          onSelectCustomShader={handleSelectCustomShader}
          onCreateCustomShader={handleCreateCustomShader}
          onUpdateCustomShader={handleUpdateCustomShader}
          onDeleteCustomShader={handleDeleteCustomShader}
          importedStage={importedStage}
          onImportStage={handleImportStageFile}
          onStageTransformChange={handleStageTransformChange}
          onStageVisibleChange={handleStageVisibleChange}
          onStageEffectsChange={handleStageEffectsChange}
          onRemoveStage={handleRemoveStage}
          onSaveSettingsToDevice={handleSaveSettingsToDevice}
          onApplyCurrentChangesToSettings={handleApplyCurrentChangesToSettings}
          onReloadSavedSettings={handleReloadSavedSettings}
          autoSaveSettings={autoSaveSettings}
          onToggleAutoSaveSettings={handleToggleAutoSaveSettings}
          onExportSettingsFile={handleExportSettingsFile}
          onImportSettingsFile={handleImportSettingsFile}
          onResetAllSettings={handleResetAllSettings}
          saveSettingsStatus={saveSettingsStatus}
          hasAiPatchReady={hasUnseenPatch && Boolean(aiResult)}
          aiLabContent={
            <PhysicsAILabPanel
              activeModelName={model?.name || 'Active Model'}
              rigMode={rigMode}
              onSelectRigMode={(m) => {
                setCameraMode('free360');
                engineRef.current?.setCameraMode('free360');
                handleRigModeChange(m);
              }}
              telemetry={telemetrySummary}
              liveAlertsEnabled={liveAlertsEnabled}
              onToggleLiveAlerts={handleToggleLiveAlerts}
              autoAnalyzeAfterSweep={autoAnalyzeAfterSweep}
              onToggleAutoAnalyzeAfterSweep={() => setAutoAnalyzeAfterSweep((s) => !s)}
              sweepActive={sweepState.active}
              sweepProgress={sweepState.progress}
              sweepLabel={sweepState.label}
              onStartSweep={handleStartSweep}
              onStopSweep={handleStopSweep}
              onResetTelemetry={() => {
                engineRef.current?.resetPhysicsTelemetry();
                setAiError(null);
              }}
              userNote={aiUserNote}
              onUserNoteChange={setAiUserNote}
              includeSnapshot={aiIncludeSnapshot}
              onToggleIncludeSnapshot={() => setAiIncludeSnapshot((s) => !s)}
              analyzing={aiAnalyzing}
              analysisError={aiError}
              onRunGeminiAnalysis={() => void handleRunGeminiAnalysis()}
              onRunLocalAudit={handleRunLocalAudit}
              currentResult={aiResult}
              history={aiHistory}
              onSelectHistory={setAiResult}
              currentJellyConfig={jellyConfig}
              canRevertTune={canRevertTune}
              onApplyLiveTune={handleApplyLiveTune}
              onRevertLiveTune={handleRevertLiveTune}
              onCopyPatchText={copyTextToClipboard}
            />
          }
          />
        </div>
      )}
    </div>
  );
}
