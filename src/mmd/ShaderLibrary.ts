import * as THREE from 'three';
import {
  BodyProportions,
  LoadedMMDModel,
  ModelAnatomyBounds,
  ShaderId,
  ShaderParams,
  ShaderPresetInfo,
} from '../types';

export const SHADER_PRESETS: ShaderPresetInfo[] = [
  {
    id: 'dlss5',
    name: 'DLSS5 Shader',
    badge: 'Ultra · Crisp',
    summary: 'Micro-detail edge sharpening, neural clarity & dermal polish.',
    swatch: '#22d3ee',
  },
  {
    id: 'metallic',
    name: 'Metallic Shader',
    badge: 'PBR · Chrome',
    summary: 'GGX metallic reflections, Schlick Fresnel sheen & studio IBL.',
    swatch: '#facc15',
  },
];

export const DEFAULT_SHADER_PARAMS: ShaderParams = {
  saturation: 1.08,
  contrast: 1.06,
  lightAzimuth: 32,
  rimIntensity: 0.42,
  glossiness: 0.55,
  specularIntensity: 0.95,
  shadowDepth: 1.08,
  metallic: 0.65,
  dlssSharpness: 0.75,
  dlssClarity: 0.80,
  dlssSkinGlow: 0.70,
};

export const DEFAULT_PER_SHADER_PARAMS: Record<ShaderId, ShaderParams> = {
  dlss5: {
    ...DEFAULT_SHADER_PARAMS,
    saturation: 1.15,
    contrast: 1.10,
    dlssSharpness: 0.90,
    dlssClarity: 0.90,
    dlssSkinGlow: 0.80,
    glossiness: 0.68,
    specularIntensity: 1.10,
    rimIntensity: 0.52,
    lightAzimuth: 32,
  },
  metallic: {
    ...DEFAULT_SHADER_PARAMS,
    saturation: 1.12,
    contrast: 1.10,
    metallic: 0.78,
    glossiness: 0.72,
    specularIntensity: 1.20,
    rimIntensity: 0.60,
    lightAzimuth: 35,
  },
};

export function sanitizeShaderId(id: unknown, fallback: ShaderId = 'dlss5'): ShaderId {
  if (id === 'dlss5' || id === 'metallic') {
    return id;
  }
  return fallback;
}

export function createDefaultShaderSettingsMap(): Record<ShaderId, ShaderParams> {
  return {
    dlss5: { ...DEFAULT_PER_SHADER_PARAMS.dlss5 },
    metallic: { ...DEFAULT_PER_SHADER_PARAMS.metallic },
  };
}

const USER_SHADER_PRESETS_KEY = 'mmd_studio_user_shader_presets_v1';
const CUSTOM_SHADER_DEFAULTS_KEY = 'mmd_studio_custom_shader_defaults_v1';
const SHADER_IDS: ShaderId[] = ['dlss5', 'metallic'];

let customDefaultsLoaded = false;
let customDefaultsCache: Partial<Record<ShaderId, ShaderParams>> = {};

function ensureCustomDefaultsLoaded(): void {
  if (customDefaultsLoaded) return;
  customDefaultsLoaded = true;
  try {
    const raw = localStorage.getItem(CUSTOM_SHADER_DEFAULTS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<Record<ShaderId, Partial<ShaderParams>>>;
    if (!parsed || typeof parsed !== 'object') return;
    const next: Partial<Record<ShaderId, ShaderParams>> = {};
    for (const id of SHADER_IDS) {
      const saved = parsed[id];
      if (!saved || typeof saved !== 'object') continue;
      const merged = { ...DEFAULT_PER_SHADER_PARAMS[id] };
      for (const k of Object.keys(merged) as (keyof ShaderParams)[]) {
        const val = saved[k];
        if (typeof val === 'number' && Number.isFinite(val)) {
          merged[k] = val;
        }
      }
      next[id] = merged;
    }
    customDefaultsCache = next;
  } catch {
    // Ignore storage access or malformed JSON errors
  }
}

function persistCustomDefaultsCache(): void {
  try {
    const keys = Object.keys(customDefaultsCache);
    if (keys.length > 0) {
      localStorage.setItem(CUSTOM_SHADER_DEFAULTS_KEY, JSON.stringify(customDefaultsCache));
    } else {
      localStorage.removeItem(CUSTOM_SHADER_DEFAULTS_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getDefaultShaderParams(id: ShaderId): ShaderParams {
  ensureCustomDefaultsLoaded();
  const custom = customDefaultsCache[id];
  return custom ? { ...custom } : { ...DEFAULT_PER_SHADER_PARAMS[id] };
}

export function hasCustomShaderDefault(id: ShaderId): boolean {
  ensureCustomDefaultsLoaded();
  return Boolean(customDefaultsCache[id]);
}

export function setShaderAsDefault(id: ShaderId, params: ShaderParams): void {
  ensureCustomDefaultsLoaded();
  customDefaultsCache[id] = { ...DEFAULT_PER_SHADER_PARAMS[id], ...params };
  persistCustomDefaultsCache();
  // Remove temporary override for this shader since it is now the default
  try {
    const raw = localStorage.getItem(USER_SHADER_PRESETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<ShaderId, ShaderParams>>;
      if (parsed && typeof parsed === 'object' && id in parsed) {
        delete parsed[id];
        if (Object.keys(parsed).length > 0) {
          localStorage.setItem(USER_SHADER_PRESETS_KEY, JSON.stringify(parsed));
        } else {
          localStorage.removeItem(USER_SHADER_PRESETS_KEY);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function restoreFactoryShaderDefault(id: ShaderId): ShaderParams {
  ensureCustomDefaultsLoaded();
  delete customDefaultsCache[id];
  persistCustomDefaultsCache();
  return { ...DEFAULT_PER_SHADER_PARAMS[id] };
}

export function isShaderCustomized(id: ShaderId, params: ShaderParams): boolean {
  const def = getDefaultShaderParams(id);
  const keys = Object.keys(def) as (keyof ShaderParams)[];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (Math.abs((params[k] ?? def[k]) - def[k]) > 0.0005) {
      return true;
    }
  }
  return false;
}

export function loadShaderSettingsMap(): Record<ShaderId, ShaderParams> {
  const map: Record<ShaderId, ShaderParams> = {
    dlss5: getDefaultShaderParams('dlss5'),
    metallic: getDefaultShaderParams('metallic'),
  };
  try {
    const raw = localStorage.getItem(USER_SHADER_PRESETS_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Partial<Record<ShaderId, Partial<ShaderParams>>>;
    if (!parsed || typeof parsed !== 'object') return map;
    for (const id of SHADER_IDS) {
      const saved = parsed[id];
      if (!saved || typeof saved !== 'object') continue;
      const merged = { ...map[id] };
      for (const k of Object.keys(merged) as (keyof ShaderParams)[]) {
        const val = saved[k];
        if (typeof val === 'number' && Number.isFinite(val)) {
          merged[k] = val;
        }
      }
      map[id] = merged;
    }
  } catch {
    // Ignore storage access or malformed JSON errors
  }
  return map;
}

export function saveUserShaderPresets(settings: Record<ShaderId, ShaderParams>): void {
  try {
    const overrides: Partial<Record<ShaderId, ShaderParams>> = {};
    let hasAny = false;
    for (const id of SHADER_IDS) {
      if (isShaderCustomized(id, settings[id])) {
        overrides[id] = settings[id];
        hasAny = true;
      }
    }
    if (hasAny) {
      localStorage.setItem(USER_SHADER_PRESETS_KEY, JSON.stringify(overrides));
    } else {
      localStorage.removeItem(USER_SHADER_PRESETS_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export const DEFAULT_BODY_PROPORTIONS: BodyProportions = {
  boobSize: 1.0,
  boobSpacing: 1.0,
  assSize: 1.0,
  thighSize: 1.0,
  armClearance: 0.0,
};

export interface JiggleShaderUniforms {
  uChestCenter: { value: THREE.Vector3 };
  uChestOffset: { value: THREE.Vector3 };
  uChestOffsetL: { value: THREE.Vector3 };
  uChestOffsetR: { value: THREE.Vector3 };
  uHipCenter: { value: THREE.Vector3 };
  uHipOffset: { value: THREE.Vector3 };
  uHipOffsetL: { value: THREE.Vector3 };
  uHipOffsetR: { value: THREE.Vector3 };
  uAssUpWave: { value: THREE.Vector2 };
  uThighOffsetL: { value: THREE.Vector3 };
  uThighOffsetR: { value: THREE.Vector3 };
  uBellyOffset: { value: THREE.Vector3 };
  uJiggleRadius: { value: number };
  uUseVertexChest: { value: number };
  uUseVertexHip: { value: number };
  uUseVertexThigh: { value: number };
  uUseVertexBelly: { value: number };

  // Body Proportions (Boob / Ass / Thigh Size + Boob Center Spacing)
  uModelHeight: { value: number };
  uBoobCenter: { value: THREE.Vector3 };
  uBoobSize: { value: number };
  uBoobSpacing: { value: number };
  uAssCenter: { value: THREE.Vector3 };
  uAssSize: { value: number };
  uThighBounds: { value: THREE.Vector4 };
  uThighSize: { value: number };
  uSoftBodyRadii: { value: THREE.Vector2 };

  // Shader Mode & Per-Shader Controls
  uShaderMode: { value: number };
  uTime: { value: number };
  uSaturation: { value: number };
  uContrast: { value: number };
  uMetallic: { value: number };
  uGlossiness: { value: number };
  uRimIntensity: { value: number };
  uShadowDepth: { value: number };
  uSpecularIntensity: { value: number };
  uDlssSharpness: { value: number };
  uDlssClarity: { value: number };
  uDlssSkinGlow: { value: number };
  uLightDir: { value: THREE.Vector3 };
  uLightDirView: { value: THREE.Vector3 };
}

export function createGlobalShaderUniforms(): JiggleShaderUniforms {
  const azRad = (DEFAULT_SHADER_PARAMS.lightAzimuth * Math.PI) / 180;
  const lDir = new THREE.Vector3(Math.sin(azRad) * 0.72, 0.72, Math.cos(azRad) * 0.72).normalize();

  return {
    uChestCenter: { value: new THREE.Vector3(0, 1.18, 0.06) },
    uChestOffset: { value: new THREE.Vector3(0, 0, 0) },
    uChestOffsetL: { value: new THREE.Vector3(0, 0, 0) },
    uChestOffsetR: { value: new THREE.Vector3(0, 0, 0) },
    uHipCenter: { value: new THREE.Vector3(0, 0.84, -0.04) },
    uHipOffset: { value: new THREE.Vector3(0, 0, 0) },
    uHipOffsetL: { value: new THREE.Vector3(0, 0, 0) },
    uHipOffsetR: { value: new THREE.Vector3(0, 0, 0) },
    uAssUpWave: { value: new THREE.Vector2(0, 0) },
    uThighOffsetL: { value: new THREE.Vector3(0, 0, 0) },
    uThighOffsetR: { value: new THREE.Vector3(0, 0, 0) },
    uBellyOffset: { value: new THREE.Vector3(0, 0, 0) },
    uJiggleRadius: { value: 0.24 },
    uUseVertexChest: { value: 0.0 },
    uUseVertexHip: { value: 0.0 },
    uUseVertexThigh: { value: 1.0 },
    uUseVertexBelly: { value: 1.0 },

    uModelHeight: { value: 1.66 },
    uBoobCenter: { value: new THREE.Vector3(0.070, 1.19, 0.072) },
    uBoobSize: { value: 1.0 },
    uBoobSpacing: { value: 1.0 },
    uAssCenter: { value: new THREE.Vector3(0.068, 0.83, -0.048) },
    uAssSize: { value: 1.0 },
    uThighBounds: { value: new THREE.Vector4(0.090, 0.81, 0.42, 0.0) },
    uThighSize: { value: 1.0 },
    uSoftBodyRadii: { value: new THREE.Vector2(1.0, 1.0) },

    uShaderMode: { value: 1.0 },
    uTime: { value: 0.0 },
    uSaturation: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.saturation },
    uContrast: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.contrast },
    uMetallic: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.metallic },
    uGlossiness: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.glossiness },
    uRimIntensity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.rimIntensity },
    uShadowDepth: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.shadowDepth },
    uSpecularIntensity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.specularIntensity },
    uDlssSharpness: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssSharpness },
    uDlssClarity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssClarity },
    uDlssSkinGlow: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssSkinGlow },
    uLightDir: { value: lDir },
    uLightDirView: { value: lDir.clone() },
  };
}

export function syncAnatomyUniforms(
  uniforms: JiggleShaderUniforms,
  anatomy: ModelAnatomyBounds,
  modelHeight: number,
  proportions: BodyProportions
) {
  uniforms.uModelHeight.value = Math.max(0.4, modelHeight);
  uniforms.uBoobCenter.value.set(anatomy.chestHalfX, anatomy.chestCenterY, anatomy.chestCenterZ);
  uniforms.uBoobSize.value = proportions.boobSize;
  uniforms.uBoobSpacing.value = proportions.boobSpacing ?? 1.0;
  uniforms.uAssCenter.value.set(anatomy.hipHalfX, anatomy.hipCenterY, anatomy.hipCenterZ);
  uniforms.uAssSize.value = proportions.assSize;
  uniforms.uThighBounds.value.set(
    anatomy.thighHalfX,
    anatomy.thighTopY,
    anatomy.kneeY,
    anatomy.thighCenterZ
  );
  uniforms.uThighSize.value = proportions.thighSize;
  const hScale = Math.max(0.25, modelHeight / 1.66);
  const chestRadRatio = THREE.MathUtils.clamp(
    (anatomy.chestRadius ?? 0.088 * hScale) / (0.088 * hScale),
    1.0,
    2.35
  );
  const hipRadRatio = THREE.MathUtils.clamp(
    (anatomy.hipRadius ?? 0.105 * hScale) / (0.105 * hScale),
    1.0,
    2.35
  );
  uniforms.uSoftBodyRadii.value.set(chestRadRatio, hipRadRatio);
}

const SHADER_MODE_MAP: Record<ShaderId, number> = {
  metallic: 0.0,
  dlss5: 1.0,
};

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function buildExcludedSoftBodyBoneFlags(bones?: THREE.Bone[]): Uint8Array | null {
  if (!bones || bones.length === 0) return null;
  const flags = new Uint8Array(bones.length);
  const indexByBone = new Map<THREE.Bone, number>();
  for (let i = 0; i < bones.length; i++) {
    indexByBone.set(bones[i], i);
  }
  const headNeckArmRe =
    /^(頭|首|head|neck)|目|\beye[s]?\b|眉|\bbrow[s]?\b|口|\bmouth\b|歯|\btooth\b|\bteeth\b|舌|\btongue\b|顎|あご|\bjaw\b|頬|\bcheek\b|顔|\bfaces?\b|耳|\bear[s]?\b|まつ|\blash|まぶた|\blid\b|瞳|\biris\b|輪郭|髪|\bhair|前髪|後髪|横髪|もみあげ|ツイン|\btwin|ポニー|\bpony|アホ毛|ahoge|肩|\bshoulder|鎖骨|clavicle|腕|\barm[s]?\b|\bupperarm|\bforearm|ひじ|肘|\belbow|手首|\bwrist|\bhand[s]?\b|指|\bfinger/i;

  const markSubtree = (bone: THREE.Bone) => {
    const idx = indexByBone.get(bone);
    if (idx === undefined || flags[idx] === 1) return;
    flags[idx] = 1;
    for (const child of bone.children) {
      if ((child as THREE.Bone).isBone) {
        markSubtree(child as THREE.Bone);
      }
    }
  };

  for (let i = 0; i < bones.length; i++) {
    if (headNeckArmRe.test(bones[i].name.trim())) {
      markSubtree(bones[i]);
    }
  }
  return flags;
}

export function precomputeSoftBodyAttributes(
  geometry: THREE.BufferGeometry,
  anatomy: ModelAnatomyBounds,
  modelHeight: number,
  bones?: THREE.Bone[],
  zeroOutAll = false
) {
  void zeroOutAll;
  const pos = geometry.attributes.position;
  if (!pos) return;
  const count = pos.count;
  const hScale = Math.max(0.25, modelHeight / 1.66);

  const softSculpt = new Float32Array(count * 4);
  const softJiggle = new Float32Array(count * 4);

  const excludedBoneFlags = buildExcludedSoftBodyBoneFlags(bones);
  const skinIdxAttr = geometry.attributes.skinIndex;
  const skinWgtAttr = geometry.attributes.skinWeight;

  // Adaptive dome radii: identical (1.0x) on normal models, expands smoothly to wrap full large breasts/glutes without mid-surface creases
  const chestRadRatio = THREE.MathUtils.clamp(
    (anatomy.chestRadius ?? 0.088 * hScale) / (0.088 * hScale),
    1.0,
    2.35
  );
  const hipRadRatio = THREE.MathUtils.clamp(
    (anatomy.hipRadius ?? 0.105 * hScale) / (0.105 * hScale),
    1.0,
    2.35
  );

  const invRB2 = 1 / Math.max(0.0004, (0.088 * hScale * chestRadRatio) ** 2);
  const invRA2 = 1 / Math.max(0.0004, (0.105 * hScale * hipRadRatio) ** 2);
  const invRBelly2 = 1 / Math.max(0.0004, (0.125 * hScale) ** 2);
  const invRC0_2 = 1 / Math.max(0.0004, (0.098 * hScale * chestRadRatio) ** 2);
  const invRH0_2 = 1 / Math.max(0.0004, (0.110 * hScale * hipRadRatio) ** 2);

  const chestPlateauR = 0.042 * hScale * chestRadRatio;
  const glutePlateauR = 0.052 * hScale * hipRadRatio;
  const thighPlateauR = 0.098 * hScale;
  const thighOuterR = 0.175 * hScale;

  const chestDownSpan = 0.120 * hScale * (1.0 + (chestRadRatio - 1.0) * 0.72);
  const chestUpSpan = 0.092 * hScale * (1.0 + (chestRadRatio - 1.0) * 0.45);
  const chestInnerY = 0.042 * hScale * (1.0 + (chestRadRatio - 1.0) * 0.48);
  const hipDownSpan = 0.145 * hScale * (1.0 + (hipRadRatio - 1.0) * 0.65);
  const hipUpSpan = 0.135 * hScale * (1.0 + (hipRadRatio - 1.0) * 0.45);
  const hipInnerY = 0.055 * hScale * (1.0 + (hipRadRatio - 1.0) * 0.48);

  const hipTopY = anatomy.thighTopY;
  const kneeY = anatomy.kneeY;
  const thighSpan = Math.max(0.08 * hScale, hipTopY - kneeY);
  const bellyY = anatomy.hipCenterY + (anatomy.chestCenterY - anatomy.hipCenterY) * 0.42;
  const bellyZ = 0.045 * hScale;

  for (let i = 0; i < count; i++) {
    let softBodyMask = 1.0;
    if (excludedBoneFlags && skinIdxAttr && skinWgtAttr) {
      let excludedWeight = 0;
      for (let k = 0; k < 4; k++) {
        const w =
          k === 0
            ? skinWgtAttr.getX(i)
            : k === 1
            ? skinWgtAttr.getY(i)
            : k === 2
            ? skinWgtAttr.getZ(i)
            : skinWgtAttr.getW(i);
        if (w <= 0.0001) continue;
        const bi =
          k === 0
            ? skinIdxAttr.getX(i)
            : k === 1
            ? skinIdxAttr.getY(i)
            : k === 2
            ? skinIdxAttr.getZ(i)
            : skinIdxAttr.getW(i);
        if (bi >= 0 && bi < excludedBoneFlags.length && excludedBoneFlags[bi] === 1) {
          excludedWeight += w;
        }
      }
      if (excludedWeight > 0.12) {
        softBodyMask = Math.max(0, 1 - (excludedWeight - 0.12) * 1.65);
      }
    }

    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const isPosX = x >= 0 ? 1 : 0;
    const sideSign = isPosX ? 1 : -1;
    // Smooth bilateral blend across centerline x=0 so asymmetric L/R bounce never tears cleavage or butt cleft seam
    const seamHalfW = 0.024 * hScale * Math.max(1.0, Math.max(chestRadRatio, hipRadRatio) * 0.75);
    const sideBlend = smoothstepJS(-seamHalfW, seamHalfW, x);

    // 1. Boob sculpt & chest jiggle base weights (flat inner plateau keeps tight tops & large domes cohesive)
    const bx = isPosX ? anatomy.chestHalfX : -anatomy.chestHalfX;
    const dbx = x - bx;
    const dby = y - anatomy.chestCenterY;
    const dbz = z - anatomy.chestCenterZ;
    const dbDist = Math.sqrt(dbx * dbx + dby * dby + dbz * dbz);
    const dbPlateau = Math.max(0, dbDist - chestPlateauR);
    const dbPlateauSq = dbPlateau * dbPlateau;
    const chestVertMask =
      smoothstepJS(anatomy.chestCenterY - chestDownSpan, anatomy.chestCenterY - chestInnerY, y) *
      (1 - smoothstepJS(anatomy.chestCenterY + chestInnerY, anatomy.chestCenterY + chestUpSpan, y));
    const chestFrontMask = smoothstepJS(-0.026 * hScale * chestRadRatio, 0.032 * hScale, dbz);
    const wB = Math.exp(-dbPlateauSq * invRB2) * chestFrontMask * chestVertMask * softBodyMask;
    const wC0 = Math.exp(-dbPlateauSq * invRC0_2) * chestFrontMask * chestVertMask * softBodyMask;

    // 2. Ass sculpt & hip jiggle base weights (flat inner plateau keeps tight shorts/skirts & large glutes cohesive)
    const ax = isPosX ? anatomy.hipHalfX : -anatomy.hipHalfX;
    const dax = x - ax;
    const day = y - anatomy.hipCenterY;
    const daz = z - anatomy.hipCenterZ;
    const daDist = Math.sqrt(dax * dax + day * day + daz * daz);
    const daPlateau = Math.max(0, daDist - glutePlateauR);
    const daPlateauSq = daPlateau * daPlateau;
    const backMask = smoothstepJS(0.032 * hScale * hipRadRatio, -0.015 * hScale, daz);
    const gluteVertMask =
      smoothstepJS(anatomy.hipCenterY - hipDownSpan, anatomy.hipCenterY - hipInnerY, y) *
      (1 - smoothstepJS(anatomy.hipCenterY + hipInnerY, anatomy.hipCenterY + hipUpSpan, y));
    const sideBias = smoothstepJS(0.025 * hScale, 0.085 * hScale * hipRadRatio, Math.abs(x));
    const wA = Math.exp(-daPlateauSq * invRA2) * gluteVertMask * Math.max(backMask, sideBias * 0.55) * softBodyMask;
    const wH0 = Math.exp(-daPlateauSq * invRH0_2) * gluteVertMask * backMask * softBodyMask;

    // 3. Thigh sculpt & thigh jiggle weights (flat cross-section plateau locks thigh skin & thigh straps/stockings together)
    const dtx = x - sideSign * anatomy.thighHalfX;
    const dtz = z - anatomy.thighCenterZ;
    const dtRadial = Math.sqrt(dtx * dtx + dtz * dtz);
    const thighRadialMask = 1 - smoothstepJS(thighPlateauR, thighOuterR, dtRadial);
    const vMaskSculpt =
      smoothstepJS(kneeY - 0.01 * hScale, kneeY + thighSpan * 0.28, y) *
      (1 - smoothstepJS(hipTopY - thighSpan * 0.14, hipTopY + 0.05 * hScale, y));
    const wT = vMaskSculpt * thighRadialMask * softBodyMask;

    const vMaskJiggle =
      smoothstepJS(kneeY + thighSpan * 0.08, kneeY + thighSpan * 0.40, y) *
      (1 - smoothstepJS(hipTopY - thighSpan * 0.12, hipTopY + 0.03 * hScale, y));
    const wTJ = vMaskJiggle * thighRadialMask * softBodyMask;

    // 4. Belly jiggle weight
    const dbyBelly = y - bellyY;
    const dbzBelly = z - bellyZ;
    const wBelly =
      Math.exp(-(x * x + dbyBelly * dbyBelly + dbzBelly * dbzBelly) * invRBelly2) *
      smoothstepJS(-0.02 * hScale, 0.035 * hScale, dbzBelly) *
      softBodyMask;

    const o = i * 4;
    softSculpt[o] = wB;
    softSculpt[o + 1] = wA;
    softSculpt[o + 2] = wT;
    softSculpt[o + 3] = wBelly;

    softJiggle[o] = wC0;
    softJiggle[o + 1] = wH0;
    softJiggle[o + 2] = wTJ;
    softJiggle[o + 3] = sideBlend;
  }

  geometry.setAttribute('aSoftSculpt', new THREE.BufferAttribute(softSculpt, 4));
  geometry.setAttribute('aSoftJiggle', new THREE.BufferAttribute(softJiggle, 4));
}

export function createMMDShaderMaterial(
  baseColor: THREE.Color,
  map: THREE.Texture | null,
  transparent: boolean,
  opacity: number,
  alphaTest: number,
  side: THREE.Side,
  baseRoughness: number,
  baseMetalness: number,
  uniforms: JiggleShaderUniforms,
  initialShaderId: ShaderId = 'dlss5'
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: baseColor.clone(),
    map: map || null,
    transparent,
    opacity,
    alphaTest,
    alphaToCoverage: alphaTest > 0 && !transparent,
    side,
    roughness: baseRoughness,
    metalness: baseMetalness,
    envMapIntensity: 0.0,
  });

  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
  }

  mat.userData.shaderId = sanitizeShaderId(initialShaderId, 'dlss5');
  mat.customProgramCacheKey = () => `mmd-studio-v18-${mat.userData.shaderId || 'dlss5'}`;

  mat.onBeforeCompile = (shader) => {
    const activeMode: ShaderId = sanitizeShaderId(mat.userData.shaderId, 'dlss5');

    shader.uniforms.uChestCenter = uniforms.uChestCenter;
    shader.uniforms.uChestOffset = uniforms.uChestOffset;
    shader.uniforms.uChestOffsetL = uniforms.uChestOffsetL;
    shader.uniforms.uChestOffsetR = uniforms.uChestOffsetR;
    shader.uniforms.uHipCenter = uniforms.uHipCenter;
    shader.uniforms.uHipOffset = uniforms.uHipOffset;
    shader.uniforms.uHipOffsetL = uniforms.uHipOffsetL;
    shader.uniforms.uHipOffsetR = uniforms.uHipOffsetR;
    shader.uniforms.uAssUpWave = uniforms.uAssUpWave;
    shader.uniforms.uThighOffsetL = uniforms.uThighOffsetL;
    shader.uniforms.uThighOffsetR = uniforms.uThighOffsetR;
    shader.uniforms.uBellyOffset = uniforms.uBellyOffset;
    shader.uniforms.uJiggleRadius = uniforms.uJiggleRadius;
    shader.uniforms.uUseVertexChest = uniforms.uUseVertexChest;
    shader.uniforms.uUseVertexHip = uniforms.uUseVertexHip;
    shader.uniforms.uUseVertexThigh = uniforms.uUseVertexThigh;
    shader.uniforms.uUseVertexBelly = uniforms.uUseVertexBelly;

    shader.uniforms.uModelHeight = uniforms.uModelHeight;
    shader.uniforms.uBoobCenter = uniforms.uBoobCenter;
    shader.uniforms.uBoobSize = uniforms.uBoobSize;
    shader.uniforms.uBoobSpacing = uniforms.uBoobSpacing;
    shader.uniforms.uAssCenter = uniforms.uAssCenter;
    shader.uniforms.uAssSize = uniforms.uAssSize;
    shader.uniforms.uThighBounds = uniforms.uThighBounds;
    shader.uniforms.uThighSize = uniforms.uThighSize;
    shader.uniforms.uSoftBodyRadii = uniforms.uSoftBodyRadii;

    shader.uniforms.uShaderMode = uniforms.uShaderMode;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSaturation = uniforms.uSaturation;
    shader.uniforms.uContrast = uniforms.uContrast;
    shader.uniforms.uMetallic = uniforms.uMetallic;
    shader.uniforms.uGlossiness = uniforms.uGlossiness;
    shader.uniforms.uRimIntensity = uniforms.uRimIntensity;
    shader.uniforms.uShadowDepth = uniforms.uShadowDepth;
    shader.uniforms.uSpecularIntensity = uniforms.uSpecularIntensity;
    shader.uniforms.uDlssSharpness = uniforms.uDlssSharpness;
    shader.uniforms.uDlssClarity = uniforms.uDlssClarity;
    shader.uniforms.uDlssSkinGlow = uniforms.uDlssSkinGlow;
    shader.uniforms.uLightDir = uniforms.uLightDir;
    shader.uniforms.uLightDirView = uniforms.uLightDirView;

    shader.vertexShader = `
      attribute vec4 aSoftSculpt;
      attribute vec4 aSoftJiggle;
      uniform vec3 uChestOffsetL;
      uniform vec3 uChestOffsetR;
      uniform vec3 uHipOffsetL;
      uniform vec3 uHipOffsetR;
      uniform vec2 uAssUpWave;
      uniform vec3 uThighOffsetL;
      uniform vec3 uThighOffsetR;
      uniform vec3 uBellyOffset;
      uniform float uUseVertexChest;
      uniform float uUseVertexHip;
      uniform float uUseVertexThigh;
      uniform float uUseVertexBelly;
      uniform float uModelHeight;
      uniform vec3 uBoobCenter;
      uniform float uBoobSize;
      uniform float uBoobSpacing;
      uniform vec3 uAssCenter;
      uniform float uAssSize;
      uniform vec4 uThighBounds;
      uniform float uThighSize;
      uniform vec2 uSoftBodyRadii;
      varying vec3 vCustomNormal;
      varying vec3 vCustomViewDir;
      varying float vWorldNormalY;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float hScale = max(0.25, uModelHeight / 1.66);
      float sideBlend = aSoftJiggle.w;
      float sideSign = sideBlend >= 0.5 ? 1.0 : -1.0;
      float cRadR = max(1.0, uSoftBodyRadii.x);
      float hRadR = max(1.0, uSoftBodyRadii.y);

      // 1. Live Body Proportion Sculpting (seamless centerline masking prevents cleavage & butt-cleft tearing)
      if ((abs(uBoobSize - 1.0) > 0.005 || abs(uBoobSpacing - 1.0) > 0.005) && aSoftSculpt.x > 0.001) {
        float centerGapMask = smoothstep(0.006 * hScale, 0.036 * hScale * mix(1.0, cRadR, 0.35), abs(transformed.x));
        float deltaB = uBoobSize - 1.0;
        vec3 bC = vec3(sideSign * (uBoobCenter.x + max(0.0, deltaB) * 0.012 * hScale), uBoobCenter.y, uBoobCenter.z);
        vec3 dB = transformed - bC;
        float xOutward = mix(0.06, 1.05, smoothstep(-0.020 * hScale, 0.022 * hScale, dB.x * sideSign));
        float yCup = mix(1.04, 0.70, smoothstep(-0.02 * hScale, 0.04 * hScale, dB.y));
        vec3 sizeDelta = vec3(
          dB.x * deltaB * 0.52 * xOutward,
          dB.y * deltaB * 0.48 * yCup,
          dB.z * deltaB * 0.64
        );
        sizeDelta.x += sideSign * max(0.0, deltaB) * 0.014 * hScale;
        sizeDelta.x += sideSign * (uBoobSpacing - 1.0) * 0.032 * hScale;
        vec3 bLim = vec3(0.060, 0.055, 0.075) * hScale * mix(1.0, cRadR, 0.45);
        vec3 rawB = sizeDelta * aSoftSculpt.x * centerGapMask;
        transformed += rawB / (vec3(1.0) + abs(rawB) / max(vec3(0.005), bLim));
      }

      if (abs(uAssSize - 1.0) > 0.005 && aSoftSculpt.y > 0.001) {
        float assCleftMask = smoothstep(0.005 * hScale, 0.034 * hScale * mix(1.0, hRadR, 0.35), abs(transformed.x));
        vec3 aC = vec3(sideSign * uAssCenter.x, uAssCenter.y, uAssCenter.z);
        vec3 dA = transformed - aC;
        float deltaA = (uAssSize - 1.0) * 0.50 * aSoftSculpt.y;
        // Blend lateral X expansion smoothly to 0 across cleft seam x=0 so butt crack triangles never rip apart
        vec3 rawA = vec3(dA.x * deltaA * assCleftMask, dA.y * deltaA, dA.z * deltaA);
        float aLim = 0.068 * hScale * mix(1.0, hRadR, 0.45);
        transformed += rawA / (vec3(1.0) + abs(rawA) / max(0.005, aLim));
      }

      if (abs(uThighSize - 1.0) > 0.005 && aSoftSculpt.z > 0.001) {
        vec2 dT = vec2(transformed.x - sideSign * uThighBounds.x, transformed.z - uThighBounds.w);
        float deltaT = uThighSize - 1.0;
        float xGain = mix(0.38, 1.0, step(0.0, dT.x * sideSign));
        float tLim = 0.042 * hScale;
        transformed.x += clamp(dT.x * (deltaT * 0.50 * xGain * aSoftSculpt.z), -tLim, tLim);
        transformed.z += clamp(dT.y * (deltaT * 0.50 * aSoftSculpt.z), -tLim, tLim);
      }

      // 2. Bilateral Soft-Body Inertial Jiggle (Chest / Glutes / Thighs / Belly)
      if (uUseVertexChest > 0.5 && aSoftJiggle.x > 0.002) {
        float wC = aSoftJiggle.x;
        float effBoobX = uBoobCenter.x + max(0.0, uBoobSize - 1.0) * 0.014 * hScale + (uBoobSpacing - 1.0) * 0.030 * hScale;
        if (abs(uBoobSize - 1.0) > 0.005 || abs(uBoobSpacing - 1.0) > 0.005) {
          float sizeR = cRadR * mix(1.0, max(0.85, uBoobSize), 0.45);
          // Smooth mirrored center across x=0 eliminates vertical cleavage step discontinuity
          vec3 dC = transformed - vec3((sideBlend * 2.0 - 1.0) * effBoobX, uBoobCenter.y, uBoobCenter.z);
          float plateauC = 0.042 * hScale * sizeR;
          float dCPlat = max(0.0, length(dC) - plateauC);
          float rC = 0.098 * hScale * sizeR;
          float frontBias = smoothstep(-0.026 * hScale * sizeR, 0.032 * hScale, dC.z);
          float cDown = 0.120 * hScale * (1.0 + (sizeR - 1.0) * 0.72);
          float cUp = 0.092 * hScale * (1.0 + (sizeR - 1.0) * 0.45);
          float cIn = 0.042 * hScale * (1.0 + (sizeR - 1.0) * 0.48);
          float chestVertBias = smoothstep(uBoobCenter.y - cDown, uBoobCenter.y - cIn, transformed.y) *
            (1.0 - smoothstep(uBoobCenter.y + cIn, uBoobCenter.y + cUp, transformed.y));
          float origMask = smoothstep(0.002, 0.08, aSoftJiggle.x);
          wC = exp(-(dCPlat * dCPlat) / max(0.0004, rC * rC)) * frontBias * chestVertBias * origMask;
        }
        vec3 chestOff = mix(uChestOffsetR, uChestOffsetL, sideBlend);
        vec3 rawCOff = chestOff * wC;
        float cLim = 0.040 * hScale * mix(1.0, cRadR, 0.25);
        transformed += rawCOff / (vec3(1.0) + abs(rawCOff) / max(0.004, cLim));
      }

      if (uUseVertexHip > 0.5 && aSoftJiggle.y > 0.002) {
        float wH = aSoftJiggle.y;
        float effHipR = hRadR * mix(1.0, max(0.85, uAssSize), 0.45);
        if (abs(uAssSize - 1.0) > 0.005) {
          vec3 dH = transformed - vec3((sideBlend * 2.0 - 1.0) * uAssCenter.x, uAssCenter.y, uAssCenter.z);
          float plateauH = 0.052 * hScale * effHipR;
          float dHPlat = max(0.0, length(dH) - plateauH);
          float rH = 0.110 * hScale * effHipR;
          float backBias = smoothstep(0.032 * hScale * effHipR, -0.015 * hScale, dH.z);
          float hDown = 0.145 * hScale * (1.0 + (effHipR - 1.0) * 0.65);
          float hUp = 0.135 * hScale * (1.0 + (effHipR - 1.0) * 0.45);
          float hIn = 0.055 * hScale * (1.0 + (effHipR - 1.0) * 0.48);
          float vertBias = smoothstep(uAssCenter.y - hDown, uAssCenter.y - hIn, transformed.y) *
            (1.0 - smoothstep(uAssCenter.y + hIn, uAssCenter.y + hUp, transformed.y));
          wH = exp(-(dHPlat * dHPlat) / max(0.0004, rH * rH)) * backBias * vertBias * smoothstep(0.002, 0.08, aSoftJiggle.y);
        }
        vec3 hipOff = mix(uHipOffsetR, uHipOffsetL, sideBlend);
        vec3 rawHOff = hipOff * wH;
        float hLim = 0.045 * hScale * mix(1.0, hRadR, 0.25);
        transformed += rawHOff / (vec3(1.0) + abs(rawHOff) / max(0.004, hLim));

        float assUpVal = mix(uAssUpWave.y, uAssUpWave.x, sideBlend);
        if (abs(assUpVal) > 0.0002) {
          float cheekV = clamp((transformed.y - uAssCenter.y) / max(0.04, 0.095 * hScale * effHipR), -1.0, 1.0);
          float lowerWeight = smoothstep(0.65, -0.85, cheekV);
          float midWeight = 1.0 - abs(cheekV) * 0.55;
          float upSurge = assUpVal * (0.65 * lowerWeight + 0.35 * midWeight);
          float upLim = 0.044 * hScale * mix(1.0, hRadR, 0.2);
          float rawUp = upSurge * wH;
          transformed.y += rawUp / (1.0 + abs(rawUp) / max(0.004, upLim));
          transformed.z -= clamp(abs(assUpVal) * 0.32 * midWeight * wH, 0.0, 0.020 * hScale);
        }
      }

      if (uUseVertexThigh > 0.5 && aSoftJiggle.z > 0.002) {
        vec3 tOff = mix(uThighOffsetR, uThighOffsetL, sideBlend);
        transformed += clamp(tOff * aSoftJiggle.z, -0.028, 0.028);
      }

      if (uUseVertexBelly > 0.5 && aSoftSculpt.w > 0.001) {
        transformed += clamp(uBellyOffset * aSoftSculpt.w, -0.025, 0.025);
      }
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vec3 aimedNormal = normalize(objectNormal);
      vCustomNormal = normalize(normalMatrix * aimedNormal);
      #ifndef FLAT_SHADED
        vNormal = vCustomNormal;
      #endif
      vCustomViewDir = normalize(-mvPosition.xyz);
      vWorldNormalY = aimedNormal.y;
      `
    );

    shader.fragmentShader = `
      uniform float uSaturation;
      uniform float uContrast;
      uniform float uMetallic;
      uniform float uGlossiness;
      uniform float uRimIntensity;
      uniform float uShadowDepth;
      uniform float uSpecularIntensity;
      uniform float uDlssSharpness;
      uniform float uDlssClarity;
      uniform float uDlssSkinGlow;
      uniform vec3 uLightDirView;
      varying vec3 vCustomNormal;
      varying vec3 vCustomViewDir;
      varying float vWorldNormalY;

      float mmdGGX(float NdotH, float rough) {
        float a = rough * rough;
        float a2 = a * a;
        float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
        return a2 / max(0.0008, 3.14159265 * d * d);
      }
    ` + shader.fragmentShader;

    // Keep full Three.js PBR shadows + RoomEnvironment IBL for metallic shader only
    const needsPbrPipeline = activeMode === 'metallic';
    if (!needsPbrPipeline) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '')
        .replace('#include <metalnessmap_fragment>', '')
        .replace('#include <normal_fragment_begin>', '')
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <clearcoat_normal_fragment_begin>', '')
        .replace('#include <clearcoat_normal_fragment_maps>', '')
        .replace('#include <emissivemap_fragment>', '')
        .replace('#include <lights_physical_fragment>', '')
        .replace('#include <lights_fragment_begin>', '')
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', '')
        .replace('#include <aomap_fragment>', '')
        .replace('#include <envmap_fragment>', '');
    }

    let modeBlock = '';
    if (activeMode === 'metallic') {
      modeBlock = `
        // 0: METALLIC SHADER (Studio IBL + GGX Chrome & Satin + Schlick Fresnel)
        float wrap = clamp((NdotL + 0.28) / 1.28, 0.0, 1.0);
        float D = mmdGGX(NdotH, max(0.06, rough * 0.72));
        float vh = 1.0 - VdotH;
        float vh2 = vh * vh;
        float mBase = mix(0.04, 0.92, uMetallic);
        float F = mBase + (1.0 - mBase) * (vh2 * vh2 * vh);
        float spec = min(2.8, D * F * 0.34) * uSpecularIntensity * smoothstep(-0.15, 0.3, NdotL);

        vec3 refl = reflect(-V, N);
        float horizon = smoothstep(-0.25, 0.80, refl.y);
        vec3 studioEnv = mix(vec3(0.14, 0.18, 0.26), vec3(1.08, 1.00, 0.92), horizon);
        vec3 metalTint = mix(vec3(1.0), albedo * 1.15, uMetallic * 0.78);
        vec3 pbrMix = mix(albedo * (0.18 + 0.90 * wrap), gl_FragColor.rgb, 0.40 + uMetallic * 0.42);
        vec3 rim = metalTint * fresnel * (0.20 + uRimIntensity * 0.75);

        col = mix(pbrMix, pbrMix * studioEnv, 0.25 + uMetallic * 0.40) + metalTint * spec + rim;
      `;
    } else {
      modeBlock = `
        // 1: DLSS5 SHADER (Single-pass derivative sharpening + fast SFU-free neural clarity & polish)
        float lumaAl = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
        float alGrad = fwidth(lumaAl);
        float edgeSharp = clamp(alGrad * 4.5, 0.0, 0.24) * uDlssSharpness;
        vec3 sharpAlbedo = max(vec3(0.0), albedo * (1.0 + edgeSharp - 0.12 * edgeSharp) + (albedo - vec3(0.5 * alGrad)) * (0.22 * uDlssSharpness));

        float wrapDiff = clamp((NdotL + 0.26) / 1.26, 0.0, 1.0);
        float clarityT = clamp(uDlssClarity * 0.65, 0.0, 1.0);
        float shadowCurve = mix(wrapDiff, wrapDiff * wrapDiff, clarityT * 0.45);

        float tg = (NdotL + 0.05) * 2.5;
        float termGlow = (1.0 / (1.0 + tg * tg * 1.35)) * (1.0 - NdotV * 0.3);
        vec3 sssTint = vec3(0.92, 0.28, 0.18) * termGlow * uDlssSkinGlow * 0.36;
        vec3 studioFill = mix(vec3(0.11, 0.13, 0.18), vec3(0.24, 0.26, 0.32), hemiMix);

        float specSharp = mmdGGX(NdotH, max(0.07, rough * 0.62)) * 0.036;
        float nh2 = NdotH * NdotH;
        float nh4 = nh2 * nh2;
        float nh8 = nh4 * nh4;
        float specSheen = nh8 * nh8 * nh2 * 0.08;
        float dlssSpec = (specSharp + specSheen) * uSpecularIntensity * smoothstep(-0.12, 0.3, NdotL);

        float nvCavity = mix(NdotV, 1.0 - oneMinusNV * oneMinusNV, 0.55);
        float cavity = mix(0.80, 1.0, nvCavity) * (1.0 - oneMinusNV * 0.14 * uDlssClarity);
        vec3 dlssRim = vec3(0.75, 0.90, 1.0) * fresnel * uRimIntensity * (0.40 + 0.25 * uDlssClarity);

        col = sharpAlbedo * (studioFill + vec3(1.02, 0.99, 0.96) * shadowCurve * 0.96 + sssTint) * cavity;
        col += vec3(1.0, 0.98, 0.96) * dlssSpec + dlssRim;
        float cl = mix(1.0, 1.18, clarityT);
        col = max(vec3(0.0), (col - 0.16) * cl + 0.16);
      `;
    }

    const opaqueReplacement = needsPbrPipeline
      ? '#include <opaque_fragment>'
      : 'gl_FragColor = vec4(0.0, 0.0, 0.0, diffuseColor.a);';

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      ${opaqueReplacement}
      vec3 N = normalize(vCustomNormal);
      vec3 V = normalize(vCustomViewDir);
      vec3 L = uLightDirView;
      vec3 H = normalize(L + V);

      float NdotV = clamp(dot(N, V), 0.001, 1.0);
      float NdotL = dot(N, L);
      float NdotH = max(dot(N, H), 0.0);
      float VdotH = clamp(dot(V, H), 0.0, 1.0);
      float oneMinusNV = 1.0 - NdotV;
      float fresnel = oneMinusNV * oneMinusNV * oneMinusNV;

      vec3 albedo = diffuseColor.rgb;
      float hemiMix = clamp(vWorldNormalY * 0.5 + 0.5, 0.0, 1.0);
      float rough = clamp(0.68 - uGlossiness * 0.58, 0.06, 0.88);
      vec3 col = albedo;

      {
        ${modeBlock}
      }

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);
      gl_FragColor.rgb = col;
      `
    );
  };

  return mat;
}

export function applyShaderPresetToModel(
  model: LoadedMMDModel,
  shaderId: ShaderId,
  params: ShaderParams,
  uniforms: JiggleShaderUniforms,
  envMap: THREE.Texture | null = null
) {
  const safeId = sanitizeShaderId(shaderId, 'dlss5');
  const modeCode = SHADER_MODE_MAP[safeId] ?? 1.0;

  const azRad = ((params.lightAzimuth ?? 32) * Math.PI) / 180;
  uniforms.uLightDir.value.set(
    Math.sin(azRad) * 0.72,
    0.72,
    Math.cos(azRad) * 0.72
  ).normalize();

  uniforms.uShaderMode.value = modeCode;
  uniforms.uSaturation.value = params.saturation;
  uniforms.uContrast.value = params.contrast;
  uniforms.uMetallic.value = params.metallic;
  uniforms.uGlossiness.value = params.glossiness;
  uniforms.uRimIntensity.value = params.rimIntensity;
  uniforms.uShadowDepth.value = params.shadowDepth;
  uniforms.uSpecularIntensity.value = params.specularIntensity;
  uniforms.uDlssSharpness.value = params.dlssSharpness;
  uniforms.uDlssClarity.value = params.dlssClarity;
  uniforms.uDlssSkinGlow.value = params.dlssSkinGlow;

  const useIBL = safeId === 'metallic';

  // Enable real Three.js shadowMap self-shadowing for metallic shader
  for (const mesh of model.skinnedMeshes) {
    if (mesh.receiveShadow !== useIBL) {
      mesh.receiveShadow = useIBL;
    }
  }

  model.originalMaterials.forEach((orig, mat) => {
    const std = mat as THREE.MeshStandardMaterial;
    if (!std.isMeshStandardMaterial) return;

    const targetEnv = useIBL ? envMap : null;
    if (std.userData.shaderId !== safeId || std.envMap !== targetEnv) {
      std.userData.shaderId = safeId;
      std.envMap = targetEnv;
      std.needsUpdate = true;
    }

    if (safeId === 'metallic') {
      std.metalness = Math.max(orig.metalness, params.metallic);
      std.roughness = Math.max(0.06, 0.50 - params.glossiness * 0.42);
      std.envMapIntensity = 0.25 + params.metallic * 0.75;
    } else {
      std.metalness = 0.0;
      std.roughness = Math.max(0.16, 0.64 - params.glossiness * 0.38);
      std.envMapIntensity = 0.0;
    }
  });
}
