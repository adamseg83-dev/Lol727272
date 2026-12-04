import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Box,
  Camera,
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  Flame,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Lock,
  Minus,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  User,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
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
  ImportedAudioTrack,
  ImportedStageState,
  JellyPhysicsConfig,
  JigglePartToggles,
  LoadedMMDModel,
  ModelPartInfo,
  ParsedVMD,
  SavedModelState,
  SceneCharacterSummary,
  ShaderId,
  ShaderParams,
  StageBackdrop,
  StageEffectsConfig,
  TapJiggleZone,
  VideoExportQuality,
} from '../types';
import { DEFAULT_BODY_PROPORTIONS, SHADER_PRESETS } from '../mmd/ShaderLibrary';
import { DEFAULT_JELLY_CONFIG_FACTORY, DEFAULT_JIGGLE_PART_TOGGLES } from '../mmd/JellyJiggleEngine';
import { DEFAULT_STAGE_EFFECTS } from '../mmd/StageEffects';
import {
  isShirtPartName,
  isSkirtPartName,
  translateMMDName,
} from '../mmd/AutoTranslator';

interface StudioDockProps {
  activeTab: DockTab;
  onTabChange: (tab: DockTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;

  // Playback & timeline
  isPlaying: boolean;
  onTogglePlay: () => void;
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  timelineTimeRef?: React.RefObject<HTMLSpanElement | null>;
  timelineSliderRef?: React.RefObject<HTMLInputElement | null>;
  isScrubbingTimelineRef?: React.MutableRefObject<boolean>;
  playbackSpeed: number;
  onSpeedChange: (speed: number) => void;
  cameraMode: CameraViewMode;
  hasVMDCamera: boolean;
  onCameraModeChange: (mode: CameraViewMode) => void;
  autoOrbit360: boolean;
  onToggleAutoOrbit360: () => void;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  onResetCamera: () => void;

  // Audio
  audioTrack: ImportedAudioTrack | null;
  audioMuted: boolean;
  onToggleMute: () => void;
  audioVolume: number;
  onVolumeChange: (v: number) => void;
  onClearAudio: () => void;

  // Multi-Model Scene Cast & Import
  model: LoadedMMDModel | null;
  cast: SceneCharacterSummary[];
  activeCharacterId: string;
  onSelectCharacter: (id: string) => void;
  onRemoveCharacter: (id: string) => void;
  importMode: 'replace' | 'add';
  onImportModeChange: (mode: 'replace' | 'add') => void;
  onAddBuiltinModel: (v: 'aria_idol' | 'luna_cyber') => void;
  onUploadExtraModelFiles: (files: FileList | File[]) => void;

  // Model Proportions, Transform & Parts
  bodyProportions: BodyProportions;
  onBodyProportionsChange: (p: BodyProportions) => void;
  characterTransform: { posX: number; posZ: number; rotationY: number };
  onCharacterTransformChange: (posX: number, posZ: number, rotationY: number) => void;
  parts: ModelPartInfo[];
  onTogglePart: (partId: string, visible: boolean) => void;
  onTogglePartKeyword: (keyword: 'skirt' | 'shirt', visible: boolean) => void;
  onRestoreAllParts: () => void;

  activeBuiltinModel: 'aria_idol' | 'luna_cyber' | 'custom';
  onSelectBuiltinModel: (v: 'aria_idol' | 'luna_cyber') => void;
  activeVMD: ParsedVMD | null;
  onSelectBuiltinVMD: (preset: BuiltinMotionPreset) => void;
  onClearVMD: () => void;
  onUploadFiles: (files: FileList | File[]) => void;
  importStatus: string;
  cachedAssets: CachedAssetEntry[];
  onLoadCachedAsset: (entry: CachedAssetEntry) => void;
  onDeleteCachedAsset: (id: string) => void;

  // Save Changes on Models
  savedModels: SavedModelState[];
  hasSavedForActive: boolean;
  activeSaveKey: string;
  saveStatus: string;
  onSaveModelChanges: () => void;
  onApplySavedChanges: (key: string) => void;
  onDeleteSavedChanges: (key: string) => void;
  onExportPMX: () => void;

  // Physics
  jellyConfig: JellyPhysicsConfig;
  onJellyChange: (cfg: JellyPhysicsConfig) => void;
  onTriggerImpulse: (target: TapJiggleZone) => void;

  // Shaders & Stage
  shaderId: ShaderId;
  shaderParams: ShaderParams;
  customizedShaders: Record<ShaderId, boolean>;
  customDefaultShaders: Record<ShaderId, boolean>;
  onSelectShader: (id: ShaderId) => void;
  onShaderChange: (id: ShaderId, params: ShaderParams) => void;
  onResetShader: (id: ShaderId) => void;
  onSetShaderAsDefault: (id: ShaderId) => void;
  onRestoreFactoryShader: (id: ShaderId) => void;
  backdrop: StageBackdrop;
  onBackdropChange: (b: StageBackdrop) => void;

  // Pose & Bone Editor
  showSkeleton: boolean;
  onToggleSkeleton: () => void;
  selectedBone: string;
  onSelectBone: (boneName: string) => void;
  boneOffset: BonePoseOffset;
  onBoneOffsetChange: (boneName: string, offset: BonePoseOffset) => void;
  onApplyPosePreset: (preset: 'idle' | 'model_pose' | 'hip_sway' | 't_pose') => void;
  onResetPose: () => void;
  morphValues: Record<string, number>;
  onMorphChange: (name: string, val: number) => void;

  // Export & APK
  exportQuality: VideoExportQuality;
  onExportQualityChange: (q: VideoExportQuality) => void;
  isRecording: boolean;
  recordingTimerRef?: React.RefObject<HTMLSpanElement | null>;
  onToggleRecording: () => void;
  transparentSnapshot: boolean;
  onToggleTransparentSnapshot: () => void;
  onCapturePNG: () => void;
  onDownloadAPKBundle: () => void;
  onDownloadSourceZip: () => void;
  exportStatus: string;
  gazeAtCamera: boolean;
  onToggleGazeAtCamera: () => void;
  onUploadCameraVMD?: (files: FileList | File[]) => void;
  uiOpacity: number;
  onUiOpacityChange: (v: number) => void;

  // Custom Shaders
  customShaders?: CustomShader[];
  activeCustomShaderId?: string | null;
  onSelectCustomShader?: (id: string) => void;
  onCreateCustomShader?: (name: string, baseShader: ShaderId, params: ShaderParams) => void;
  onUpdateCustomShader?: (shader: CustomShader) => void;
  onDeleteCustomShader?: (id: string) => void;

  // Imported Stages
  importedStage?: ImportedStageState | null;
  onImportStage?: (file: File) => void;
  onStageTransformChange?: (scale: number, posY: number, rotY: number, posX: number, posZ: number) => void;
  onStageVisibleChange?: (visible: boolean) => void;
  onStageEffectsChange?: (partial: Partial<StageEffectsConfig>) => void;
  onRemoveStage?: () => void;

  // Phone Storage & Settings Backup
  onSaveSettingsToDevice?: () => void;
  onApplyCurrentChangesToSettings?: (options: ApplySettingsOptions) => void | Promise<void>;
  onReloadSavedSettings?: () => void;
  autoSaveSettings?: boolean;
  onToggleAutoSaveSettings?: () => void;
  onExportSettingsFile?: () => void;
  onImportSettingsFile?: (file: File) => void;
  onResetAllSettings?: () => void;
  saveSettingsStatus?: string;
  aiLabContent?: React.ReactNode;
  hasAiPatchReady?: boolean;
}

type ImportSubTab = 'models' | 'motion' | 'stages' | 'library';
type PhysicsSubTab = 'quick' | 'tune';
type EditorSubTab = 'shape' | 'outfit' | 'stage' | 'pose' | 'save';

const STAGE_OUTLINE_SWATCHES = [
  { hex: '#22d3ee', label: 'Cyan' },
  { hex: '#f97316', label: 'Fire Orange' },
  { hex: '#f43f5e', label: 'Neon Rose' },
  { hex: '#a855f7', label: 'Violet' },
  { hex: '#22c55e', label: 'Emerald' },
  { hex: '#facc15', label: 'Gold' },
  { hex: '#ffffff', label: 'White' },
];

const TAB_ITEMS: { id: DockTab; label: string; icon: React.ReactNode }[] = [
  { id: 'import', label: 'Import', icon: <FolderOpen className="w-3.5 h-3.5" /> },
  { id: 'physics', label: 'Physics', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'ailab', label: 'AI Lab', icon: <Bot className="w-3.5 h-3.5" /> },
  { id: 'shaders', label: 'Shaders', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'editor', label: 'Editor', icon: <User className="w-3.5 h-3.5" /> },
  { id: 'export', label: 'Export', icon: <Download className="w-3.5 h-3.5" /> },
];

const TAB_TITLES: Record<DockTab, string> = {
  import: 'Assets & Stage',
  physics: 'Jiggle Physics',
  ailab: 'AI Physics Lab',
  shaders: 'Shaders & Light',
  editor: 'Model & Stage',
  export: 'Export & Render',
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const StudioDock: React.FC<StudioDockProps> = React.memo((props) => {
  const {
    activeTab,
    onTabChange,
    collapsed,
    onToggleCollapse,
    isPlaying,
    onTogglePlay,
    currentTime,
    duration,
    onSeek,
    timelineTimeRef,
    timelineSliderRef,
    isScrubbingTimelineRef,
    playbackSpeed,
    onSpeedChange,
    cameraMode,
    hasVMDCamera,
    onCameraModeChange,
    autoOrbit360,
    onToggleAutoOrbit360,
    onSelectCameraPreset,
    onResetCamera,
    audioTrack,
    audioMuted,
    onToggleMute,
    audioVolume,
    onVolumeChange,
    onClearAudio,
    model,
    cast,
    activeCharacterId,
    onSelectCharacter,
    onRemoveCharacter,
    importMode,
    onImportModeChange,
    onAddBuiltinModel,
    onUploadExtraModelFiles,
    bodyProportions,
    onBodyProportionsChange,
    characterTransform,
    onCharacterTransformChange,
    parts,
    onTogglePart,
    onTogglePartKeyword,
    onRestoreAllParts,
    activeBuiltinModel,
    onSelectBuiltinModel,
    activeVMD,
    onSelectBuiltinVMD,
    onClearVMD,
    onUploadFiles,
    importStatus,
    cachedAssets,
    onLoadCachedAsset,
    onDeleteCachedAsset,
    savedModels,
    hasSavedForActive,
    activeSaveKey,
    saveStatus,
    onSaveModelChanges,
    onApplySavedChanges,
    onDeleteSavedChanges,
    onExportPMX,
    jellyConfig,
    onJellyChange,
    onTriggerImpulse,
    shaderId,
    shaderParams,
    customizedShaders,
    customDefaultShaders,
    onSelectShader,
    onShaderChange,
    onResetShader,
    onRestoreFactoryShader,
    backdrop,
    onBackdropChange,
    showSkeleton,
    onToggleSkeleton,
    selectedBone,
    onSelectBone,
    boneOffset,
    onBoneOffsetChange,
    onApplyPosePreset,
    onResetPose,
    morphValues,
    onMorphChange,
    exportQuality,
    onExportQualityChange,
    isRecording,
    recordingTimerRef,
    onToggleRecording,
    transparentSnapshot,
    onToggleTransparentSnapshot,
    onCapturePNG,
    onDownloadAPKBundle,
    onDownloadSourceZip,
    exportStatus,
    onUploadCameraVMD,
    uiOpacity,
    onUiOpacityChange,
    customShaders = [],
    activeCustomShaderId = null,
    onSelectCustomShader,
    onCreateCustomShader,
    onUpdateCustomShader,
    onDeleteCustomShader,
    importedStage = null,
    onImportStage,
    onStageTransformChange,
    onStageVisibleChange,
    onStageEffectsChange,
    onRemoveStage,
    onSaveSettingsToDevice,
    onApplyCurrentChangesToSettings,
    onReloadSavedSettings,
    autoSaveSettings = true,
    onToggleAutoSaveSettings,
    onExportSettingsFile,
    onImportSettingsFile,
    onResetAllSettings,
    saveSettingsStatus = '',
    aiLabContent,
    hasAiPatchReady = false,
  } = props;

  const [importSubTab, setImportSubTab] = useState<ImportSubTab>('models');
  const [physicsSubTab, setPhysicsSubTab] = useState<PhysicsSubTab>('quick');
  const [editorSubTab, setEditorSubTab] = useState<EditorSubTab>('shape');
  const [showMorphs, setShowMorphs] = useState(false);

  // Per-section scroll-safe locks against accidental touch dragging
  const [chestLocked, setChestLocked] = useState(true);
  const [hipLocked, setHipLocked] = useState(true);
  const [assUpLocked, setAssUpLocked] = useState(true);
  const [swayLocked, setSwayLocked] = useState(true);
  const [shaderControlsLocked, setShaderControlsLocked] = useState(true);
  const [shapeLocked, setShapeLocked] = useState(true);
  const [poseLocked, setPoseLocked] = useState(true);
  const [morphsLocked, setMorphsLocked] = useState(true);
  const [stageTransformLocked, setStageTransformLocked] = useState(false);
  const [stageFxLocked, setStageFxLocked] = useState(false);

  const anySliderUnlocked =
    !chestLocked ||
    !hipLocked ||
    !assUpLocked ||
    !swayLocked ||
    !shaderControlsLocked ||
    !shapeLocked ||
    !poseLocked ||
    !morphsLocked;

  const toggleAllSliderLocks = () => {
    const nextLocked = anySliderUnlocked;
    setChestLocked(nextLocked);
    setHipLocked(nextLocked);
    setAssUpLocked(nextLocked);
    setSwayLocked(nextLocked);
    setShaderControlsLocked(nextLocked);
    setShapeLocked(nextLocked);
    setPoseLocked(nextLocked);
    setMorphsLocked(nextLocked);
  };

  const [showCreateShaderModal, setShowCreateShaderModal] = useState(false);
  const [newShaderName, setNewShaderName] = useState('');
  const [newShaderBase, setNewShaderBase] = useState<ShaderId>('dlss5');
  const stageFileInputRef = useRef<HTMLInputElement | null>(null);
  const settingsFileInputRef = useRef<HTMLInputElement | null>(null);

  // Selective "Apply Current Changes to Settings" state
  const [showQuickApply, setShowQuickApply] = useState(false);
  const [applyJustSaved, setApplyJustSaved] = useState(false);
  const applyFlashTimerRef = useRef<number>(0);
  const [applyOptions, setApplyOptions] = useState<ApplySettingsOptions>({
    bodyShape: true,
    placement: true,
    physics: true,
    shaders: true,
    stageAndCamera: true,
    modelPreset: true,
  });

  useEffect(() => {
    return () => clearTimeout(applyFlashTimerRef.current);
  }, []);

  const triggerApplyFlash = () => {
    setApplyJustSaved(true);
    clearTimeout(applyFlashTimerRef.current);
    applyFlashTimerRef.current = window.setTimeout(() => setApplyJustSaved(false), 1800);
  };

  const applyOptionItems: { key: keyof ApplySettingsOptions; label: string; hint: string }[] = [
    { key: 'bodyShape', label: 'Body Shape', hint: 'Saiz badan & Arm Clearance' },
    { key: 'placement', label: 'Position', hint: 'Posisi X/Z & Turn Angle' },
    { key: 'physics', label: 'Physics', hint: 'Tetapan jiggle & bahagian aktif' },
    { key: 'shaders', label: 'Shaders', hint: 'Shader aktif, slider & custom' },
    { key: 'stageAndCamera', label: 'Stage & Cam', hint: 'Backdrop, cam, gaze & UI' },
    { key: 'modelPreset', label: 'Model State', hint: 'Outfit, pose & morphs' },
  ];

  const selectedApplyCount = applyOptionItems.filter((item) => applyOptions[item.key]).length;

  const handleRunSelectiveApply = async () => {
    if (onApplyCurrentChangesToSettings) {
      await onApplyCurrentChangesToSettings(applyOptions);
    } else {
      onSaveSettingsToDevice?.();
    }
    triggerApplyFlash();
  };

  const renderApplyOptionsGrid = () => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="text-slate-300 font-medium">
          Pilih bahagian untuk simpan ({selectedApplyCount}/{applyOptionItems.length})
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setApplyOptions({
                bodyShape: true,
                placement: true,
                physics: true,
                shaders: true,
                stageAndCamera: true,
                modelPreset: true,
              })
            }
            className="text-cyan-300 hover:underline"
          >
            All
          </button>
          <span className="text-white/20">·</span>
          <button
            type="button"
            onClick={() =>
              setApplyOptions({
                bodyShape: false,
                placement: false,
                physics: false,
                shaders: false,
                stageAndCamera: false,
                modelPreset: false,
              })
            }
            className="text-slate-400 hover:text-white"
          >
            None
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1">
        {applyOptionItems.map((item) => {
          const checked = applyOptions[item.key];
          return (
            <button
              key={item.key}
              type="button"
              title={item.hint}
              onClick={() =>
                setApplyOptions((prev) => ({
                  ...prev,
                  [item.key]: !prev[item.key],
                }))
              }
              className={`px-2 py-1 rounded-md border text-left transition-colors flex items-start justify-between gap-1 ${
                checked
                  ? 'bg-cyan-500/18 border-cyan-400/50 text-cyan-100'
                  : 'bg-white/[0.02] border-white/10 text-slate-500 hover:text-slate-300'
              }`}
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-medium leading-tight truncate">{item.label}</div>
                <div className="text-[8.5px] leading-tight opacity-75 truncate">{item.hint}</div>
              </div>
              {checked ? (
                <Check className="w-3 h-3 shrink-0 mt-0.5 text-cyan-300" />
              ) : (
                <Minus className="w-3 h-3 shrink-0 mt-0.5" />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5 pt-0.5">
        <button
          type="button"
          disabled={selectedApplyCount === 0}
          onClick={handleRunSelectiveApply}
          className={`flex-1 h-7 rounded-md border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
            selectedApplyCount === 0
              ? 'bg-white/[0.02] border-white/10 text-slate-500 cursor-not-allowed'
              : applyJustSaved
              ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200'
              : 'bg-cyan-500/22 hover:bg-cyan-500/32 border-cyan-400/55 text-cyan-100'
          }`}
        >
          {applyJustSaved ? <Check className="w-3 h-3" /> : <Save className="w-3 h-3" />}
          <span>{applyJustSaved ? 'Applied to Settings!' : 'Apply Current Changes'}</span>
        </button>
        {onReloadSavedSettings && (
          <button
            type="button"
            onClick={onReloadSavedSettings}
            title="Pulihkan semula ke tetapan terakhir yang disimpan (Undo unsaved changes)"
            className="h-7 px-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/12 text-slate-200 text-[10px] font-medium flex items-center gap-1 shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Reload</span>
          </button>
        )}
      </div>
    </div>
  );

  const [boneQuery, setBoneQuery] = useState('');
  const [partQuery, setPartQuery] = useState('');
  const [visitedTabs, setVisitedTabs] = useState<Record<DockTab, boolean>>(() => ({
    import: activeTab === 'import',
    physics: activeTab === 'physics',
    ailab: activeTab === 'ailab',
    shaders: activeTab === 'shaders',
    editor: activeTab === 'editor',
    export: activeTab === 'export',
  }));

  useEffect(() => {
    if (!collapsed) {
      setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
    }
  }, [activeTab, collapsed]);

  const translatedBones = useMemo(() => {
    const list = model?.boneNames || [];
    return list.map((raw, idx) => ({
      raw,
      en: translateMMDName(raw, 'Bone', idx + 1),
    }));
  }, [model]);

  const filteredBones = useMemo(() => {
    if (!boneQuery.trim()) return translatedBones.slice(0, 36);
    const q = boneQuery.toLowerCase();
    return translatedBones
      .filter((b) => b.en.toLowerCase().includes(q) || b.raw.toLowerCase().includes(q))
      .slice(0, 36);
  }, [translatedBones, boneQuery]);

  const filteredParts = useMemo(() => {
    if (!partQuery.trim()) return parts;
    const q = partQuery.toLowerCase();
    return parts.filter(
      (p) => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
    );
  }, [parts, partQuery]);

  const selectedBoneLabel = useMemo(() => {
    if (!selectedBone) return 'Select bone';
    return translateMMDName(selectedBone, 'Bone');
  }, [selectedBone]);

  const skirtParts = useMemo(
    () => parts.filter((p) => isSkirtPartName(p.rawName, p.name)),
    [parts]
  );
  const shirtParts = useMemo(
    () => parts.filter((p) => isShirtPartName(p.rawName, p.name)),
    [parts]
  );
  const hasVisibleSkirt = skirtParts.some((p) => p.visible);
  const hasVisibleShirt = shirtParts.some((p) => p.visible);

  // Shared Transport Controls (used inside slim bottom bar on both desktop & mobile)
  const renderTransport = (compactMobile: boolean) => (
    <div className="flex items-center gap-1.5 min-w-0 flex-1">
      <button
        onClick={onTogglePlay}
        aria-label={isPlaying ? 'Pause' : 'Play'}
        className="w-8 h-8 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/45 text-cyan-200 flex items-center justify-center transition-colors shrink-0"
      >
        {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-[70px] flex items-center gap-1.5">
        <span ref={timelineTimeRef} className="font-mono-tabular text-[10px] text-cyan-300 shrink-0">
          {formatTime(currentTime)}
        </span>
        <input
          ref={timelineSliderRef}
          type="range"
          min={0}
          max={Math.max(0.1, duration)}
          step={0.01}
          defaultValue={Math.min(currentTime, duration)}
          onPointerDown={() => {
            if (isScrubbingTimelineRef) isScrubbingTimelineRef.current = true;
          }}
          onPointerUp={() => {
            if (isScrubbingTimelineRef) isScrubbingTimelineRef.current = false;
          }}
          onPointerCancel={() => {
            if (isScrubbingTimelineRef) isScrubbingTimelineRef.current = false;
          }}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          className="studio-slider flex-1 min-w-[36px]"
        />
        <span className="font-mono-tabular text-[10px] text-slate-400 shrink-0">
          {formatTime(duration)}
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => onSpeedChange(playbackSpeed === 1 ? 0.5 : playbackSpeed === 0.5 ? 1.5 : 1)}
          className="h-7 px-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-mono-tabular text-slate-200 whitespace-nowrap"
          title="Playback speed"
        >
          {playbackSpeed}x
        </button>

        <button
          onClick={() => {
            if (cameraMode === 'vmd') onCameraModeChange('free360');
            else if (hasVMDCamera) onCameraModeChange('vmd');
            else onResetCamera();
          }}
          className={`h-7 px-2 rounded-md text-[11px] font-medium flex items-center gap-1 whitespace-nowrap transition-colors border ${
            cameraMode === 'vmd'
              ? 'bg-rose-500/20 text-rose-200 border-rose-400/45'
              : 'bg-white/5 hover:bg-white/10 text-cyan-200 border-white/10'
          }`}
          title={hasVMDCamera ? 'Switch 360° Free View or VMD Camera' : 'Reset 360° Camera'}
        >
          <Camera className="w-3 h-3" />
          {!compactMobile && <span>{cameraMode === 'vmd' ? 'VMD' : '360°'}</span>}
        </button>

        <button
          onClick={onToggleMute}
          aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
          className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center"
        >
          {audioMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-300" /> : <Volume2 className="w-3.5 h-3.5 text-cyan-300" />}
        </button>

        <button
          onClick={() => onTriggerImpulse('all')}
          className="h-7 px-2 rounded-md bg-rose-500/18 hover:bg-rose-500/28 border border-rose-400/40 text-rose-200 text-[11px] font-medium whitespace-nowrap active:scale-95 transition-transform"
          title="Trigger test bounce"
        >
          Bounce
        </button>
      </div>
    </div>
  );

  // Organized Inspector Drawer Body
  const stageEffects: StageEffectsConfig = importedStage?.effects
    ? { ...DEFAULT_STAGE_EFFECTS, ...importedStage.effects }
    : DEFAULT_STAGE_EFFECTS;

  const activeShaderDisplayName = useMemo(() => {
    if (activeCustomShaderId) {
      const custom = customShaders.find((s) => s.id === activeCustomShaderId);
      if (custom) return custom.name;
    }
    return SHADER_PRESETS.find((s) => s.id === shaderId)?.name ?? shaderId.toUpperCase();
  }, [activeCustomShaderId, customShaders, shaderId]);

  const renderInspectorBody = () => (
    <div className="p-2.5 space-y-2.5 overflow-y-auto studio-scroll flex-1 min-h-0">
      {/* Shared hidden stage file picker so Import -> Stages and Editor -> Stage can both trigger it */}
      <input
        ref={stageFileInputRef}
        type="file"
        accept=".pmx,.pmd,.glb,.gltf,.obj,.zip,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && onImportStage) {
            onImportStage(f);
          }
          e.target.value = '';
        }}
      />

      {/* ==================== TAB 1: IMPORT ==================== */}
      {(activeTab === 'import' || visitedTabs.import) && (
        <div className={activeTab === 'import' ? 'space-y-2.5' : 'hidden'}>
          {/* Sub-Tabs */}
          <SegmentedTabs
            value={importSubTab}
            onChange={(v) => setImportSubTab(v as ImportSubTab)}
            items={[
              { id: 'models', label: `Models (${cast.length})` },
              { id: 'motion', label: 'Motion' },
              { id: 'stages', label: importedStage ? 'Stages •' : 'Stages' },
              { id: 'library', label: `Library (${cachedAssets.length})` },
            ]}
          />

          {importSubTab === 'models' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 bg-white/[0.03] px-2.5 py-1.5 rounded-lg border border-white/10">
                <span className="text-[11px] font-medium text-slate-300">Load Mode</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => onImportModeChange('replace')}
                    className={`h-6 px-2 rounded text-[11px] font-medium border whitespace-nowrap ${
                      importMode === 'replace'
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                        : 'bg-transparent border-white/10 text-slate-400'
                    }`}
                  >
                    Replace
                  </button>
                  <button
                    onClick={() => onImportModeChange('add')}
                    className={`h-6 px-2 rounded text-[11px] font-medium border flex items-center gap-0.5 whitespace-nowrap ${
                      importMode === 'add'
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                        : 'bg-transparent border-white/10 text-slate-400'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="h-9 px-2.5 rounded-lg bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/35 flex items-center justify-center gap-1.5 cursor-pointer text-[11px] font-semibold text-cyan-200 transition-colors">
                  <Box className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{importMode === 'add' ? '+ Add .PMX' : 'Import .PMX/.ZIP'}</span>
                  <input
                    type="file"
                    multiple
                    accept=".pmx,.pmd,.zip,.png,.jpg,.jpeg,.webp,.bmp,.tga"
                    onChange={(e) => {
                      if (e.target.files?.length) onUploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>

                <label
                  title="Select a folder containing Model or Motion + Audio"
                  className="h-9 px-2.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/35 flex items-center justify-center gap-1.5 cursor-pointer text-[11px] font-semibold text-rose-200 transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Import Folder</span>
                  <input
                    type="file"
                    multiple
                    {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                    onChange={(e) => {
                      if (e.target.files?.length) onUploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-300">Built-In Models</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex gap-1">
                    <button
                      onClick={() => onSelectBuiltinModel('aria_idol')}
                      className={`flex-1 h-8 px-2 rounded-md text-xs font-medium text-left truncate border ${
                        activeBuiltinModel === 'aria_idol'
                          ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-200 hover:border-white/25'
                      }`}
                    >
                      Aria
                    </button>
                    <button
                      onClick={() => onAddBuiltinModel('aria_idol')}
                      title="Add another Aria to stage"
                      className="h-8 px-2 rounded-md bg-white/5 hover:bg-rose-500/20 border border-white/12 text-rose-200 text-xs flex items-center shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex gap-1">
                    <button
                      onClick={() => onSelectBuiltinModel('luna_cyber')}
                      className={`flex-1 h-8 px-2 rounded-md text-xs font-medium text-left truncate border ${
                        activeBuiltinModel === 'luna_cyber'
                          ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-200 hover:border-white/25'
                      }`}
                    >
                      Luna
                    </button>
                    <button
                      onClick={() => onAddBuiltinModel('luna_cyber')}
                      title="Add Luna to stage"
                      className="h-8 px-2 rounded-md bg-white/5 hover:bg-rose-500/20 border border-white/12 text-rose-200 text-xs flex items-center shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {cast.length > 0 && (
                <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                    <Users className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Stage Cast ({cast.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {cast.map((c, idx) => {
                      const isSelected = c.id === activeCharacterId;
                      return (
                        <div
                          key={c.id}
                          className={`flex items-center gap-1 rounded-md border px-2 py-1 ${
                            isSelected
                              ? 'bg-cyan-500/18 border-cyan-400/50'
                              : 'bg-white/[0.03] border-white/10'
                          }`}
                        >
                          <button
                            onClick={() => onSelectCharacter(c.id)}
                            className={`text-[11px] font-medium truncate max-w-[120px] ${
                              isSelected ? 'text-cyan-200' : 'text-slate-200'
                            }`}
                          >
                            #{idx + 1} {c.name}
                          </button>
                          {cast.length > 1 && (
                            <button
                              onClick={() => onRemoveCharacter(c.id)}
                              aria-label={`Remove ${c.name}`}
                              className="text-rose-300 hover:text-rose-200"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {importSubTab === 'motion' && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <label className="h-9 px-2 rounded-lg bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/35 flex items-center justify-center gap-1 cursor-pointer text-[11px] font-semibold text-rose-200">
                  <Video className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Motion</span>
                  <input
                    type="file"
                    multiple
                    onChange={(e) => {
                      if (e.target.files?.length) onUploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>

                <label className="h-9 px-2 rounded-lg bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/35 flex items-center justify-center gap-1 cursor-pointer text-[11px] font-semibold text-cyan-200">
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Cam .VMD</span>
                  <input
                    type="file"
                    accept=".vmd"
                    onChange={(e) => {
                      if (e.target.files?.length && onUploadCameraVMD) {
                        onUploadCameraVMD(e.target.files);
                      }
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>

                <label className="h-9 px-2 rounded-lg bg-amber-500/12 hover:bg-amber-500/22 border border-amber-400/35 flex items-center justify-center gap-1 cursor-pointer text-[11px] font-semibold text-amber-200">
                  <Music className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Audio</span>
                  <input
                    type="file"
                    accept=".mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.opus,.weba,audio/*"
                    onChange={(e) => {
                      if (e.target.files?.length) onUploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 truncate">
                    Motion: <span className="text-rose-200 font-medium">{activeVMD ? translateMMDName(activeVMD.name, 'Motion') : 'None'}</span>
                  </span>
                  {activeVMD && (
                    <button onClick={onClearVMD} className="text-rose-300 hover:underline shrink-0 ml-2">
                      Stop
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => onSelectBuiltinVMD('model_walk')}
                    className={`h-8 px-2 rounded-md text-xs font-medium border ${
                      activeVMD?.id === 'builtin_model_walk'
                        ? 'bg-rose-500/20 border-rose-400/55 text-rose-200'
                        : 'bg-white/[0.03] border-white/10 text-slate-200 hover:border-white/25'
                    }`}
                  >
                    Model Walk
                  </button>
                  <button
                    onClick={() => onSelectBuiltinVMD('twerk')}
                    className={`h-8 px-2 rounded-md text-xs font-medium border ${
                      activeVMD?.id === 'builtin_twerk'
                        ? 'bg-rose-500/20 border-rose-400/55 text-rose-200'
                        : 'bg-white/[0.03] border-white/10 text-slate-200 hover:border-white/25'
                    }`}
                  >
                    Twerk
                  </button>
                </div>
              </div>

              <div className="bg-white/[0.03] px-2.5 py-2 rounded-lg border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Music className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                    <span className="text-[11px] text-slate-200 truncate">
                      {audioTrack ? audioTrack.name : 'Offline Studio Beat'}
                    </span>
                  </div>
                  {audioTrack && (
                    <button
                      type="button"
                      onClick={onClearAudio}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 hover:bg-rose-500/20 text-rose-200 shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">Vol</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioVolume}
                    onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                    className="studio-slider flex-1"
                  />
                  <span className="text-[10px] font-mono-tabular text-slate-300 w-7 text-right">
                    {Math.round(audioVolume * 100)}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {importSubTab === 'stages' && (
            <div className="space-y-2">
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                    <Box className="w-3.5 h-3.5" />
                    <span>Import 3D Stage &amp; Backdrop</span>
                  </div>
                  {importedStage && (
                    <span className="text-[10px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-cyan-200">
                      {importedStage.format}
                    </span>
                  )}
                </div>

                <p className="text-[10px] text-slate-400 leading-relaxed">
                  Muat pentas 3D dari Blender atau MMD (.glb, .gltf, .pmx, .pmd, .obj, .zip) atau gambar latar 360° (.jpg, .png, .webp).
                </p>

                <button
                  type="button"
                  onClick={() => stageFileInputRef.current?.click()}
                  className="w-full h-9 rounded-md border border-dashed border-cyan-400/45 hover:border-cyan-400/80 bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99]"
                >
                  <FolderOpen className="w-4 h-4" />
                  <span>{importedStage ? 'Ganti Pentas / Change Stage' : 'Pilih Fail Pentas / Select Stage File'}</span>
                </button>

                <div className="grid grid-cols-2 gap-1.5 text-[10px] text-slate-400">
                  <div className="bg-white/[0.02] px-2 py-1.5 rounded border border-white/8">
                    <div className="text-slate-200 font-medium">3D Mesh Stage</div>
                    <div>Blender .glb/.gltf · MMD .pmx/.pmd/.zip · .obj</div>
                  </div>
                  <div className="bg-white/[0.02] px-2 py-1.5 rounded border border-white/8">
                    <div className="text-slate-200 font-medium">360° Panorama</div>
                    <div>.jpg · .png · .webp equirectangular</div>
                  </div>
                </div>
              </div>

              {importedStage && (
                <div className="bg-white/[0.03] p-2.5 rounded-lg border border-cyan-400/30 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wider text-cyan-300 font-semibold">
                        Active Stage
                      </div>
                      <div className="text-xs font-medium text-white truncate">
                        {importedStage.name}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStageVisibleChange?.(!importedStage.visible)}
                        className={`h-7 px-2 rounded text-[11px] font-medium border flex items-center gap-1 ${
                          importedStage.visible
                            ? 'bg-white/6 border-white/15 text-slate-200 hover:bg-white/12'
                            : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                        }`}
                      >
                        {importedStage.visible ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{importedStage.visible ? 'Hide' : 'Show'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onRemoveStage}
                        className="h-7 px-2 rounded text-[11px] font-medium border bg-rose-500/12 border-rose-400/35 text-rose-200 hover:bg-rose-500/22 flex items-center gap-1"
                        title="Remove Stage"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEditorSubTab('stage');
                      onTabChange('editor');
                    }}
                    className="w-full h-8 rounded-md bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Edit Stage Properties (Scale, Shader &amp; Neon/Fire FX)</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {importStatus && (
                <div className="text-[11px] text-cyan-200/90 bg-cyan-500/8 border border-cyan-400/20 rounded-md px-2.5 py-1.5">
                  {importStatus}
                </div>
              )}
            </div>
          )}

          {importSubTab === 'library' && (
            <div className="space-y-1.5">
              {cachedAssets.length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center bg-white/[0.02] rounded-lg border border-white/10">
                  Imported models, motions &amp; audio appear here for instant offline reload.
                </div>
              ) : (
                cachedAssets.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 bg-white/[0.03] px-2.5 py-1.5 rounded-lg border border-white/10"
                  >
                    <button
                      onClick={() => onLoadCachedAsset(item)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {translateMMDName(item.name, item.kind)}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono-tabular">
                        {item.kind} · {(item.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </button>
                    <button
                      onClick={() => onDeleteCachedAsset(item.id)}
                      aria-label={`Delete ${item.name}`}
                      className="p-1.5 text-rose-300/80 hover:text-rose-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {importStatus && (
            <div className="text-[11px] text-cyan-200 bg-cyan-500/10 border border-cyan-400/25 rounded-lg px-2.5 py-1.5">
              {importStatus}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: PHYSICS ==================== */}
      {(activeTab === 'physics' || visitedTabs.physics) && (
        <div className={activeTab === 'physics' ? 'space-y-2.5' : 'hidden'}>
          <SegmentedTabs
            value={physicsSubTab}
            onChange={(v) => setPhysicsSubTab(v as PhysicsSubTab)}
            items={[
              { id: 'quick', label: 'Quick' },
              { id: 'tune', label: 'Body & Shake' },
            ]}
          />

          {physicsSubTab === 'quick' && (
            <div className="space-y-2">
              {/* Engine + Master Toggle */}
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">Physics Engine</span>
                  <button
                    onClick={() => onJellyChange({ ...jellyConfig, enabled: !jellyConfig.enabled })}
                    className={`h-6 px-2.5 rounded text-[11px] font-semibold border ${
                      jellyConfig.enabled
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                        : 'bg-white/5 border-white/12 text-slate-400'
                    }`}
                  >
                    {jellyConfig.enabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1 p-0.5 bg-black/40 rounded-lg border border-white/10">
                  <button
                    onClick={() => onJellyChange({ ...jellyConfig, engineMode: 'zzz_impact' })}
                    className={`h-7 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                      jellyConfig.engineMode !== 'jellypie'
                        ? 'bg-amber-500/25 border border-amber-400/50 text-amber-200'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    ZZZ: Impact
                  </button>
                  <button
                    onClick={() => onJellyChange({ ...jellyConfig, engineMode: 'jellypie' })}
                    className={`h-7 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                      jellyConfig.engineMode === 'jellypie'
                        ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Jellypie
                  </button>
                </div>
              </div>

              {/* Presets & Test Buttons */}
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
                <div className="text-[11px] font-medium text-slate-300">Quick Presets</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() =>
                      onJellyChange({
                        ...jellyConfig,
                        enabled: true,
                        engineMode: 'zzz_impact',
                        chestFrequency: 1.70,
                        chestDamping: 0.07,
                        chestAmplitude: 1.40,
                        chestSoftness: 1.25,
                        hipFrequency: 2.30,
                        hipDamping: 0.19,
                        hipAmplitude: 2.05,
                        hipSoftness: 1.20,
                        thighAmplitude: 1.15,
                        centrifugalWhip: 1.40,
                        gravity: 0.70,
                      })
                    }
                    className="h-7 px-2 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-[11px] font-medium truncate"
                  >
                    ZZZ Athletic
                  </button>
                  <button
                    onClick={() =>
                      onJellyChange({
                        ...jellyConfig,
                        enabled: true,
                        engineMode: 'jellypie',
                        chestFrequency: 1.70,
                        chestDamping: 0.07,
                        chestAmplitude: 1.40,
                        chestSoftness: 1.55,
                        hipFrequency: 1.95,
                        hipDamping: 0.13,
                        hipAmplitude: 2.00,
                        hipSoftness: 1.50,
                        thighAmplitude: 1.20,
                        centrifugalWhip: 1.55,
                        gravity: 0.70,
                      })
                    }
                    className="h-7 px-2 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[11px] font-medium truncate"
                  >
                    Jellypie Dance
                  </button>
                  <button
                    onClick={() =>
                      onJellyChange({
                        ...jellyConfig,
                        enabled: true,
                        engineMode: 'jellypie',
                        chestFrequency: 1.55,
                        chestDamping: 0.06,
                        chestAmplitude: 1.75,
                        chestSoftness: 1.85,
                        hipFrequency: 1.75,
                        hipDamping: 0.11,
                        hipAmplitude: 2.25,
                        hipSoftness: 1.75,
                        thighAmplitude: 1.25,
                        centrifugalWhip: 1.60,
                        gravity: 0.78,
                      })
                    }
                    className="h-7 px-2 rounded-md bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-400/40 text-fuchsia-200 text-[11px] font-medium truncate"
                  >
                    Plush Jellypie
                  </button>
                  <button
                    onClick={() =>
                      onJellyChange({
                        ...jellyConfig,
                        enabled: true,
                        engineMode: 'zzz_impact',
                        chestFrequency: 2.65,
                        chestDamping: 0.24,
                        chestAmplitude: 0.85,
                        chestSoftness: 0.85,
                        hipFrequency: 2.75,
                        hipDamping: 0.22,
                        hipAmplitude: 1.15,
                        hipSoftness: 0.90,
                        thighAmplitude: 0.85,
                        centrifugalWhip: 0.80,
                        gravity: 0.50,
                      })
                    }
                    className="h-7 px-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/12 text-slate-200 text-[11px] font-medium truncate"
                  >
                    Firm / Sport
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1 pt-0.5">
                  <button
                    onClick={() => onTriggerImpulse('chest')}
                    className="h-7 rounded-md bg-cyan-500/12 border border-cyan-400/35 text-[10px] font-medium text-cyan-200 active:scale-95"
                  >
                    Boobs
                  </button>
                  <button
                    onClick={() => onTriggerImpulse('hips')}
                    className="h-7 rounded-md bg-rose-500/12 border border-rose-400/35 text-[10px] font-medium text-rose-200 active:scale-95"
                  >
                    Ass
                  </button>
                  <button
                    onClick={() => onTriggerImpulse('thigh_l')}
                    className="h-7 rounded-md bg-amber-500/12 border border-amber-400/35 text-[10px] font-medium text-amber-200 active:scale-95"
                  >
                    Thighs
                  </button>
                  <button
                    onClick={() => onTriggerImpulse('belly')}
                    className="h-7 rounded-md bg-white/8 border border-white/15 text-[10px] font-medium text-slate-200 active:scale-95"
                  >
                    Belly
                  </button>
                </div>
              </div>

              {/* Active Body Parts Grid */}
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">Active Jiggle Parts</span>
                  <button
                    onClick={() =>
                      onJellyChange({
                        ...jellyConfig,
                        parts: {
                          boobs: true,
                          ass: true,
                          thighs: true,
                          belly: true,
                          arms: true,
                          hair: true,
                          skirt: true,
                          head: true,
                        },
                      })
                    }
                    className="text-[10px] text-cyan-300 hover:underline"
                  >
                    Enable All
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { key: 'boobs', label: 'Boobs', accent: 'rose' },
                      { key: 'ass', label: 'Ass / Glutes', accent: 'rose' },
                      { key: 'thighs', label: 'Thighs', accent: 'amber' },
                      { key: 'belly', label: 'Belly / Waist', accent: 'cyan' },
                      { key: 'arms', label: 'Arms', accent: 'cyan' },
                      { key: 'hair', label: 'Hair & Ribbons', accent: 'cyan' },
                      { key: 'skirt', label: 'Skirt / Cloth', accent: 'cyan' },
                      { key: 'head', label: 'Head Sway', accent: 'cyan' },
                    ] as { key: keyof JigglePartToggles; label: string; accent: 'rose' | 'amber' | 'cyan' }[]
                  ).map((item) => {
                    const partMap = jellyConfig.parts || DEFAULT_JIGGLE_PART_TOGGLES;
                    const isOn = partMap[item.key] !== false;
                    return (
                      <button
                        key={item.key}
                        onClick={() =>
                          onJellyChange({
                            ...jellyConfig,
                            parts: {
                              ...partMap,
                              [item.key]: !isOn,
                            },
                          })
                        }
                        className={`h-7 px-2 rounded-md border text-[11px] font-medium flex items-center justify-between gap-1 transition-colors ${
                          isOn
                            ? item.accent === 'rose'
                              ? 'bg-rose-500/15 border-rose-400/40 text-rose-100'
                              : item.accent === 'amber'
                              ? 'bg-amber-500/15 border-amber-400/40 text-amber-100'
                              : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-100'
                            : 'bg-white/[0.02] border-white/10 text-slate-500'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        {isOn ? <Check className="w-3 h-3 shrink-0" /> : <Minus className="w-3 h-3 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {physicsSubTab === 'tune' && (
            <div className="space-y-2">
              {/* Boobs Card */}
              <div className={`bg-white/[0.03] p-2.5 rounded-lg border ${chestLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
                <SectionHeader
                  title="Boobs / Chest"
                  accent="cyan"
                  locked={chestLocked}
                  onToggleLock={() => setChestLocked((l) => !l)}
                  onTest={() => onTriggerImpulse('chest')}
                  onReset={() =>
                    onJellyChange({
                      ...jellyConfig,
                      chestAmplitude: DEFAULT_JELLY_CONFIG_FACTORY.chestAmplitude,
                      chestFrequency: DEFAULT_JELLY_CONFIG_FACTORY.chestFrequency,
                      chestDamping: DEFAULT_JELLY_CONFIG_FACTORY.chestDamping,
                      chestSoftness: DEFAULT_JELLY_CONFIG_FACTORY.chestSoftness,
                    })
                  }
                />
                <div className={`space-y-1.5 ${chestLocked ? 'pointer-events-none opacity-65' : ''}`}>
                  <SliderRow
                    label="Bounce Gain"
                    description="Ketinggian lonjakan hayunan dada (Bust bounce amplitude)"
                    value={jellyConfig.chestAmplitude}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.chestAmplitude}
                    min={0.2}
                    max={2.4}
                    step={0.05}
                    unit="x"
                    locked={chestLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, chestAmplitude: v })}
                  />
                  <SliderRow
                    label="Spring Speed"
                    description="Kelajuan ayunan kenyal (Bounce oscillation frequency/speed)"
                    value={jellyConfig.chestFrequency}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.chestFrequency}
                    min={1.1}
                    max={6.0}
                    step={0.05}
                    unit=" Hz"
                    locked={chestLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, chestFrequency: v })}
                  />
                  <SliderRow
                    label="Damping"
                    description="Brek hayunan; nilai tinggi cepat berhenti (Oscillation damping/settle)"
                    value={jellyConfig.chestDamping}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.chestDamping}
                    min={0.04}
                    max={0.7}
                    step={0.01}
                    locked={chestLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, chestDamping: v })}
                  />
                  <SliderRow
                    label="Jelly Ripple"
                    description="Kesan ombak kenyal agar-agar (Soft jelly wave deformation)"
                    value={jellyConfig.chestSoftness ?? jellyConfig.jellySoftness ?? 1.25}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.chestSoftness}
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    unit="x"
                    locked={chestLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, chestSoftness: v })}
                  />
                </div>
              </div>

              {/* Ass Card */}
              <div className={`bg-white/[0.03] p-2.5 rounded-lg border ${hipLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
                <SectionHeader
                  title="Ass / Glutes"
                  accent="rose"
                  locked={hipLocked}
                  onToggleLock={() => setHipLocked((l) => !l)}
                  onTest={() => onTriggerImpulse('hips')}
                  onReset={() =>
                    onJellyChange({
                      ...jellyConfig,
                      hipAmplitude: DEFAULT_JELLY_CONFIG_FACTORY.hipAmplitude,
                      hipFrequency: DEFAULT_JELLY_CONFIG_FACTORY.hipFrequency,
                      hipDamping: DEFAULT_JELLY_CONFIG_FACTORY.hipDamping,
                      hipSoftness: DEFAULT_JELLY_CONFIG_FACTORY.hipSoftness,
                    })
                  }
                />
                <div className={`space-y-1.5 ${hipLocked ? 'pointer-events-none opacity-65' : ''}`}>
                  <SliderRow
                    label="Bounce Gain"
                    description="Ketinggian lonjakan hayunan punggung (Ass bounce amplitude)"
                    value={jellyConfig.hipAmplitude}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.hipAmplitude}
                    min={0.2}
                    max={2.4}
                    step={0.05}
                    unit="x"
                    rose
                    locked={hipLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, hipAmplitude: v })}
                  />
                  <SliderRow
                    label="Spring Speed"
                    description="Kelajuan ayunan kenyal punggung (Ass bounce speed/frequency)"
                    value={jellyConfig.hipFrequency}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.hipFrequency}
                    min={1.1}
                    max={6.0}
                    step={0.05}
                    unit=" Hz"
                    rose
                    locked={hipLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, hipFrequency: v })}
                  />
                  <SliderRow
                    label="Damping"
                    description="Brek hayunan; nilai tinggi cepat stabil (Ass shake damping)"
                    value={jellyConfig.hipDamping}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.hipDamping}
                    min={0.04}
                    max={0.7}
                    step={0.01}
                    rose
                    locked={hipLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, hipDamping: v })}
                  />
                  <SliderRow
                    label="Jelly Ripple"
                    description="Kesan gelembung agar-agar kenyal (Ass jelly wave ripple)"
                    value={jellyConfig.hipSoftness ?? jellyConfig.jellySoftness ?? 1.20}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.hipSoftness}
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    unit="x"
                    rose
                    locked={hipLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, hipSoftness: v })}
                  />
                </div>
              </div>

              {/* Dedicated Bottom-Up Ass Shake */}
              <div className={`bg-white/[0.03] p-2.5 rounded-lg border ${assUpLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
                <SectionHeader
                  title="Bottom-Up Ass Shake"
                  accent="rose"
                  locked={assUpLocked}
                  onToggleLock={() => setAssUpLocked((l) => !l)}
                  onTest={() => onTriggerImpulse('hips')}
                  onReset={() =>
                    onJellyChange({
                      ...jellyConfig,
                      assUpwardLift: DEFAULT_JELLY_CONFIG_FACTORY.assUpwardLift,
                    })
                  }
                />
                <div className={assUpLocked ? 'pointer-events-none opacity-65' : ''}>
                  <SliderRow
                    label="Bottom-Up Shake Lift"
                    description="Enjutan ke bawah dan libas ke atas bila pinggul goyang (Downward dip then upward whip on hip shake)"
                    value={jellyConfig.assUpwardLift ?? 1.0}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.assUpwardLift}
                    min={0.0}
                    max={2.5}
                    step={0.05}
                    unit="x"
                    rose
                    locked={assUpLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, assUpwardLift: v })}
                  />
                </div>
              </div>

              {/* Thighs, Whip, Gravity & Sway */}
              <div className={`bg-white/[0.03] p-2.5 rounded-lg border ${swayLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
                <SectionHeader
                  title="Thighs, Gravity & Sway"
                  accent="slate"
                  locked={swayLocked}
                  onToggleLock={() => setSwayLocked((l) => !l)}
                  onReset={() =>
                    onJellyChange({
                      ...jellyConfig,
                      thighAmplitude: DEFAULT_JELLY_CONFIG_FACTORY.thighAmplitude,
                      centrifugalWhip: DEFAULT_JELLY_CONFIG_FACTORY.centrifugalWhip,
                      gravity: DEFAULT_JELLY_CONFIG_FACTORY.gravity,
                      hairSkirtSway: DEFAULT_JELLY_CONFIG_FACTORY.hairSkirtSway,
                    })
                  }
                />
                <div className={`space-y-1.5 ${swayLocked ? 'pointer-events-none opacity-65' : ''}`}>
                  <SliderRow
                    label="Thigh Flesh Bounce"
                    description="Hayunan daging peha bila melangkah (Inner/outer thigh wobble)"
                    value={jellyConfig.thighAmplitude ?? 1.15}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.thighAmplitude}
                    min={0.2}
                    max={2.4}
                    step={0.05}
                    unit="x"
                    rose
                    locked={swayLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, thighAmplitude: v })}
                  />
                  <SliderRow
                    label="Centrifugal Whip"
                    description="Daya libasan pusingan semasa menari (Centrifugal whip force)"
                    value={jellyConfig.centrifugalWhip ?? 1.40}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.centrifugalWhip}
                    min={0.0}
                    max={2.5}
                    step={0.05}
                    unit="x"
                    rose
                    locked={swayLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, centrifugalWhip: v })}
                  />
                  <SliderRow
                    label="Gravity Sag"
                    description="Kesan tarikan graviti ke bawah (Downward gravity pull)"
                    value={jellyConfig.gravity}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.gravity}
                    min={0}
                    max={1.5}
                    step={0.05}
                    unit="x"
                    locked={swayLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, gravity: v })}
                  />
                  <SliderRow
                    label="Hair & Skirt Sway"
                    description="Hayunan lembut rambut dan kain skirt (Secondary hair & skirt motion)"
                    value={jellyConfig.hairSkirtSway}
                    defaultValue={DEFAULT_JELLY_CONFIG_FACTORY.hairSkirtSway}
                    min={0}
                    max={2.0}
                    step={0.05}
                    unit="x"
                    locked={swayLocked}
                    onChange={(v) => onJellyChange({ ...jellyConfig, hairSkirtSway: v })}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2B: AI PHYSICS LAB ==================== */}
      {(activeTab === 'ailab' || visitedTabs.ailab) && (
        <div className={activeTab === 'ailab' ? 'space-y-2.5' : 'hidden'}>
          {aiLabContent}
        </div>
      )}

      {/* ==================== TAB 3: SHADERS ==================== */}
      {(activeTab === 'shaders' || visitedTabs.shaders) && (
        <div className={activeTab === 'shaders' ? 'space-y-2.5' : 'hidden'}>
          {/* Header & Create Custom Shader Action */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-300">Shader Styles &amp; Presets</span>
            <button
              type="button"
              onClick={() => setShowCreateShaderModal((prev) => !prev)}
              className="h-6 px-2.5 rounded-md bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-[10px] font-semibold flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>Create Your Own Shader</span>
            </button>
          </div>

          {/* Create Custom Shader Modal / Card */}
          {showCreateShaderModal && (
            <div className="bg-[#0b1020]/95 p-3 rounded-lg border border-cyan-400/60 shadow-xl space-y-2.5 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-cyan-200">Create New Custom Shader</span>
                <button
                  type="button"
                  onClick={() => setShowCreateShaderModal(false)}
                  className="text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[10px] text-slate-300 leading-tight">
                Simpan gaya shader tersendiri berasaskan tetapan slider semasa. Anda boleh cipta seberapa banyak shader yang dikehendaki!
              </p>
              <div className="space-y-1">
                <label className="text-[10px] text-slate-300 font-medium">Shader Name</label>
                <input
                  type="text"
                  value={newShaderName}
                  onChange={(e) => setNewShaderName(e.target.value)}
                  placeholder="cth: Candy Gloss, Dark Stage, Cyber Chrome"
                  className="w-full h-7 px-2 bg-black/40 border border-white/15 rounded text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] text-slate-300 font-medium">Base Pipeline</label>
                <div className="grid grid-cols-2 gap-1 text-[10px]">
                  {(['dlss5', 'metallic'] as ShaderId[]).map((baseId) => (
                    <button
                      key={baseId}
                      type="button"
                      onClick={() => setNewShaderBase(baseId)}
                      className={`h-7 px-2 rounded border text-center font-medium truncate ${
                        newShaderBase === baseId
                          ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                          : 'bg-white/[0.02] border-white/10 text-slate-400 hover:border-white/20'
                      }`}
                    >
                      {baseId === 'dlss5' ? 'DLSS5 Shader' : 'Metallic Shader'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateShaderModal(false)}
                  className="h-6 px-2 rounded text-[10px] text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onCreateCustomShader) {
                      onCreateCustomShader(
                        newShaderName.trim() || `Shader ${customShaders.length + 1}`,
                        newShaderBase,
                        shaderParams
                      );
                    }
                    setNewShaderName('');
                    setShowCreateShaderModal(false);
                  }}
                  className="h-6 px-3 rounded bg-cyan-500 hover:bg-cyan-400 text-black font-semibold text-[10px]"
                >
                  Save Shader
                </button>
              </div>
            </div>
          )}

          {/* Unified Shader Grid: Built-in Shaders alongside User Custom Shaders */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400 font-medium">
              <span>Shaders ({SHADER_PRESETS.length + customShaders.length})</span>
              {customShaders.length > 0 && (
                <span className="text-[9px] text-slate-500">{customShaders.length} custom · Auto-saved</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SHADER_PRESETS.map((preset) => {
                const isSelected = !activeCustomShaderId && shaderId === preset.id;
                const isCustom = customizedShaders[preset.id];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectShader(preset.id)}
                    className={`p-2 rounded-lg text-left border transition-colors ${
                      isSelected
                        ? 'bg-cyan-500/18 border-cyan-400/60'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: preset.swatch }}
                        />
                        <span className={`text-xs font-semibold truncate ${isSelected ? 'text-cyan-200' : 'text-white'}`}>
                          {preset.name}
                        </span>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-cyan-300 shrink-0" />}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                      {preset.badge}{isCustom ? ' · Edited' : ''}
                    </div>
                  </button>
                );
              })}

              {customShaders.map((cs) => {
                const isSelected = activeCustomShaderId === cs.id;
                return (
                  <div
                    key={cs.id}
                    className={`p-2 rounded-lg border transition-colors relative flex flex-col justify-between ${
                      isSelected
                        ? 'bg-cyan-500/20 border-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.22)]'
                        : 'bg-white/[0.04] border-white/12 hover:border-white/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCustomShader?.(cs.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0 shadow-sm"
                            style={{ backgroundColor: cs.swatch || '#22d3ee' }}
                          />
                          <span className={`text-xs font-semibold truncate ${isSelected ? 'text-cyan-200' : 'text-white'}`}>
                            {cs.name}
                          </span>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-cyan-300 shrink-0" />}
                      </div>
                      <div className="text-[9.5px] text-slate-400 mt-0.5 truncate">
                        {cs.badge || 'User Custom'}
                      </div>
                    </button>

                    <div className="flex items-center justify-end gap-1 mt-1.5 pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCustomShader?.({
                            ...cs,
                            params: { ...shaderParams },
                          })
                        }
                        title="Save current slider adjustments to this custom shader"
                        className="px-1.5 py-0.5 rounded text-[9px] bg-white/5 hover:bg-white/10 text-cyan-300 font-medium"
                      >
                        Update
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomShader?.(cs.id)}
                        title="Delete custom shader"
                        className="px-1 py-0.5 rounded text-[9px] bg-white/5 hover:bg-rose-500/20 text-rose-300"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* "User Custom Shader" card directly alongside the other shaders */}
              <button
                type="button"
                onClick={() => {
                  setNewShaderBase(shaderId);
                  setShowCreateShaderModal(true);
                }}
                className={`${
                  (SHADER_PRESETS.length + customShaders.length + 1) % 2 === 1 ? 'col-span-2' : ''
                } p-2 rounded-lg text-left border border-dashed transition-colors ${
                  showCreateShaderModal
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-white/[0.02] border-cyan-400/35 hover:border-cyan-400/70 hover:bg-cyan-500/10'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Plus className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                    <span className="text-xs font-semibold text-cyan-200 truncate">
                      User Custom Shader
                    </span>
                  </div>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                  Save &amp; name your own shader look
                </div>
              </button>
            </div>
          </div>

          {/* Stage Backdrop Row */}
          <div className="flex items-center justify-between gap-2 bg-white/[0.03] px-2.5 py-1.5 rounded-lg border border-white/10">
            <span className="text-[11px] font-medium text-slate-300">Backdrop</span>
            <div className="flex items-center gap-1">
              {(['obsidian', 'studio_grid', 'midnight_cyclorama', 'transparent_dark'] as StageBackdrop[]).map((b) => (
                <button
                  key={b}
                  onClick={() => onBackdropChange(b)}
                  className={`px-2 py-1 rounded text-[10px] font-medium border ${
                    backdrop === b
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                      : 'bg-transparent border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {b === 'obsidian' ? 'Dark' : b === 'studio_grid' ? 'Grid' : b === 'midnight_cyclorama' ? 'Night' : 'Alpha'}
                </button>
              ))}
            </div>
          </div>

          {/* UI Opacity Row */}
          <div className="bg-white/[0.03] px-2.5 py-2 rounded-lg border border-white/10">
            <SliderRow
              label="UI Panel Opacity"
              description="Tahap kejelasan atau ketelusan panel kawalan (Transparency)"
              value={Math.round(uiOpacity * 100)}
              defaultValue={75}
              min={5}
              max={95}
              step={5}
              unit="%"
              onChange={(pct) => onUiOpacityChange(pct / 100)}
            />
          </div>

          {/* Active Shader Controls */}
          <div className={`bg-white/[0.03] p-2.5 rounded-lg border ${shaderControlsLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {activeCustomShaderId
                    ? customShaders.find((c) => c.id === activeCustomShaderId)?.name || 'Custom Shader'
                    : SHADER_PRESETS.find((s) => s.id === shaderId)?.name}
                </div>
                <div className="text-[10px] text-slate-400">
                  {activeCustomShaderId
                    ? 'Custom user shader'
                    : customDefaultShaders[shaderId]
                    ? 'Custom default saved'
                    : 'Factory default'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => onResetShader(shaderId)}
                  className="h-6 px-2 rounded border border-white/12 bg-white/5 hover:bg-white/10 text-[10px] font-medium text-slate-200 flex items-center gap-1"
                  title="Restore factory shader values"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Reset</span>
                </button>
                {customDefaultShaders[shaderId] && (
                  <button
                    onClick={() => onRestoreFactoryShader(shaderId)}
                    className="h-6 px-1.5 rounded border border-white/12 bg-white/5 text-[10px] text-slate-300 hover:text-rose-200"
                    title="Clear custom saved shader default"
                  >
                    Factory
                  </button>
                )}
                <LockToggle locked={shaderControlsLocked} onToggle={() => setShaderControlsLocked((l) => !l)} />
              </div>
            </div>

            <div className={`space-y-1.5 ${shaderControlsLocked ? 'pointer-events-none opacity-65' : ''}`}>
              {shaderId === 'metallic' && (
                <>
                  <SliderRow
                    label="Metallic"
                    description="Kesan pantulan logam krom berkilau (Chrome surface reflectivity)"
                    value={shaderParams.metallic}
                    min={0}
                    max={1.0}
                    step={0.02}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, metallic: v })}
                  />
                  <SliderRow
                    label="Surface Gloss"
                    description="Kelancaran pantulan cermin licin berkilat (Mirror sheen gloss)"
                    value={shaderParams.glossiness}
                    min={0}
                    max={1.0}
                    step={0.02}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, glossiness: v })}
                  />
                  <SliderRow
                    label="Specular"
                    description="Kekuatan titik pantulan kilauan cahaya (Highlight intensity)"
                    value={shaderParams.specularIntensity}
                    min={0.2}
                    max={2.2}
                    step={0.05}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, specularIntensity: v })}
                  />
                  <SliderRow
                    label="Fresnel Rim"
                    description="Kilauan garis tepi badan bila dipandang dari sisi (Rim edge sheen)"
                    value={shaderParams.rimIntensity}
                    min={0}
                    max={1.5}
                    step={0.02}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, rimIntensity: v })}
                  />
                </>
              )}
              {shaderId === 'dlss5' && (
                <>
                  <SliderRow
                    label="Edge Sharpness"
                    description="Ketajaman garisan kontur perinci (Micro-edge sharpness definition)"
                    value={shaderParams.dlssSharpness}
                    min={0}
                    max={1.5}
                    step={0.05}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, dlssSharpness: v })}
                  />
                  <SliderRow
                    label="Micro-Clarity"
                    description="Kejelasan tekstur · Menyerlahkan perincian halus (Texture clarity boost)"
                    value={shaderParams.dlssClarity}
                    min={0}
                    max={1.5}
                    step={0.05}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, dlssClarity: v })}
                  />
                  <SliderRow
                    label="Skin Glow"
                    description="Kilauan kulit sutera berseri (Subtle dermal SSS glow)"
                    value={shaderParams.dlssSkinGlow}
                    min={0}
                    max={1.5}
                    step={0.05}
                    rose
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, dlssSkinGlow: v })}
                  />
                  <SliderRow
                    label="Polish Gloss"
                    description="Kehalusan kilatan permukaan model (High-fidelity surface polish)"
                    value={shaderParams.glossiness}
                    min={0}
                    max={1.0}
                    step={0.02}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, glossiness: v })}
                  />
                  <SliderRow
                    label="Specular"
                    description="Titik pantulan cahaya kemas (Specular highlight definition)"
                    value={shaderParams.specularIntensity}
                    min={0.2}
                    max={2.0}
                    step={0.05}
                    locked={shaderControlsLocked}
                    onChange={(v) => onShaderChange(shaderId, { ...shaderParams, specularIntensity: v })}
                  />
                </>
              )}
              {shaderId !== 'metallic' && (
                <SliderRow
                  label="Rim Glow"
                  description="Aura cahaya belakang menyinari tepi badan (Backlight silhouette aura)"
                  value={shaderParams.rimIntensity}
                  min={0}
                  max={1.5}
                  step={0.02}
                  locked={shaderControlsLocked}
                  onChange={(v) => onShaderChange(shaderId, { ...shaderParams, rimIntensity: v })}
                />
              )}
              <SliderRow
                label="Saturation"
                description="Kepekatan warna keseluruhan · Warna ceria atau lembut (Color vibrancy)"
                value={shaderParams.saturation}
                min={0.5}
                max={2.2}
                step={0.04}
                locked={shaderControlsLocked}
                onChange={(v) => onShaderChange(shaderId, { ...shaderParams, saturation: v })}
              />
              <SliderRow
                label="Contrast"
                description="Perbezaan antara kawasan gelap dan terang (Visual contrast punch)"
                value={shaderParams.contrast}
                min={0.8}
                max={1.6}
                step={0.02}
                locked={shaderControlsLocked}
                onChange={(v) => onShaderChange(shaderId, { ...shaderParams, contrast: v })}
              />
              <SliderRow
                label="Light Angle"
                description="Sudut pusingan lampu studio 360° mengelilingi model (Studio key light azimuth)"
                value={shaderParams.lightAzimuth}
                min={-180}
                max={180}
                step={5}
                unit="°"
                locked={shaderControlsLocked}
                onChange={(v) => onShaderChange(shaderId, { ...shaderParams, lightAzimuth: v })}
              />
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: EDITOR ==================== */}
      {(activeTab === 'editor' || visitedTabs.editor) && (
        <div className={activeTab === 'editor' ? 'space-y-2.5' : 'hidden'}>
          <SegmentedTabs
            value={editorSubTab}
            onChange={(v) => setEditorSubTab(v as EditorSubTab)}
            items={[
              { id: 'shape', label: 'Shape' },
              { id: 'outfit', label: 'Outfit' },
              { id: 'stage', label: importedStage ? 'Stage •' : 'Stage' },
              { id: 'pose', label: 'Pose' },
              { id: 'save', label: 'Save' },
            ]}
          />

          {editorSubTab === 'shape' && (
            <div className={`bg-white/[0.03] p-2.5 rounded-lg border ${shapeLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
              <SectionHeader
                title="Body Shape & Placement"
                accent="rose"
                locked={shapeLocked}
                onToggleLock={() => setShapeLocked((l) => !l)}
                onReset={() => onBodyProportionsChange({ ...DEFAULT_BODY_PROPORTIONS })}
              />
              <div className={`space-y-1.5 ${shapeLocked ? 'pointer-events-none opacity-65' : ''}`}>
                <SliderRow
                  label="Boob Size"
                  description="Saiz payudara model (Breast size scaling)"
                  value={bodyProportions.boobSize}
                  defaultValue={DEFAULT_BODY_PROPORTIONS.boobSize}
                  min={0.5}
                  max={2.2}
                  step={0.05}
                  unit="x"
                  rose
                  locked={shapeLocked}
                  onChange={(v) => onBodyProportionsChange({ ...bodyProportions, boobSize: v })}
                />
                <SliderRow
                  label="Boob Spacing"
                  description="Jarak kelebaran payudara kiri & kanan (Bust cleavage separation)"
                  value={bodyProportions.boobSpacing ?? 1.0}
                  defaultValue={DEFAULT_BODY_PROPORTIONS.boobSpacing ?? 1.0}
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  unit="x"
                  rose
                  locked={shapeLocked}
                  onChange={(v) => onBodyProportionsChange({ ...bodyProportions, boobSpacing: v })}
                />
                <SliderRow
                  label="Ass Size"
                  description="Saiz punggung & pinggul (Glutes & hip volume)"
                  value={bodyProportions.assSize}
                  defaultValue={DEFAULT_BODY_PROPORTIONS.assSize}
                  min={0.5}
                  max={2.2}
                  step={0.05}
                  unit="x"
                  rose
                  locked={shapeLocked}
                  onChange={(v) => onBodyProportionsChange({ ...bodyProportions, assSize: v })}
                />
                <SliderRow
                  label="Thigh Size"
                  description="Ketebalan peha (Thigh thickness & fullness)"
                  value={bodyProportions.thighSize}
                  defaultValue={DEFAULT_BODY_PROPORTIONS.thighSize}
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  unit="x"
                  rose
                  locked={shapeLocked}
                  onChange={(v) => onBodyProportionsChange({ ...bodyProportions, thighSize: v })}
                />
                <SliderRow
                  label="Arm Clearance"
                  description="Kelegaan bukaan lengan daripada menyentuh badan/dada (Armpit clearance angle)"
                  value={bodyProportions.armClearance ?? 0.0}
                  defaultValue={DEFAULT_BODY_PROPORTIONS.armClearance ?? 0.0}
                  min={-5.00}
                  max={20.00}
                  step={0.1}
                  unit="rad"
                  locked={shapeLocked}
                  onChange={(v) => onBodyProportionsChange({ ...bodyProportions, armClearance: v })}
                />

                <div className="pt-1.5 border-t border-white/10 space-y-1.5">
                  <SliderRow
                    label="Stage X"
                    description="Kedudukan kiri (-) atau kanan (+) atas pentas (Side position on stage)"
                    value={characterTransform.posX}
                    defaultValue={0}
                    min={-2.5}
                    max={2.5}
                    step={0.05}
                    unit="m"
                    locked={shapeLocked}
                    onChange={(v) =>
                    onCharacterTransformChange(v, characterTransform.posZ, characterTransform.rotationY)
                  }
                  />
                  <SliderRow
                    label="Stage Depth Z"
                    description="Kedudukan depan (-) atau belakang (+) pentas (Front/back depth)"
                    value={characterTransform.posZ}
                    defaultValue={0}
                    min={-2.5}
                    max={2.5}
                    step={0.05}
                    unit="m"
                    locked={shapeLocked}
                    onChange={(v) =>
                      onCharacterTransformChange(characterTransform.posX, v, characterTransform.rotationY)
                    }
                  />
                  <SliderRow
                    label="Turn Angle"
                    description="Sudut pusingan hadapan model (Model heading rotation)"
                    value={Math.round((characterTransform.rotationY * 180) / Math.PI)}
                    defaultValue={0}
                    min={-180}
                    max={180}
                    step={5}
                    unit="°"
                    locked={shapeLocked}
                    onChange={(deg) =>
                      onCharacterTransformChange(
                        characterTransform.posX,
                        characterTransform.posZ,
                        (deg * Math.PI) / 180
                      )
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {editorSubTab === 'outfit' && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => onTogglePartKeyword('skirt', !hasVisibleSkirt)}
                  disabled={skirtParts.length === 0}
                  className={`h-8 px-2 rounded-md text-[11px] font-medium border flex items-center justify-center gap-1 ${
                    skirtParts.length === 0
                      ? 'bg-white/[0.02] border-white/10 text-slate-600 cursor-not-allowed'
                      : hasVisibleSkirt
                      ? 'bg-rose-500/15 border-rose-400/45 text-rose-200'
                      : 'bg-cyan-500/15 border-cyan-400/45 text-cyan-200'
                  }`}
                >
                  {hasVisibleSkirt ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  <span>Skirt</span>
                </button>
                <button
                  onClick={() => onTogglePartKeyword('shirt', !hasVisibleShirt)}
                  disabled={shirtParts.length === 0}
                  className={`h-8 px-2 rounded-md text-[11px] font-medium border flex items-center justify-center gap-1 ${
                    shirtParts.length === 0
                      ? 'bg-white/[0.02] border-white/10 text-slate-600 cursor-not-allowed'
                      : hasVisibleShirt
                      ? 'bg-rose-500/15 border-rose-400/45 text-rose-200'
                      : 'bg-cyan-500/15 border-cyan-400/45 text-cyan-200'
                  }`}
                >
                  {hasVisibleShirt ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  <span>Shirt</span>
                </button>
                <button
                  onClick={onRestoreAllParts}
                  className="h-8 px-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/12 text-[11px] font-medium text-cyan-200 flex items-center justify-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Show All</span>
                </button>
              </div>

              <input
                type="text"
                value={partQuery}
                onChange={(e) => setPartQuery(e.target.value)}
                placeholder={`Filter ${parts.length} parts...`}
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/12 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400/60"
              />

              <div className="space-y-1 max-h-56 overflow-y-auto studio-scroll">
                {filteredParts.length === 0 ? (
                  <div className="text-xs text-slate-400 py-3 text-center">No matching parts.</div>
                ) : (
                  filteredParts.map((part) => (
                    <div
                      key={part.id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-white/[0.03] border border-white/10"
                    >
                      <div className="min-w-0">
                        <div className={`text-xs truncate ${part.visible ? 'text-slate-100' : 'text-slate-500 line-through'}`}>
                          {part.name}
                        </div>
                        <div className="text-[10px] text-slate-400">{part.category}</div>
                      </div>
                      <button
                        onClick={() => onTogglePart(part.id, !part.visible)}
                        className={`h-7 px-2.5 rounded text-[11px] font-medium border shrink-0 ${
                          part.visible
                            ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                            : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                        }`}
                      >
                        {part.visible ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {editorSubTab === 'stage' && (
            <div className="space-y-2.5">
              {!importedStage ? (
                <div className="bg-white/[0.03] p-3 rounded-lg border border-white/10 space-y-2.5 text-center">
                  <div className="w-8 h-8 rounded-lg bg-cyan-500/12 border border-cyan-400/30 text-cyan-300 flex items-center justify-center mx-auto">
                    <Box className="w-4 h-4" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-white">Tiada Pentas Dimuat / No Stage Loaded</div>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      Import pentas 3D (.glb, .gltf, .pmx, .pmd, .obj, .zip) atau gambar 360° untuk laras saiz, posisi, shader pentas &amp; kesan outline Neon / Bloom / Api.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => stageFileInputRef.current?.click()}
                      className="flex-1 h-8 rounded-md bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-100 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Import Stage</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportSubTab('stages');
                        onTabChange('import');
                      }}
                      className="h-8 px-2.5 rounded-md bg-white/5 hover:bg-white/12 border border-white/12 text-slate-200 text-[11px] font-medium"
                    >
                      Go to Import →
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Active Stage Header */}
                  <div className="bg-white/[0.03] px-2.5 py-2 rounded-lg border border-cyan-400/30 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-white truncate">{importedStage.name}</span>
                        <span className="text-[9px] font-mono-tabular uppercase px-1 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 shrink-0">
                          {importedStage.format}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {importedStage.sourceType === '3d_mesh' ? '3D Mesh Stage' : '360° Panorama Backdrop'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStageVisibleChange?.(!importedStage.visible)}
                        className={`h-7 px-2 rounded text-[10px] font-medium border flex items-center gap-1 ${
                          importedStage.visible
                            ? 'bg-white/6 border-white/15 text-slate-200 hover:bg-white/12'
                            : 'bg-amber-500/18 border-amber-400/45 text-amber-200'
                        }`}
                        title={importedStage.visible ? 'Hide Stage' : 'Show Stage'}
                      >
                        {importedStage.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{importedStage.visible ? 'On' : 'Off'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => stageFileInputRef.current?.click()}
                        className="h-7 px-2 rounded text-[10px] font-medium border bg-cyan-500/12 border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/22"
                        title="Change Stage File"
                      >
                        Swap
                      </button>
                      <button
                        type="button"
                        onClick={onRemoveStage}
                        className="h-7 w-7 rounded border bg-rose-500/12 border-rose-400/35 text-rose-200 hover:bg-rose-500/22 flex items-center justify-center"
                        title="Remove Stage"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {importedStage.sourceType === '3d_mesh' ? (
                    <>
                      {/* 1. Stage Transform & Placement */}
                      <div
                        className={`bg-white/[0.03] p-2.5 rounded-lg border ${
                          stageTransformLocked ? 'border-white/10' : 'border-cyan-400/30'
                        } space-y-2`}
                      >
                        <SectionHeader
                          title="Stage Transform"
                          accent="cyan"
                          locked={stageTransformLocked}
                          onToggleLock={() => setStageTransformLocked((l) => !l)}
                          onReset={() => onStageTransformChange?.(1.0, 0, 0, 0, 0)}
                        />
                        <div className={`space-y-1.5 ${stageTransformLocked ? 'pointer-events-none opacity-65' : ''}`}>
                          <SliderRow
                            label="Stage Scale"
                            description="Skala saiz keseluruhan pentas 3D (Overall 3D stage size)"
                            value={importedStage.scale}
                            defaultValue={1.0}
                            min={0.05}
                            max={10.0}
                            step={0.05}
                            unit="x"
                            locked={stageTransformLocked}
                            onChange={(v) =>
                              onStageTransformChange?.(v, importedStage.posY, importedStage.rotY, importedStage.posX, importedStage.posZ)
                            }
                          />
                          <SliderRow
                            label="Position X"
                            description="Gerak pentas kiri atau kanan (Horizontal left/right offset)"
                            value={importedStage.posX}
                            defaultValue={0}
                            min={-10}
                            max={10}
                            step={0.05}
                            unit="m"
                            locked={stageTransformLocked}
                            onChange={(v) =>
                              onStageTransformChange?.(importedStage.scale, importedStage.posY, importedStage.rotY, v, importedStage.posZ)
                            }
                          />
                          <SliderRow
                            label="Elevation Y"
                            description="Ketinggian lantai pentas (Stage height elevation)"
                            value={importedStage.posY}
                            defaultValue={0}
                            min={-5}
                            max={5}
                            step={0.05}
                            unit="m"
                            locked={stageTransformLocked}
                            onChange={(v) =>
                              onStageTransformChange?.(importedStage.scale, v, importedStage.rotY, importedStage.posX, importedStage.posZ)
                            }
                          />
                          <SliderRow
                            label="Position Z"
                            description="Gerak pentas depan atau belakang (Forward/back depth offset)"
                            value={importedStage.posZ}
                            defaultValue={0}
                            min={-10}
                            max={10}
                            step={0.05}
                            unit="m"
                            locked={stageTransformLocked}
                            onChange={(v) =>
                              onStageTransformChange?.(importedStage.scale, importedStage.posY, importedStage.rotY, importedStage.posX, v)
                            }
                          />
                          <SliderRow
                            label="Rotation Y"
                            description="Pusingan sudut hadap pentas (Stage rotation heading)"
                            value={Math.round((importedStage.rotY * 180) / Math.PI)}
                            defaultValue={0}
                            min={-180}
                            max={180}
                            step={5}
                            unit="°"
                            locked={stageTransformLocked}
                            onChange={(deg) =>
                              onStageTransformChange?.(
                                importedStage.scale,
                                importedStage.posY,
                                (deg * Math.PI) / 180,
                                importedStage.posX,
                                importedStage.posZ
                              )
                            }
                          />
                        </div>
                      </div>

                      {/* 2. Stage Shader ON / OFF */}
                      <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                              <Layers className="w-3.5 h-3.5 text-cyan-300" />
                              <span>Stage Shader</span>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight mt-0.5">
                              {stageEffects.useShader
                                ? `Aktif: guna shader "${activeShaderDisplayName}" pada pentas.`
                                : 'Mati: papar tekstur & material asal pentas.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onStageEffectsChange?.({ useShader: !stageEffects.useShader })}
                            className={`h-7 px-3 rounded-md text-[11px] font-semibold border transition-colors shrink-0 ${
                              stageEffects.useShader
                                ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
                                : 'bg-white/5 border-white/15 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {stageEffects.useShader ? 'ON' : 'OFF'}
                          </button>
                        </div>
                        {stageEffects.useShader && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/8 text-[10px]">
                            <span className="text-slate-300 truncate">
                              Linked shader: <span className="text-cyan-200 font-semibold">{activeShaderDisplayName}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onTabChange('shaders')}
                              className="text-cyan-300 hover:text-cyan-200 font-medium shrink-0"
                            >
                              Tune in Shaders →
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 3. Stage Outline FX (Neon Light · Bloom · Animated Fire) */}
                      <div
                        className={`bg-white/[0.03] p-2.5 rounded-lg border ${
                          stageEffects.neonOutline || stageEffects.bloom || stageEffects.animatedFire
                            ? 'border-amber-400/40'
                            : 'border-white/10'
                        } space-y-2.5`}
                      >
                        <SectionHeader
                          title="Stage Outline FX"
                          accent="rose"
                          locked={stageFxLocked}
                          onToggleLock={() => setStageFxLocked((l) => !l)}
                          onReset={() =>
                            onStageEffectsChange?.({
                              neonOutline: false,
                              bloom: false,
                              animatedFire: false,
                              outlineColor: DEFAULT_STAGE_EFFECTS.outlineColor,
                              outlineIntensity: DEFAULT_STAGE_EFFECTS.outlineIntensity,
                              bloomStrength: DEFAULT_STAGE_EFFECTS.bloomStrength,
                              fireSpeed: DEFAULT_STAGE_EFFECTS.fireSpeed,
                              fireIntensity: DEFAULT_STAGE_EFFECTS.fireIntensity,
                              edgeThreshold: DEFAULT_STAGE_EFFECTS.edgeThreshold,
                            })
                          }
                        />

                        {/* 1-Tap Quick Presets */}
                        <div className="grid grid-cols-4 gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onStageEffectsChange?.({
                                neonOutline: false,
                                bloom: false,
                                animatedFire: false,
                              })
                            }
                            className={`h-6 rounded text-[10px] font-medium border ${
                              !stageEffects.neonOutline && !stageEffects.bloom && !stageEffects.animatedFire
                                ? 'bg-white/15 border-white/40 text-white'
                                : 'bg-white/[0.02] border-white/10 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Off
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStageEffectsChange?.({
                                neonOutline: true,
                                bloom: true,
                                animatedFire: false,
                                outlineColor: '#22d3ee',
                                outlineIntensity: 1.45,
                                bloomStrength: 1.3,
                              })
                            }
                            className={`h-6 rounded text-[10px] font-medium border ${
                              stageEffects.neonOutline && stageEffects.bloom && !stageEffects.animatedFire
                                ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
                                : 'bg-white/[0.02] border-white/10 text-slate-300 hover:border-cyan-400/40'
                            }`}
                          >
                            Neon Bloom
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStageEffectsChange?.({
                                neonOutline: false,
                                bloom: true,
                                animatedFire: true,
                                outlineColor: '#f97316',
                                bloomStrength: 1.2,
                                fireIntensity: 1.45,
                                fireSpeed: 1.25,
                              })
                            }
                            className={`h-6 rounded text-[10px] font-medium border ${
                              !stageEffects.neonOutline && stageEffects.animatedFire
                                ? 'bg-orange-500/25 border-orange-400/60 text-orange-100'
                                : 'bg-white/[0.02] border-white/10 text-slate-300 hover:border-orange-400/40'
                            }`}
                          >
                            Inferno
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStageEffectsChange?.({
                                neonOutline: true,
                                bloom: true,
                                animatedFire: true,
                                outlineColor: '#f43f5e',
                                outlineIntensity: 1.35,
                                bloomStrength: 1.35,
                                fireIntensity: 1.25,
                                fireSpeed: 1.35,
                              })
                            }
                            className={`h-6 rounded text-[10px] font-medium border ${
                              stageEffects.neonOutline && stageEffects.bloom && stageEffects.animatedFire
                                ? 'bg-rose-500/25 border-rose-400/60 text-rose-100'
                                : 'bg-white/[0.02] border-white/10 text-slate-300 hover:border-rose-400/40'
                            }`}
                          >
                            Cyber Flame
                          </button>
                        </div>

                        {/* Independent Layer Toggles */}
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onStageEffectsChange?.({ neonOutline: !stageEffects.neonOutline })}
                            className={`h-8 rounded-md text-[10px] font-semibold border flex items-center justify-center gap-1 transition-colors ${
                              stageEffects.neonOutline
                                ? 'bg-cyan-500/22 border-cyan-400/60 text-cyan-100'
                                : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Zap className="w-3 h-3" />
                            <span>Neon</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onStageEffectsChange?.({ bloom: !stageEffects.bloom })}
                            className={`h-8 rounded-md text-[10px] font-semibold border flex items-center justify-center gap-1 transition-colors ${
                              stageEffects.bloom
                                ? 'bg-amber-500/22 border-amber-400/60 text-amber-100'
                                : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Sun className="w-3 h-3" />
                            <span>Bloom</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onStageEffectsChange?.({ animatedFire: !stageEffects.animatedFire })}
                            className={`h-8 rounded-md text-[10px] font-semibold border flex items-center justify-center gap-1 transition-colors ${
                              stageEffects.animatedFire
                                ? 'bg-orange-500/25 border-orange-400/65 text-orange-100'
                                : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Flame className="w-3 h-3" />
                            <span>Fire</span>
                          </button>
                        </div>

                        {(stageEffects.neonOutline || stageEffects.bloom || stageEffects.animatedFire) && (
                          <div className={`space-y-2 pt-1 border-t border-white/10 ${stageFxLocked ? 'pointer-events-none opacity-65' : ''}`}>
                            {/* Outline / Glow Color Swatches */}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-medium text-slate-300">
                                {stageEffects.animatedFire && stageEffects.neonOutline
                                  ? 'Neon Fire Tint'
                                  : stageEffects.animatedFire && !stageEffects.neonOutline
                                  ? 'Glow Color'
                                  : 'Outline Color'}
                              </span>
                              <div className="flex items-center gap-1">
                                {STAGE_OUTLINE_SWATCHES.map((sw) => (
                                  <button
                                    key={sw.hex}
                                    type="button"
                                    title={sw.label}
                                    onClick={() => onStageEffectsChange?.({ outlineColor: sw.hex })}
                                    className={`w-4 h-4 rounded-full border transition-transform ${
                                      stageEffects.outlineColor.toLowerCase() === sw.hex
                                        ? 'border-white scale-115'
                                        : 'border-white/25 hover:scale-105'
                                    }`}
                                    style={{ backgroundColor: sw.hex }}
                                  />
                                ))}
                                <label
                                  className="w-5 h-5 rounded border border-white/25 overflow-hidden cursor-pointer flex items-center justify-center bg-white/5"
                                  title="Custom color picker"
                                >
                                  <input
                                    type="color"
                                    value={stageEffects.outlineColor}
                                    onChange={(e) => onStageEffectsChange?.({ outlineColor: e.target.value })}
                                    className="w-6 h-6 -m-1 cursor-pointer bg-transparent border-0"
                                  />
                                </label>
                              </div>
                            </div>

                            {stageEffects.neonOutline && (
                              <SliderRow
                                label="Neon Intensity"
                                description="Kecerahan garisan lampu neon pada bucu pentas"
                                value={stageEffects.outlineIntensity}
                                defaultValue={DEFAULT_STAGE_EFFECTS.outlineIntensity}
                                min={0.2}
                                max={2.5}
                                step={0.05}
                                unit="x"
                                locked={stageFxLocked}
                                onChange={(v) => onStageEffectsChange?.({ outlineIntensity: v })}
                              />
                            )}

                            {stageEffects.bloom && (
                              <SliderRow
                                label="Bloom Strength"
                                description="Kesan sinaran cahaya lembut di sekeliling pentas"
                                value={stageEffects.bloomStrength}
                                defaultValue={DEFAULT_STAGE_EFFECTS.bloomStrength}
                                min={0.2}
                                max={2.5}
                                step={0.05}
                                unit="x"
                                locked={stageFxLocked}
                                onChange={(v) => onStageEffectsChange?.({ bloomStrength: v })}
                              />
                            )}

                            {stageEffects.animatedFire && (
                              <>
                                <SliderRow
                                  label="Fire Intensity"
                                  description="Saiz & marak api bernyawa di sekeliling outline pentas"
                                  value={stageEffects.fireIntensity}
                                  defaultValue={DEFAULT_STAGE_EFFECTS.fireIntensity}
                                  min={0.2}
                                  max={2.5}
                                  step={0.05}
                                  unit="x"
                                  rose
                                  locked={stageFxLocked}
                                  onChange={(v) => onStageEffectsChange?.({ fireIntensity: v })}
                                />
                                <SliderRow
                                  label="Fire Speed"
                                  description="Kelajuan nyalaan & gerakan api naik ke atas"
                                  value={stageEffects.fireSpeed}
                                  defaultValue={DEFAULT_STAGE_EFFECTS.fireSpeed}
                                  min={0.2}
                                  max={3.0}
                                  step={0.05}
                                  unit="x"
                                  rose
                                  locked={stageFxLocked}
                                  onChange={(v) => onStageEffectsChange?.({ fireSpeed: v })}
                                />
                              </>
                            )}

                            <SliderRow
                              label="Edge Threshold"
                              description="Sudut garisan outline (rendah = lebih banyak detail)"
                              value={stageEffects.edgeThreshold}
                              defaultValue={DEFAULT_STAGE_EFFECTS.edgeThreshold}
                              min={6}
                              max={65}
                              step={1}
                              unit="°"
                              locked={stageFxLocked}
                              onChange={(v) => onStageEffectsChange?.({ edgeThreshold: v })}
                            />
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 text-[11px] text-slate-300 leading-relaxed">
                      Pentas gambar 360° dipaparkan sebagai latar belakang sfera. Untuk kawalan saiz, Stage Shader ON/OFF &amp; outline Neon / Bloom / Api, muat fail pentas 3D (.glb, .gltf, .pmx, .obj, .zip).
                    </div>
                  )}
                </>
              )}

              {/* Quick Studio Backdrop */}
              <div className="flex items-center justify-between gap-2 bg-white/[0.03] px-2.5 py-2 rounded-lg border border-white/10">
                <span className="text-[11px] font-medium text-slate-300">Backdrop</span>
                <div className="flex items-center gap-1">
                  {(['obsidian', 'studio_grid', 'midnight_cyclorama', 'transparent_dark'] as StageBackdrop[]).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => onBackdropChange(b)}
                      className={`px-2 py-1 rounded text-[10px] font-medium border ${
                        backdrop === b
                          ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                          : 'bg-transparent border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {b === 'obsidian' ? 'Dark' : b === 'studio_grid' ? 'Grid' : b === 'midnight_cyclorama' ? 'Night' : 'Alpha'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {editorSubTab === 'pose' && (
            <div className="space-y-2">
              {/* Camera Quick Bar */}
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
                <div className="flex flex-wrap gap-1">
                  <button
                    onClick={() => onCameraModeChange('free360')}
                    className={`h-7 px-2 rounded text-[11px] font-medium border ${
                      cameraMode === 'free360'
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                        : 'bg-transparent border-white/10 text-slate-300'
                    }`}
                  >
                    360° Free
                  </button>
                  {hasVMDCamera && (
                    <button
                      onClick={() => onCameraModeChange('vmd')}
                      className={`h-7 px-2 rounded text-[11px] font-medium border ${
                        cameraMode === 'vmd'
                          ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                          : 'bg-transparent border-white/10 text-slate-300'
                      }`}
                    >
                      VMD Cam
                    </button>
                  )}
                  <button
                    onClick={onToggleAutoOrbit360}
                    className={`h-7 px-2 rounded text-[11px] font-medium border ${
                      autoOrbit360
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                        : 'bg-transparent border-white/10 text-slate-300'
                    }`}
                  >
                    Auto Spin
                  </button>
                  <button
                    onClick={onResetCamera}
                    className="h-7 px-2 rounded bg-white/5 border border-white/10 text-[11px] text-cyan-200"
                  >
                    Reset Cam
                  </button>
                  <label className="h-7 px-2 rounded bg-cyan-500/15 border border-cyan-400/40 text-[11px] font-medium text-cyan-200 flex items-center gap-1 cursor-pointer">
                    <Camera className="w-3 h-3" />
                    <span>.VMD</span>
                    <input
                      type="file"
                      accept=".vmd"
                      onChange={(e) => {
                        if (e.target.files?.length && onUploadCameraVMD) {
                          onUploadCameraVMD(e.target.files);
                        }
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-6 gap-1">
                  {(
                    [
                      ['front', 'Front'],
                      ['back', 'Back'],
                      ['left', 'Left'],
                      ['right', 'Right'],
                      ['top', 'Top'],
                      ['under', 'Low'],
                    ] as const
                  ).map(([presetId, label]) => (
                    <button
                      key={presetId}
                      onClick={() => onSelectCameraPreset(presetId)}
                      className="h-7 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-slate-200"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Pose & Bone Tuning */}
              <div className={`bg-white/[0.03] p-2.5 rounded-lg border ${poseLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['idle', 'Idle'],
                      ['model_pose', 'Pose'],
                      ['hip_sway', 'Hip Sway'],
                      ['t_pose', 'T-Pose'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => onApplyPosePreset(id)}
                      className="h-7 px-2 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200"
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    onClick={onResetPose}
                    className="h-7 px-2 rounded bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] font-medium"
                  >
                    Reset
                  </button>
                  <button
                    onClick={onToggleSkeleton}
                    className={`h-7 px-2 rounded text-[11px] font-medium border flex items-center gap-1 ${
                      showSkeleton
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Bones</span>
                  </button>
                </div>

                <input
                  type="text"
                  value={boneQuery}
                  onChange={(e) => setBoneQuery(e.target.value)}
                  placeholder="Search bones (Waist, Breast, Glute, Head)..."
                  className="w-full h-7 px-2.5 rounded-md bg-white/[0.04] border border-white/12 text-[11px] text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400/60"
                />

                <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto studio-scroll">
                  {filteredBones.map((b) => (
                    <button
                      key={b.raw}
                      onClick={() => onSelectBone(b.raw)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                        selectedBone === b.raw
                          ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {b.en}
                    </button>
                  ))}
                </div>

                <div className="pt-1 border-t border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-cyan-200 truncate">{selectedBoneLabel}</span>
                    <LockToggle locked={poseLocked} onToggle={() => setPoseLocked((l) => !l)} />
                  </div>
                  <div className={`space-y-1 ${poseLocked ? 'pointer-events-none opacity-65' : ''}`}>
                    <SliderRow
                      label="Pitch X"
                      description="Condong ke depan atau ke belakang (Tilt forward/back)"
                      value={Math.round((boneOffset.rx * 180) / Math.PI)}
                      min={-120}
                      max={120}
                      step={1}
                      unit="°"
                      locked={poseLocked}
                      onChange={(deg) => onBoneOffsetChange(selectedBone, { ...boneOffset, rx: (deg * Math.PI) / 180 })}
                    />
                    <SliderRow
                      label="Yaw Y"
                      description="Pusingan ke kiri atau ke kanan (Rotate left/right)"
                      value={Math.round((boneOffset.ry * 180) / Math.PI)}
                      min={-120}
                      max={120}
                      step={1}
                      unit="°"
                      locked={poseLocked}
                      onChange={(deg) => onBoneOffsetChange(selectedBone, { ...boneOffset, ry: (deg * Math.PI) / 180 })}
                    />
                    <SliderRow
                      label="Roll Z"
                      description="Condong senget sisi bahu/tulang (Side lean/tilt)"
                      value={Math.round((boneOffset.rz * 180) / Math.PI)}
                      min={-120}
                      max={120}
                      step={1}
                      unit="°"
                      locked={poseLocked}
                      onChange={(deg) => onBoneOffsetChange(selectedBone, { ...boneOffset, rz: (deg * Math.PI) / 180 })}
                    />
                  </div>
                </div>
              </div>

              {/* Facial Expressions (Collapsible) */}
              {model && model.morphNames.length > 0 && (
                <div className="bg-white/[0.03] rounded-lg border border-white/10 overflow-hidden">
                  <button
                    onClick={() => setShowMorphs((s) => !s)}
                    className="w-full h-8 px-2.5 flex items-center justify-between text-[11px] font-semibold text-rose-200 hover:bg-white/5"
                  >
                    <span>Facial Expressions ({model.morphNames.length})</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMorphs ? 'rotate-180' : ''}`} />
                  </button>
                  {showMorphs && (
                    <div className="p-2.5 pt-1 border-t border-white/10 space-y-1.5">
                      <div className="flex justify-end">
                        <LockToggle locked={morphsLocked} onToggle={() => setMorphsLocked((l) => !l)} />
                      </div>
                      <div className={`space-y-1.5 ${morphsLocked ? 'pointer-events-none opacity-65' : ''}`}>
                        {model.morphNames.slice(0, 14).map((mn, idx) => (
                          <SliderRow
                            key={mn}
                            label={translateMMDName(mn, 'Expression', idx + 1)}
                            value={morphValues[mn] ?? 0}
                            min={0}
                            max={1}
                            step={0.05}
                            rose
                            locked={morphsLocked}
                            onChange={(v) => onMorphChange(mn, v)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {editorSubTab === 'save' && (
            <div className="space-y-2">
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-200">Save Model State</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={onSaveModelChanges}
                      className="h-7 px-2.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Save className="w-3 h-3" />
                      <span>Save</span>
                    </button>
                    <button
                      onClick={onExportPMX}
                      className="h-7 px-2.5 rounded-md bg-cyan-500/18 hover:bg-cyan-500/28 border border-cyan-400/45 text-cyan-200 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      <span>Export</span>
                    </button>
                  </div>
                </div>

                {hasSavedForActive && (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => onApplySavedChanges(activeSaveKey)}
                      className="flex-1 h-7 rounded-md bg-cyan-500/15 border border-cyan-400/45 text-cyan-200 text-[11px] font-medium"
                    >
                      Load Saved for Current
                    </button>
                    <button
                      onClick={() => onDeleteSavedChanges(activeSaveKey)}
                      aria-label="Delete saved preset"
                      className="h-7 px-2 rounded-md bg-rose-500/15 border border-rose-400/40 text-rose-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="text-[10px] text-slate-400 leading-snug">
                  {saveStatus || 'Saves body shape, outfit parts, pose, morphs, stage placement, physics & shader.'}
                </div>

                {savedModels.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1 border-t border-white/10">
                    {savedModels.slice(0, 6).map((sv) => (
                      <div key={sv.key} className="flex items-center gap-1 px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px]">
                        <button onClick={() => onApplySavedChanges(sv.key)} className="text-cyan-200 hover:underline truncate max-w-[110px]">
                          {sv.modelName}
                        </button>
                        <button onClick={() => onDeleteSavedChanges(sv.key)} className="text-rose-300 opacity-75 hover:opacity-100">
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Apply Current Changes to Global Settings */}
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-cyan-400/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-cyan-200">Apply Changes to Settings</span>
                  {onToggleAutoSaveSettings && (
                    <button
                      type="button"
                      onClick={onToggleAutoSaveSettings}
                      className={`h-5 px-2 rounded text-[9.5px] font-semibold border ${
                        autoSaveSettings
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-white/5 border-white/15 text-slate-400'
                      }`}
                    >
                      Auto-Save: {autoSaveSettings ? 'ON' : 'OFF'}
                    </button>
                  )}
                </div>
                {renderApplyOptionsGrid()}
                {saveSettingsStatus && (
                  <div className="text-[10px] text-cyan-300 bg-cyan-500/10 border border-cyan-400/30 rounded px-2 py-1">
                    {saveSettingsStatus}
                  </div>
                )}
              </div>

              {/* Cast Management */}
              <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">Stage Cast ({cast.length})</span>
                  <div className="flex items-center gap-1">
                    <button onClick={() => onAddBuiltinModel('aria_idol')} className="h-6 px-2 rounded bg-white/8 border border-white/12 text-[10px] text-cyan-200 flex items-center gap-0.5">
                      <Plus className="w-2.5 h-2.5" /> Aria
                    </button>
                    <button onClick={() => onAddBuiltinModel('luna_cyber')} className="h-6 px-2 rounded bg-white/8 border border-white/12 text-[10px] text-cyan-200 flex items-center gap-0.5">
                      <Plus className="w-2.5 h-2.5" /> Luna
                    </button>
                    <label className="h-6 px-2 rounded bg-rose-500/15 border border-rose-400/40 text-[10px] text-rose-200 flex items-center gap-0.5 cursor-pointer">
                      <Plus className="w-2.5 h-2.5" /> PMX
                      <input
                        type="file"
                        multiple
                        accept=".pmx,.pmd,.zip,.png,.jpg,.jpeg,.webp,.bmp,.tga"
                        onChange={(e) => {
                          if (e.target.files?.length) onUploadExtraModelFiles(e.target.files);
                          e.target.value = '';
                        }}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
                {cast.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {cast.map((c, idx) => {
                      const active = c.id === activeCharacterId;
                      return (
                        <div
                          key={c.id}
                          className={`flex items-center gap-1 rounded border px-2 py-0.5 ${
                            active ? 'bg-cyan-500/18 border-cyan-400/50' : 'bg-white/[0.03] border-white/10'
                          }`}
                        >
                          <button onClick={() => onSelectCharacter(c.id)} className={`text-[11px] font-medium truncate max-w-[115px] ${active ? 'text-cyan-200' : 'text-slate-200'}`}>
                            #{idx + 1} {c.name}
                          </button>
                          {cast.length > 1 && (
                            <button onClick={() => onRemoveCharacter(c.id)} className="text-rose-300">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 5: EXPORT ==================== */}
      {(activeTab === 'export' || visitedTabs.export) && (
        <div className={activeTab === 'export' ? 'space-y-2' : 'hidden'}>
          <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-200">
              <Video className="w-3.5 h-3.5" />
              <span>Video Recording</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  ['720p_60', '720p · 60FPS'],
                  ['720p_30', '720p · 30FPS'],
                  ['1080p_60', '1080p · 60FPS'],
                  ['1080p_30', '1080p · 30FPS'],
                ] as const
              ).map(([qId, qLabel]) => (
                <button
                  key={qId}
                  disabled={isRecording}
                  onClick={() => onExportQualityChange(qId)}
                  className={`h-7 px-1.5 rounded text-[10px] font-medium border whitespace-nowrap ${
                    exportQuality === qId
                      ? 'bg-rose-500/20 border-rose-400/55 text-rose-200'
                      : 'bg-white/[0.02] border-white/10 text-slate-400'
                  }`}
                >
                  {qLabel}
                </button>
              ))}
            </div>
            <button
              onClick={onToggleRecording}
              className={`h-8 w-full rounded-lg text-xs font-semibold border flex items-center justify-center gap-1 ${
                isRecording
                  ? 'bg-rose-500/30 border-rose-400 text-rose-100'
                  : 'bg-rose-500/18 hover:bg-rose-500/28 border-rose-400/45 text-rose-200'
              }`}
            >
              {isRecording ? (
                <>
                  <span>Stop &amp; Save (</span>
                  <span ref={recordingTimerRef} className="font-mono-tabular">00:00</span>
                  <span>)</span>
                </>
              ) : (
                'Start Video Record'
              )}
            </button>
          </div>

          <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                <ImageIcon className="w-3.5 h-3.5" />
                <span>PNG Snapshot</span>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transparentSnapshot}
                  onChange={onToggleTransparentSnapshot}
                  className="accent-cyan-400 w-3.5 h-3.5"
                />
                <span>Transparent</span>
              </label>
            </div>
            <button
              onClick={onCapturePNG}
              className="h-8 w-full rounded-lg bg-cyan-500/18 hover:bg-cyan-500/28 border border-cyan-400/45 text-cyan-200 text-xs font-semibold"
            >
              Save PNG
            </button>
          </div>

          <div className="bg-white/[0.03] p-2.5 rounded-lg border border-white/10 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
              <FileArchive className="w-3.5 h-3.5" />
              <span>WebFreeAPK &amp; Source</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={onDownloadAPKBundle}
                className="h-8 rounded-lg bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/45 text-amber-200 text-[11px] font-semibold px-2"
              >
                FreeWebToAPK
              </button>
              <button
                onClick={onDownloadSourceZip}
                className="h-8 rounded-lg bg-white/5 hover:bg-white/10 border border-white/12 text-slate-200 text-[11px] font-semibold px-2"
              >
                Full Source .ZIP
              </button>
            </div>
          </div>

          {/* Phone Storage & Settings Backup */}
          <div className="bg-white/[0.03] p-2.5 rounded-lg border border-cyan-400/25 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200 min-w-0">
                <HardDrive className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Phone Storage &amp; Settings</span>
              </div>
              {onToggleAutoSaveSettings && (
                <button
                  type="button"
                  onClick={onToggleAutoSaveSettings}
                  title="Tutup Auto-Save jika mahu cuba ubah slider tanpa tukar tetapan disimpan"
                  className={`h-5 px-2 rounded text-[9.5px] font-semibold border shrink-0 ${
                    autoSaveSettings
                      ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-slate-400'
                  }`}
                >
                  Auto-Save: {autoSaveSettings ? 'ON' : 'OFF'}
                </button>
              )}
            </div>
            <p className="text-[10px] text-slate-400 leading-tight">
              Tanda bahagian perubahan semasa yang anda mahu simpan ke tetapan telefon. Matikan Auto-Save jika mahu uji slider dahulu sebelum tekan Apply.
            </p>

            {renderApplyOptionsGrid()}

            <input
              ref={settingsFileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && onImportSettingsFile) {
                  onImportSettingsFile(f);
                }
                e.target.value = '';
              }}
            />

            <div className="space-y-1.5 pt-1 border-t border-white/10">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onExportSettingsFile}
                  className="h-7 rounded-md bg-white/5 hover:bg-white/10 border border-white/12 text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>Export Backup (.json)</span>
                </button>
                <button
                  type="button"
                  onClick={() => settingsFileInputRef.current?.click()}
                  className="h-7 rounded-md bg-white/5 hover:bg-white/10 border border-white/12 text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1"
                >
                  <FolderOpen className="w-3 h-3" />
                  <span>Restore (.json)</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onResetAllSettings}
                className="w-full h-6 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/25 text-rose-300 text-[10px] font-medium flex items-center justify-center gap-1"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset All Settings to Factory Default</span>
              </button>
            </div>

            {saveSettingsStatus && (
              <div className="text-[10px] text-cyan-300 bg-cyan-500/10 border border-cyan-400/30 rounded px-2 py-1">
                {saveSettingsStatus}
              </div>
            )}
          </div>

          {exportStatus && (
            <div className="text-[11px] text-cyan-200 bg-cyan-500/10 border border-cyan-400/25 rounded-lg px-2.5 py-1.5">
              {exportStatus}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Desktop: Non-blocking right edge floating inspector (leaves center character 100% open) */}
      {/* Mobile: Compact bottom drawer directly above the slim control bar */}
      {!collapsed && (
        <aside
          style={{
            backgroundColor: `rgba(9, 13, 22, ${uiOpacity})`,
            borderColor: `rgba(255, 255, 255, ${(0.06 + uiOpacity * 0.08).toFixed(3)})`,
          }}
          className={`
            studio-dock-layer pointer-events-auto
            fixed left-2 right-2 bottom-[88px] max-h-[34dvh]
            md:left-auto md:right-3 md:top-12 md:bottom-16 md:w-[324px] md:max-h-none
            flex flex-col rounded-xl border shadow-2xl overflow-hidden
            ${uiOpacity >= 0.25 ? 'backdrop-blur-md' : ''}
          `}
        >
          {/* Compact Inspector Header */}
          <div className="h-9 px-2.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 bg-white/[0.02]">
            <span className="text-xs font-semibold text-white truncate">
              {TAB_TITLES[activeTab]}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowQuickApply((s) => !s)}
                title="Apply current changes to saved settings"
                className={`h-6 px-2 rounded text-[10px] font-medium border flex items-center gap-1 transition-colors ${
                  applyJustSaved
                    ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200'
                    : showQuickApply
                    ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
                    : 'bg-cyan-500/12 hover:bg-cyan-500/22 border-cyan-400/35 text-cyan-200'
                }`}
              >
                {applyJustSaved ? <Check className="w-2.5 h-2.5" /> : <Save className="w-2.5 h-2.5" />}
                <span>{applyJustSaved ? 'Saved' : 'Apply'}</span>
              </button>
              <button
                onClick={toggleAllSliderLocks}
                title={anySliderUnlocked ? 'Lock all sliders for safe scrolling' : 'Unlock all sliders'}
                className={`h-6 px-2 rounded text-[10px] font-medium border flex items-center gap-1 transition-colors ${
                  anySliderUnlocked
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-white/5 border-white/12 text-cyan-200'
                }`}
              >
                {anySliderUnlocked ? <Unlock className="w-2.5 h-2.5" /> : <Shield className="w-2.5 h-2.5" />}
                <span>{anySliderUnlocked ? 'Lock All' : 'Scroll Safe'}</span>
              </button>
              <button
                onClick={onToggleCollapse}
                aria-label="Hide panel"
                title="Hide panel"
                className="w-6 h-6 rounded bg-white/5 hover:bg-white/12 border border-white/10 flex items-center justify-center text-slate-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {showQuickApply && (
            <div className="px-2.5 py-2 border-b border-cyan-400/30 bg-[#0b1222]/95 space-y-1.5 shrink-0 max-h-[calc(100%-36px)] overflow-y-auto studio-scroll">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-cyan-200">
                  Apply Current Changes to Settings
                </span>
                <div className="flex items-center gap-1">
                  {onToggleAutoSaveSettings && (
                    <button
                      type="button"
                      onClick={onToggleAutoSaveSettings}
                      className={`h-5 px-1.5 rounded text-[9px] font-semibold border ${
                        autoSaveSettings
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-white/5 border-white/15 text-slate-400'
                      }`}
                    >
                      Auto: {autoSaveSettings ? 'ON' : 'OFF'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowQuickApply(false)}
                    aria-label="Close apply panel"
                    className="text-slate-400 hover:text-white p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {renderApplyOptionsGrid()}
              {saveSettingsStatus && (
                <div className="text-[9.5px] text-cyan-300 bg-cyan-500/10 border border-cyan-400/30 rounded px-2 py-1 leading-tight">
                  {saveSettingsStatus}
                </div>
              )}
            </div>
          )}

          {renderInspectorBody()}
        </aside>
      )}

      {/* Compact Bottom Control Bar (Desktop: single centered floating pill; Mobile: compact 2-row strip) */}
      <div
        className="
          studio-dock-layer pointer-events-auto
          fixed bottom-0 left-0 right-0 px-2 pb-[max(6px,env(safe-area-inset-bottom))]
          md:bottom-2.5 md:left-1/2 md:right-auto md:-translate-x-1/2 md:px-0 md:pb-0 md:w-[min(835px,calc(100vw-24px))]
        "
      >
        <div
          style={{
            backgroundColor: `rgba(9, 13, 22, ${uiOpacity})`,
            borderColor: `rgba(255, 255, 255, ${(0.06 + uiOpacity * 0.08).toFixed(3)})`,
          }}
          className={`rounded-xl border shadow-xl overflow-hidden ${
            uiOpacity >= 0.25 ? 'backdrop-blur-md' : ''
          }`}
        >
          {/* Desktop Single-Row Compact Bar */}
          <div className="hidden md:flex items-center gap-2 px-2.5 h-11">
            {renderTransport(false)}
            <div className="h-5 w-px bg-white/12 shrink-0" />
            <nav className="flex items-center gap-0.5 shrink-0" aria-label="Studio sections">
              {TAB_ITEMS.map((tab) => {
                const isOpen = !collapsed && activeTab === tab.id;
                const highlightPatch = tab.id === 'ailab' && hasAiPatchReady && !isOpen;
                return (
                  <button
                    key={tab.id}
                    onClick={() => onTabChange(tab.id)}
                    className={`h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isOpen
                        ? 'bg-cyan-500/22 text-cyan-200 border border-cyan-400/45'
                        : highlightPatch
                        ? 'bg-emerald-500/14 text-emerald-200 border border-emerald-400/40 hover:bg-emerald-500/22'
                        : 'text-slate-300 hover:text-white hover:bg-white/8 border border-transparent'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Mobile Ultra-Slim 2-Row Bar */}
          <div className="md:hidden">
            <div className="px-2 py-1 border-b border-white/10 flex items-center">
              {renderTransport(true)}
            </div>
            <nav className="grid grid-cols-6 h-10" aria-label="Studio sections">
              {TAB_ITEMS.map((tab) => {
                const isOpen = !collapsed && activeTab === tab.id;
                const highlightPatch = tab.id === 'ailab' && hasAiPatchReady && !isOpen;
                return (
                  <button
                    key={tab.id}
                    onClick={() => onTabChange(tab.id)}
                    className={`flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-medium whitespace-nowrap transition-colors ${
                      isOpen
                        ? 'bg-cyan-500/18 text-cyan-200'
                        : highlightPatch
                        ? 'bg-emerald-500/12 text-emerald-200'
                        : 'text-slate-300/80 hover:text-white'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
});

function SegmentedTabs({
  value,
  onChange,
  items,
}: {
  value: string;
  onChange: (id: string) => void;
  items: { id: string; label: string }[];
}) {
  return (
    <div
      className="grid gap-1 p-0.5 rounded-lg bg-black/35 border border-white/10"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            onClick={() => onChange(item.id)}
            className={`h-7 px-1.5 rounded-md text-[11px] font-medium truncate transition-colors ${
              active
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function LockToggle({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className={`h-6 px-2 rounded text-[10px] font-medium border flex items-center gap-1 shrink-0 ${
        locked
          ? 'bg-white/5 border-white/12 text-cyan-200'
          : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
      }`}
      title={locked ? 'Unlock sliders' : 'Lock sliders'}
    >
      {locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
      <span>{locked ? 'Locked' : 'Unlocked'}</span>
    </button>
  );
}

function SectionHeader({
  title,
  accent,
  locked,
  onToggleLock,
  onReset,
  onTest,
}: {
  title: string;
  accent: 'cyan' | 'rose' | 'emerald' | 'slate';
  locked: boolean;
  onToggleLock: () => void;
  onReset: () => void;
  onTest?: () => void;
}) {
  const titleCls =
    accent === 'cyan'
      ? 'text-cyan-200'
      : accent === 'rose'
      ? 'text-rose-200'
      : accent === 'emerald'
      ? 'text-emerald-200'
      : 'text-white';

  return (
    <div className="flex items-center justify-between gap-2">
      <span className={`text-xs font-semibold truncate ${titleCls}`}>{title}</span>
      <div className="flex items-center gap-1 shrink-0">
        {onTest && (
          <button
            onClick={onTest}
            className="h-6 px-2 rounded bg-white/8 hover:bg-white/14 border border-white/12 text-[10px] font-medium text-slate-100 active:scale-95"
          >
            Test
          </button>
        )}
        <button
          onClick={onReset}
          title="Reset section"
          className="h-6 w-6 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-slate-300 flex items-center justify-center"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
        <LockToggle locked={locked} onToggle={onToggleLock} />
      </div>
    </div>
  );
}

interface SliderRowProps {
  label: string;
  description?: string;
  value: number;
  defaultValue?: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  rose?: boolean;
  locked?: boolean;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = React.memo(({
  label,
  description,
  value,
  defaultValue,
  min,
  max,
  step,
  unit = '',
  rose,
  locked = false,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const rafIdRef = useRef(0);
  const pendingValRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  useEffect(() => {
    return () => {
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  const applyVisualDOM = (snapped: number) => {
    const p = Math.max(0, Math.min(100, ((snapped - min) / (max - min)) * 100));
    if (fillRef.current) fillRef.current.style.width = `${p}%`;
    if (thumbRef.current) thumbRef.current.style.left = `calc(${p}% - 7px)`;
  };

  const snapFromClientX = (clientX: number): number | null => {
    const rect = rectRef.current || trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || locked) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const rawVal = min + ratio * (max - min);
    const steps = Math.round((rawVal - min) / step);
    return Math.max(min, Math.min(max, min + steps * step));
  };

  const scheduleChange = (snapped: number, immediate = false) => {
    applyVisualDOM(snapped);
    if (immediate) {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      pendingValRef.current = null;
      onChange(snapped);
      return;
    }
    pendingValRef.current = snapped;
    if (!rafIdRef.current) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = 0;
        if (pendingValRef.current !== null) {
          const val = pendingValRef.current;
          pendingValRef.current = null;
          onChange(val);
        }
      });
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (locked || !trackRef.current) return;
    e.preventDefault();
    const r = trackRef.current.getBoundingClientRect();
    rectRef.current = { left: r.left, width: r.width };
    setIsDragging(true);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    const snapped = snapFromClientX(e.clientX);
    if (snapped !== null) scheduleChange(snapped, true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || locked) return;
    e.preventDefault();
    const snapped = snapFromClientX(e.clientX);
    if (snapped !== null) scheduleChange(snapped, false);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      setIsDragging(false);
      rectRef.current = null;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      if (pendingValRef.current !== null) {
        const val = pendingValRef.current;
        pendingValRef.current = null;
        onChange(val);
      }
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  return (
    <div className="space-y-0.5 py-0.5">
      <div className="flex items-start justify-between gap-2 text-[11px]">
        <div className="min-w-0 pr-1">
          <div className="text-slate-200 font-medium leading-tight">{label}</div>
          {description && (
            <div className="text-[9.5px] leading-tight text-slate-400/90 font-normal mt-0.5 select-none">
              {description}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          <span className={`font-mono-tabular text-[11px] ${rose ? 'text-rose-300' : 'text-cyan-300'}`}>
            {Number.isInteger(step) ? value : value.toFixed(2)}
            {unit}
          </span>
          {defaultValue !== undefined && (
            <button
              type="button"
              disabled={locked}
              title={`Reset to ${Number.isInteger(step) ? defaultValue : defaultValue.toFixed(2)}${unit}`}
              onClick={() => onChange(defaultValue)}
              className={`w-5 h-5 rounded flex items-center justify-center transition-colors ${
                Math.abs(value - defaultValue) < 0.004
                  ? 'text-slate-600'
                  : rose
                  ? 'text-rose-300 hover:bg-rose-500/20'
                  : 'text-cyan-300 hover:bg-cyan-500/20'
              }`}
            >
              <RotateCcw className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative w-full h-5 flex items-center cursor-pointer select-none touch-none ${
          locked ? 'opacity-55 pointer-events-none' : ''
        }`}
      >
        <div className={`w-full h-1.5 rounded-full ${rose ? 'bg-rose-500/22' : 'bg-cyan-500/22'}`}>
          <div
            ref={fillRef}
            className={`h-full rounded-full ${rose ? 'bg-rose-400' : 'bg-cyan-400'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div
          ref={thumbRef}
          className={`absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-[#090d16] ${
            isDragging ? 'scale-125 ring-2 ring-cyan-300' : ''
          } ${
            rose ? 'bg-rose-400' : 'bg-cyan-400'
          }`}
          style={{ left: `calc(${pct}% - 7px)` }}
        />
      </div>
    </div>
  );
});
