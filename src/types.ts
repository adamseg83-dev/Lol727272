import * as THREE from 'three';

export type ShaderId = 'dlss5' | 'metallic';

export interface ShaderPresetInfo {
  id: ShaderId;
  name: string;
  badge: string;
  summary: string;
  swatch: string;
}

export interface ShaderParams {
  saturation: number;
  contrast: number;
  lightAzimuth: number;
  rimIntensity: number;
  glossiness: number;
  specularIntensity: number;
  shadowDepth: number;
  // Metallic Shader settings
  metallic: number;
  // DLSS5 Shader settings
  dlssSharpness: number;      // 0.0 to 1.5 micro-detail clarity
  dlssClarity: number;        // 0.0 to 1.5 local contrast & crispness
  dlssSkinGlow: number;       // 0.0 to 1.5 subtle SSS & polish
}

export type PhysicsEngineMode = 'zzz_impact' | 'jellypie';

export interface JigglePartToggles {
  boobs: boolean;
  ass: boolean;
  thighs: boolean;
  belly: boolean;
  arms: boolean;
  hair: boolean;
  skirt: boolean;
  head: boolean;
}

export type TapJiggleZone =
  | 'chest_l'
  | 'chest_r'
  | 'chest'
  | 'ass_l'
  | 'ass_r'
  | 'hips'
  | 'thigh_l'
  | 'thigh_r'
  | 'belly'
  | 'arm_l'
  | 'arm_r'
  | 'hair'
  | 'skirt'
  | 'head'
  | 'all';

export interface JellyPhysicsConfig {
  enabled: boolean;
  engineMode: PhysicsEngineMode; // 'zzz_impact' | 'jellypie'
  chestFrequency: number;
  chestDamping: number;
  chestAmplitude: number;
  chestSoftness?: number;        // 0.2 to 2.5 (breast adipose tear-drop ripple)
  hipFrequency: number;
  hipDamping: number;
  hipAmplitude: number;
  hipSoftness?: number;          // 0.2 to 2.5 (glute adipose cheek ripple)
  assUpwardLift?: number;        // 0.0 to 2.5 (bottom-then-up ass hip-shake momentum amplifier)
  thighAmplitude?: number;       // 0.2 to 2.4 (thigh soft flesh jiggle)
  gravity: number;
  hairSkirtSway: number;
  jellySoftness?: number;        // legacy shared softness
  centrifugalWhip: number;       // 0.0 to 2.5 (rotational dance spin & pelvic whip snap)
  parts: JigglePartToggles;      // Per-body-part jiggle Add/Remove toggles
}

export type VideoExportQuality = '720p_60' | '720p_30' | '1080p_60' | '1080p_30';

export interface BonePoseOffset {
  rx: number;
  ry: number;
  rz: number;
}

export interface PMXIKLink {
  index: number;
  enabled?: boolean;
  rotationMin?: THREE.Vector3;
  rotationMax?: THREE.Vector3;
}

export interface PMXIKData {
  target: number;
  effector: number;
  iteration: number;
  maxAngle: number;
  links: PMXIKLink[];
}

export interface PMXGrantData {
  boneIndex: number;
  parentIndex: number;
  ratio: number;
  grantRotation: boolean;
  grantTranslation: boolean;
}

export interface ModelPartInfo {
  id: string;
  materialIndex: number;
  meshIndex: number;
  rawName: string;
  name: string;
  category: 'clothing' | 'hair' | 'accessory' | 'body' | 'face';
  visible: boolean;
}

export interface ModelAnatomyBounds {
  minY: number;
  chestCenterY: number;
  chestCenterZ: number;
  chestHalfX: number;
  hipCenterY: number;
  hipCenterZ: number;
  hipHalfX: number;
  thighTopY: number;
  kneeY: number;
  thighHalfX: number;
  thighCenterZ: number;
  chestRadius?: number;
  hipRadius?: number;
  chestVolumeRatio?: number;
  hipVolumeRatio?: number;
}

export interface BodyProportions {
  boobSize: number;     // 0.50 to 2.20, default 1.0
  boobSpacing?: number; // 0.50 to 2.00, default 1.0 (center sternum gap spacing)
  assSize: number;      // 0.50 to 2.20, default 1.0
  thighSize: number;    // 0.50 to 2.00, default 1.0
  armClearance?: number; // -5.0 to 20.0, default 0.0 (natural coronal arm flare / clearance past wide hips & skirts)
}

export interface CustomShader {
  id: string;
  name: string;
  baseShader: ShaderId;
  badge: string;
  swatch: string;
  params: ShaderParams;
  createdAt: number;
}

export interface StageEffectsConfig {
  useShader: boolean;
  neonOutline: boolean;
  bloom: boolean;
  animatedFire: boolean;
  outlineColor: string;
  outlineIntensity: number;
  bloomStrength: number;
  fireSpeed: number;
  fireIntensity: number;
  edgeThreshold: number;
}

export interface ImportedStageState {
  name: string;
  sourceType: '3d_mesh' | 'panorama';
  format: string;
  scale: number;
  posY: number;
  posX: number;
  posZ: number;
  rotY: number;
  visible: boolean;
  effects?: StageEffectsConfig;
}

export interface StudioGlobalSettings {
  version: 2;
  bodyProportions: BodyProportions;
  shaderId: ShaderId;
  activeCustomShaderId: string | null;
  customShaders: CustomShader[];
  shaderSettings: Record<string, ShaderParams>;
  backdrop: StageBackdrop;
  cameraMode: CameraViewMode;
  gazeAtCamera: boolean;
  jellyConfig: JellyPhysicsConfig;
  playbackSpeed: number;
  uiOpacity: number;
  characterTransform: { posX: number; posZ: number; rotationY: number };
  importedStageState?: ImportedStageState | null;
  lastSavedAt: number;
}

export interface ApplySettingsOptions {
  bodyShape: boolean;
  placement: boolean;
  physics: boolean;
  shaders: boolean;
  stageAndCamera: boolean;
  modelPreset: boolean;
}

export interface SavedModelState {
  key: string; // cacheId or builtin:<variant> or name:<name>
  modelName: string;
  proportions: BodyProportions;
  partVisibility: Record<string, boolean>;
  poseOverrides: Record<string, BonePoseOffset>;
  morphOverrides: Record<string, number>;
  posX: number;
  posZ: number;
  rotationY: number;
  shaderId?: ShaderId;
  shaderParams?: ShaderParams;
  backdrop?: StageBackdrop;
  jellyConfig?: JellyPhysicsConfig;
  savedAt: number;
}

export interface SceneCharacterSummary {
  id: string;
  name: string;
  source: 'builtin' | 'pmx' | 'pmd';
  saveKey: string;
  posX: number;
  posZ: number;
  rotationY: number;
  proportions: BodyProportions;
}

export type BuiltinMotionPreset = 'model_walk' | 'twerk';

export interface LoadedMMDModel {
  id: string;
  name: string;
  source: 'builtin' | 'pmx' | 'pmd';
  builtinVariant?: 'aria_idol' | 'luna_cyber';
  cacheId?: string;
  root: THREE.Group;
  skinnedMeshes: THREE.SkinnedMesh[];
  bones: THREE.Bone[];
  boneNames: string[];
  morphNames: string[];
  parts: ModelPartInfo[];
  iks: PMXIKData[];
  grants: PMXGrantData[];
  movableBones: Set<THREE.Bone>;
  vertexCount: number;
  materialCount: number;
  chestCenterY: number;
  hipCenterY: number;
  modelHeight: number;
  baseY: number;
  anatomy: ModelAnatomyBounds;
  originalMaterials: Map<THREE.Material, {
    color: THREE.Color;
    map: THREE.Texture | null;
    emissive: THREE.Color;
    transparent: boolean;
    opacity: number;
    alphaTest: number;
    side: THREE.Side;
    roughness: number;
    metalness: number;
  }>;
}

export interface VMDBoneKeyframe {
  boneName: string;
  frame: number;
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface VMDMorphKeyframe {
  morphName: string;
  frame: number;
  weight: number;
}

export interface VMDCameraKeyframe {
  frame: number;
  distance: number;
  position: [number, number, number];
  rotation: [number, number, number];
  fov: number;
  perspective: boolean;
}

export interface VMDFootIKKeyframe {
  frame: number;
  left?: boolean;
  right?: boolean;
}

export interface ParsedVMD {
  id: string;
  name: string;
  modelName: string;
  cacheId?: string;
  builtinPreset?: BuiltinMotionPreset;
  duration: number;
  boneFrames: Map<string, VMDBoneKeyframe[]>;
  morphFrames: Map<string, VMDMorphKeyframe[]>;
  cameraFrames: VMDCameraKeyframe[];
  footIkFrames?: VMDFootIKKeyframe[];
  hasCamera: boolean;
  hasFootIKMotion: boolean;
}

export interface ImportedAudioTrack {
  id: string;
  name: string;
  url: string;
  duration: number;
  isProcedural?: boolean;
}

export interface CachedAssetEntry {
  id: string;
  name: string;
  kind: 'model' | 'motion' | 'audio';
  sizeBytes: number;
  createdAt: number;
}

export type DockTab = 'import' | 'physics' | 'ailab' | 'shaders' | 'editor' | 'export';

export type StageBackdrop = 'obsidian' | 'studio_grid' | 'midnight_cyclorama' | 'transparent_dark';

export type CameraViewMode = 'free360' | 'vmd';

export type CameraPreset = 'front' | 'back' | 'left' | 'right' | 'top' | 'under';

export type FreeViewRigMode = 'slide_x' | 'slide_y' | 'spin_x' | 'spin_y' | 'xy_spin' | 'xy_slide';

export type PhysicsTestAxis = 'x' | 'y' | 'spin_x' | 'spin_y' | 'xy' | 'tap';

export type PhysicsFindingSeverity = 'severe' | 'moderate' | 'mild' | 'optimal';

export interface LivePhysicsSample {
  chestDispMmL: number;
  chestDispMmR: number;
  chestAngleDegL: number;
  chestAngleDegR: number;
  chestVel: number;
  chestStretchRatio: number;
  chestClampHit: boolean;
  cleavageClipRatio: number;
  assDispMmL: number;
  assDispMmR: number;
  assAngleDegL: number;
  assAngleDegR: number;
  assVel: number;
  assStretchRatio: number;
  assClampHit: boolean;
  thighDispMm: number;
  bellyDispMm: number;
  hairAngleDeg: number;
  skirtAngleDeg: number;
  hasChestBones: boolean;
  hasHipBones: boolean;
  chestNodeCount: number;
  hipNodeCount: number;
  hairNodeCount: number;
  skirtNodeCount: number;
  chestSizeRatio: number;
  hipSizeRatio: number;
  chestAngleGuard: number;
  hipAngleGuard: number;
  chestVertexGuard: number;
  hipVertexGuard: number;
  chestSignX: number;
  chestSignY: number;
  assSignY: number;
  modelInverted: boolean;
  rootPitchDeg: number;
  rootYawDeg: number;
}

export interface AxisTelemetryStats {
  axis: PhysicsTestAxis;
  samples: number;
  activeSec: number;
  coveragePct: number;
  peakChestDispMm: number;
  peakChestAngleDeg: number;
  peakChestStretchRatio: number;
  peakChestVel: number;
  chestClampSatPct: number;
  peakCleavageClipRatio: number;
  peakChestAsymmetryDeg: number;
  chestJitterHz: number;
  peakAssDispMm: number;
  peakAssAngleDeg: number;
  peakAssStretchRatio: number;
  assClampSatPct: number;
  assJitterHz: number;
  peakThighDispMm: number;
  peakBellyDispMm: number;
  peakHairAngleDeg: number;
  peakSkirtAngleDeg: number;
  invertedSamples: number;
  peakInvertedChestAngleDeg: number;
  peakInvertedChestDispMm: number;
  peakInputSpeed: number;
}

export interface PhysicsTelemetryReport {
  capturedAt: string;
  sessionDurationSec: number;
  totalSamples: number;
  avgFps: number;
  minFps: number;
  model: {
    name: string;
    source: string;
    heightM: number;
    hasChestBones: boolean;
    hasHipBones: boolean;
    chestNodeCount: number;
    hipNodeCount: number;
    hairNodeCount: number;
    skirtNodeCount: number;
    chestSizeRatio: number;
    hipSizeRatio: number;
    chestAngleGuard: number;
    hipAngleGuard: number;
    chestVertexGuard: number;
    hipVertexGuard: number;
    proportions: BodyProportions;
    anatomy: {
      chestHalfX: number;
      chestRadius: number;
      hipHalfX: number;
      hipRadius: number;
    };
  };
  config: JellyPhysicsConfig;
  testedAxes: PhysicsTestAxis[];
  overallCoveragePct: number;
  axes: Record<PhysicsTestAxis, AxisTelemetryStats>;
  anomalies: {
    axis: PhysicsTestAxis;
    code: string;
    severity: PhysicsFindingSeverity;
    label: string;
    value: string;
  }[];
}

export interface PhysicsAnalysisFinding {
  axis: string;
  part: string;
  severity: PhysicsFindingSeverity;
  symptom: string;
  rootCause: string;
  mathFix: string;
}

export type JellyConfigPatch = Partial<
  Pick<
    JellyPhysicsConfig,
    | 'chestFrequency'
    | 'chestDamping'
    | 'chestAmplitude'
    | 'chestSoftness'
    | 'hipFrequency'
    | 'hipDamping'
    | 'hipAmplitude'
    | 'hipSoftness'
    | 'assUpwardLift'
    | 'thighAmplitude'
    | 'gravity'
    | 'hairSkirtSway'
    | 'centrifugalWhip'
  >
>;

export interface PhysicsAnalysisResult {
  id: string;
  createdAt: number;
  modelName: string;
  source: 'gemini' | 'local';
  modelUsed: string;
  includedScreenshot: boolean;
  userNote?: string;
  cutePopupTitle: string;
  cutePopupMessage: string;
  overallGrade: 'optimal' | 'mild' | 'needs_tuning' | 'severe';
  healthScore: number;
  summary: string;
  findings: PhysicsAnalysisFinding[];
  suggestedConfigPatch: JellyConfigPatch;
  developerPatchPrompt: string;
  testedAxes: PhysicsTestAxis[];
}

export interface PhysicsCoachPopupState {
  id: number;
  mood: 'watching' | 'analyzing' | 'warning' | 'done' | 'sweep';
  title: string;
  message: string;
  hasPatch?: boolean;
  autoHideMs?: number;
}

