import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CCDIKSolver } from 'three/examples/jsm/animation/CCDIKSolver.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BodyProportions,
  BonePoseOffset,
  CameraPreset,
  CameraViewMode,
  FreeViewRigMode,
  ImportedStageState,
  JellyPhysicsConfig,
  LoadedMMDModel,
  ParsedVMD,
  PhysicsTelemetryReport,
  PhysicsTestAxis,
  SavedModelState,
  SceneCharacterSummary,
  ShaderId,
  ShaderParams,
  StageBackdrop,
  StageEffectsConfig,
  TapJiggleZone,
  VideoExportQuality,
} from '../types';
import {
  applyShaderPresetToModel,
  createGlobalShaderUniforms,
  DEFAULT_BODY_PROPORTIONS,
  getDefaultShaderParams,
  JiggleShaderUniforms,
  syncAnatomyUniforms,
} from './ShaderLibrary';
import { DEFAULT_STAGE_EFFECTS, StageEffectsController } from './StageEffects';
import { DEFAULT_JELLY_CONFIG, JellyJiggleEngine } from './JellyJiggleEngine';
import { createStudioMMDCharacter, isBreastBone, isGluteBone, parsePMXOrPMD } from './PMXParser';
import {
  createBuiltinDanceVMD,
  evaluateVMDCameraAtTime,
  evaluateVMDAtTime,
  getFootIKStateAtTime,
} from './VMDParser';
import { audioSyncManager } from './AudioSyncManager';
import {
  createEmptyLiveSample,
  LiveReactiveWarning,
  PhysicsTelemetryRecorder,
} from './PhysicsAnalyzer';

// Pre-allocated math helpers (zero GC inside render loop)
const _camTarget = new THREE.Vector3(0, 0.95, 0);
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _poseEuler = new THREE.Euler();
const _poseQuat = new THREE.Quaternion();
const _grantDeltaQ = new THREE.Quaternion();
const _grantLerpQ = new THREE.Quaternion();
const _grantVec = new THREE.Vector3();
const _lightDirView = new THREE.Vector3();
const _shakeRight = new THREE.Vector3();
const _rigPivotVec = new THREE.Vector3();
const _rigRotEuler = new THREE.Euler();
const _rigRotQuat = new THREE.Quaternion();
const _tapNdc = new THREE.Vector2();
const _tapInvMat = new THREE.Matrix4();
const _tapLocalPt = new THREE.Vector3();
const _tapWorldPt = new THREE.Vector3();

// Pre-allocated scratch math for analytical 2-bone leg IK
const _ikInvParent = new THREE.Matrix4();
const _ikTargetLocal = new THREE.Vector3();
const _ikDVec = new THREE.Vector3();
const _ikDDir = new THREE.Vector3();
const _ikU1 = new THREE.Vector3();
const _ikU2 = new THREE.Vector3();
const _ikELocal = new THREE.Vector3();
const _ikEDir = new THREE.Vector3();
const _ikKBend = new THREE.Vector3();
const _ikCurFwd = new THREE.Vector3();
const _ikPoleDes = new THREE.Vector3();
const _ikUpProj = new THREE.Vector3();
const _ikFootFwd = new THREE.Vector3();
const _ikCross = new THREE.Vector3();
const _ikTmpPos = new THREE.Vector3();
const _ikTmpScale = new THREE.Vector3();
const _ikQKnee = new THREE.Quaternion();
const _ikQSwing = new THREE.Quaternion();
const _ikQTwist = new THREE.Quaternion();
const _ikTargetQuatW = new THREE.Quaternion();
const _ikParentQuatW = new THREE.Quaternion();
const _ikAxisX = new THREE.Vector3(1, 0, 0);
const _tapSphere = new THREE.Sphere();
const _tapHitPt = new THREE.Vector3();
const _tapModelFwd = new THREE.Vector3();
const _tapBoneWorld = new THREE.Vector3();
const _tapBoneWorldB = new THREE.Vector3();
const _tapWorldQuat = new THREE.Quaternion();
const _tapTmpScale = new THREE.Vector3();

const TAP_ZONE_LABELS: Record<TapJiggleZone, string> = {
  chest_l: 'Left Chest',
  chest_r: 'Right Chest',
  chest: 'Chest',
  ass_l: 'Left Butt',
  ass_r: 'Right Butt',
  hips: 'Hips',
  thigh_l: 'Left Thigh',
  thigh_r: 'Right Thigh',
  belly: 'Belly',
  arm_l: 'Left Arm',
  arm_r: 'Right Arm',
  hair: 'Hair',
  skirt: 'Skirt',
  head: 'Head',
  all: 'Full Body',
};

interface HitBoneCache {
  headBone: THREE.Bone | null;
  kneeLeftBone: THREE.Bone | null;
  kneeRightBone: THREE.Bone | null;
  chestRefBone: THREE.Bone | null;
  hipRefBone: THREE.Bone | null;
  breastLeftBone: THREE.Bone | null;
  breastRightBone: THREE.Bone | null;
  gluteLeftBone: THREE.Bone | null;
  gluteRightBone: THREE.Bone | null;
  thighLeftBone: THREE.Bone | null;
  thighRightBone: THREE.Bone | null;
  armLeftBone: THREE.Bone | null;
  armRightBone: THREE.Bone | null;
  elbowLeftBone: THREE.Bone | null;
  elbowRightBone: THREE.Bone | null;
  wristLeftBone: THREE.Bone | null;
  wristRightBone: THREE.Bone | null;
  hairBones: THREE.Bone[];
  hasSkirt: boolean;
  chestLocalAnchor: THREE.Vector3;
  hipLocalAnchor: THREE.Vector3;
  bellyLocalAnchor: THREE.Vector3;
}

export interface ResolvedGrant {
  bone: THREE.Bone;
  parent: THREE.Bone;
  restP: THREE.Quaternion | undefined;
  restPos: THREE.Vector3 | undefined;
  ratio: number;
  grantRotation: boolean;
  grantTranslation: boolean;
}

export interface FaceMorphTarget {
  mesh: THREE.SkinnedMesh;
  idx: number;
  name: string;
}

export interface FaceAnimState {
  blinkTargets: FaceMorphTarget[];
  smileMouthTargets: FaceMorphTarget[];
  smileEyeTargets: FaceMorphTarget[];
  faceMaterial: THREE.MeshStandardMaterial | null;
  blinkMaps: THREE.Texture[] | null;
  currentBlinkFrame: number;
  blinkTimer: number;
  nextBlinkAt: number;
  blinkDuration: number;
  isBlinking: boolean;
  doubleBlinkPending: boolean;
}

interface AnalyticalLegIKChain {
  side: 'left' | 'right';
  thigh: THREE.Bone;
  knee: THREE.Bone;
  ankle: THREE.Bone;
  target: THREE.Bone;
  restKneeQuat: THREE.Quaternion;
  minX: number;
  maxX: number;
  bendSign: 1 | -1;
}

interface SecondaryIKEntry {
  ik: any;
  side: 'left' | 'right' | 'other';
  isLegChain: boolean;
}

export interface SceneCharacterSlot {
  id: string;
  model: LoadedMMDModel;
  uniforms: JiggleShaderUniforms;
  jiggleEngine: JellyJiggleEngine;
  bonesByName: Map<string, THREE.Bone>;
  boneList: THREE.Bone[];
  restPosList: THREE.Vector3[];
  restQuatList: THREE.Quaternion[];
  restPositions: Map<THREE.Bone, THREE.Vector3>;
  restQuaternions: Map<THREE.Bone, THREE.Quaternion>;
  preIkGrants: ResolvedGrant[];
  resolvedGrants: ResolvedGrant[];
  postJiggleGrants: ResolvedGrant[];
  analyticalLegIks: AnalyticalLegIKChain[];
  secondaryIkEntries: SecondaryIKEntry[];
  ikSolver: CCDIKSolver | null;
  legIkLinkBones: Set<THREE.Bone>;
  hitBones: HitBoneCache;
  faceAnim: FaceAnimState;
  skeletonHelper: THREE.SkeletonHelper | null;
  contactShadow: THREE.Mesh;
  poseOverrides: Map<string, BonePoseOffset>;
  morphOverrides: Map<string, number>;
  bodyProportions: BodyProportions;
  posX: number;
  posZ: number;
  rotationY: number;
  manualPositioned: boolean;
  smoothHeadQuat: THREE.Quaternion;
  smoothNeckQuat: THREE.Quaternion;
}

export interface EngineSnapshotCallbacks {
  onTimeUpdate?: (time: number, duration: number) => void;
  onFpsUpdate?: (fps: number) => void;
  onModelLoaded?: (model: LoadedMMDModel, cast: SceneCharacterSummary[], activeId: string) => void;
  onCastChanged?: (cast: SceneCharacterSummary[], activeId: string, activeModel: LoadedMMDModel | null) => void;
  onCastSummaryChanged?: (cast: SceneCharacterSummary[]) => void;
  onContextLost?: (lost: boolean) => void;
  onTapJiggle?: (zone: TapJiggleZone, label: string, clientX: number, clientY: number) => void;
  onShakeOffsetUpdate?: (normalizedX: number, normalizedY?: number) => void;
  onTelemetrySummary?: (summary: {
    totalSamples: number;
    overallCoveragePct: number;
    axes: Record<
      PhysicsTestAxis,
      { coveragePct: number; samples: number; peakStretch: number; peakAngleDeg: number; warning: boolean }
    >;
  }) => void;
  onLivePhysicsWarning?: (warning: LiveReactiveWarning) => void;
  onSweepProgress?: (active: boolean, progress01: number, mode: FreeViewRigMode, phaseLabel: string) => void;
  onSweepComplete?: () => void;
}

export class MMDStageEngine {
  container: HTMLDivElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  isSoftwareGl = false;
  isMobileDevice = false;

  // Lighting & Stage
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  floorMesh: THREE.Mesh;
  gridHelper: THREE.GridHelper;
  private contactShadowTex: THREE.CanvasTexture;
  private envTexture: THREE.Texture | null = null;

  // Multi-Model Scene Cast
  characters: SceneCharacterSlot[] = [];
  activeCharacterId: string | null = null;
  private fallbackJiggle = new JellyJiggleEngine();

  // Motion & Playback
  activeVMD: ParsedVMD | null = null;
  isPlaying = true;
  currentTime = 0;
  playbackSpeed = 1.0;
  useVMDCamera = false;
  cameraMode: CameraViewMode = 'free360';
  freeViewMode: 'free360' = 'free360';
  autoOrbit360 = false;
  showSkeleton = false;
  gazeAtCamera = true;

  setGazeAtCamera(enabled: boolean) {
    this.gazeAtCamera = enabled;
  }

  cameraAutoAdjust = true;

  setCameraAutoAdjust(enabled: boolean) {
    this.cameraAutoAdjust = enabled;
  }

  private camTransitionActive = false;

  // Free View Tap-to-Jiggle raycaster state
  private tapRaycaster = new THREE.Raycaster();
  private activePointers = new Set<number>();
  private tapStartX = 0;
  private tapStartY = 0;
  private tapStartTime = 0;
  private tapPointerId = -1;
  private tapMoved = false;

  // Free View Multi-Axis Test Rig (auto-centers smoothly to (0,0) on release)
  private freeViewRigMode: FreeViewRigMode = 'slide_x';
  private freeViewShakeNormX = 0;
  private freeViewShakeNormY = 0;
  private freeViewShakeTargetX = 0;
  private freeViewShakeTargetY = 0;
  private freeViewShakeVelX = 0;
  private freeViewShakeVelY = 0;
  private freeViewShakeDragging = false;
  private freeViewShakeWasMoving = false;
  private readonly freeViewShakeMaxMetersX = 0.42;
  private readonly freeViewShakeMaxMetersY = 0.34;
  private readonly freeViewSpinMaxRad = Math.PI; // -180° to +180° = full 360°

  // Automated 6.2s 360° Multi-Axis Stress Sweep State
  private autoSweepActive = false;
  private autoSweepElapsed = 0;
  private autoSweepTapFired = false;
  private lastSweepNotifyMs = 0;

  // Real-time Zero-GC Physics Telemetry Recorder
  private telemetryRecorder = new PhysicsTelemetryRecorder();
  private telemetrySample = createEmptyLiveSample();
  private telemetryRecordingEnabled = true;
  private telemetryLiveAlertsEnabled = true;
  private lastTelemetryNotifyMs = 0;

  // Motion-aware Physics 2 Jiggle Experiment Defaults
  jellyConfig: JellyPhysicsConfig = {
    ...DEFAULT_JELLY_CONFIG,
    parts: { ...DEFAULT_JELLY_CONFIG.parts },
  };

  shaderId: ShaderId = 'dlss5';
  shaderParams: ShaderParams = getDefaultShaderParams('dlss5');
  backdrop: StageBackdrop = 'obsidian';
  stageObject: THREE.Object3D | null = null;
  stageState: ImportedStageState | null = null;
  private customBackdropTexture: THREE.Texture | null = null;
  private stageEffects = new StageEffectsController();

  private frameId = 0;
  private frameCounter = 0;
  private disposed = false;
  private lastTickMs = performance.now();
  private lastHudNotifyMs = 0;
  private fpsFrameCount = 0;
  private fpsWindowStart = performance.now();
  private currentPixelRatio = 1;
  private lowFpsStreak = 0;
  private highFpsStreak = 0;
  private isExportRecording = false;
  private exportTargetFps = 60;
  private exportShadowInterval = 2;
  private exportAccumRawDt = 0;
  private envWarmTimer = 0;
  private callbacks: EngineSnapshotCallbacks;

  constructor(container: HTMLDivElement, callbacks: EngineSnapshotCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    const glProbe = document.createElement('canvas').getContext('webgl2');
    if (glProbe) {
      const ext = glProbe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : glProbe.RENDERER;
      const gpu = String(glProbe.getParameter(param));
      glProbe.getExtension('WEBGL_lose_context')?.loseContext();
      this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } else {
      this.isSoftwareGl = true;
    }

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.isMobileDevice = w < 820 || /Android|Mobile|Mali|Helio/i.test(navigator.userAgent);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
      stencil: false,
    });
    this.renderer.setSize(w, h);
    this.currentPixelRatio = this.computeTargetPixelRatio();
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    if (this.isMobileDevice && !this.isSoftwareGl) {
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer.domElement.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.renderer.domElement.addEventListener('pointermove', this.onCanvasPointerMove);
    this.renderer.domElement.addEventListener('pointerup', this.onCanvasPointerUp);
    this.renderer.domElement.addEventListener('pointercancel', this.onCanvasPointerCancel);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0d12);
    this.scene.fog = new THREE.FogExp2(0x0b0d12, 0.045);

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 80);
    this.camera.position.set(0, 1.15, 2.75);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.92, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.75;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 0.35;
    this.controls.maxDistance = 16;
    this.controls.minPolarAngle = 0.04;
    this.controls.maxPolarAngle = Math.PI - 0.04;
    this.controls.minAzimuthAngle = -Infinity;
    this.controls.maxAzimuthAngle = Infinity;
    this.controls.enabled = true;

    this.controls.addEventListener('start', this.onCameraControlStart);
    this.controls.update();

    // 3-Point Studio Lighting Rig (tight shadow frustum for Mali-G57 MC2 speed & sharpness)
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e2230, 0.62);
    this.hemiLight.matrixAutoUpdate = false;
    this.hemiLight.updateMatrix();
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5ea, 1.30);
    this.keyLight.position.set(2.8, 4.5, 3.2);
    this.keyLight.matrixAutoUpdate = false;
    this.keyLight.updateMatrix();
    this.keyLight.castShadow = !this.isSoftwareGl;
    if (this.keyLight.castShadow) {
      const shadowRes = this.isMobileDevice ? 512 : 1024;
      this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.keyLight.shadow.camera.near = 0.5;
      this.keyLight.shadow.camera.far = 10;
      this.keyLight.shadow.camera.left = -1.55;
      this.keyLight.shadow.camera.right = 1.55;
      this.keyLight.shadow.camera.top = 2.15;
      this.keyLight.shadow.camera.bottom = -0.25;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.78);
    this.rimLight.position.set(-2.5, 2.5, -3.0);
    this.rimLight.matrixAutoUpdate = false;
    this.rimLight.updateMatrix();
    this.scene.add(this.rimLight);

    // Lightweight Lambert stage floor saves ~35% fragment shader cost on mobile GPUs
    const floorGeo = new THREE.CircleGeometry(14, 32);
    const floorMat = new THREE.MeshLambertMaterial({
      color: 0x11141e,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.matrixAutoUpdate = false;
    this.floorMesh.updateMatrix();
    this.floorMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(this.floorMesh);

    this.gridHelper = new THREE.GridHelper(10, 20, 0x2a324a, 0x181d2c);
    this.gridHelper.position.y = 0.004;
    this.gridHelper.matrixAutoUpdate = false;
    this.gridHelper.updateMatrix();
    this.scene.add(this.gridHelper);

    this.contactShadowTex = this.createContactShadowTexture();

    this.loadBuiltinModel('aria_idol', 'replace');
    this.setVMDMotion(createBuiltinDanceVMD('model_walk'));

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.onWindowResize);
    this.startLoop();
  }

  private computeTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    // Cap mobile DPR at 1.5x paired with tile-based hardware MSAA for crisp outlines & 60 FPS on Mali-G57 MC2
    return Math.min(window.devicePixelRatio || 1, this.isMobileDevice ? 1.5 : 2);
  }

  private ensureRoomEnvironment() {
    if (this.envTexture) return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }

  get activeCharacter(): SceneCharacterSlot | null {
    return (
      this.characters.find((c) => c.id === this.activeCharacterId) ??
      this.characters[0] ??
      null
    );
  }

  get model(): LoadedMMDModel | null {
    return this.activeCharacter?.model ?? null;
  }

  get jiggleEngine(): JellyJiggleEngine {
    return this.activeCharacter?.jiggleEngine ?? this.fallbackJiggle;
  }

  getSaveKey(slot: SceneCharacterSlot): string {
    if (slot.model.cacheId) return slot.model.cacheId;
    if (slot.model.builtinVariant) return `builtin:${slot.model.builtinVariant}`;
    return `model:${slot.model.name}`;
  }

  getCastSummaries(): SceneCharacterSummary[] {
    return this.characters.map((c) => ({
      id: c.id,
      name: c.model.name,
      source: c.model.source,
      saveKey: this.getSaveKey(c),
      posX: c.posX,
      posZ: c.posZ,
      rotationY: c.rotationY,
      proportions: { ...c.bodyProportions },
    }));
  }

  exportCharacterSaveState(characterId?: string): SavedModelState | null {
    const slot = characterId
      ? this.characters.find((c) => c.id === characterId)
      : this.activeCharacter;
    if (!slot) return null;

    const partVisibility: Record<string, boolean> = {};
    for (const p of slot.model.parts) {
      partVisibility[p.id] = p.visible;
    }
    const poseOverrides: Record<string, BonePoseOffset> = {};
    slot.poseOverrides.forEach((v, k) => {
      poseOverrides[k] = { ...v };
    });
    const morphOverrides: Record<string, number> = {};
    slot.morphOverrides.forEach((v, k) => {
      morphOverrides[k] = v;
    });

    return {
      key: this.getSaveKey(slot),
      modelName: slot.model.name,
      proportions: { ...slot.bodyProportions },
      partVisibility,
      poseOverrides,
      morphOverrides,
      posX: slot.posX,
      posZ: slot.posZ,
      rotationY: slot.rotationY,
      shaderId: this.shaderId,
      shaderParams: { ...this.shaderParams },
      jellyConfig: {
        ...this.jellyConfig,
        parts: { ...this.jellyConfig.parts },
      },
      savedAt: Date.now(),
    };
  }

  applySavedModelState(saved: SavedModelState, characterId?: string) {
    const slot = characterId
      ? this.characters.find((c) => c.id === characterId)
      : this.activeCharacter;
    if (!slot) return;

    slot.bodyProportions = { ...saved.proportions };
    syncAnatomyUniforms(slot.uniforms, slot.model.anatomy, slot.model.modelHeight, slot.bodyProportions);

    for (const part of slot.model.parts) {
      if (part.id in saved.partVisibility) {
        const visible = Boolean(saved.partVisibility[part.id]);
        part.visible = visible;
        const mesh = slot.model.skinnedMeshes[part.meshIndex];
        const mats = mesh ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
        const mat = mats[part.materialIndex];
        if (mat) mat.visible = visible;
      }
    }

    slot.poseOverrides.clear();
    Object.entries(saved.poseOverrides || {}).forEach(([boneName, offset]) => {
      slot.poseOverrides.set(boneName, { ...offset });
    });

    slot.morphOverrides.clear();
    Object.entries(saved.morphOverrides || {}).forEach(([morphName, weight]) => {
      slot.morphOverrides.set(morphName, weight);
    });

    if (typeof saved.posX === 'number' && typeof saved.posZ === 'number') {
      slot.posX = saved.posX;
      slot.posZ = saved.posZ;
      slot.rotationY = saved.rotationY ?? slot.rotationY;
      if (saved.posX !== 0 || saved.posZ !== 0 || (saved.rotationY ?? 0) !== 0) {
        slot.manualPositioned = true;
      }
      slot.model.root.position.set(slot.posX, slot.model.baseY, slot.posZ);
      slot.model.root.rotation.y = slot.rotationY;
      slot.contactShadow.position.set(slot.posX, 0.008, slot.posZ);
    }

    this.callbacks.onCastChanged?.(
      this.getCastSummaries(),
      this.activeCharacterId || slot.id,
      this.model
    );
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  private createContactShadowMesh(): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.008;
    return m;
  }

  private disposeSlot(slot: SceneCharacterSlot) {
    // Collect textures still referenced by OTHER remaining slots so shared textures stay intact
    const sharedTextures = new Set<THREE.Texture>();
    for (const other of this.characters) {
      if (other === slot) continue;
      other.model.originalMaterials.forEach((orig, mat) => {
        if (orig.map) sharedTextures.add(orig.map);
        const bMaps = mat.userData?.blinkMaps as THREE.Texture[] | undefined;
        if (Array.isArray(bMaps)) {
          for (const t of bMaps) sharedTextures.add(t);
        }
      });
    }

    const texturesToDispose = new Set<THREE.Texture>();
    slot.model.originalMaterials.forEach((orig, mat) => {
      if (orig.map && !sharedTextures.has(orig.map)) {
        texturesToDispose.add(orig.map);
      }
      const bMaps = mat.userData?.blinkMaps as THREE.Texture[] | undefined;
      if (Array.isArray(bMaps)) {
        for (const t of bMaps) {
          if (t && !sharedTextures.has(t)) texturesToDispose.add(t);
        }
      }
      mat.dispose();
    });
    texturesToDispose.forEach((tex) => tex.dispose());

    this.scene.remove(slot.model.root);
    slot.model.skinnedMeshes.forEach((m) => {
      m.geometry.dispose();
      m.skeleton?.dispose();
    });
    if (slot.skeletonHelper) {
      this.scene.remove(slot.skeletonHelper);
      slot.skeletonHelper.dispose();
    }
    this.scene.remove(slot.contactShadow);
    slot.contactShadow.geometry.dispose();
    (slot.contactShadow.material as THREE.Material).dispose();
  }

  private autoArrangeCast() {
    const n = this.characters.length;
    this.characters.forEach((slot, idx) => {
      if (slot.manualPositioned) return;
      if (n === 1) {
        slot.posX = 0;
        slot.posZ = 0;
      } else if (n === 2) {
        slot.posX = idx === 0 ? -0.52 : 0.52;
        slot.posZ = 0;
      } else if (n === 3) {
        slot.posX = (idx - 1) * 0.84;
        slot.posZ = idx === 1 ? 0.12 : -0.14;
      } else {
        const spacing = 0.78;
        slot.posX = (idx - (n - 1) / 2) * spacing;
        slot.posZ = idx % 2 === 0 ? 0.08 : -0.18;
      }
      slot.model.root.position.set(slot.posX, slot.model.baseY, slot.posZ);
      slot.model.root.rotation.y = slot.rotationY;
      slot.contactShadow.position.set(slot.posX, 0.008, slot.posZ);
    });
  }

  private buildHitBoneCache(model: LoadedMMDModel): HitBoneCache {
    const bones = model.bones;
    const anat = model.anatomy;
    const hScale = Math.max(0.25, model.modelHeight / 1.66);
    const find = (pred: (b: THREE.Bone) => boolean): THREE.Bone | null =>
      bones.find(pred) ?? null;

    const chestRefBone =
      find((b) => /^(上半身2|upper_chest|spine2)$/i.test(b.name.trim())) ||
      find((b) => /^(上半身|upper_body|spine)$/i.test(b.name.trim()));
    const hipRefBone =
      find((b) => /^(下半身|lower_body|lowerbody)$/i.test(b.name.trim())) ||
      find((b) => /^(腰|pelvis|hips)$/i.test(b.name.trim())) ||
      find((b) => /^(センター|center)$/i.test(b.name.trim()));

    const rootInv = _tapInvMat.copy(model.root.matrixWorld).invert();
    const toRootLocal = (bone: THREE.Bone, out: THREE.Vector3) =>
      out.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(rootInv);

    // Find primary left (+X in MMD) and right (-X) breast & glute bones by actual rest world X
    let breastLeftBone: THREE.Bone | null = null;
    let breastRightBone: THREE.Bone | null = null;
    let gluteLeftBone: THREE.Bone | null = null;
    let gluteRightBone: THREE.Bone | null = null;
    const allHairBones: THREE.Bone[] = [];

    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      if (isBreastBone(b.name)) {
        toRootLocal(b, _tapLocalPt);
        if (_tapLocalPt.x > 0.005 * hScale && !breastLeftBone) breastLeftBone = b;
        else if (_tapLocalPt.x < -0.005 * hScale && !breastRightBone) breastRightBone = b;
      } else if (isGluteBone(b.name)) {
        toRootLocal(b, _tapLocalPt);
        if (_tapLocalPt.x > 0.005 * hScale && !gluteLeftBone) gluteLeftBone = b;
        else if (_tapLocalPt.x < -0.005 * hScale && !gluteRightBone) gluteRightBone = b;
      } else if (/髪|hair|ツイン|twin|pony|braid|後髪|横髪/i.test(b.name) && !/前髪|bang/i.test(b.name)) {
        allHairBones.push(b);
      }
    }

    // Evenly sample up to 14 hair bones so tap checks stay strictly O(1) even on 300-bone hair rigs
    const hairBones: THREE.Bone[] = [];
    if (allHairBones.length <= 14) {
      hairBones.push(...allHairBones);
    } else {
      const stride = allHairBones.length / 14;
      for (let i = 0; i < 14; i++) {
        hairBones.push(allHairBones[Math.floor(i * stride)]);
      }
    }

    const computeLocalAnchor = (ref: THREE.Bone | null, rx: number, ry: number, rz: number): THREE.Vector3 => {
      const pt = new THREE.Vector3(rx, ry, rz);
      if (!ref) return pt;
      _tapWorldPt.copy(pt).applyMatrix4(model.root.matrixWorld);
      const refInv = new THREE.Matrix4().copy(ref.matrixWorld).invert();
      return _tapWorldPt.clone().applyMatrix4(refInv);
    };

    const bellyY = anat.hipCenterY + (anat.chestCenterY - anat.hipCenterY) * 0.44;
    const bellyZ = Math.max(anat.hipCenterZ, anat.chestCenterZ * 0.65) + 0.025 * hScale;

    const hasSkirt =
      bones.some((b) => /スカート|skirt/i.test(b.name)) ||
      model.parts.some((p) => /スカート|skirt/i.test(`${p.rawName} ${p.name}`));

    return {
      headBone: find((b) => /^(頭|head)$/i.test(b.name.trim())),
      kneeLeftBone: find((b) => /^(左ひざ|左膝|knee_l|l_knee)$/i.test(b.name.trim())),
      kneeRightBone: find((b) => /^(右ひざ|右膝|knee_r|r_knee)$/i.test(b.name.trim())),
      chestRefBone,
      hipRefBone,
      breastLeftBone,
      breastRightBone,
      gluteLeftBone,
      gluteRightBone,
      thighLeftBone: find((b) => /^(左足|thigh_l|leg_l|l_leg|l_thigh)$/i.test(b.name.trim())),
      thighRightBone: find((b) => /^(右足|thigh_r|leg_r|r_leg|r_thigh)$/i.test(b.name.trim())),
      armLeftBone: find((b) => /^(左腕|arm_l|upperarm_l|l_arm)$/i.test(b.name.trim())),
      armRightBone: find((b) => /^(右腕|arm_r|upperarm_r|r_arm)$/i.test(b.name.trim())),
      elbowLeftBone: find((b) => /^(左ひじ|左肘|elbow_l|l_elbow)$/i.test(b.name.trim())),
      elbowRightBone: find((b) => /^(右ひじ|右肘|elbow_r|r_elbow)$/i.test(b.name.trim())),
      wristLeftBone: find((b) => /^(左手首|wrist_l|hand_l|l_hand)$/i.test(b.name.trim())),
      wristRightBone: find((b) => /^(右手首|wrist_r|hand_r|r_hand)$/i.test(b.name.trim())),
      hairBones,
      hasSkirt,
      chestLocalAnchor: computeLocalAnchor(chestRefBone, 0, anat.chestCenterY, anat.chestCenterZ),
      hipLocalAnchor: computeLocalAnchor(hipRefBone, 0, anat.hipCenterY, anat.hipCenterZ),
      bellyLocalAnchor: computeLocalAnchor(hipRefBone, 0, bellyY, bellyZ),
    };
  }

  private buildCharacterSlot(
    model: LoadedMMDModel,
    uniforms: JiggleShaderUniforms,
    existingTransform?: { posX: number; posZ: number; rotationY: number; manualPositioned: boolean }
  ): SceneCharacterSlot {
    const bonesByName = new Map<string, THREE.Bone>();
    const restPositions = new Map<THREE.Bone, THREE.Vector3>();
    const restQuaternions = new Map<THREE.Bone, THREE.Quaternion>();
    const boneList: THREE.Bone[] = [];
    const restPosList: THREE.Vector3[] = [];
    const restQuatList: THREE.Quaternion[] = [];
    const legIkLinkBones = new Set<THREE.Bone>();

    for (const b of model.bones) {
      bonesByName.set(b.name, b);
      bonesByName.set(b.name.toLowerCase(), b);
      const rp = b.position.clone();
      const rq = b.quaternion.clone();
      restPositions.set(b, rp);
      restQuaternions.set(b, rq);
      boneList.push(b);
      restPosList.push(rp);
      restQuatList.push(rq);
    }

    const resolvedGrants: ResolvedGrant[] = [];
    for (const g of model.grants) {
      const bone = model.bones[g.boneIndex];
      const parent = model.bones[g.parentIndex];
      if (!bone || !parent) continue;
      resolvedGrants.push({
        bone,
        parent,
        restP: restQuaternions.get(parent),
        restPos: restPositions.get(parent),
        ratio: g.ratio,
        grantRotation: g.grantRotation,
        grantTranslation: g.grantTranslation,
      });
    }

    const analyticalLegIks: AnalyticalLegIKChain[] = [];
    const secondaryIkEntries: SecondaryIKEntry[] = [];
    const secondaryIksRaw: any[] = [];
    const allIkLinkBones = new Set<THREE.Bone>();

    for (const ik of model.iks) {
      const targetBone = model.bones[ik.target];
      const effectorBone = model.bones[ik.effector];
      const targetName = targetBone?.name || '';
      const isLegOrFootTarget = /足|つま先|foot|toe|leg/i.test(targetName);
      const isToeTarget = /つま先|toe/i.test(targetName);

      for (const link of ik.links) {
        const linkBone = model.bones[link.index];
        if (linkBone) {
          allIkLinkBones.add(linkBone);
          if (isLegOrFootTarget) legIkLinkBones.add(linkBone);
        }
      }

      // Use exact closed-form 2-bone analytical IK for standard human/MMD legs (thigh -> knee -> ankle)
      // to completely eliminate CCDIKSolver straight-leg singularities, back-knee lockups, and thigh corkscrew twists
      if (isLegOrFootTarget && !isToeTarget && ik.links.length === 2 && targetBone && effectorBone) {
        const kneeLink = ik.links[0];
        const thighLink = ik.links[1];
        const kneeBone = model.bones[kneeLink.index];
        const thighBone = model.bones[thighLink.index];
        if (kneeBone && thighBone) {
          const isKneeNamed = /ひざ|膝|knee/i.test(kneeBone.name);
          const hasXHingeLimit =
            Boolean(kneeLink.rotationMin && kneeLink.rotationMax) &&
            Math.abs(kneeLink.rotationMin!.y) < 0.08 &&
            Math.abs(kneeLink.rotationMax!.y) < 0.08 &&
            Math.abs(kneeLink.rotationMin!.z) < 0.08 &&
            Math.abs(kneeLink.rotationMax!.z) < 0.08;

          if (isKneeNamed || hasXHingeLimit) {
            const rawMinX = kneeLink.rotationMin ? kneeLink.rotationMin.x : 0.0087;
            const rawMaxX = kneeLink.rotationMax ? kneeLink.rotationMax.x : Math.PI;
            const minX = Math.min(rawMinX, rawMaxX);
            const maxX = Math.max(rawMinX, rawMaxX);
            const bendSign: 1 | -1 = minX + maxX >= 0 ? 1 : -1;
            const side: 'left' | 'right' =
              /^左|_l$|^l_/i.test(targetName.trim()) || /^左|_l$|^l_/i.test(thighBone.name.trim())
                ? 'left'
                : 'right';

            analyticalLegIks.push({
              side,
              thigh: thighBone,
              knee: kneeBone,
              ankle: effectorBone,
              target: targetBone,
              restKneeQuat: (restQuaternions.get(kneeBone) ?? new THREE.Quaternion()).clone(),
              minX,
              maxX,
              bendSign,
            });
            continue;
          }
        }
      }

      // Secondary IK chains (e.g. toe/ankle 1-bone IK or custom 3+ link chains): cap per-step maxAngle against overshoot
      const safeIk = {
        ...ik,
        maxAngle: Math.min(Math.max(0.05, ik.maxAngle || 0.5), 0.85),
      };
      const side: 'left' | 'right' | 'other' = !isLegOrFootTarget
        ? 'other'
        : /^左|_l$|^l_/i.test(targetName.trim())
        ? 'left'
        : /^右|_r$|^r_/i.test(targetName.trim())
        ? 'right'
        : 'other';
      secondaryIksRaw.push(safeIk);
      secondaryIkEntries.push({ ik: safeIk, side, isLegChain: isLegOrFootTarget && !isToeTarget });
    }

    const bodyProportions = { ...DEFAULT_BODY_PROPORTIONS };
    syncAnatomyUniforms(uniforms, model.anatomy, model.modelHeight, bodyProportions);

    this.scene.add(model.root);
    model.root.updateMatrixWorld(true);

    const ikSolver =
      secondaryIksRaw.length > 0 && model.skinnedMeshes[0]
        ? new CCDIKSolver(model.skinnedMeshes[0], secondaryIksRaw as any)
        : null;

    const jiggleEngine = new JellyJiggleEngine();
    jiggleEngine.attachModel(model, uniforms);

    // Split PMX grants into 3 exact MMD deform stages:
    // 1. preIkGrants: grants independent of IK links (e.g. 腰キャンセル左/右, IK親, spine helpers) -> run BEFORE IK
    // 2. postIkGrants: grants following IK links (e.g. 左足D, 左ひざD, 左足首D, thigh twist helpers) -> run AFTER IK
    // 3. postJiggleGrants: grants following jiggle-driven chest/ass bones -> run AFTER jiggleEngine.update()
    const drivenSet = jiggleEngine.getDrivenBones();
    const postAffected = new Set<THREE.Bone>(drivenSet);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const g of resolvedGrants) {
        if (postAffected.has(g.parent) && !drivenSet.has(g.bone) && !postAffected.has(g.bone)) {
          postAffected.add(g.bone);
          expanded = true;
        }
      }
    }

    const ikAffected = new Set<THREE.Bone>(allIkLinkBones);
    let ikExpanded = true;
    while (ikExpanded) {
      ikExpanded = false;
      for (const g of resolvedGrants) {
        if (ikAffected.has(g.parent) && !ikAffected.has(g.bone)) {
          ikAffected.add(g.bone);
          ikExpanded = true;
        }
      }
    }

    const preIkGrants: ResolvedGrant[] = [];
    const postIkGrants: ResolvedGrant[] = [];
    const postJiggleGrants: ResolvedGrant[] = [];
    for (const g of resolvedGrants) {
      if (postAffected.has(g.parent) && !drivenSet.has(g.bone)) {
        postJiggleGrants.push(g);
      } else if (ikAffected.has(g.parent)) {
        postIkGrants.push(g);
      } else {
        preIkGrants.push(g);
      }
    }

    if (this.shaderId === 'metallic') {
      this.ensureRoomEnvironment();
    }
    applyShaderPresetToModel(model, this.shaderId, this.shaderParams, uniforms, this.envTexture);

    const skeletonHelper = new THREE.SkeletonHelper(model.root);
    skeletonHelper.visible = this.showSkeleton;
    // Only attach SkeletonHelper to scene when visible so Three.js skips per-frame bone line buffer rebuilds
    if (this.showSkeleton) {
      this.scene.add(skeletonHelper);
    }

    const contactShadow = this.createContactShadowMesh();
    this.scene.add(contactShadow);

    const slot: SceneCharacterSlot = {
      id: model.id,
      model,
      uniforms,
      jiggleEngine,
      bonesByName,
      boneList,
      restPosList,
      restQuatList,
      restPositions,
      restQuaternions,
      preIkGrants,
      resolvedGrants: postIkGrants,
      postJiggleGrants,
      analyticalLegIks,
      secondaryIkEntries,
      ikSolver,
      legIkLinkBones,
      hitBones: this.buildHitBoneCache(model),
      faceAnim: this.buildFaceAnimState(model, this.characters.length),
      skeletonHelper,
      contactShadow,
      poseOverrides: new Map(),
      morphOverrides: new Map(),
      bodyProportions,
      posX: existingTransform?.posX ?? 0,
      posZ: existingTransform?.posZ ?? 0,
      rotationY: existingTransform?.rotationY ?? 0,
      manualPositioned: existingTransform?.manualPositioned ?? false,
      smoothHeadQuat: new THREE.Quaternion(),
      smoothNeckQuat: new THREE.Quaternion(),
    };

    model.root.position.set(slot.posX, model.baseY, slot.posZ);
    model.root.rotation.y = slot.rotationY;
    contactShadow.position.set(slot.posX, 0.008, slot.posZ);
    this.renderer.shadowMap.needsUpdate = true;

    return slot;
  }

  private mountModel(
    builder: (uniforms: JiggleShaderUniforms) => LoadedMMDModel,
    mode: 'replace' | 'add'
  ): LoadedMMDModel {
    const uniforms = createGlobalShaderUniforms();
    const model = builder(uniforms);
    const shouldReplace = mode === 'replace' && this.characters.length > 0;

    if (shouldReplace) {
      const target = this.activeCharacter || this.characters[0];
      const idx = this.characters.indexOf(target);
      const prevTransform = {
        posX: target.posX,
        posZ: target.posZ,
        rotationY: target.rotationY,
        manualPositioned: target.manualPositioned,
      };
      this.disposeSlot(target);
      const slot = this.buildCharacterSlot(model, uniforms, prevTransform);
      this.characters[idx] = slot;
      this.activeCharacterId = slot.id;
    } else {
      const slot = this.buildCharacterSlot(model, uniforms);
      this.characters.push(slot);
      this.activeCharacterId = slot.id;
      this.autoArrangeCast();
    }

    const h = model.modelHeight || 1.65;
    if (this.characters.length === 1 && shouldReplace === false) {
      this.camTransitionActive = false;
      this.camera.up.set(0, 1, 0);
      this.controls.target.set(0, h * 0.56, 0);
      this.camera.position.set(0, h * 0.68, h * 1.68);
    } else if (!shouldReplace && this.characters.length >= 2) {
      const spreadDist = Math.max(h * 1.85, h * (1.55 + this.characters.length * 0.42));
      this.camTransitionActive = false;
      this.controls.target.set(0, h * 0.56, 0);
      if (this.camera.position.length() < spreadDist) {
        this.camera.position.set(0, h * 0.72, spreadDist);
      }
    }

    if (this.cameraMode === 'free360') {
      this.controls.update();
    }

    const cast = this.getCastSummaries();
    this.callbacks.onModelLoaded?.(model, cast, this.activeCharacterId!);
    return model;
  }

  loadBuiltinModel(variant: 'aria_idol' | 'luna_cyber', mode: 'replace' | 'add' = 'replace') {
    return this.mountModel((uniforms) => {
      const m = createStudioMMDCharacter(variant, uniforms);
      m.builtinVariant = variant;
      return m;
    }, mode);
  }

  loadBinaryModel(
    buffer: ArrayBuffer,
    fileName: string,
    textures: Map<string, THREE.Texture>,
    mode: 'replace' | 'add' = 'replace',
    cacheId?: string
  ) {
    return this.mountModel((uniforms) => {
      const m = parsePMXOrPMD(buffer, fileName, textures, uniforms);
      if (cacheId) m.cacheId = cacheId;
      return m;
    }, mode);
  }

  clearAllCharacters() {
    this.characters.forEach((slot) => this.disposeSlot(slot));
    this.characters = [];
    this.activeCharacterId = null;
  }

  selectCharacter(characterId: string) {
    const slot = this.characters.find((c) => c.id === characterId);
    if (!slot) return;
    this.activeCharacterId = slot.id;
    this.callbacks.onCastChanged?.(this.getCastSummaries(), slot.id, slot.model);
  }

  removeCharacter(characterId: string) {
    if (this.characters.length <= 1) return;
    const idx = this.characters.findIndex((c) => c.id === characterId);
    if (idx === -1) return;
    const [removed] = this.characters.splice(idx, 1);
    this.disposeSlot(removed);
    if (this.activeCharacterId === characterId) {
      this.activeCharacterId = this.characters[Math.max(0, idx - 1)]?.id ?? this.characters[0]?.id ?? null;
    }
    this.autoArrangeCast();
    const active = this.activeCharacter;
    if (active) {
      this.callbacks.onCastChanged?.(this.getCastSummaries(), active.id, active.model);
    }
  }

  setBodyProportions(characterId: string, proportions: BodyProportions) {
    const slot = this.characters.find((c) => c.id === characterId) ?? this.activeCharacter;
    if (!slot) return;
    slot.bodyProportions = { ...proportions };
    syncAnatomyUniforms(slot.uniforms, slot.model.anatomy, slot.model.modelHeight, slot.bodyProportions);
    this.callbacks.onCastSummaryChanged?.(this.getCastSummaries());
  }

  setCharacterTransform(characterId: string, posX: number, posZ: number, rotationY: number) {
    const slot = this.characters.find((c) => c.id === characterId) ?? this.activeCharacter;
    if (!slot) return;
    slot.posX = posX;
    slot.posZ = posZ;
    slot.rotationY = rotationY;
    slot.manualPositioned = true;
    slot.model.root.position.set(posX, slot.model.baseY, posZ);
    slot.model.root.rotation.y = rotationY;
    slot.contactShadow.position.set(posX, 0.008, posZ);
    this.callbacks.onCastSummaryChanged?.(this.getCastSummaries());
  }

  injectImpulseAll(target: TapJiggleZone, strength = 1.35) {
    for (const slot of this.characters) {
      slot.jiggleEngine.injectImpulse(target, strength);
    }
  }

  /**
   * Free View multi-axis test rig input (normalizedX, normalizedY in [-1, 1]).
   * On release, target returns to (0, 0) so the model always springs back to center.
   */
  setFreeViewRigInput(normalizedX: number, normalizedY: number, dragging: boolean) {
    if (dragging && this.autoSweepActive) {
      this.stopAutoPhysicsSweep();
    }
    this.freeViewShakeDragging = dragging;
    this.freeViewShakeTargetX = dragging ? THREE.MathUtils.clamp(normalizedX, -1, 1) : 0;
    this.freeViewShakeTargetY = dragging ? THREE.MathUtils.clamp(normalizedY, -1, 1) : 0;
    if (dragging) {
      this.freeViewShakeWasMoving = true;
    }
  }

  /** Backward-compatible horizontal X input helper */
  setFreeViewShakeX(normalized: number, dragging: boolean) {
    this.setFreeViewRigInput(normalized, 0, dragging);
  }

  /**
   * Switch Free View test rig mode ('slide_x' | 'slide_y' | 'spin_x' | 'spin_y' | 'xy_spin' | 'xy_slide').
   * Smoothly clears active offset so the model stays centered on mode switch.
   */
  setFreeViewRigMode(mode: FreeViewRigMode) {
    if (this.freeViewRigMode === mode) return;
    this.freeViewRigMode = mode;
    this.freeViewShakeDragging = false;
    this.freeViewShakeTargetX = 0;
    this.freeViewShakeTargetY = 0;
    this.freeViewShakeNormX = 0;
    this.freeViewShakeNormY = 0;
    this.freeViewShakeVelX = 0;
    this.freeViewShakeVelY = 0;
    this.freeViewShakeWasMoving = false;
    this.callbacks.onShakeOffsetUpdate?.(0, 0);
  }

  setTelemetryOptions(enabled: boolean, liveAlerts: boolean) {
    this.telemetryRecordingEnabled = enabled;
    this.telemetryLiveAlertsEnabled = liveAlerts;
  }

  resetPhysicsTelemetry() {
    this.telemetryRecorder.reset();
    this.emitTelemetrySummary();
  }

  private emitTelemetrySummary() {
    this.callbacks.onTelemetrySummary?.({
      totalSamples: this.telemetryRecorder.getTotalSamples(),
      overallCoveragePct: this.telemetryRecorder.getOverallCoveragePct(),
      axes: this.telemetryRecorder.getAxisCoverageSummary(),
    });
  }

  buildPhysicsTelemetryReport(): PhysicsTelemetryReport | null {
    const slot = this.activeCharacter ?? this.characters[0];
    if (!slot) return null;
    // Always include one fresh sample so metadata is populated even if user clicks analyze immediately
    const anat = slot.model.anatomy;
    const hScale = Math.max(0.25, slot.model.modelHeight / 1.66);
    slot.jiggleEngine.sampleTelemetry(
      this.telemetrySample,
      slot.model.modelHeight,
      anat.chestHalfX,
      anat.chestRadius ?? 0.088 * hScale,
      anat.hipRadius ?? 0.105 * hScale,
      slot.bodyProportions.boobSize ?? 1.0,
      slot.bodyProportions.assSize ?? 1.0,
      this.jellyConfig,
      0,
      slot.rotationY
    );
    return this.telemetryRecorder.buildReport(slot.model, slot.bodyProportions, this.jellyConfig);
  }

  /**
   * Capture a compact JPEG snapshot of the live 3D viewport for optional Gemini Vision analysis.
   */
  captureViewportSnapshot(maxWidth = 640): string | null {
    if (this.disposed) return null;
    try {
      this.renderer.render(this.scene, this.camera);
      const src = this.renderer.domElement;
      if (src.width <= 0 || src.height <= 0) return null;
      const scale = Math.min(1, maxWidth / src.width);
      const w = Math.max(160, Math.round(src.width * scale));
      const h = Math.max(160, Math.round(src.height * scale));
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(src, 0, 0, w, h);
      return off.toDataURL('image/jpeg', 0.78);
    } catch {
      return null;
    }
  }

  /**
   * Run a choreographed 6.2-second multi-axis stress sweep (X -> Y -> 360°X -> 360°Y -> XY 360° -> Tap)
   * while recording full telemetry across every axis.
   */
  startAutoPhysicsSweep() {
    if (this.characters.length === 0) return;
    if (this.cameraMode !== 'free360') {
      this.setCameraMode('free360');
    }
    this.telemetryRecordingEnabled = true;
    this.telemetryRecorder.reset();
    this.emitTelemetrySummary();
    this.autoSweepActive = true;
    this.autoSweepElapsed = 0;
    this.autoSweepTapFired = false;
    this.freeViewRigMode = 'slide_x';
    this.freeViewShakeDragging = true;
    this.freeViewShakeWasMoving = true;
    this.freeViewShakeNormX = 0;
    this.freeViewShakeNormY = 0;
    this.freeViewShakeVelX = 0;
    this.freeViewShakeVelY = 0;
    this.callbacks.onSweepProgress?.(true, 0, 'slide_x', 'X Slide Whip');
  }

  stopAutoPhysicsSweep() {
    if (!this.autoSweepActive) return;
    this.autoSweepActive = false;
    this.autoSweepElapsed = 0;
    this.freeViewShakeDragging = false;
    this.freeViewShakeTargetX = 0;
    this.freeViewShakeTargetY = 0;
    this.callbacks.onSweepProgress?.(false, 0, this.freeViewRigMode, '');
  }

  /**
   * Ensure the model and camera horizontal target are dead-centered.
   */
  recenterFreeViewModel() {
    this.stopAutoPhysicsSweep();
    this.freeViewShakeDragging = false;
    this.freeViewShakeTargetX = 0;
    this.freeViewShakeTargetY = 0;
    this.freeViewShakeNormX = 0;
    this.freeViewShakeNormY = 0;
    this.freeViewShakeVelX = 0;
    this.freeViewShakeVelY = 0;
    this.freeViewShakeWasMoving = false;
    if (this.characters.length === 1) {
      const slot = this.characters[0];
      slot.posX = 0;
      slot.posZ = 0;
      slot.manualPositioned = false;
      slot.model.root.position.set(0, slot.model.baseY, 0);
      slot.model.root.rotation.set(0, slot.rotationY, 0);
      slot.contactShadow.position.set(0, 0.008, 0);
      slot.contactShadow.scale.set(1, 1, 1);
      this.callbacks.onCastSummaryChanged?.(this.getCastSummaries());
    }
    this.controls.target.x = 0;
    this.controls.update();
    this.callbacks.onShakeOffsetUpdate?.(0, 0);
  }

  private onCanvasPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.activePointers.add(e.pointerId);
    if (this.activePointers.size === 1) {
      this.tapPointerId = e.pointerId;
      this.tapStartX = e.clientX;
      this.tapStartY = e.clientY;
      this.tapStartTime = performance.now();
      this.tapMoved = false;
    } else {
      // Multi-touch gesture (pinch/pan) — cancel tap detection
      this.tapMoved = true;
    }
  };

  private onCanvasPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.tapPointerId || this.tapMoved) return;
    const dx = e.clientX - this.tapStartX;
    const dy = e.clientY - this.tapStartY;
    if (dx * dx + dy * dy > 81) {
      // > 9px drag means user is orbiting the camera, not tapping
      this.tapMoved = true;
    }
  };

  private onCanvasPointerUp = (e: PointerEvent) => {
    const wasCandidate =
      e.pointerId === this.tapPointerId &&
      !this.tapMoved &&
      this.activePointers.size === 1 &&
      performance.now() - this.tapStartTime < 340;
    this.activePointers.delete(e.pointerId);
    if (e.pointerId === this.tapPointerId) {
      this.tapPointerId = -1;
    }
    if (wasCandidate && this.cameraMode === 'free360' && this.jellyConfig.enabled && !this.isExportRecording) {
      this.handleFreeViewTap(e.clientX, e.clientY);
    }
  };

  private onCanvasPointerCancel = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    if (e.pointerId === this.tapPointerId) {
      this.tapPointerId = -1;
      this.tapMoved = true;
    }
  };

  /**
   * Zero-allocation O(1) live bone-anchored analytical hit-sphere picker.
   * Replaces CPU SkinnedMesh triangle raycasting (which skinned 50k-200k tris per tap and
   * caused severe frame drops on rapid spam-taps) while naturally ignoring overhanging front
   * hair strands when tapping chest/butt zones.
   */
  private handleFreeViewTap(clientX: number, clientY: number) {
    if (this.characters.length === 0) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    _tapNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _tapNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.tapRaycaster.setFromCamera(_tapNdc, this.camera);
    const ray = this.tapRaycaster.ray;

    let bestSlot: SceneCharacterSlot | null = null;
    let bestZone: TapJiggleZone | null = null;
    let bestScore = Infinity;

    const testSphere = (
      slot: SceneCharacterSlot,
      center: THREE.Vector3,
      radius: number,
      zone: TapJiggleZone,
      scoreBias: number
    ) => {
      if (radius <= 0.001) return;
      _tapSphere.center.copy(center);
      _tapSphere.radius = radius;
      const hit = ray.intersectSphere(_tapSphere, _tapHitPt);
      if (!hit) return;
      const score = ray.origin.distanceTo(hit) + scoreBias;
      if (score < bestScore) {
        bestScore = score;
        bestSlot = slot;
        bestZone = zone;
      }
    };

    const testSegment = (
      slot: SceneCharacterSlot,
      boneA: THREE.Bone | null,
      boneB: THREE.Bone | null,
      radius: number,
      zone: TapJiggleZone,
      scoreBias: number
    ) => {
      if (!boneA || !boneB) return;
      _tapBoneWorld.setFromMatrixPosition(boneA.matrixWorld);
      _tapBoneWorldB.setFromMatrixPosition(boneB.matrixWorld);
      _tapWorldPt.lerpVectors(_tapBoneWorld, _tapBoneWorldB, 0.25);
      testSphere(slot, _tapWorldPt, radius, zone, scoreBias);
      _tapWorldPt.lerpVectors(_tapBoneWorld, _tapBoneWorldB, 0.55);
      testSphere(slot, _tapWorldPt, radius * 0.94, zone, scoreBias);
      _tapWorldPt.lerpVectors(_tapBoneWorld, _tapBoneWorldB, 0.85);
      testSphere(slot, _tapWorldPt, radius * 0.84, zone, scoreBias);
    };

    for (let sIdx = 0; sIdx < this.characters.length; sIdx++) {
      const slot = this.characters[sIdx];
      const model = slot.model;
      const hb = slot.hitBones;
      const anat = model.anatomy;
      const rootMat = model.root.matrixWorld;
      const rootScale = Math.max(0.1, model.root.scale.y || 1);
      const hScale = Math.max(0.25, model.modelHeight / 1.66) * rootScale;

      // Broad-phase sphere centered on live hip bone (tracks VMD dance translations/jumps)
      if (hb.hipRefBone) {
        _tapWorldPt.setFromMatrixPosition(hb.hipRefBone.matrixWorld);
      } else {
        _tapWorldPt.set(0, model.modelHeight * 0.52, 0).applyMatrix4(rootMat);
      }
      _tapSphere.center.copy(_tapWorldPt);
      _tapSphere.radius = model.modelHeight * 0.88 * rootScale;
      if (!ray.intersectsSphere(_tapSphere)) continue;

      // 1. Chest (chest_l = +X, chest_r = -X in MMD space) & back-torso blocker
      const chestMat = hb.chestRefBone ? hb.chestRefBone.matrixWorld : rootMat;
      chestMat.decompose(_tapBoneWorld, _tapWorldQuat, _tapTmpScale);
      _tapModelFwd.set(0, 0, 1).applyQuaternion(_tapWorldQuat).normalize();
      const chestViewDot = ray.direction.dot(_tapModelFwd);
      _tapWorldPt.copy(hb.chestLocalAnchor).applyMatrix4(chestMat);

      const boobSize = slot.bodyProportions.boobSize ?? 1.0;
      const boobSpacing = slot.bodyProportions.boobSpacing ?? 1.0;
      const baseChestRad = (anat.chestRadius ?? 0.088 * (model.modelHeight / 1.66)) * rootScale;
      const boobRadius = baseChestRad * THREE.MathUtils.clamp(0.86 + boobSize * 0.30, 0.78, 1.78);
      const effChestX =
        anat.chestHalfX * rootScale +
        Math.max(0, boobSize - 1.0) * 0.014 * hScale +
        (boobSpacing - 1.0) * 0.030 * hScale;

      if (chestViewDot < 0.38) {
        // Strong priority bias ensures overhanging front hair strands never steal a boob tap
        const chestBias = this.jellyConfig.parts.boobs ? -0.10 * hScale : 0.0;
        for (let side = 1; side >= -1; side -= 2) {
          _tapLocalPt.set(side * effChestX, 0, 0.018 * hScale).applyQuaternion(_tapWorldQuat);
          _tapBoneWorld.copy(_tapWorldPt).add(_tapLocalPt);
          const breastBone = side > 0 ? hb.breastLeftBone : hb.breastRightBone;
          if (breastBone) {
            _tapBoneWorldB.setFromMatrixPosition(breastBone.matrixWorld);
            _tapBoneWorld.lerp(_tapBoneWorldB, 0.35);
          }
          testSphere(slot, _tapBoneWorld, boobRadius, side > 0 ? 'chest_l' : 'chest_r', chestBias);
        }
      } else {
        // Viewing strictly from behind: block taps on the upper back from falling through to front zones
        _tapLocalPt.set(0, 0, -0.055 * hScale).applyQuaternion(_tapWorldQuat);
        _tapBoneWorld.copy(_tapWorldPt).add(_tapLocalPt);
        testSphere(slot, _tapBoneWorld, 0.145 * hScale, hb.hairBones.length > 0 ? 'hair' : 'head', 0.02 * hScale);
      }

      // 2. Butt / Hips (ass_l = +X, ass_r = -X)
      const hipMat = hb.hipRefBone ? hb.hipRefBone.matrixWorld : rootMat;
      hipMat.decompose(_tapBoneWorld, _tapWorldQuat, _tapTmpScale);
      _tapModelFwd.set(0, 0, 1).applyQuaternion(_tapWorldQuat).normalize();
      const hipViewDot = ray.direction.dot(_tapModelFwd);
      _tapWorldPt.copy(hb.hipLocalAnchor).applyMatrix4(hipMat);

      const assSize = slot.bodyProportions.assSize ?? 1.0;
      const baseHipRad = (anat.hipRadius ?? 0.105 * (model.modelHeight / 1.66)) * rootScale;
      const assRadius = baseHipRad * THREE.MathUtils.clamp(0.86 + assSize * 0.28, 0.80, 1.78);
      const effHipX = anat.hipHalfX * rootScale + Math.max(0, assSize - 1.0) * 0.015 * hScale;
      const assBias = hipViewDot > -0.25 && this.jellyConfig.parts.ass ? -0.075 * hScale : 0.02 * hScale;

      for (let side = 1; side >= -1; side -= 2) {
        _tapLocalPt.set(side * effHipX, 0, -0.02 * hScale).applyQuaternion(_tapWorldQuat);
        _tapBoneWorld.copy(_tapWorldPt).add(_tapLocalPt);
        const gluteBone = side > 0 ? hb.gluteLeftBone : hb.gluteRightBone;
        if (gluteBone) {
          _tapBoneWorldB.setFromMatrixPosition(gluteBone.matrixWorld);
          _tapBoneWorld.lerp(_tapBoneWorldB, 0.35);
        }
        testSphere(slot, _tapBoneWorld, assRadius, side > 0 ? 'ass_l' : 'ass_r', assBias);
      }

      // 3. Belly (front/side view only)
      if (chestViewDot < 0.35) {
        _tapWorldPt.copy(hb.bellyLocalAnchor).applyMatrix4(hipMat);
        testSphere(slot, _tapWorldPt, 0.095 * hScale, 'belly', 0.01 * hScale);
      }

      // 4. Skirt (if model has skirt bones/parts)
      if (hb.hasSkirt) {
        _tapWorldPt.copy(hb.hipLocalAnchor).applyMatrix4(hipMat);
        _tapLocalPt.set(0, -0.145 * hScale, 0).applyQuaternion(_tapWorldQuat);
        _tapBoneWorld.copy(_tapWorldPt).add(_tapLocalPt);
        testSphere(slot, _tapBoneWorld, 0.165 * hScale, 'skirt', 0.06 * hScale);
      }

      // 5. Thighs
      const thighSize = slot.bodyProportions.thighSize ?? 1.0;
      const thighRad = 0.082 * hScale * THREE.MathUtils.clamp(0.82 + thighSize * 0.24, 0.75, 1.50);
      testSegment(slot, hb.thighLeftBone, hb.kneeLeftBone, thighRad, 'thigh_l', 0.015 * hScale);
      testSegment(slot, hb.thighRightBone, hb.kneeRightBone, thighRad, 'thigh_r', 0.015 * hScale);

      // 6. Arms (upper & forearm)
      const armRad = 0.052 * hScale;
      testSegment(slot, hb.armLeftBone, hb.elbowLeftBone, armRad, 'arm_l', 0.025 * hScale);
      testSegment(slot, hb.elbowLeftBone, hb.wristLeftBone, armRad * 0.85, 'arm_l', 0.03 * hScale);
      testSegment(slot, hb.armRightBone, hb.elbowRightBone, armRad, 'arm_r', 0.025 * hScale);
      testSegment(slot, hb.elbowRightBone, hb.wristRightBone, armRad * 0.85, 'arm_r', 0.03 * hScale);

      // 7. Head & back-head hair halo
      if (hb.headBone) {
        hb.headBone.matrixWorld.decompose(_tapBoneWorld, _tapWorldQuat, _tapTmpScale);
        _tapLocalPt.set(0, 0.095 * hScale, 0.012 * hScale).applyQuaternion(_tapWorldQuat);
        _tapWorldPt.copy(_tapBoneWorld).add(_tapLocalPt);
        testSphere(slot, _tapWorldPt, 0.115 * hScale, 'head', 0.02 * hScale);

        _tapLocalPt.set(0, 0.105 * hScale, -0.075 * hScale).applyQuaternion(_tapWorldQuat);
        _tapWorldPt.copy(_tapBoneWorld).add(_tapLocalPt);
        testSphere(slot, _tapWorldPt, 0.135 * hScale, 'hair', 0.05 * hScale);
      }

      // 8. Sampled flowing hair bones (positive bias so hair never steals chest/butt taps)
      const hairBones = hb.hairBones;
      const hairRad = 0.078 * hScale;
      const hairBias = 0.09 * hScale;
      for (let i = 0; i < hairBones.length; i++) {
        _tapWorldPt.setFromMatrixPosition(hairBones[i].matrixWorld);
        testSphere(slot, _tapWorldPt, hairRad, 'hair', hairBias);
      }
    }

    if (!bestSlot || !bestZone) return;

    const chosenSlot = bestSlot as SceneCharacterSlot;
    const chosenZone = bestZone as TapJiggleZone;

    // Trigger strictly isolated jiggle impulse on the tapped character & exact body part
    chosenSlot.jiggleEngine.injectImpulse(chosenZone, 1.45);
    if (this.telemetryRecordingEnabled) {
      this.telemetryRecorder.markTapImpulse(performance.now());
    }
    this.callbacks.onTapJiggle?.(chosenZone, TAP_ZONE_LABELS[chosenZone] || 'Jiggle', clientX, clientY);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost?.(true);
  };

  private onContextRestored = () => {
    this.callbacks.onContextLost?.(false);
  };

  private onCameraControlStart = () => {
    this.camTransitionActive = false;
  };

  private preFlexStraightKnees(slot: SceneCharacterSlot) {
    const knees = [slot.hitBones.kneeLeftBone, slot.hitBones.kneeRightBone];
    for (let i = 0; i < knees.length; i++) {
      const knee = knees[i];
      if (!knee) continue;
      const q = knee.quaternion;
      // Avoid 180-deg straight-leg collinear singularity on Frame 0 before CCDIKSolver runs
      if (q.x * q.x + q.y * q.y + q.z * q.z < 0.0001) {
        let angleX = 0.025;
        for (let k = 0; k < slot.model.iks.length; k++) {
          const ik = slot.model.iks[k];
          for (let l = 0; l < ik.links.length; l++) {
            const link = ik.links[l];
            if (slot.model.bones[link.index] === knee && link.rotationMin && link.rotationMax) {
              angleX = THREE.MathUtils.clamp(angleX, link.rotationMin.x, link.rotationMax.x);
              if (Math.abs(angleX) < 0.01 && link.rotationMax.x >= 0.01) angleX = 0.015;
            }
          }
        }
        _poseEuler.set(angleX, 0, 0, 'XYZ');
        knee.quaternion.setFromEuler(_poseEuler);
      }
    }
  }

  private sanitizeLegIkQuaternions(slot: SceneCharacterSlot) {
    slot.legIkLinkBones.forEach((bone) => {
      const q = bone.quaternion;
      if (
        !Number.isFinite(q.x) ||
        !Number.isFinite(q.y) ||
        !Number.isFinite(q.z) ||
        !Number.isFinite(q.w) ||
        q.lengthSq() < 1e-6
      ) {
        const rest = slot.restQuaternions.get(bone);
        if (rest) q.copy(rest);
        else q.set(0, 0, 0, 1);
      }
      q.normalize();
    });
  }

  private solveTwoBoneLegIK(chain: AnalyticalLegIKChain) {
    const { thigh, knee, ankle, target, restKneeQuat, minX, maxX, bendSign } = chain;
    const parent = thigh.parent;
    if (!parent) return;

    _ikInvParent.copy(parent.matrixWorld).invert();
    _ikTmpPos.setFromMatrixPosition(target.matrixWorld);
    _ikTargetLocal.copy(_ikTmpPos).applyMatrix4(_ikInvParent);

    _ikDVec.subVectors(_ikTargetLocal, thigh.position);
    const d = _ikDVec.length();
    if (!Number.isFinite(d) || d < 1e-5) return;

    // Exact segment vectors in thigh-local space (supports curved/bowed rest knees where knee.z != 0 or knee.x != 0)
    _ikU1.copy(knee.position);
    _ikU2.copy(ankle.position).applyQuaternion(restKneeQuat);
    const l1Sq = _ikU1.lengthSq();
    const l2Sq = _ikU2.lengthSq();
    if (l1Sq < 1e-8 || l2Sq < 1e-8) return;

    // Closed-form solution of |u1 + Rx(theta) * u2|^2 = d^2
    const A = _ikU1.y * _ikU2.y + _ikU1.z * _ikU2.z;
    const B = _ikU1.z * _ikU2.y - _ikU1.y * _ikU2.z;
    const R = Math.hypot(A, B);
    if (R < 1e-8) return;

    const rhs = (d * d - l1Sq - l2Sq) * 0.5 - _ikU1.x * _ikU2.x;
    const cosVal = THREE.MathUtils.clamp(rhs / R, -1, 1);
    const phi = Math.atan2(B, A);
    const delta = Math.acos(cosVal);

    let c1 = (phi + delta + Math.PI) % (Math.PI * 2);
    if (c1 < 0) c1 += Math.PI * 2;
    c1 -= Math.PI;
    let c2 = (phi - delta + Math.PI) % (Math.PI * 2);
    if (c2 < 0) c2 += Math.PI * 2;
    c2 -= Math.PI;

    const d1 = c1 < minX ? minX - c1 : c1 > maxX ? c1 - maxX : 0;
    const d2 = c2 < minX ? minX - c2 : c2 > maxX ? c2 - maxX : 0;
    let theta: number;
    if (Math.abs(d1 - d2) > 1e-4) {
      theta = d1 < d2 ? c1 : c2;
    } else {
      theta = c1 * bendSign >= c2 * bendSign ? c1 : c2;
    }
    theta = THREE.MathUtils.clamp(theta, minX, maxX);

    _ikQKnee.setFromAxisAngle(_ikAxisX, theta);
    knee.quaternion.copy(restKneeQuat).multiply(_ikQKnee).normalize();

    // Actual hip -> ankle ray in thigh-local space with knee flexed by theta
    _ikELocal.copy(_ikU2).applyQuaternion(_ikQKnee).add(_ikU1);
    const eLen = _ikELocal.length();
    if (eLen < 1e-6) return;
    _ikEDir.copy(_ikELocal).divideScalar(eLen);
    _ikDDir.copy(_ikDVec).divideScalar(d);

    // Shortest-arc swing aligning thigh's hip->ankle ray to hip->target ray
    const dotED = _ikEDir.dot(_ikDDir);
    if (dotED < -0.9999) {
      _ikQSwing.setFromAxisAngle(_ikAxisX, Math.PI * bendSign);
    } else {
      _ikQSwing.setFromUnitVectors(_ikEDir, _ikDDir);
    }

    // True physical knee-bend direction perpendicular to hip->ankle ray (blends smoothly to (0,0,bendSign) when straight)
    _ikKBend.copy(_ikU1).addScaledVector(_ikEDir, -_ikU1.dot(_ikEDir));
    const kBendLen = _ikKBend.length();
    if (kBendLen > 0.015) {
      _ikKBend.divideScalar(kBendLen);
    } else {
      const kBlend = THREE.MathUtils.clamp(kBendLen / 0.015, 0, 1);
      if (kBendLen > 1e-5) _ikKBend.divideScalar(kBendLen);
      else _ikKBend.set(0, 0, bendSign);
      _ikTmpPos.set(0, 0, bendSign);
      _ikKBend.lerp(_ikTmpPos, 1 - kBlend).normalize();
    }

    _ikCurFwd.copy(_ikKBend).applyQuaternion(_ikQSwing);
    _ikCurFwd.addScaledVector(_ikDDir, -_ikCurFwd.dot(_ikDDir));
    const curLen = _ikCurFwd.length();

    // Desired pole in thigh.parent local space: blend pelvis forward with Foot IK yawed forward
    parent.matrixWorld.decompose(_ikTmpPos, _ikParentQuatW, _ikTmpScale);
    target.matrixWorld.decompose(_ikTmpPos, _ikTargetQuatW, _ikTmpScale);
    _ikParentQuatW.invert();
    _ikFootFwd.set(0, 0, bendSign).applyQuaternion(_ikTargetQuatW).applyQuaternion(_ikParentQuatW);

    const footDotPelvis = _ikFootFwd.z * bendSign;
    const footWeight = footDotPelvis > 0.25 ? 0.42 : 0.0;
    _ikPoleDes.set(0, 0, bendSign).multiplyScalar(1 - footWeight).addScaledVector(_ikFootFwd, footWeight);
    _ikPoleDes.addScaledVector(_ikDDir, -_ikPoleDes.dot(_ikDDir));
    let poleLen = _ikPoleDes.length();

    // Smoothly blend toward +Y up pole during high forward kicks/seated poses when leg approaches horizontal (+Z)
    const fwdAlign = _ikDDir.z * bendSign;
    if (poleLen < 0.55 || fwdAlign > 0.55) {
      const blendUp = Math.max(
        THREE.MathUtils.clamp((0.55 - poleLen) / 0.35, 0, 1),
        THREE.MathUtils.clamp((fwdAlign - 0.55) / 0.35, 0, 1)
      );
      _ikUpProj.set(0, 1, 0);
      _ikUpProj.addScaledVector(_ikDDir, -_ikUpProj.dot(_ikDDir));
      if (_ikUpProj.lengthSq() > 1e-5) {
        _ikUpProj.normalize();
        if (poleLen > 1e-4) _ikPoleDes.divideScalar(poleLen);
        else _ikPoleDes.copy(_ikUpProj);
        _ikPoleDes.lerp(_ikUpProj, blendUp);
        poleLen = _ikPoleDes.length();
      }
    }

    if (curLen > 1e-4 && poleLen > 1e-4) {
      _ikCurFwd.divideScalar(curLen);
      _ikPoleDes.divideScalar(poleLen);
      const cosT = THREE.MathUtils.clamp(_ikCurFwd.dot(_ikPoleDes), -1, 1);
      _ikCross.crossVectors(_ikCurFwd, _ikPoleDes);
      const sinT = _ikCross.dot(_ikDDir);
      const twistAngle = Math.atan2(sinT, cosT);
      _ikQTwist.setFromAxisAngle(_ikDDir, twistAngle);
      thigh.quaternion.copy(_ikQTwist).multiply(_ikQSwing).normalize();
    } else {
      thigh.quaternion.copy(_ikQSwing).normalize();
    }

    thigh.updateMatrixWorld(true);
  }

  private solveSlotIK(slot: SceneCharacterSlot, vmd: ParsedVMD | null, timeSeconds: number) {
    if (!vmd?.hasFootIKMotion) return;
    if (slot.analyticalLegIks.length === 0 && slot.secondaryIkEntries.length === 0) return;

    const ikState = getFootIKStateAtTime(vmd, timeSeconds);
    const hasSecondaryOther = slot.secondaryIkEntries.some((e) => e.side === 'other');
    if (!ikState.left && !ikState.right && !hasSecondaryOther) return;

    // Pre-flex knees only if a fallback 3+ link leg chain uses CCDIKSolver
    if (slot.secondaryIkEntries.some((e) => e.isLegChain)) {
      this.preFlexStraightKnees(slot);
    }

    slot.model.root.updateMatrixWorld(true);

    // 1. Solve exact closed-form 2-bone legs first so ankles land cleanly on Foot IK targets
    for (let i = 0; i < slot.analyticalLegIks.length; i++) {
      const chain = slot.analyticalLegIks[i];
      if ((chain.side === 'left' && ikState.left) || (chain.side === 'right' && ikState.right)) {
        this.solveTwoBoneLegIK(chain);
      }
    }

    // 2. Solve secondary chains (1-bone toe/ankle IK, custom hair/ribbon/multi-link IK)
    if (slot.ikSolver && slot.secondaryIkEntries.length > 0) {
      for (let i = 0; i < slot.secondaryIkEntries.length; i++) {
        const entry = slot.secondaryIkEntries[i];
        const enabled =
          entry.side === 'other' ||
          (entry.side === 'left' ? ikState.left : ikState.right);
        if (enabled) {
          slot.ikSolver.updateOne(entry.ik, 1.0);
        }
      }
    }

    this.sanitizeLegIkQuaternions(slot);
  }

  private applyPoseImmediate(slot: SceneCharacterSlot, vmd: ParsedVMD | null, timeSeconds: number) {
    this.resetBonesToRest(slot);
    slot.jiggleEngine.resetTracking(true, slot.uniforms);
    if (vmd) {
      evaluateVMDAtTime(
        vmd,
        timeSeconds,
        slot.bonesByName,
        slot.restPositions,
        slot.restQuaternions,
        slot.model.skinnedMeshes,
        slot.model.movableBones,
        vmd.hasFootIKMotion ? slot.legIkLinkBones : undefined,
        slot.bodyProportions.armClearance ?? 0.0
      );
    }
    if (slot.poseOverrides.size > 0) {
      slot.poseOverrides.forEach((offset, boneName) => {
        const bone = slot.bonesByName.get(boneName);
        if (bone) {
          _poseEuler.set(offset.rx, offset.ry, offset.rz, 'XYZ');
          _poseQuat.setFromEuler(_poseEuler);
          bone.quaternion.multiply(_poseQuat);
        }
      });
    }
    this.applyGrantList(slot.preIkGrants);
    this.solveSlotIK(slot, vmd, timeSeconds);
    this.applyGrants(slot);
    this.applyPostJiggleGrants(slot);
    slot.model.root.updateMatrixWorld(true);
    for (let m = 0; m < slot.model.skinnedMeshes.length; m++) {
      slot.model.skinnedMeshes[m].skeleton?.update();
    }
    slot.jiggleEngine.refreshReferenceMatrices();
  }

  setVMDMotion(vmd: ParsedVMD | null) {
    this.activeVMD = vmd;
    this.currentTime = 0;
    this.lastTickMs = performance.now();
    for (const slot of this.characters) {
      this.applyPoseImmediate(slot, vmd, 0);
    }
  }

  restartMotion() {
    this.currentTime = 0;
    this.lastTickMs = performance.now();
    for (const slot of this.characters) {
      this.applyPoseImmediate(slot, this.activeVMD, 0);
    }
  }

  resetBonesToRest(slot?: SceneCharacterSlot) {
    const target = slot ?? this.activeCharacter;
    if (!target) return;
    const bones = target.boneList;
    const restPos = target.restPosList;
    const restQuat = target.restQuatList;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      b.position.copy(restPos[i]);
      b.quaternion.copy(restQuat[i]);
      b.scale.set(1, 1, 1);
    }
    // Reset all morph influences each frame so blink/smile weights never latch permanently at 1.0
    for (let m = 0; m < target.model.skinnedMeshes.length; m++) {
      target.model.skinnedMeshes[m].morphTargetInfluences?.fill(0);
    }
  }

  private buildFaceAnimState(model: LoadedMMDModel, slotOrder: number): FaceAnimState {
    const blinkTargets: FaceMorphTarget[] = [];
    const winkFallbacks: FaceMorphTarget[] = [];
    const smileMouthTargets: FaceMorphTarget[] = [];
    const smileEyeTargets: FaceMorphTarget[] = [];

    const isWinkName = (s: string) => {
      const lower = s.toLowerCase();
      return (
        lower.includes('ウィンク') ||
        lower.includes('ウインク') ||
        /^(wink|wink_?[lr]|blink_?[lr])/i.test(lower) ||
        ((lower.includes('まばたき') || lower.includes('blink') || lower.includes('目閉じ')) && /(左|右|_[lr]\b|\.[lr]\b)/i.test(s))
      );
    };

    const isBlinkName = (s: string) => {
      const lower = s.toLowerCase();
      if (lower.includes('ウィンク') || lower.includes('ウインク') || /wink/i.test(lower)) return false;
      if ((lower.includes('まばたき') || lower.includes('blink')) && (/(左|右|_[lr]\b|\.[lr]\b)/i.test(s))) {
        return false;
      }
      return (
        lower.includes('まばたき') ||
        lower.includes('目閉じ') ||
        lower.includes('両目閉じ') ||
        lower.includes('目つぶり') ||
        lower.includes('目を閉じ') ||
        lower.includes('mabataki') ||
        /^(blink|blink_?both|blink_?all|eye_?blink|eye_?close[ds]?|eyes_?close[ds]?|close_?eyes?)/i.test(lower)
      );
    };

    const isSmileMouthName = (s: string) => {
      const lower = s.toLowerCase();
      return /にこり|にっこり|微笑|笑顔|口角|smile|happy_mouth|smirk/i.test(lower);
    };

    const isSmileEyeName = (s: string) => {
      const lower = s.toLowerCase();
      return /笑い|目笑い|なごみ|eye_smile|happy_eye|grin/i.test(lower);
    };

    for (const mesh of model.skinnedMeshes) {
      const dict = mesh.morphTargetDictionary;
      if (!dict) continue;
      const seenIndices = new Set<number>();

      for (const [name, idx] of Object.entries(dict)) {
        if (typeof idx !== 'number') continue;
        const clean = name.trim();
        if (isBlinkName(clean)) {
          if (!seenIndices.has(idx)) {
            blinkTargets.push({ mesh, idx, name: clean });
            seenIndices.add(idx);
          }
        } else if (isWinkName(clean)) {
          winkFallbacks.push({ mesh, idx, name: clean });
        } else if (isSmileMouthName(clean)) {
          if (!seenIndices.has(idx)) {
            smileMouthTargets.push({ mesh, idx, name: clean });
            seenIndices.add(idx);
          }
        } else if (isSmileEyeName(clean)) {
          if (!seenIndices.has(idx)) {
            smileEyeTargets.push({ mesh, idx, name: clean });
            seenIndices.add(idx);
          }
        }
      }
    }

    // If model has separate left/right winks but no combined blink morph, pair them cleanly
    if (blinkTargets.length === 0 && winkFallbacks.length > 0) {
      const used = new Set<number>();
      for (const w of winkFallbacks) {
        if (!used.has(w.idx)) {
          blinkTargets.push(w);
          used.add(w.idx);
          if (blinkTargets.length >= 2) break;
        }
      }
    }

    // If still no blink targets found on a custom PMX model, fallback to smiling eyes
    if (blinkTargets.length === 0 && smileEyeTargets.length > 0) {
      const used = new Set<number>();
      for (const se of smileEyeTargets) {
        if (!used.has(se.idx)) {
          blinkTargets.push(se);
          used.add(se.idx);
          if (blinkTargets.length >= 2) break;
        }
      }
    }

    let faceMaterial: THREE.MeshStandardMaterial | null = null;
    let blinkMaps: THREE.Texture[] | null = null;

    // Check originalMaterials first
    model.originalMaterials.forEach((_, mat) => {
      const std = mat as THREE.MeshStandardMaterial;
      if (Array.isArray(std.userData?.blinkMaps) && std.userData.blinkMaps.length === 3) {
        faceMaterial = std;
        blinkMaps = std.userData.blinkMaps as THREE.Texture[];
      }
    });

    // Also check skinnedMeshes materials directly for built-in models
    if (!faceMaterial) {
      for (const mesh of model.skinnedMeshes) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          const std = mat as THREE.MeshStandardMaterial;
          if (Array.isArray(std.userData?.blinkMaps) && std.userData.blinkMaps.length === 3) {
            faceMaterial = std;
            blinkMaps = std.userData.blinkMaps as THREE.Texture[];
            break;
          }
        }
        if (faceMaterial) break;
      }
    }

    return {
      blinkTargets,
      smileMouthTargets,
      smileEyeTargets,
      faceMaterial,
      blinkMaps,
      currentBlinkFrame: 0,
      blinkTimer: 0,
      nextBlinkAt: 1.1 + slotOrder * 1.35 + Math.random() * 1.8,
      blinkDuration: 0.16,
      isBlinking: false,
      doubleBlinkPending: false,
    };
  }

  private updateFaceAnimation(slot: SceneCharacterSlot, dt: number) {
    const fa = slot.faceAnim;
    const vmdMorphs = this.activeVMD?.morphFrames;

    // Advance natural periodic blink timer (always runs on real dt so she blinks at all times, playing or paused)
    fa.blinkTimer += dt;
    let blinkWeight = 0;

    if (!fa.isBlinking) {
      if (fa.blinkTimer >= fa.nextBlinkAt) {
        fa.isBlinking = true;
        fa.blinkTimer = 0;
        if (!fa.doubleBlinkPending && Math.random() < 0.18) {
          fa.doubleBlinkPending = true;
        }
      }
    } else {
      const p = fa.blinkTimer / fa.blinkDuration;
      if (p >= 1) {
        fa.isBlinking = false;
        fa.blinkTimer = 0;
        if (fa.doubleBlinkPending) {
          fa.doubleBlinkPending = false;
          fa.nextBlinkAt = 0.12;
        } else {
          fa.nextBlinkAt = 2.4 + Math.random() * 2.5;
        }
      } else if (p < 0.4) {
        blinkWeight = Math.sin((p / 0.4) * Math.PI * 0.5);
      } else if (p < 0.55) {
        blinkWeight = 1.0;
      } else {
        blinkWeight = Math.cos(((p - 0.55) / 0.45) * Math.PI * 0.5);
      }
    }

    // 1. Built-in character face texture blink frame swap (zero GPU texture re-upload)
    if (fa.faceMaterial && fa.blinkMaps) {
      const frame = blinkWeight < 0.25 ? 0 : blinkWeight < 0.72 ? 1 : 2;
      if (frame !== fa.currentBlinkFrame) {
        fa.currentBlinkFrame = frame;
        const targetTex = fa.blinkMaps[frame];
        fa.faceMaterial.map = targetTex;
        for (const mesh of slot.model.skinnedMeshes) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if ((m as any).userData?.blinkMaps) {
              (m as THREE.MeshStandardMaterial).map = targetTex;
            }
          }
        }
      }
    }

    // 2. Imported PMX/PMD blink morphs (layer with VMD so she blinks at all times, playing or paused)
    for (let i = 0; i < fa.blinkTargets.length; i++) {
      const t = fa.blinkTargets[i];
      if (slot.morphOverrides.has(t.name)) continue;
      if (t.mesh.morphTargetInfluences) {
        const vmdWeight = t.mesh.morphTargetInfluences[t.idx] || 0;
        t.mesh.morphTargetInfluences[t.idx] = Math.max(vmdWeight, blinkWeight);
      }
    }

    // 3. Pleasant natural resting smile (reduces gently during lip-sync & blinks so geometry never clips)
    const hasLipSync = Boolean(
      vmdMorphs &&
        (vmdMorphs.has('あ') || vmdMorphs.has('い') || vmdMorphs.has('う') || vmdMorphs.has('え') || vmdMorphs.has('お'))
    );
    const mouthSmileWeight = hasLipSync ? 0.28 : 0.44;
    for (let i = 0; i < fa.smileMouthTargets.length; i++) {
      const t = fa.smileMouthTargets[i];
      if (slot.morphOverrides.has(t.name)) continue;
      if (t.mesh.morphTargetInfluences) {
        const vmdWeight = t.mesh.morphTargetInfluences[t.idx] || 0;
        t.mesh.morphTargetInfluences[t.idx] = Math.max(vmdWeight, mouthSmileWeight);
      }
    }

    const eyeSmileBase = fa.smileMouthTargets.length > 0 ? 0.16 : 0.28;
    const eyeSmileWeight = eyeSmileBase * (1 - blinkWeight);
    for (let i = 0; i < fa.smileEyeTargets.length; i++) {
      const t = fa.smileEyeTargets[i];
      if (slot.morphOverrides.has(t.name)) continue;
      if (t.mesh.morphTargetInfluences) {
        const vmdWeight = t.mesh.morphTargetInfluences[t.idx] || 0;
        t.mesh.morphTargetInfluences[t.idx] = Math.max(vmdWeight, eyeSmileWeight);
      }
    }
  }

  private applyGrants(slot: SceneCharacterSlot) {
    this.applyGrantList(slot.resolvedGrants);
  }

  private applyPostJiggleGrants(slot: SceneCharacterSlot) {
    this.applyGrantList(slot.postJiggleGrants);
  }

  private applyGrantList(grants: ResolvedGrant[]) {
    if (grants.length === 0) return;
    for (let i = 0; i < grants.length; i++) {
      const grant = grants[i];
      const bone = grant.bone;
      const parent = grant.parent;

      if (grant.grantRotation) {
        if (grant.restP) {
          _grantDeltaQ.copy(grant.restP).invert().multiply(parent.quaternion);
        } else {
          _grantDeltaQ.copy(parent.quaternion);
        }
        if (grant.ratio < 0) _grantDeltaQ.invert();
        const absRatio = Math.min(1, Math.abs(grant.ratio));
        _grantLerpQ.set(0, 0, 0, 1).slerp(_grantDeltaQ, absRatio);
        bone.quaternion.multiply(_grantLerpQ);
      }

      if (grant.grantTranslation && grant.restPos) {
        _grantVec.copy(parent.position).sub(grant.restPos).multiplyScalar(grant.ratio);
        bone.position.add(_grantVec);
      }
    }
  }

  setShader(id: ShaderId, params: ShaderParams) {
    this.shaderId = id;
    this.shaderParams = params;
    if (id === 'metallic') {
      this.ensureRoomEnvironment();
    }
    const rad = THREE.MathUtils.degToRad(params.lightAzimuth);
    this.keyLight.position.set(Math.sin(rad) * 4.2, 4.5, Math.cos(rad) * 4.2);
    this.keyLight.updateMatrix();
    this.renderer.toneMappingExposure = 1.04;
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    for (const slot of this.characters) {
      applyShaderPresetToModel(slot.model, id, params, slot.uniforms, this.envTexture);
    }
    this.stageEffects.setShader(id, params, this.envTexture);
  }

  setBackdrop(backdrop: StageBackdrop) {
    const floorMat = this.floorMesh.material as THREE.MeshLambertMaterial;
    if (backdrop === 'transparent_dark') {
      this.scene.background = new THREE.Color(0x0b0d12);
      this.scene.fog = null;
      this.floorMesh.visible = false;
      this.gridHelper.visible = false;
    } else if (backdrop === 'midnight_cyclorama') {
      this.scene.background = new THREE.Color(0x060913);
      this.scene.fog = new THREE.FogExp2(0x060913, 0.05);
      this.floorMesh.visible = true;
      floorMat.color.setHex(0x0b1020);
      this.gridHelper.visible = false;
    } else if (backdrop === 'studio_grid') {
      this.scene.background = new THREE.Color(0x0d1018);
      this.scene.fog = new THREE.FogExp2(0x0d1018, 0.045);
      this.floorMesh.visible = true;
      floorMat.color.setHex(0x131824);
      this.gridHelper.visible = true;
    } else {
      this.scene.background = new THREE.Color(0x0b0d12);
      this.scene.fog = new THREE.FogExp2(0x0b0d12, 0.045);
      this.floorMesh.visible = true;
      floorMat.color.setHex(0x11141e);
      this.gridHelper.visible = true;
    }
    this.backdrop = backdrop;
  }

  load3DStage(object: THREE.Object3D, name: string, format = '3d'): ImportedStageState {
    this.removeStage();
    this.stageObject = object;
    object.name = `Stage_${name}`;

    // Auto-fit ground: find lowest bounding vertex and align to y = 0
    const bbox = new THREE.Box3().setFromObject(object);
    let autoOffsetY = 0;
    if (bbox.min.y < -0.05) {
      autoOffsetY = -bbox.min.y;
    }
    object.position.set(0, autoOffsetY, 0);

    object.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.receiveShadow = !this.isSoftwareGl;
        m.castShadow = !this.isSoftwareGl;
      }
    });

    this.scene.add(object);
    // When 3D stage is active, hide procedural floor circle to let the custom stage geometry show
    this.floorMesh.visible = false;
    this.gridHelper.visible = false;

    const initialEffects = this.stageEffects.attach(
      object,
      this.shaderId,
      this.shaderParams,
      this.envTexture,
      DEFAULT_STAGE_EFFECTS
    );
    this.stageEffects.setStageScale(1.0);

    const state: ImportedStageState = {
      name,
      sourceType: '3d_mesh',
      format,
      scale: 1.0,
      posY: autoOffsetY,
      posX: 0,
      posZ: 0,
      rotY: 0,
      visible: true,
      effects: initialEffects,
    };
    this.stageState = state;
    return state;
  }

  loadCustomBackdropTexture(texture: THREE.Texture, name: string): ImportedStageState {
    this.removeStage();
    this.customBackdropTexture = texture;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = texture;
    this.scene.environment = texture;

    const state: ImportedStageState = {
      name,
      sourceType: 'panorama',
      format: 'image',
      scale: 1.0,
      posY: 0,
      posX: 0,
      posZ: 0,
      rotY: 0,
      visible: true,
    };
    this.stageState = state;
    return state;
  }

  setStageTransform(scale: number, posY: number, rotY: number, posX = 0, posZ = 0): void {
    if (this.stageObject) {
      this.stageObject.scale.set(scale, scale, scale);
      this.stageObject.position.set(posX, posY, posZ);
      this.stageObject.rotation.y = rotY;
    }
    this.stageEffects.setStageScale(scale);
    if (this.stageState) {
      this.stageState.scale = scale;
      this.stageState.posY = posY;
      this.stageState.posX = posX;
      this.stageState.posZ = posZ;
      this.stageState.rotY = rotY;
    }
  }

  setStageEffects(partial: Partial<StageEffectsConfig>): StageEffectsConfig {
    if (partial.useShader && this.shaderId === 'metallic') {
      this.ensureRoomEnvironment();
      this.stageEffects.setShader(this.shaderId, this.shaderParams, this.envTexture);
    }
    const updated = this.stageEffects.applyEffects(partial);
    if (this.stageState) {
      this.stageState.effects = updated;
    }
    return updated;
  }

  setStageVisible(visible: boolean): void {
    if (this.stageObject) {
      this.stageObject.visible = visible;
    }
    if (this.stageState) {
      this.stageState.visible = visible;
    }
  }

  removeStage(): void {
    this.stageEffects.detach(true);
    if (this.stageObject) {
      this.scene.remove(this.stageObject);
      const disposedGeos = new Set<THREE.BufferGeometry>();
      this.stageObject.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          if (m.geometry && !disposedGeos.has(m.geometry)) {
            disposedGeos.add(m.geometry);
            m.geometry.dispose();
          }
        }
      });
      this.stageObject = null;
    }
    if (this.customBackdropTexture) {
      this.customBackdropTexture.dispose();
      this.customBackdropTexture = null;
      this.setBackdrop(this.backdrop || 'obsidian');
    }
    this.stageState = null;
    this.floorMesh.visible = this.backdrop !== 'transparent_dark';
    this.gridHelper.visible = this.backdrop === 'obsidian' || this.backdrop === 'studio_grid';
  }

  setShowSkeleton(show: boolean) {
    this.showSkeleton = show;
    for (const slot of this.characters) {
      if (slot.skeletonHelper) {
        slot.skeletonHelper.visible = show;
        if (show) {
          if (slot.skeletonHelper.parent !== this.scene) {
            this.scene.add(slot.skeletonHelper);
          }
        } else {
          this.scene.remove(slot.skeletonHelper);
        }
      }
    }
  }

  setPartVisibility(partId: string, visible: boolean) {
    const slot = this.activeCharacter;
    if (!slot) return;
    const part = slot.model.parts.find((p) => p.id === partId);
    if (!part) return;
    part.visible = visible;
    const mesh = slot.model.skinnedMeshes[part.meshIndex];
    if (!mesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const mat = mats[part.materialIndex];
    if (mat) mat.visible = visible;
  }

  setAllPartsVisible(visible: boolean) {
    const slot = this.activeCharacter;
    if (!slot) return;
    for (const part of slot.model.parts) {
      part.visible = visible;
      const mesh = slot.model.skinnedMeshes[part.meshIndex];
      const mats = mesh ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      const mat = mats[part.materialIndex];
      if (mat) mat.visible = visible;
    }
  }

  setBonePoseOffset(boneName: string, offset: BonePoseOffset) {
    this.activeCharacter?.poseOverrides.set(boneName, offset);
  }

  clearPoseOverrides() {
    const slot = this.activeCharacter;
    if (!slot) return;
    slot.poseOverrides.clear();
    this.resetBonesToRest(slot);
  }

  setMorphWeight(morphName: string, weight: number) {
    this.activeCharacter?.morphOverrides.set(morphName, weight);
  }

  applyPosePreset(preset: 'idle' | 'model_pose' | 'hip_sway' | 't_pose') {
    const slot = this.activeCharacter;
    if (!slot) return;
    slot.poseOverrides.clear();
    if (preset === 't_pose') return;

    if (preset === 'model_pose') {
      slot.poseOverrides.set('腰', { rx: 0, ry: 0.22, rz: 0.08 });
      slot.poseOverrides.set('上半身', { rx: -0.05, ry: -0.18, rz: -0.06 });
      slot.poseOverrides.set('頭', { rx: 0.05, ry: -0.08, rz: 0.08 });
      slot.poseOverrides.set('左腕', { rx: 0.15, ry: 0, rz: 0.95 });
      slot.poseOverrides.set('左ひじ', { rx: 0, ry: 0, rz: 0.55 });
      slot.poseOverrides.set('右腕', { rx: 0.2, ry: 0, rz: -1.1 });
      slot.poseOverrides.set('右ひじ', { rx: -0.3, ry: 0, rz: -0.45 });
      slot.poseOverrides.set('左足', { rx: -0.08, ry: 0, rz: -0.04 });
      slot.poseOverrides.set('右足', { rx: 0.08, ry: 0, rz: 0.07 });
    } else if (preset === 'hip_sway') {
      slot.poseOverrides.set('腰', { rx: 0.06, ry: -0.25, rz: -0.22 });
      slot.poseOverrides.set('上半身', { rx: -0.06, ry: 0.22, rz: 0.18 });
      slot.poseOverrides.set('左腕', { rx: 0.25, ry: 0, rz: 0.85 });
      slot.poseOverrides.set('右腕', { rx: -0.1, ry: 0, rz: -0.95 });
      slot.jiggleEngine.injectImpulse('all', 1.35);
    } else {
      slot.poseOverrides.set('左腕', { rx: 0.05, ry: 0, rz: -1.05 });
      slot.poseOverrides.set('右腕', { rx: 0.05, ry: 0, rz: 1.05 });
    }
  }

  setCameraMode(mode: CameraViewMode) {
    this.camTransitionActive = false;
    this.cameraMode = mode;
    this.useVMDCamera = mode === 'vmd';

    if (mode === 'free360') {
      this.camera.up.set(0, 1, 0);
      this.controls.enabled = true;
      this.controls.update();
    } else {
      this.controls.enabled = false;
    }
  }

  setAutoOrbit360(enabled: boolean) {
    this.autoOrbit360 = enabled;
    this.controls.autoRotate = enabled;
    this.controls.autoRotateSpeed = 2.0;
  }

  setCameraPreset(preset: CameraPreset) {
    const h = this.model?.modelHeight || 1.65;
    const spread = this.characters.length > 1 ? 1 + (this.characters.length - 1) * 0.24 : 1;
    const dist = h * 1.68 * spread;
    const targetY = h * 0.56;

    if (this.cameraMode === 'vmd') {
      this.setCameraMode('free360');
    }

    _camGoalTarget.set(0, targetY, 0);
    this.camera.up.set(0, 1, 0);

    switch (preset) {
      case 'front':
        _camGoalPos.set(0, h * 0.68, dist);
        break;
      case 'back':
        _camGoalPos.set(0, h * 0.68, -dist);
        break;
      case 'left':
        _camGoalPos.set(dist, h * 0.68, 0);
        break;
      case 'right':
        _camGoalPos.set(-dist, h * 0.68, 0);
        break;
      case 'top':
        _camGoalPos.set(0, targetY + dist, 0.12);
        break;
      case 'under':
        _camGoalPos.set(0, Math.max(-0.4, targetY - dist * 0.72), dist * 0.58);
        break;
    }
    this.camTransitionActive = true;
  }

  resetCameraView() {
    const h = this.model?.modelHeight || 1.65;
    const spread = this.characters.length > 1 ? 1 + (this.characters.length - 1) * 0.24 : 1;
    this.camTransitionActive = false;
    this.setCameraMode('free360');
    this.camera.fov = 40;
    this.camera.up.set(0, 1, 0);
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, h * 0.56, 0);
    this.camera.position.set(0, h * 0.68, h * 1.68 * spread);
    this.controls.update();
  }

  capturePNG(transparentBg: boolean): string {
    if (!transparentBg) {
      this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL('image/png');
    }

    const prevBg = this.scene.background;
    const prevFog = this.scene.fog;
    const prevFloor = this.floorMesh.visible;
    const prevGrid = this.gridHelper.visible;
    const prevShadows = this.characters.map((c) => c.contactShadow.visible);
    const prevTarget = this.renderer.getRenderTarget();
    const prevClearAlpha = this.renderer.getClearAlpha();

    const w = Math.max(1, this.renderer.domElement.width);
    const h = Math.max(1, this.renderer.domElement.height);
    const rt = new THREE.WebGLRenderTarget(w, h, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      samples: this.isSoftwareGl ? 0 : 4,
    });

    this.scene.background = null;
    this.scene.fog = null;
    this.floorMesh.visible = false;
    this.gridHelper.visible = false;
    this.characters.forEach((c) => {
      c.contactShadow.visible = false;
    });

    this.renderer.setRenderTarget(rt);
    this.renderer.setClearAlpha(0);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, this.camera);

    const pixels = new Uint8Array(w * h * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, pixels);
    this.renderer.setClearAlpha(prevClearAlpha);
    this.renderer.setRenderTarget(prevTarget);
    rt.dispose();

    this.scene.background = prevBg;
    this.scene.fog = prevFog;
    this.floorMesh.visible = prevFloor;
    this.gridHelper.visible = prevGrid;
    this.characters.forEach((c, idx) => {
      c.contactShadow.visible = prevShadows[idx];
    });

    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return '';

    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      const aces = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
      lut[i] = Math.round(Math.pow(Math.max(0, Math.min(1, aces)), 1 / 2.2) * 255);
    }

    const imgData = ctx.createImageData(w, h);
    const dst = imgData.data;
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcRow = (h - 1 - y) * rowBytes;
      const dstRow = y * rowBytes;
      for (let x = 0; x < rowBytes; x += 4) {
        const a = pixels[srcRow + x + 3];
        if (a > 0) {
          dst[dstRow + x] = lut[pixels[srcRow + x]];
          dst[dstRow + x + 1] = lut[pixels[srcRow + x + 1]];
          dst[dstRow + x + 2] = lut[pixels[srcRow + x + 2]];
          dst[dstRow + x + 3] = a;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return outCanvas.toDataURL('image/png');
  }

  start60FPSRecording(
    quality: VideoExportQuality,
    onComplete: (blob: Blob, ext: string) => void,
    onError: (msg: string) => void
  ): () => void {
    const canvas = this.renderer.domElement;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      onError('Video MediaRecorder capture is not supported in this browser.');
      return () => {};
    }

    const origWidth = this.container.clientWidth || window.innerWidth;
    const origHeight = this.container.clientHeight || window.innerHeight;
    const aspect = origWidth / Math.max(1, origHeight);

    const is1080p = quality === '1080p_60' || quality === '1080p_30';
    const targetFps = quality === '720p_30' || quality === '1080p_30' ? 30 : 60;
    const shortEdgeTarget = is1080p ? 1080 : 720;
    const maxLongEdge = is1080p ? 2400 : 1600;

    let recW: number;
    let recH: number;
    if (aspect >= 1) {
      recH = shortEdgeTarget;
      recW = Math.round(shortEdgeTarget * aspect);
      if (recW > maxLongEdge) {
        const s = maxLongEdge / recW;
        recW = maxLongEdge;
        recH = Math.round(recH * s);
      }
    } else {
      recW = shortEdgeTarget;
      recH = Math.round(shortEdgeTarget / Math.max(0.25, aspect));
      if (recH > maxLongEdge) {
        const s = maxLongEdge / recH;
        recH = maxLongEdge;
        recW = Math.round(recW * s);
      }
    }
    // Enforce even macroblock-friendly dimensions for Helio G96 / H.264 / VP8 hardware encoders
    recW = Math.max(320, recW & ~1);
    recH = Math.max(320, recH & ~1);

    const bitrate =
      quality === '1080p_60'
        ? 9_000_000
        : quality === '1080p_30'
        ? 6_200_000
        : quality === '720p_60'
        ? 5_000_000
        : 3_200_000;

    this.isExportRecording = true;
    this.exportTargetFps = targetFps;
    this.exportAccumRawDt = 0;
    this.exportShadowInterval = targetFps === 30 ? 1 : is1080p ? 3 : 2;

    // Lock DPR to 1.0 so 720p/1080p never oversamples on high-DPI mobile screens
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(recW, recH, false);
    this.renderer.shadowMap.needsUpdate = true;

    const canvasStream = canvas.captureStream(targetFps);
    const audioTracks = audioSyncManager.getRecordingAudioTracks();
    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...audioTracks,
    ]);

    // Prefer hardware-accelerated H.264 / VP8 encoders over CPU-heavy software VP9
    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1',
      'video/webm;codecs=h264,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm',
    ];

    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';

    const restoreRenderer = () => {
      this.isExportRecording = false;
      this.exportTargetFps = 60;
      this.exportAccumRawDt = 0;
      canvasStream.getTracks().forEach((t) => t.stop());
      if (!this.disposed) {
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        this.currentPixelRatio = this.computeTargetPixelRatio();
        this.renderer.setPixelRatio(this.currentPixelRatio);
        this.renderer.setSize(w, h);
        this.renderer.shadowMap.needsUpdate = true;
      }
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: bitrate,
        audioBitsPerSecond: 128_000,
      });
    } catch {
      restoreRenderer();
      onError('Could not initialize video encoder on this device.');
      return () => {};
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      restoreRenderer();
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
      onComplete(blob, ext);
    };

    // Larger timeslice reduces main-thread Blob allocation spikes during recording
    recorder.start(2000);
    return () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    };
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;

      const now = performance.now();
      const frameRawDt = Math.min((now - this.lastTickMs) / 1000, 0.05);
      this.lastTickMs = now;
      this.frameCounter++;

      // True 30 FPS pacing optimization during 720p30 / 1080p30 recording:
      // skip odd VSyncs cleanly so CPU bone eval + Mali-G57 rendering run half as often
      if (this.isExportRecording && this.exportTargetFps === 30) {
        this.exportAccumRawDt += frameRawDt;
        if ((this.frameCounter & 1) === 1) {
          this.frameId = requestAnimationFrame(tick);
          return;
        }
      }

      const rawDt =
        this.isExportRecording && this.exportTargetFps === 30
          ? Math.min(this.exportAccumRawDt > 0 ? this.exportAccumRawDt : frameRawDt, 0.05)
          : frameRawDt;
      this.exportAccumRawDt = 0;
      const dt = rawDt * this.playbackSpeed;

      // Measure real FPS smoothly every ~400ms & adapt pixel ratio if GPU falls behind
      this.fpsFrameCount++;
      const fpsElapsed = now - this.fpsWindowStart;
      if (fpsElapsed >= 400) {
        const measuredFps = Math.round((this.fpsFrameCount * 1000) / fpsElapsed);
        this.callbacks.onFpsUpdate?.(measuredFps);
        if (this.telemetryRecordingEnabled && (this.freeViewShakeWasMoving || this.autoSweepActive || this.telemetryRecorder.isInTapWindow(now))) {
          this.telemetryRecorder.recordFps(measuredFps);
        }

        if (!this.isSoftwareGl && !this.isExportRecording) {
          const maxDpr = this.computeTargetPixelRatio();
          const minDpr = this.isMobileDevice ? 1.15 : 1.25;
          if (measuredFps < 55) {
            this.highFpsStreak = 0;
            this.lowFpsStreak++;
            if (this.lowFpsStreak >= 2 && this.currentPixelRatio > minDpr) {
              this.currentPixelRatio = Math.max(minDpr, +(this.currentPixelRatio - 0.15).toFixed(2));
              this.renderer.setPixelRatio(this.currentPixelRatio);
              this.lowFpsStreak = 0;
            }
          } else if (measuredFps >= 59) {
            this.lowFpsStreak = 0;
            this.highFpsStreak++;
            if (this.highFpsStreak >= 4 && this.currentPixelRatio < maxDpr) {
              this.currentPixelRatio = Math.min(maxDpr, +(this.currentPixelRatio + 0.1).toFixed(2));
              this.renderer.setPixelRatio(this.currentPixelRatio);
              this.highFpsStreak = 0;
            }
          } else {
            this.lowFpsStreak = 0;
            this.highFpsStreak = 0;
          }
        }

        this.fpsFrameCount = 0;
        this.fpsWindowStart = now;
      }

      if (this.isPlaying && this.activeVMD) {
        const dur = Math.max(0.1, this.activeVMD.duration);
        const nextTime = (this.currentTime + dt) % dur;
        if (nextTime < this.currentTime) {
          for (const slot of this.characters) {
            slot.jiggleEngine.resetTracking(false);
          }
        }
        this.currentTime = nextTime;
      }

      const nowSec = now / 1000;

      // Update Camera
      if (this.useVMDCamera && this.activeVMD && this.activeVMD.hasCamera) {
        evaluateVMDCameraAtTime(this.activeVMD, this.currentTime, this.camera, _camTarget, this.cameraAutoAdjust);
      } else {
        this.camera.up.set(0, 1, 0);
        if (this.camTransitionActive) {
          const dampAlpha = 1 - Math.exp(-9 * rawDt);
          this.controls.target.lerp(_camGoalTarget, dampAlpha);
          this.camera.position.lerp(_camGoalPos, dampAlpha);
          if (
            this.camera.position.distanceToSquared(_camGoalPos) < 0.0004 &&
            this.controls.target.distanceToSquared(_camGoalTarget) < 0.0004
          ) {
            this.camera.position.copy(_camGoalPos);
            this.controls.target.copy(_camGoalTarget);
            this.camTransitionActive = false;
          }
        }
        this.controls.update();
      }

      // Ensure camera matrixWorldInverse is fresh once per frame for uLightDirView precomputation
      this.camera.updateMatrixWorld();

      // Step optional 6.2s automated multi-axis stress sweep
      const shakeDt = Math.min(rawDt, 0.033);
      if (this.autoSweepActive) {
        this.autoSweepElapsed += shakeDt;
        const t = this.autoSweepElapsed;
        const totalDur = 6.2;
        let phaseMode: FreeViewRigMode = 'slide_x';
        let phaseLabel = 'X Slide Whip';
        let tx = 0;
        let ty = 0;

        if (t < 1.1) {
          const u = t / 1.1;
          const env = Math.sin(u * Math.PI);
          phaseMode = 'slide_x';
          phaseLabel = '1/5 · X Slide';
          tx = Math.sin(u * Math.PI * 4) * 0.92 * Math.min(1, env * 2.2);
        } else if (t < 2.2) {
          const u = (t - 1.1) / 1.1;
          const env = Math.sin(u * Math.PI);
          phaseMode = 'slide_y';
          phaseLabel = '2/5 · Y Drop';
          ty = Math.sin(u * Math.PI * 4) * 0.92 * Math.min(1, env * 2.2);
        } else if (t < 3.45) {
          const u = (t - 2.2) / 1.25;
          phaseMode = 'spin_x';
          phaseLabel = '3/5 · 360° X Spin';
          tx = Math.sin(u * Math.PI * 2) * 0.98;
        } else if (t < 4.75) {
          const u = (t - 3.45) / 1.3;
          phaseMode = 'spin_y';
          phaseLabel = '4/5 · 360° Y Flip';
          ty = Math.sin(u * Math.PI * 2) * 0.98;
        } else if (t < 5.85) {
          const u = (t - 4.75) / 1.1;
          const env = Math.sin(u * Math.PI);
          phaseMode = 'xy_spin';
          phaseLabel = '5/5 · XY 360° Dual';
          tx = Math.sin(u * Math.PI * 2) * 0.88 * Math.min(1, env * 2.4);
          ty = Math.sin(u * Math.PI * 4) * 0.72 * Math.min(1, env * 2.4);
        } else {
          phaseMode = 'xy_spin';
          phaseLabel = 'Settling & Tap';
          tx = 0;
          ty = 0;
          if (!this.autoSweepTapFired) {
            this.autoSweepTapFired = true;
            const active = this.activeCharacter ?? this.characters[0];
            if (active) {
              active.jiggleEngine.injectImpulse('chest_l', 1.35);
              active.jiggleEngine.injectImpulse('ass_r', 1.25);
              this.telemetryRecorder.markTapImpulse(now);
            }
          }
        }

        if (this.freeViewRigMode !== phaseMode) {
          this.freeViewRigMode = phaseMode;
          this.freeViewShakeNormX = 0;
          this.freeViewShakeNormY = 0;
          this.freeViewShakeVelX = 0;
          this.freeViewShakeVelY = 0;
        }
        this.freeViewShakeDragging = t < 5.85;
        this.freeViewShakeTargetX = tx;
        this.freeViewShakeTargetY = ty;
        this.freeViewShakeWasMoving = true;

        if (now - this.lastSweepNotifyMs > 80) {
          this.lastSweepNotifyMs = now;
          this.callbacks.onSweepProgress?.(true, Math.min(1, t / totalDur), phaseMode, phaseLabel);
        }
        this.callbacks.onShakeOffsetUpdate?.(
          THREE.MathUtils.clamp(this.freeViewShakeNormX, -1, 1),
          THREE.MathUtils.clamp(this.freeViewShakeNormY, -1, 1)
        );

        if (t >= totalDur) {
          this.autoSweepActive = false;
          this.autoSweepElapsed = 0;
          this.freeViewShakeDragging = false;
          this.freeViewShakeTargetX = 0;
          this.freeViewShakeTargetY = 0;
          this.callbacks.onSweepProgress?.(false, 1, phaseMode, 'Done');
          this.emitTelemetrySummary();
          this.callbacks.onSweepComplete?.();
        }
      }

      // Step auto-centering Free View multi-axis spring (X/Y slide & 360° X/Y spin + combined XY)
      let shakeNormAccelX = 0;
      let shakeNormAccelY = 0;
      const isShaking =
        this.freeViewShakeDragging ||
        Math.abs(this.freeViewShakeNormX) > 0.0006 ||
        Math.abs(this.freeViewShakeNormY) > 0.0006 ||
        Math.abs(this.freeViewShakeVelX) > 0.002 ||
        Math.abs(this.freeViewShakeVelY) > 0.002;

      const isAnySpinMode =
        this.freeViewRigMode === 'spin_x' ||
        this.freeViewRigMode === 'spin_y' ||
        this.freeViewRigMode === 'xy_spin';

      if (this.cameraMode !== 'free360' && isShaking) {
        this.stopAutoPhysicsSweep();
        this.freeViewShakeDragging = false;
        this.freeViewShakeTargetX = 0;
        this.freeViewShakeTargetY = 0;
        this.freeViewShakeNormX = 0;
        this.freeViewShakeNormY = 0;
        this.freeViewShakeVelX = 0;
        this.freeViewShakeVelY = 0;
        this.freeViewShakeWasMoving = false;
        this.callbacks.onShakeOffsetUpdate?.(0, 0);
      } else if (isShaking) {
        const prevVelX = this.freeViewShakeVelX;
        const prevVelY = this.freeViewShakeVelY;
        const stiffness = this.freeViewShakeDragging
          ? isAnySpinMode
            ? 420
            : 520
          : isAnySpinMode
          ? 165
          : 220;
        const damping = this.freeViewShakeDragging
          ? isAnySpinMode
            ? 28
            : 30
          : isAnySpinMode
          ? 14
          : 14;
        const maxOver = isAnySpinMode ? 1.2 : 1.15;

        const springAccX = (this.freeViewShakeTargetX - this.freeViewShakeNormX) * stiffness - this.freeViewShakeVelX * damping;
        this.freeViewShakeVelX += springAccX * shakeDt;
        this.freeViewShakeNormX = THREE.MathUtils.clamp(
          this.freeViewShakeNormX + this.freeViewShakeVelX * shakeDt,
          -maxOver,
          maxOver
        );
        shakeNormAccelX = (this.freeViewShakeVelX - prevVelX) / Math.max(0.004, shakeDt);

        const springAccY = (this.freeViewShakeTargetY - this.freeViewShakeNormY) * stiffness - this.freeViewShakeVelY * damping;
        this.freeViewShakeVelY += springAccY * shakeDt;
        this.freeViewShakeNormY = THREE.MathUtils.clamp(
          this.freeViewShakeNormY + this.freeViewShakeVelY * shakeDt,
          -maxOver,
          maxOver
        );
        shakeNormAccelY = (this.freeViewShakeVelY - prevVelY) / Math.max(0.004, shakeDt);

        if (
          !this.freeViewShakeDragging &&
          Math.abs(this.freeViewShakeNormX) < 0.0012 &&
          Math.abs(this.freeViewShakeNormY) < 0.0012 &&
          Math.abs(this.freeViewShakeVelX) < 0.006 &&
          Math.abs(this.freeViewShakeVelY) < 0.006
        ) {
          this.freeViewShakeNormX = 0;
          this.freeViewShakeNormY = 0;
          this.freeViewShakeVelX = 0;
          this.freeViewShakeVelY = 0;
          shakeNormAccelX = 0;
          shakeNormAccelY = 0;
          if (this.freeViewShakeWasMoving) {
            this.freeViewShakeWasMoving = false;
            this.callbacks.onShakeOffsetUpdate?.(0, 0);
          }
        } else if (!this.freeViewShakeDragging && !this.autoSweepActive) {
          this.callbacks.onShakeOffsetUpdate?.(
            THREE.MathUtils.clamp(this.freeViewShakeNormX, -1, 1),
            THREE.MathUtils.clamp(this.freeViewShakeNormY, -1, 1)
          );
        }
      }

      const rigMode = this.freeViewRigMode;
      const useSlideX = rigMode === 'slide_x' || rigMode === 'xy_slide';
      const useSlideY = rigMode === 'slide_y' || rigMode === 'xy_slide';
      const useSpinX = rigMode === 'spin_x' || rigMode === 'xy_spin';
      const useSpinY = rigMode === 'spin_y' || rigMode === 'xy_spin';

      const shakeWorldAccelX = useSlideX ? shakeNormAccelX * this.freeViewShakeMaxMetersX : 0;
      const shakeWorldAccelY = useSlideY ? shakeNormAccelY * this.freeViewShakeMaxMetersY : 0;
      const spinAngAccelY = useSpinX ? shakeNormAccelX * this.freeViewSpinMaxRad : 0;
      const spinAngVelY = useSpinX ? this.freeViewShakeVelX * this.freeViewSpinMaxRad : 0;
      const spinRotOffsetY = useSpinX ? this.freeViewShakeNormX * this.freeViewSpinMaxRad : 0;
      const spinAngAccelX = useSpinY ? shakeNormAccelY * this.freeViewSpinMaxRad : 0;
      const spinAngVelX = useSpinY ? this.freeViewShakeVelY * this.freeViewSpinMaxRad : 0;
      const spinRotOffsetX = useSpinY ? this.freeViewShakeNormY * this.freeViewSpinMaxRad : 0;

      // Compute camera horizontal screen-right axis projected onto XZ plane (used by slide modes)
      _shakeRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
      _shakeRight.y = 0;
      if (_shakeRight.lengthSq() > 0.0001) {
        _shakeRight.normalize();
      } else {
        _shakeRight.set(1, 0, 0);
      }
      const shakeShiftM = useSlideX ? this.freeViewShakeNormX * this.freeViewShakeMaxMetersX : 0;
      const shakeOffX = _shakeRight.x * shakeShiftM;
      const shakeOffZ = _shakeRight.z * shakeShiftM;
      const shakeOffY = useSlideY ? this.freeViewShakeNormY * this.freeViewShakeMaxMetersY : 0;

      for (const slot of this.characters) {
        slot.uniforms.uTime.value = nowSec;
        _lightDirView.copy(slot.uniforms.uLightDir.value).transformDirection(this.camera.matrixWorldInverse);
        slot.uniforms.uLightDirView.value.copy(_lightDirView);
        this.resetBonesToRest(slot);

        // Keep character dead-centered around mid-torso pivot during 360°Y pitch flip & XY 360° orbit
        const liveX = slot.posX + shakeOffX;
        const liveZ = slot.posZ + shakeOffZ;
        const baseY = slot.model.baseY + shakeOffY;
        const totalYaw = slot.rotationY + spinRotOffsetY;

        if (Math.abs(spinRotOffsetX) > 0.0001) {
          const pivotY = slot.model.modelHeight * 0.50 * (slot.model.root.scale.y || 1);
          _rigRotEuler.set(spinRotOffsetX, totalYaw, 0, 'YXZ');
          _rigRotQuat.setFromEuler(_rigRotEuler);
          slot.model.root.quaternion.copy(_rigRotQuat);
          _rigPivotVec.set(0, pivotY, 0).applyQuaternion(_rigRotQuat);
          slot.model.root.position.set(
            liveX - _rigPivotVec.x,
            baseY + pivotY - _rigPivotVec.y,
            liveZ - _rigPivotVec.z
          );
        } else {
          slot.model.root.rotation.set(0, totalYaw, 0);
          slot.model.root.position.set(liveX, baseY, liveZ);
        }
        slot.contactShadow.position.set(liveX, 0.008, liveZ);
        const shadowScale = 1 / (1 + Math.max(0, shakeOffY) * 1.45 + Math.abs(Math.sin(spinRotOffsetX)) * 0.35);
        slot.contactShadow.scale.set(shadowScale, shadowScale, shadowScale);

        if (useSlideX && Math.abs(shakeWorldAccelX) > 0.05) {
          const ax = _shakeRight.x * shakeWorldAccelX;
          const az = _shakeRight.z * shakeWorldAccelX;
          const cosR = Math.cos(slot.rotationY);
          const sinR = Math.sin(slot.rotationY);
          const localAccelX = ax * cosR - az * sinR;
          slot.jiggleEngine.injectLateralShake(localAccelX, shakeDt, this.jellyConfig);
        }
        if (useSlideY && Math.abs(shakeWorldAccelY) > 0.05) {
          slot.jiggleEngine.injectVerticalShake(shakeWorldAccelY, shakeDt, this.jellyConfig);
        }
        if (useSpinX && (Math.abs(spinAngAccelY) > 0.15 || Math.abs(spinAngVelY) > 0.25)) {
          slot.jiggleEngine.injectSpinShake(spinAngAccelY, spinAngVelY, shakeDt, this.jellyConfig);
        }
        if (useSpinY && (Math.abs(spinAngAccelX) > 0.15 || Math.abs(spinAngVelX) > 0.25)) {
          slot.jiggleEngine.injectPitchSpinShake(spinAngAccelX, spinAngVelX, shakeDt, this.jellyConfig);
        }

        if (this.activeVMD) {
          evaluateVMDAtTime(
            this.activeVMD,
            this.currentTime,
            slot.bonesByName,
            slot.restPositions,
            slot.restQuaternions,
            slot.model.skinnedMeshes,
            slot.model.movableBones,
            this.activeVMD.hasFootIKMotion ? slot.legIkLinkBones : undefined,
            slot.bodyProportions.armClearance ?? 0.0
          );
        }

        this.updateFaceAnimation(slot, rawDt);

        if (this.gazeAtCamera) {
          const headBone = slot.bonesByName.get('頭') || slot.bonesByName.get('head') || slot.hitBones.headBone;
          if (headBone) {
            const headWorldY = slot.model.root.position.y + (slot.model.modelHeight || 1.65) * 0.84;
            const dx = this.camera.position.x - slot.model.root.position.x;
            const dz = this.camera.position.z - slot.model.root.position.z;
            const dy = this.camera.position.y - headWorldY;

            // Normalize horizontal yaw angle relative to live model facing direction (including 360° spin)
            let camAngleY = Math.atan2(dx, dz) - slot.model.root.rotation.y;
            while (camAngleY > Math.PI) camAngleY -= Math.PI * 2;
            while (camAngleY < -Math.PI) camAngleY += Math.PI * 2;

            const horizDist = Math.sqrt(dx * dx + dz * dz);
            const camAngleX = Math.atan2(-dy, horizDist);

            // Natural human field of attention: if camera is behind or out of view, smoothly ease gaze back
            const gazeWeight = THREE.MathUtils.clamp((1.45 - Math.abs(camAngleY)) / 0.45, 0, 1);

            // Gentle natural angles: avoid stiff uncanny neck locks or robotic snapping
            const clampedPitch = THREE.MathUtils.clamp(camAngleX * 0.38, -0.28, 0.28) * gazeWeight;
            const clampedHeadYaw = THREE.MathUtils.clamp(camAngleY * 0.42, -0.45, 0.45) * gazeWeight;
            // Slight organic roll when glancing diagonally (human head natural tilt)
            const subtleRoll = -clampedHeadYaw * clampedPitch * 0.25;

            _poseEuler.set(clampedPitch, clampedHeadYaw, subtleRoll, 'XYZ');
            _poseQuat.setFromEuler(_poseEuler);
            slot.smoothHeadQuat.slerp(_poseQuat, 1 - Math.exp(-9 * rawDt));

            const clampedNeckYaw = THREE.MathUtils.clamp(camAngleY * 0.22, -0.22, 0.22) * gazeWeight;
            _poseEuler.set(clampedPitch * 0.35, clampedNeckYaw, 0, 'XYZ');
            _grantDeltaQ.setFromEuler(_poseEuler);
            slot.smoothNeckQuat.slerp(_grantDeltaQ, 1 - Math.exp(-8 * rawDt));
          } else {
            _poseQuat.set(0, 0, 0, 1);
            slot.smoothHeadQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
            slot.smoothNeckQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
          }
        } else {
          _poseQuat.set(0, 0, 0, 1);
          slot.smoothHeadQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
          slot.smoothNeckQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
        }

        const headBone = slot.bonesByName.get('頭') || slot.bonesByName.get('head') || slot.hitBones.headBone;
        if (headBone) {
          headBone.quaternion.multiply(slot.smoothHeadQuat);
        }
        const neckBone = slot.bonesByName.get('首') || slot.bonesByName.get('neck');
        if (neckBone) {
          neckBone.quaternion.multiply(slot.smoothNeckQuat);
        }

        if (slot.poseOverrides.size > 0) {
          slot.poseOverrides.forEach((offset, boneName) => {
            const bone = slot.bonesByName.get(boneName);
            if (bone) {
              _poseEuler.set(offset.rx, offset.ry, offset.rz, 'XYZ');
              _poseQuat.setFromEuler(_poseEuler);
              bone.quaternion.multiply(_poseQuat);
            }
          });
        }

        if (slot.morphOverrides.size > 0) {
          slot.morphOverrides.forEach((weight, morphName) => {
            for (const mesh of slot.model.skinnedMeshes) {
              const idx = mesh.morphTargetDictionary?.[morphName];
              if (idx !== undefined && mesh.morphTargetInfluences) {
                mesh.morphTargetInfluences[idx] = weight;
              }
            }
          });
        }

        this.applyGrantList(slot.preIkGrants);
        this.solveSlotIK(slot, this.activeVMD, this.currentTime);
        this.applyGrants(slot);

        // Update only reference bone ancestor chains needed by jiggleEngine; renderer.render() updates full skeleton once
        slot.jiggleEngine.refreshReferenceMatrices();
        slot.jiggleEngine.update(
          rawDt,
          this.jellyConfig,
          slot.uniforms,
          slot.model.modelHeight,
          isShaking,
          slot.bodyProportions.boobSize ?? 1.0,
          slot.bodyProportions.assSize ?? 1.0
        );
        // Propagate live jiggle rotations to dependent helper/skin-blend/bra PMX grant bones
        this.applyPostJiggleGrants(slot);

        // Zero-GC passive physics telemetry sampling for active character during rig tests / taps
        if (
          this.telemetryRecordingEnabled &&
          this.cameraMode === 'free360' &&
          slot === (this.activeCharacter ?? this.characters[0])
        ) {
          const inTap = this.telemetryRecorder.isInTapWindow(now);
          if (isShaking || inTap) {
            const activeAxis: PhysicsTestAxis =
              !isShaking && inTap
                ? 'tap'
                : rigMode === 'slide_x'
                ? 'x'
                : rigMode === 'slide_y'
                ? 'y'
                : rigMode === 'spin_x'
                ? 'spin_x'
                : rigMode === 'spin_y'
                ? 'spin_y'
                : 'xy';
            const anat = slot.model.anatomy;
            const hScale = Math.max(0.25, slot.model.modelHeight / 1.66);
            slot.jiggleEngine.sampleTelemetry(
              this.telemetrySample,
              slot.model.modelHeight,
              anat.chestHalfX,
              anat.chestRadius ?? 0.088 * hScale,
              anat.hipRadius ?? 0.105 * hScale,
              slot.bodyProportions.boobSize ?? 1.0,
              slot.bodyProportions.assSize ?? 1.0,
              this.jellyConfig,
              spinRotOffsetX,
              totalYaw
            );
            const inSpeed = Math.hypot(this.freeViewShakeVelX, this.freeViewShakeVelY);
            const warn = this.telemetryRecorder.pushSample(
              activeAxis,
              this.telemetrySample,
              rawDt,
              this.freeViewShakeNormX,
              this.freeViewShakeNormY,
              inSpeed,
              now,
              this.telemetryLiveAlertsEnabled && !this.autoSweepActive
            );
            if (warn) {
              this.callbacks.onLivePhysicsWarning?.(warn);
            }
            if (now - this.lastTelemetryNotifyMs > 360) {
              this.lastTelemetryNotifyMs = now;
              this.emitTelemetrySummary();
            }
          }
        }
      }

      audioSyncManager.syncPlayback(this.isPlaying, this.currentTime, this.playbackSpeed);

      if (now - this.lastHudNotifyMs > 160) {
        this.lastHudNotifyMs = now;
        this.callbacks.onTimeUpdate?.(this.currentTime, this.activeVMD?.duration || 8.0);
      }

      if (this.isMobileDevice && !this.isSoftwareGl) {
        const interval = this.isExportRecording ? this.exportShadowInterval : 4;
        if (interval <= 1 || this.frameCounter % interval === 0) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      }

      if (this.stageObject) {
        this.stageEffects.updateFrame(nowSec, this.camera.matrixWorldInverse);
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private onWindowResize = () => {
    if (!this.container || this.disposed || this.isExportRecording) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.currentPixelRatio = this.computeTargetPixelRatio();
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.needsUpdate = true;
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    clearTimeout(this.envWarmTimer);
    window.removeEventListener('resize', this.onWindowResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer.domElement.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.renderer.domElement.removeEventListener('pointermove', this.onCanvasPointerMove);
    this.renderer.domElement.removeEventListener('pointerup', this.onCanvasPointerUp);
    this.renderer.domElement.removeEventListener('pointercancel', this.onCanvasPointerCancel);
    this.controls.removeEventListener('start', this.onCameraControlStart);
    this.controls.dispose();
    const allSlots = [...this.characters];
    this.characters = [];
    allSlots.forEach((slot) => this.disposeSlot(slot));
    this.removeStage();
    this.stageEffects.dispose();
    this.envTexture?.dispose();
    this.contactShadowTex.dispose();
    audioSyncManager.stopProceduralGroove();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
