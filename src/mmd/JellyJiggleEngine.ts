import * as THREE from 'three';
import { JellyPhysicsConfig, JigglePartToggles, LivePhysicsSample, LoadedMMDModel, PhysicsEngineMode, TapJiggleZone } from '../types';
import { JiggleShaderUniforms } from './ShaderLibrary';
import { detectBoneSide, isBreastBone, isGluteBone } from './PMXParser';

// Pre-allocated math scratch objects (zero GC per frame)
const _chestWorldPos = new THREE.Vector3();
const _hipWorldPos = new THREE.Vector3();
const _chestWorldQuat = new THREE.Quaternion();
const _hipWorldQuat = new THREE.Quaternion();
const _invQuat = new THREE.Quaternion();
const _deltaQuat = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _scratchVec = new THREE.Vector3();
const _rootPos = new THREE.Vector3();
const _rawVel = new THREE.Vector3();
const _rawAccel = new THREE.Vector3();
const _rawAngVel = new THREE.Vector3();
const _rawAngAccel = new THREE.Vector3();
const _localGrav = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _jiggleEuler = new THREE.Euler();
const _jiggleQuat = new THREE.Quaternion();
const _localJiggleQuat = new THREE.Quaternion();
const _parentOrbitQuat = new THREE.Quaternion();
const _orbitVec = new THREE.Vector3();
const _scratchScale = new THREE.Vector3();
const _tmpWorldPos = new THREE.Vector3();
const _tmpWorldQuat = new THREE.Quaternion();
const _refWorldQuatInv = new THREE.Quaternion();
const _parentWorldQuatInv = new THREE.Quaternion();

function wrapAngleDiff(curr: number, prev: number): number {
  let d = curr - prev;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const DEFAULT_JIGGLE_PART_TOGGLES: JigglePartToggles = {
  boobs: true,
  ass: true,
  thighs: true,
  belly: false,
  arms: true,
  hair: true,
  skirt: true,
  head: true,
};

export const DEFAULT_JELLY_CONFIG_FACTORY: JellyPhysicsConfig = {
  enabled: true,
  engineMode: 'zzz_impact',
  // ZZZ Athletic Default Boob Physics
  chestFrequency: 1.70,
  chestDamping: 0.07,
  chestAmplitude: 1.40,
  chestSoftness: 1.25,
  // ZZZ Athletic Default Ass Physics
  hipFrequency: 2.30,
  hipDamping: 0.19,
  hipAmplitude: 2.05,
  hipSoftness: 1.20,
  assUpwardLift: 1.00,
  thighAmplitude: 1.15,
  gravity: 0.70,
  hairSkirtSway: 0.72,
  jellySoftness: 1.25,
  centrifugalWhip: 1.40,
  parts: { ...DEFAULT_JIGGLE_PART_TOGGLES },
};

export function normalizeEngineMode(mode?: string): PhysicsEngineMode {
  if (mode === 'jellypie' || mode === 'experiment_v2') return 'jellypie';
  return 'zzz_impact';
}

const USER_PHYSICS_DEFAULTS_KEY = 'mmd_studio_user_physics_defaults_v2';

export function loadUserJellyConfig(): JellyPhysicsConfig {
  const base: JellyPhysicsConfig = {
    ...DEFAULT_JELLY_CONFIG_FACTORY,
    parts: { ...DEFAULT_JELLY_CONFIG_FACTORY.parts },
  };
  try {
    const raw = localStorage.getItem(USER_PHYSICS_DEFAULTS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        ...base,
        ...parsed,
        engineMode: normalizeEngineMode(parsed.engineMode),
        parts: { ...base.parts, ...(parsed.parts || {}) },
      };
    }
  } catch {
    // ignore
  }
  return base;
}

export function saveUserJellyConfig(cfg: JellyPhysicsConfig): void {
  try {
    localStorage.setItem(USER_PHYSICS_DEFAULTS_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export const DEFAULT_JELLY_CONFIG: JellyPhysicsConfig = loadUserJellyConfig();

interface SpringBoneNode {
  bone: THREE.Bone;
  restPos: THREE.Vector3;
  angle: THREE.Vector3;
  angVel: THREE.Vector3;
  rippleAngle: THREE.Vector3;
  rippleVel: THREE.Vector3;
  kind: 'chest' | 'hip' | 'hair' | 'skirt' | 'head';
  side: number; // -1 left (+X in MMD), 1 right (-X in MMD), 0 center
  boneWeight: number;
  chainDepth: number;
  isClusterLobe: boolean;
  clusterOffsetParent: THREE.Vector3;
  hasCustomRestAxis: boolean;
  restInRefQuat: THREE.Quaternion;
  invRestInRefQuat: THREE.Quaternion;
  parentInRefQuat: THREE.Quaternion;
  invParentInRefQuat: THREE.Quaternion;
}

export class JellyJiggleEngine {
  private nodes: SpringBoneNode[] = [];
  private drivenBones = new Set<THREE.Bone>();
  private chestRefBone: THREE.Bone | null = null;
  private hipRefBone: THREE.Bone | null = null;
  private pelvisRotBone: THREE.Bone | null = null;
  private leftThighBone: THREE.Bone | null = null;
  private rightThighBone: THREE.Bone | null = null;
  private restQuatPelvis = new THREE.Quaternion();
  private restQuatThighL = new THREE.Quaternion();
  private restQuatThighR = new THREE.Quaternion();
  private rootRef: THREE.Object3D | null = null;

  private hasChestBones = false;
  private hasHipBones = false;
  // Auto-measured lever-arm / volume ratios (1.0 on normal models; >1.16 on large-boob / large-ass models)
  private chestSizeRatio = 1.0;
  private hipSizeRatio = 1.0;
  private chestHalfX = 0.05;
  private hipHalfX = 0.07;
  private lastChestAngleGuard = 1.0;
  private lastHipAngleGuard = 1.0;
  private lastChestVertexGuard = 1.0;
  private lastHipVertexGuard = 1.0;

  // Motion tracking state (2-pole filtered to kill 30fps VMD step noise)
  private prevChestWorld = new THREE.Vector3();
  private prevHipWorld = new THREE.Vector3();
  private prevChestQuat = new THREE.Quaternion();
  private prevHipQuat = new THREE.Quaternion();
  private smoothChestVel = new THREE.Vector3();
  private smoothHipVel = new THREE.Vector3();
  private smoothChestAngVel = new THREE.Vector3();
  private smoothHipAngVel = new THREE.Vector3();

  private localChestAccel = new THREE.Vector3();
  private localHipAccel = new THREE.Vector3();
  private localChestAngVel = new THREE.Vector3();
  private localHipAngVel = new THREE.Vector3();
  private localChestAngAccel = new THREE.Vector3();
  private localHipAngAccel = new THREE.Vector3();

  // High-bandwidth fast-dance lateral & yaw tracking (prevents 140+ BPM left/right sway loss in Jellypie)
  private fastChestVel = new THREE.Vector3();
  private fastHipVel = new THREE.Vector3();
  private fastChestAngVel = new THREE.Vector3();
  private fastHipAngVel = new THREE.Vector3();
  private fastChestAccel = new THREE.Vector3();
  private fastHipAccel = new THREE.Vector3();
  private fastLocalChestAngVel = new THREE.Vector3();
  private fastLocalHipAngVel = new THREE.Vector3();
  private fastHipRollVel = 0;

  // Impact transient envelope (drives ZZZ: Impact punchy combat snap & squash recoil)
  private chestImpactEnv = 0;
  private hipImpactEnv = 0;
  private prevRawChestAccel = new THREE.Vector3();
  private prevRawHipAccel = new THREE.Vector3();
  private lastEngineMode: PhysicsEngineMode = 'zzz_impact';

  // Stride / Pelvic alternating walk phase tracking (for real Left-Up / Right-Down ass biomechanics)
  private prevThighPitchL = 0;
  private prevThighPitchR = 0;
  private smoothThighVelL = 0;
  private smoothThighVelR = 0;
  private smoothThighAccelL = 0;
  private smoothThighAccelR = 0;
  private prevHipRoll = 0;
  private smoothHipRollVel = 0;

  private initializedTracking = false;

  // Bilateral Gaussian Vertex Springs (full deformation on boneless PMX + subtle volume squish on boned models)
  private fallbackChestDispL = new THREE.Vector3();
  private fallbackChestVelL = new THREE.Vector3();
  private fallbackChestDispR = new THREE.Vector3();
  private fallbackChestVelR = new THREE.Vector3();

  private fallbackHipDispL = new THREE.Vector3();
  private fallbackHipVelL = new THREE.Vector3();
  private fallbackHipDispR = new THREE.Vector3();
  private fallbackHipVelR = new THREE.Vector3();

  // Ass Bottom-Then-Up Hip-Shake Momentum Wave Springs (Left & Right cheeks)
  private assWaveDispL = 0;
  private assWaveVelL = 0;
  private assWaveDispR = 0;
  private assWaveVelR = 0;

  // Dedicated Thigh & Belly soft-flesh springs (active on all models when toggled ON)
  private thighDispL = new THREE.Vector3();
  private thighVelL = new THREE.Vector3();
  private thighDispR = new THREE.Vector3();
  private thighVelR = new THREE.Vector3();
  private bellyDisp = new THREE.Vector3();
  private bellyVel = new THREE.Vector3();

  attachModel(model: LoadedMMDModel, uniforms: JiggleShaderUniforms) {
    this.nodes = [];
    this.drivenBones.clear();
    this.chestRefBone = null;
    this.hipRefBone = null;
    this.pelvisRotBone = null;
    this.leftThighBone = null;
    this.rightThighBone = null;
    this.restQuatPelvis.identity();
    this.restQuatThighL.identity();
    this.restQuatThighR.identity();
    this.rootRef = model.root;
    this.initializedTracking = false;
    this.hasChestBones = false;
    this.hasHipBones = false;
    this.chestSizeRatio = THREE.MathUtils.clamp(model.anatomy.chestVolumeRatio ?? 1.0, 1.0, 2.8);
    this.hipSizeRatio = THREE.MathUtils.clamp(model.anatomy.hipVolumeRatio ?? 1.0, 1.0, 2.8);
    this.chestHalfX = model.anatomy.chestHalfX ?? 0.05;
    this.hipHalfX = model.anatomy.hipHalfX ?? 0.07;
    this.lastChestAngleGuard = 1.0;
    this.lastHipAngleGuard = 1.0;
    this.lastChestVertexGuard = 1.0;
    this.lastHipVertexGuard = 1.0;

    this.localChestAccel.set(0, 0, 0);
    this.localHipAccel.set(0, 0, 0);
    this.localChestAngVel.set(0, 0, 0);
    this.localHipAngVel.set(0, 0, 0);
    this.localChestAngAccel.set(0, 0, 0);
    this.localHipAngAccel.set(0, 0, 0);
    this.smoothChestVel.set(0, 0, 0);
    this.smoothHipVel.set(0, 0, 0);
    this.smoothChestAngVel.set(0, 0, 0);
    this.smoothHipAngVel.set(0, 0, 0);
    this.fastChestVel.set(0, 0, 0);
    this.fastHipVel.set(0, 0, 0);
    this.fastChestAngVel.set(0, 0, 0);
    this.fastHipAngVel.set(0, 0, 0);
    this.fastChestAccel.set(0, 0, 0);
    this.fastHipAccel.set(0, 0, 0);
    this.fastLocalChestAngVel.set(0, 0, 0);
    this.fastLocalHipAngVel.set(0, 0, 0);
    this.fastHipRollVel = 0;
    this.chestImpactEnv = 0;
    this.hipImpactEnv = 0;
    this.prevRawChestAccel.set(0, 0, 0);
    this.prevRawHipAccel.set(0, 0, 0);
    this.prevThighPitchL = 0;
    this.prevThighPitchR = 0;
    this.smoothThighVelL = 0;
    this.smoothThighVelR = 0;
    this.smoothThighAccelL = 0;
    this.smoothThighAccelR = 0;
    this.prevHipRoll = 0;
    this.smoothHipRollVel = 0;

    this.fallbackChestDispL.set(0, 0, 0);
    this.fallbackChestVelL.set(0, 0, 0);
    this.fallbackChestDispR.set(0, 0, 0);
    this.fallbackChestVelR.set(0, 0, 0);
    this.fallbackHipDispL.set(0, 0, 0);
    this.fallbackHipVelL.set(0, 0, 0);
    this.fallbackHipDispR.set(0, 0, 0);
    this.fallbackHipVelR.set(0, 0, 0);
    this.assWaveDispL = 0;
    this.assWaveVelL = 0;
    this.assWaveDispR = 0;
    this.assWaveVelR = 0;
    this.thighDispL.set(0, 0, 0);
    this.thighVelL.set(0, 0, 0);
    this.thighDispR.set(0, 0, 0);
    this.thighVelR.set(0, 0, 0);
    this.bellyDisp.set(0, 0, 0);
    this.bellyVel.set(0, 0, 0);

    uniforms.uChestCenter.value.set(0, model.anatomy.chestCenterY, model.anatomy.chestCenterZ);
    uniforms.uHipCenter.value.set(0, model.anatomy.hipCenterY, model.anatomy.hipCenterZ);
    uniforms.uJiggleRadius.value = Math.max(0.22, model.modelHeight * 0.16);

    model.root.updateMatrixWorld(true);
    const hScale = Math.max(0.25, (model.modelHeight || 1.66) / 1.66);

    let chestPrio = 99;
    let hipPrio = 99;

    const indexByBone = new Map<THREE.Bone, number>();
    for (let i = 0; i < model.bones.length; i++) {
      indexByBone.set(model.bones[i], i);
    }

    const rawBreastSet = new Set<THREE.Bone>();
    const rawGluteSet = new Set<THREE.Bone>();
    let hasSidedBreast = false;

    for (const bone of model.bones) {
      const n = bone.name.toLowerCase();

      if (n.includes('上半身2') || n.includes('upper_chest') || n === 'spine2') {
        if (chestPrio > 1) {
          this.chestRefBone = bone;
          chestPrio = 1;
        }
      } else if (n === '上半身' || n === 'upper_body' || n === 'spine') {
        if (chestPrio > 2) {
          this.chestRefBone = bone;
          chestPrio = 2;
        }
      }

      if (n.includes('下半身') || n.includes('lower_body') || n.includes('lowerbody')) {
        if (hipPrio > 1) {
          this.hipRefBone = bone;
          hipPrio = 1;
        }
      } else if (n.includes('腰') || n.includes('pelvis') || n.includes('hips')) {
        this.pelvisRotBone = bone;
        this.restQuatPelvis.copy(bone.quaternion);
        if (hipPrio > 2) {
          this.hipRefBone = bone;
          hipPrio = 2;
        }
      } else if (n === 'センター' || n === 'center') {
        if (hipPrio > 3) {
          this.hipRefBone = bone;
          hipPrio = 3;
        }
      }

      if (!this.leftThighBone && /^(左足|thigh_l|leg_l|l_leg|l_thigh)$/i.test(bone.name.trim())) {
        this.leftThighBone = bone;
        this.restQuatThighL.copy(bone.quaternion);
      }
      if (!this.rightThighBone && /^(右足|thigh_r|leg_r|r_leg|r_thigh)$/i.test(bone.name.trim())) {
        this.rightThighBone = bone;
        this.restQuatThighR.copy(bone.quaternion);
      }

      if (isBreastBone(bone.name)) {
        rawBreastSet.add(bone);
        if (detectBoneSide(bone.name) !== 0) hasSidedBreast = true;
      } else if (isGluteBone(bone.name)) {
        rawGluteSet.add(bone);
      }
    }

    // Identify soft-body bones that are PMX rotation-grant followers of another soft-body bone of the same kind.
    // Let the post-jiggle grant pass move them smoothly so they never double-rotate or tear shared skin seams!
    const softGrantFollowers = new Set<THREE.Bone>();
    for (const g of model.grants) {
      if (!g.grantRotation || Math.abs(g.ratio) < 0.05) continue;
      const b = model.bones[g.boneIndex];
      const p = model.bones[g.parentIndex];
      if (!b || !p || b === p) continue;
      if ((rawBreastSet.has(b) && rawBreastSet.has(p)) || (rawGluteSet.has(b) && rawGluteSet.has(p))) {
        softGrantFollowers.add(b);
      }
    }

    const drivesHeadOrSpine = (bone: THREE.Bone): boolean => {
      let found = false;
      bone.traverse((desc) => {
        if (desc !== bone && /^(頭|首|head|neck|上半身|upper_body|spine)/i.test(desc.name.trim())) {
          found = true;
        }
      });
      return found;
    };

    const validBreastBones: THREE.Bone[] = [];
    const validGluteBones: THREE.Bone[] = [];
    const activeBreastSet = new Set<THREE.Bone>();
    const activeGluteSet = new Set<THREE.Bone>();

    for (const bone of model.bones) {
      const isBreast = rawBreastSet.has(bone);
      const isAss = rawGluteSet.has(bone);
      const isSkirt = /スカート|skirt/i.test(bone.name);
      const isStructuralLimb =
        /^(左|右)?(足|ひざ|膝|足首|つま先|足先|腕|ひじ|肘|手首|leg|thigh|knee|calf|shin|ankle|foot|toe|arm|elbow|wrist|hand)(d|ex|ik|ｉｋ|_?[lr])?$/i.test(
          bone.name.trim()
        ) && !/ribbon|リボン|髪|hair/i.test(bone.name);
      const isHairOrAcc =
        !isStructuralLimb &&
        /髪|hair|ツイン|twin|tail|ribbon|リボン|アクセ|acc|ear|耳|wing|羽|マント|cape|ネクタイ|tie/i.test(bone.name);
      const isHead = /^(頭|首|head|neck)$/i.test(bone.name.trim());

      if (isBreast) {
        const side = detectBoneSide(bone.name);
        if ((hasSidedBreast && side === 0) || softGrantFollowers.has(bone) || drivesHeadOrSpine(bone)) {
          continue;
        }
        validBreastBones.push(bone);
        activeBreastSet.add(bone);
        continue;
      }

      if (isAss) {
        const side = detectBoneSide(bone.name);
        if (side === 0 || softGrantFollowers.has(bone) || drivesHeadOrSpine(bone)) {
          continue;
        }
        validGluteBones.push(bone);
        activeGluteSet.add(bone);
        continue;
      }

      if (isSkirt || isHairOrAcc || isHead) {
        const side = detectBoneSide(bone.name);
        this.nodes.push({
          bone,
          restPos: bone.position.clone(),
          angle: new THREE.Vector3(),
          angVel: new THREE.Vector3(),
          rippleAngle: new THREE.Vector3(),
          rippleVel: new THREE.Vector3(),
          kind: isSkirt ? 'skirt' : isHead ? 'head' : 'hair',
          side,
          boneWeight: 1.0,
          chainDepth: 0,
          isClusterLobe: false,
          clusterOffsetParent: new THREE.Vector3(),
          hasCustomRestAxis: false,
          restInRefQuat: new THREE.Quaternion(),
          invRestInRefQuat: new THREE.Quaternion(),
          parentInRefQuat: new THREE.Quaternion(),
          invParentInRefQuat: new THREE.Quaternion(),
        });
        this.drivenBones.add(bone);
      }
    }

    const computeChainDepth = (bone: THREE.Bone, sameKindSet: Set<THREE.Bone>): number => {
      let depth = 0;
      let cur = bone.parent;
      while (cur) {
        if ((cur as THREE.Bone).isBone && sameKindSet.has(cur as THREE.Bone)) {
          depth++;
        }
        cur = cur.parent;
      }
      return depth;
    };

    const scorePrimaryBone = (name: string): number => {
      const n = name.trim().toLowerCase();
      let score = 0;
      // Prefer base / #1 primary bones over sub-lobes (upper/lower/inner/outer/2/3/4/b/c/d)
      if (/上|下|内|外|横|脇|upper|lower|inner|outer|top|bot|bottom|side|sub|detail|soft/i.test(n)) score += 30;
      if (/[23456789]|[b-f]$/i.test(n)) score += 15;
      if (/1$|_0?1$|_a$/i.test(n)) score -= 5;
      score += n.length * 0.1;
      return score;
    };

    const buildSoftBodyNodes = (
      kind: 'chest' | 'hip',
      candidates: THREE.Bone[],
      sameKindSet: Set<THREE.Bone>,
      refBone: THREE.Bone | null
    ) => {
      if (candidates.length === 0) return;

      // Capture reference frame rest world quaternion (for angled/Blender/custom rig conjugation)
      if (refBone) {
        refBone.matrixWorld.decompose(_tmpWorldPos, _tmpWorldQuat, _scratchScale);
        _refWorldQuatInv.copy(_tmpWorldQuat).invert();
      } else {
        model.root.matrixWorld.decompose(_tmpWorldPos, _tmpWorldQuat, _scratchScale);
        _refWorldQuatInv.copy(_tmpWorldQuat).invert();
      }

      // Group by anatomical side (-1 left, +1 right, 0 center)
      const bySide = new Map<number, THREE.Bone[]>();
      for (const b of candidates) {
        const s = detectBoneSide(b.name);
        const list = bySide.get(s) ?? [];
        list.push(b);
        bySide.set(s, list);
      }

      const maxClusterDist = 0.22 * hScale;
      const maxOrbitOffset = 0.14 * hScale;

      bySide.forEach((sideBones, side) => {
        const depthMap = new Map<THREE.Bone, number>();
        let maxDepthOnSide = 0;
        const rootBones: THREE.Bone[] = [];

        for (const b of sideBones) {
          const d = computeChainDepth(b, sameKindSet);
          depthMap.set(b, d);
          if (d > maxDepthOnSide) maxDepthOnSide = d;
          if (d === 0) rootBones.push(b);
        }

        // Order root bones so the primary anatomical breast/glute root comes first
        rootBones.sort((a, b) => scorePrimaryBone(a.name) - scorePrimaryBone(b.name));

        // Group sibling root bones sharing the same parent AND located near each other (e.g. 左胸上/下/内/外)
        // so they orbit coherently around ONE shared anchor pivot with ZERO inter-lobe skin tearing!
        const clusterAnchorWorld = new Map<THREE.Bone, THREE.Vector3>();
        const isClusterMember = new Set<THREE.Bone>();
        const primaryRootSet = new Set<THREE.Bone>();

        if (rootBones.length > 0) {
          const primary = rootBones[0];
          primaryRootSet.add(primary);
          const primaryWorld = new THREE.Vector3();
          primary.getWorldPosition(primaryWorld);

          const nearbySiblings: { bone: THREE.Bone; pos: THREE.Vector3 }[] = [{ bone: primary, pos: primaryWorld }];
          for (let i = 1; i < rootBones.length; i++) {
            const sib = rootBones[i];
            if (sib.parent !== primary.parent) continue;
            const sibPos = new THREE.Vector3();
            sib.getWorldPosition(sibPos);
            if (sibPos.distanceTo(primaryWorld) <= maxClusterDist) {
              nearbySiblings.push({ bone: sib, pos: sibPos });
            }
          }

          if (nearbySiblings.length >= 2) {
            // Compute shared cluster root pivot: average X/Y, anchored at ribcage back (min Z) for chest or pelvis front (max Z) for glutes
            let sumX = 0;
            let sumY = 0;
            let anchorZ = nearbySiblings[0].pos.z;
            for (const item of nearbySiblings) {
              sumX += item.pos.x;
              sumY += item.pos.y;
              if (kind === 'chest') {
                anchorZ = Math.min(anchorZ, item.pos.z);
              } else {
                anchorZ = Math.max(anchorZ, item.pos.z);
              }
            }
            const anchor = new THREE.Vector3(sumX / nearbySiblings.length, sumY / nearbySiblings.length, anchorZ);
            for (const item of nearbySiblings) {
              clusterAnchorWorld.set(item.bone, anchor);
              isClusterMember.add(item.bone);
            }
          }
        }

        for (const bone of sideBones) {
          const depth = depthMap.get(bone) ?? 0;
          // Deep tip bones (depth >= 3) inherit parent chain rotation cleanly without extra torsion
          if (depth >= 3) continue;

          // Normalize weights along parent->child chains so total accumulated angle NEVER exceeds ~1.0x!
          let boneWeight = 1.0;
          if (depth === 0) {
            if (isClusterMember.has(bone)) {
              // Sibling multi-lobe roots orbiting the SAME shared anchor move in lockstep (zero shear!)
              // Still apply a gentle damping factor if a child chain also hangs underneath
              boneWeight = maxDepthOnSide >= 1 ? 0.72 : 0.86;
            } else if (primaryRootSet.has(bone)) {
              if (maxDepthOnSide === 0) boneWeight = 1.0;
              else if (maxDepthOnSide === 1) boneWeight = 0.76;
              else boneWeight = 0.64;
            } else {
              // Secondary unclustered sibling (different parent or distant sub-bone): keep subtle to avoid pinching
              boneWeight = 0.24;
            }
          } else if (depth === 1) {
            boneWeight = 0.24;
          } else if (depth === 2) {
            boneWeight = 0.10;
          }

          // Compute bone rest orientation relative to anatomical reference bone (chestRef / hipRef)
          bone.matrixWorld.decompose(_tmpWorldPos, _tmpWorldQuat, _scratchScale);
          const restInRefQuat = new THREE.Quaternion().multiplyQuaternions(_refWorldQuatInv, _tmpWorldQuat).normalize();
          const invRestInRefQuat = restInRefQuat.clone().invert();
          const hasCustomRestAxis = Math.abs(restInRefQuat.w) < 0.9992;

          const parentInRefQuat = new THREE.Quaternion();
          const invParentInRefQuat = new THREE.Quaternion();
          const clusterOffsetParent = new THREE.Vector3();
          const inCluster = isClusterMember.has(bone);

          if (bone.parent) {
            bone.parent.matrixWorld.decompose(_orbitVec, _tmpWorldQuat, _scratchScale);
            parentInRefQuat.multiplyQuaternions(_refWorldQuatInv, _tmpWorldQuat).normalize();
            invParentInRefQuat.copy(parentInRefQuat).invert();
            if (inCluster) {
              const anchorW = clusterAnchorWorld.get(bone)!;
              _parentWorldQuatInv.copy(_tmpWorldQuat).invert();
              const boneW = new THREE.Vector3();
              bone.getWorldPosition(boneW);
              clusterOffsetParent.subVectors(boneW, anchorW).applyQuaternion(_parentWorldQuatInv);
              const invParentScale = Math.abs(_scratchScale.x) > 0.0001 ? 1 / _scratchScale.x : 1;
              clusterOffsetParent.multiplyScalar(invParentScale);
              clusterOffsetParent.clampLength(0, maxOrbitOffset);
            }
          }

          this.nodes.push({
            bone,
            restPos: bone.position.clone(),
            angle: new THREE.Vector3(),
            angVel: new THREE.Vector3(),
            rippleAngle: new THREE.Vector3(),
            rippleVel: new THREE.Vector3(),
            kind,
            side,
            boneWeight,
            chainDepth: depth,
            isClusterLobe: inCluster && clusterOffsetParent.lengthSq() > 1e-8,
            clusterOffsetParent,
            hasCustomRestAxis,
            restInRefQuat,
            invRestInRefQuat,
            parentInRefQuat,
            invParentInRefQuat,
          });
          this.drivenBones.add(bone);
          if (kind === 'chest') this.hasChestBones = true;
          else this.hasHipBones = true;
        }
      });
    };

    buildSoftBodyNodes('chest', validBreastBones, activeBreastSet, this.chestRefBone);
    buildSoftBodyNodes('hip', validGluteBones, activeGluteSet, this.hipRefBone);

    // Measure actual skinned vertex lever arms for driven breast & glute bones (s = r * theta safety!)
    if (this.hasChestBones || this.hasHipBones) {
      const chestBonePosByIdx = new Map<number, THREE.Vector3>();
      const hipBonePosByIdx = new Map<number, THREE.Vector3>();
      for (const node of this.nodes) {
        if (node.kind !== 'chest' && node.kind !== 'hip') continue;
        const idx = indexByBone.get(node.bone);
        if (idx === undefined) continue;
        const wp = new THREE.Vector3();
        node.bone.getWorldPosition(wp);
        if (node.kind === 'chest') chestBonePosByIdx.set(idx, wp);
        else hipBonePosByIdx.set(idx, wp);
      }

      const chestDists: number[] = [];
      const hipDists: number[] = [];
      const rootInv = new THREE.Matrix4().copy(model.root.matrixWorld).invert();
      const vLocal = new THREE.Vector3();

      // Convert bone positions into model.root local space to match bind-pose geometry vertices directly
      chestBonePosByIdx.forEach((p) => p.applyMatrix4(rootInv));
      hipBonePosByIdx.forEach((p) => p.applyMatrix4(rootInv));

      for (const mesh of model.skinnedMeshes) {
        const geo = mesh.geometry;
        const posAttr = geo.attributes.position;
        const siAttr = geo.attributes.skinIndex;
        const swAttr = geo.attributes.skinWeight;
        if (!posAttr || !siAttr || !swAttr) continue;
        const count = posAttr.count;
        const step = count > 18000 ? Math.max(1, (count / 12000) | 0) : 1;
        for (let i = 0; i < count; i += step) {
          let maxCW = 0;
          let bestCIdx = -1;
          let maxHW = 0;
          let bestHIdx = -1;
          for (let k = 0; k < 4; k++) {
            const w = k === 0 ? swAttr.getX(i) : k === 1 ? swAttr.getY(i) : k === 2 ? swAttr.getZ(i) : swAttr.getW(i);
            if (w < 0.25) continue;
            const bi = Math.round(
              k === 0 ? siAttr.getX(i) : k === 1 ? siAttr.getY(i) : k === 2 ? siAttr.getZ(i) : siAttr.getW(i)
            );
            if (chestBonePosByIdx.has(bi) && w > maxCW) {
              maxCW = w;
              bestCIdx = bi;
            }
            if (hipBonePosByIdx.has(bi) && w > maxHW) {
              maxHW = w;
              bestHIdx = bi;
            }
          }
          if (bestCIdx >= 0 || bestHIdx >= 0) {
            vLocal.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
            if (bestCIdx >= 0) {
              const d = vLocal.distanceTo(chestBonePosByIdx.get(bestCIdx)!);
              if (d < 0.42 * hScale) chestDists.push(d);
            }
            if (bestHIdx >= 0) {
              const d = vLocal.distanceTo(hipBonePosByIdx.get(bestHIdx)!);
              if (d < 0.45 * hScale) hipDists.push(d);
            }
          }
        }
      }

      if (chestDists.length >= 12) {
        chestDists.sort((a, b) => a - b);
        const p92 = chestDists[Math.min(chestDists.length - 1, Math.floor(chestDists.length * 0.92))];
        const normalLever = 0.088 * hScale;
        if (p92 > normalLever) {
          const leverRatio = THREE.MathUtils.clamp(p92 / normalLever, 1.0, 2.8);
          this.chestSizeRatio = Math.max(this.chestSizeRatio, leverRatio);
        }
      }
      if (hipDists.length >= 12) {
        hipDists.sort((a, b) => a - b);
        const p92 = hipDists[Math.min(hipDists.length - 1, Math.floor(hipDists.length * 0.92))];
        const normalLever = 0.105 * hScale;
        if (p92 > normalLever) {
          const leverRatio = THREE.MathUtils.clamp(p92 / normalLever, 1.0, 2.8);
          this.hipSizeRatio = Math.max(this.hipSizeRatio, leverRatio);
        }
      }
    }

    if (!this.pelvisRotBone) {
      this.pelvisRotBone = this.hipRefBone;
      if (this.pelvisRotBone) this.restQuatPelvis.copy(this.pelvisRotBone.quaternion);
    }

    uniforms.uUseVertexChest.value = 1.0;
    uniforms.uUseVertexHip.value = 1.0;
  }

  /** Returns the set of bones directly rotated by this jiggle engine (used to schedule post-jiggle PMX grants). */
  getDrivenBones(): Set<THREE.Bone> {
    return this.drivenBones;
  }

  /**
   * Apply an anatomical-frame jiggle quaternion onto a soft-body bone.
   * - Standard identity-rest PMX bones take the zero-overhead fast path.
   * - Tilted/angled bones (Blender/VRM/custom large-boob rigs) conjugate into bone-local space to prevent corkscrew twisting.
   * - Sibling multi-lobe bones (e.g. 左胸上/下/内/外) orbit around their shared root anchor to eliminate inter-lobe skin tearing.
   */
  private applySoftBodyTransform(node: SpringBoneNode, anatQuat: THREE.Quaternion) {
    if (node.hasCustomRestAxis) {
      _localJiggleQuat
        .copy(node.invRestInRefQuat)
        .multiply(anatQuat)
        .multiply(node.restInRefQuat);
      node.bone.quaternion.multiply(_localJiggleQuat);
    } else {
      node.bone.quaternion.multiply(anatQuat);
    }

    node.bone.position.copy(node.restPos);
    if (node.isClusterLobe) {
      _parentOrbitQuat
        .copy(node.invParentInRefQuat)
        .multiply(anatQuat)
        .multiply(node.parentInRefQuat);
      _orbitVec.copy(node.clusterOffsetParent).applyQuaternion(_parentOrbitQuat).sub(node.clusterOffsetParent);
      node.bone.position.add(_orbitVec);
    }
  }

  refreshReferenceMatrices() {
    if (this.chestRefBone) {
      this.chestRefBone.updateWorldMatrix(true, false);
    }
    if (this.hipRefBone) {
      this.hipRefBone.updateWorldMatrix(true, false);
    }
    if (this.leftThighBone) {
      this.leftThighBone.updateWorldMatrix(true, false);
    }
    if (this.rightThighBone) {
      this.rightThighBone.updateWorldMatrix(true, false);
    }
    if (!this.chestRefBone && !this.hipRefBone && this.rootRef) {
      this.rootRef.updateWorldMatrix(false, false);
    }
  }

  resetTracking(clearDisplacements = false, uniforms?: JiggleShaderUniforms) {
    this.initializedTracking = false;
    this.smoothChestVel.set(0, 0, 0);
    this.smoothHipVel.set(0, 0, 0);
    this.smoothChestAngVel.set(0, 0, 0);
    this.smoothHipAngVel.set(0, 0, 0);
    this.localChestAccel.set(0, 0, 0);
    this.localHipAccel.set(0, 0, 0);
    this.localChestAngAccel.set(0, 0, 0);
    this.localHipAngAccel.set(0, 0, 0);
    this.fastChestVel.set(0, 0, 0);
    this.fastHipVel.set(0, 0, 0);
    this.fastChestAngVel.set(0, 0, 0);
    this.fastHipAngVel.set(0, 0, 0);
    this.fastChestAccel.set(0, 0, 0);
    this.fastHipAccel.set(0, 0, 0);
    this.fastLocalChestAngVel.set(0, 0, 0);
    this.fastLocalHipAngVel.set(0, 0, 0);
    this.fastHipRollVel = 0;
    this.chestImpactEnv = 0;
    this.hipImpactEnv = 0;
    this.prevRawChestAccel.set(0, 0, 0);
    this.prevRawHipAccel.set(0, 0, 0);
    this.smoothThighVelL = 0;
    this.smoothThighVelR = 0;
    this.smoothThighAccelL = 0;
    this.smoothThighAccelR = 0;
    this.smoothHipRollVel = 0;

    if (clearDisplacements) {
      this.fallbackChestDispL.set(0, 0, 0);
      this.fallbackChestVelL.set(0, 0, 0);
      this.fallbackChestDispR.set(0, 0, 0);
      this.fallbackChestVelR.set(0, 0, 0);
      this.fallbackHipDispL.set(0, 0, 0);
      this.fallbackHipVelL.set(0, 0, 0);
      this.fallbackHipDispR.set(0, 0, 0);
      this.fallbackHipVelR.set(0, 0, 0);
      this.assWaveDispL = 0;
      this.assWaveVelL = 0;
      this.assWaveDispR = 0;
      this.assWaveVelR = 0;
      this.thighDispL.set(0, 0, 0);
      this.thighVelL.set(0, 0, 0);
      this.thighDispR.set(0, 0, 0);
      this.thighVelR.set(0, 0, 0);
      this.bellyDisp.set(0, 0, 0);
      this.bellyVel.set(0, 0, 0);
      for (let i = 0; i < this.nodes.length; i++) {
        const node = this.nodes[i];
        node.angle.set(0, 0, 0);
        node.angVel.set(0, 0, 0);
        node.rippleAngle.set(0, 0, 0);
        node.rippleVel.set(0, 0, 0);
      }
      if (uniforms) {
        uniforms.uChestOffsetL.value.set(0, 0, 0);
        uniforms.uChestOffsetR.value.set(0, 0, 0);
        uniforms.uHipOffsetL.value.set(0, 0, 0);
        uniforms.uHipOffsetR.value.set(0, 0, 0);
        uniforms.uThighOffsetL.value.set(0, 0, 0);
        uniforms.uThighOffsetR.value.set(0, 0, 0);
        uniforms.uBellyOffset.value.set(0, 0, 0);
      }
    }
  }

  injectImpulse(target: TapJiggleZone, strength = 1.0) {
    const hitChestL = target === 'chest_l' || target === 'chest' || target === 'all';
    const hitChestR = target === 'chest_r' || target === 'chest' || target === 'all';
    const hitAssL = target === 'ass_l' || target === 'hips' || target === 'all';
    const hitAssR = target === 'ass_r' || target === 'hips' || target === 'all';
    const hitThighL = target === 'thigh_l' || target === 'all';
    const hitThighR = target === 'thigh_r' || target === 'all';
    const hitBelly = target === 'belly' || target === 'all';
    const hitArmL = target === 'arm_l' || target === 'all';
    const hitArmR = target === 'arm_r' || target === 'all';
    const hitHead = target === 'head' || target === 'all';
    const hitHair = target === 'hair' || target === 'all';
    const hitSkirt = target === 'skirt' || target === 'all';

    const mode = normalizeEngineMode(this.lastEngineMode);
    const isZZZ = mode === 'zzz_impact';
    const isJellypie = !isZZZ;

    const vMult = isZZZ ? 1.28 : 1.15;
    const latMult = isJellypie ? 1.85 : 1.05;

    if (isZZZ) {
      if (hitChestL || hitChestR) this.chestImpactEnv = Math.min(1.8, this.chestImpactEnv + 0.9 * strength);
      if (hitAssL || hitAssR) this.hipImpactEnv = Math.min(1.8, this.hipImpactEnv + 0.9 * strength);
    }

    if (hitChestL) {
      this.fallbackChestVelL.y -= 0.34 * strength * vMult * this.lastChestVertexGuard;
      this.fallbackChestVelL.z += 0.28 * strength * vMult * this.lastChestVertexGuard;
      this.fallbackChestVelL.x -= 0.16 * strength * latMult * this.lastChestVertexGuard;
      this.fallbackChestVelL.clampLength(0, 1.35 * vMult * this.lastChestVertexGuard);
    }
    if (hitChestR) {
      this.fallbackChestVelR.y -= 0.34 * strength * vMult * this.lastChestVertexGuard;
      this.fallbackChestVelR.z += 0.28 * strength * vMult * this.lastChestVertexGuard;
      this.fallbackChestVelR.x += 0.16 * strength * latMult * this.lastChestVertexGuard;
      this.fallbackChestVelR.clampLength(0, 1.35 * vMult * this.lastChestVertexGuard);
    }
    if (hitAssL) {
      this.fallbackHipVelL.y -= 0.54 * strength * vMult * this.lastHipVertexGuard;
      this.fallbackHipVelL.z -= 0.46 * strength * vMult * this.lastHipVertexGuard;
      this.fallbackHipVelL.x -= 0.14 * strength * latMult * this.lastHipVertexGuard;
      this.fallbackHipVelL.clampLength(0, 1.85 * vMult * this.lastHipVertexGuard);
      this.assWaveVelL = THREE.MathUtils.clamp(
        this.assWaveVelL - 2.20 * strength * vMult * this.lastHipVertexGuard,
        -7.5,
        7.5
      );
    }
    if (hitAssR) {
      this.fallbackHipVelR.y -= 0.54 * strength * vMult * this.lastHipVertexGuard;
      this.fallbackHipVelR.z -= 0.46 * strength * vMult * this.lastHipVertexGuard;
      this.fallbackHipVelR.x += 0.14 * strength * latMult * this.lastHipVertexGuard;
      this.fallbackHipVelR.clampLength(0, 1.85 * vMult * this.lastHipVertexGuard);
      this.assWaveVelR = THREE.MathUtils.clamp(
        this.assWaveVelR - 2.20 * strength * vMult * this.lastHipVertexGuard,
        -7.5,
        7.5
      );
    }
    if (hitThighL) {
      this.thighVelL.y -= 0.34 * strength * vMult;
      this.thighVelL.x += 0.22 * strength * latMult;
      this.thighVelL.z += 0.20 * strength * vMult;
      this.thighVelL.clampLength(0, 1.45 * vMult);
    }
    if (hitThighR) {
      this.thighVelR.y -= 0.34 * strength * vMult;
      this.thighVelR.x -= 0.22 * strength * latMult;
      this.thighVelR.z += 0.20 * strength * vMult;
      this.thighVelR.clampLength(0, 1.45 * vMult);
    }
    if (hitBelly) {
      this.bellyVel.z -= 0.30 * strength * vMult;
      this.bellyVel.y -= 0.20 * strength * vMult;
      this.bellyVel.clampLength(0, 1.15 * vMult);
    }

    for (const node of this.nodes) {
      if (node.kind === 'chest') {
        const match =
          target === 'chest' ||
          target === 'all' ||
          (target === 'chest_l' && node.side <= 0) ||
          (target === 'chest_r' && node.side >= 0);
        if (match) {
          const w = node.boneWeight * this.lastChestAngleGuard;
          // Alternate slight vertical/lateral rebound feel when spam-tapped while mid-bounce
          const bounceFlip = node.angVel.x > 6.5 * w ? -0.45 : 1.0;
          node.angVel.x += 5.2 * strength * vMult * w * bounceFlip;
          node.angVel.y += (node.side !== 0 ? -node.side * 3.4 : 0) * strength * latMult * w;
          node.angVel.z += (node.side !== 0 ? node.side * 2.5 : 0) * strength * latMult * w;
          node.rippleVel.x += 4.2 * strength * vMult * w * bounceFlip;
          node.rippleVel.y += (node.side !== 0 ? -node.side * 3.2 : 0) * strength * latMult * w;
          node.rippleVel.z += (node.side !== 0 ? node.side * 2.4 : 0) * strength * latMult * w;
          const maxAngV = Math.max(4.5, 16.5 * w * vMult);
          node.angVel.clampLength(0, maxAngV);
          node.rippleVel.clampLength(0, maxAngV * 0.9);
        }
      } else if (node.kind === 'hip') {
        const match =
          target === 'hips' ||
          target === 'all' ||
          (target === 'ass_l' && node.side <= 0) ||
          (target === 'ass_r' && node.side >= 0) ||
          (target === 'thigh_l' && node.side <= 0) ||
          (target === 'thigh_r' && node.side >= 0);
        const mult =
          (target === 'thigh_l' || target === 'thigh_r' ? 0.55 : 1.0) *
          node.boneWeight *
          this.lastHipAngleGuard;
        if (match) {
          node.angVel.x -= 6.8 * strength * mult * vMult;
          node.angVel.y += (node.side !== 0 ? node.side * 3.8 : 0) * strength * mult * latMult;
          node.angVel.z += (node.side !== 0 ? -node.side * 2.8 : 0) * strength * mult * latMult;
          node.rippleVel.x -= 5.8 * strength * mult * vMult;
          node.rippleVel.y += (node.side !== 0 ? node.side * 3.6 : 0) * strength * mult * latMult;
          const maxHipV = Math.max(5.0, 19.0 * mult * vMult);
          node.angVel.clampLength(0, maxHipV);
          node.rippleVel.clampLength(0, maxHipV * 0.9);
        }
      } else if (node.kind === 'head' && hitHead) {
        node.angVel.x += 2.4 * strength;
        node.angVel.z += 1.6 * strength;
        node.angVel.clampLength(0, 8.5);
      } else if (node.kind === 'hair') {
        // Strictly trigger hair ONLY on explicit hair, head, or 'all' impulses (never bleed from chest/body taps)
        if (hitHair || hitHead) {
          const hairBoost = target === 'hair' ? 1.45 : 0.75;
          node.angVel.x += 2.8 * strength * hairBoost;
          node.angVel.z += (node.side !== 0 ? node.side * 2.4 : 1.6) * strength * latMult * hairBoost;
          node.rippleVel.z += (node.side !== 0 ? -node.side * 1.8 : 1.2) * strength * hairBoost;
          node.angVel.clampLength(0, 14.0);
          node.rippleVel.clampLength(0, 12.0);
        }
      } else if (node.kind === 'skirt') {
        if (hitSkirt) {
          const skirtBoost = target === 'skirt' ? 1.55 : 1.0;
          node.angVel.x += 3.0 * strength * skirtBoost;
          node.angVel.z += (node.side !== 0 ? node.side * 2.5 : 1.5) * strength * latMult * skirtBoost;
        }
      }
    }
  }

  /**
   * Inject crisp horizontal X-axis inertial shake impulse (driven by Free View X slider).
   * localDeltaVelX > 0 means the character root accelerated toward character-local +X (left),
   * so soft tissue & hair/skirt lag toward -X (Newton's first law).
   */
  injectLateralShake(localAccelX: number, dt: number, config: JellyPhysicsConfig) {
    if (!config.enabled) return;
    const parts: JigglePartToggles = config.parts || DEFAULT_JIGGLE_PART_TOGGLES;
    const clampedAcc = THREE.MathUtils.clamp(localAccelX, -65, 65);
    const dv = -clampedAcc * Math.min(dt, 0.033);
    if (Math.abs(dv) < 0.0005) return;

    const chestAmp = Math.max(0.25, config.chestAmplitude);
    const hipAmp = Math.max(0.25, config.hipAmplitude);
    const thighAmp = Math.max(0.25, config.thighAmplitude ?? 1.0);
    const swayAmp = Math.max(0.1, config.hairSkirtSway);

    // Slight vertical teardrop dip + opposite bounce when whipping horizontally
    const crossDip = -Math.abs(dv) * 0.14;

    if (parts.boobs) {
      const vg = this.lastChestVertexGuard;
      this.fallbackChestVelL.x += dv * 0.42 * chestAmp * vg;
      this.fallbackChestVelR.x += dv * 0.42 * chestAmp * vg;
      this.fallbackChestVelL.y += crossDip * chestAmp * vg;
      this.fallbackChestVelR.y += crossDip * chestAmp * vg;
      this.fallbackChestVelL.z += dv * 0.09 * chestAmp * vg;
      this.fallbackChestVelR.z -= dv * 0.09 * chestAmp * vg;
      this.chestImpactEnv = Math.min(1.6, this.chestImpactEnv + Math.abs(dv) * 0.35);
    }

    if (parts.ass) {
      const vg = this.lastHipVertexGuard;
      this.fallbackHipVelL.x += dv * 0.48 * hipAmp * vg;
      this.fallbackHipVelR.x += dv * 0.48 * hipAmp * vg;
      this.fallbackHipVelL.y += crossDip * 0.85 * hipAmp * vg;
      this.fallbackHipVelR.y += crossDip * 0.85 * hipAmp * vg;
      this.assWaveVelL += dv * 0.65 * hipAmp * vg;
      this.assWaveVelR -= dv * 0.65 * hipAmp * vg;
      this.hipImpactEnv = Math.min(1.6, this.hipImpactEnv + Math.abs(dv) * 0.32);
    }

    if (parts.thighs) {
      this.thighVelL.x += dv * 0.34 * thighAmp;
      this.thighVelR.x += dv * 0.34 * thighAmp;
    }

    if (parts.belly) {
      this.bellyVel.x += dv * 0.24 * Math.min(chestAmp, hipAmp);
    }

    for (const node of this.nodes) {
      if (node.kind === 'chest' && parts.boobs) {
        const w = node.boneWeight * this.lastChestAngleGuard;
        node.angVel.y += dv * 7.2 * chestAmp * w;
        node.angVel.z -= dv * 5.8 * chestAmp * w;
        node.angVel.x += Math.abs(dv) * 1.4 * chestAmp * w;
        node.rippleVel.y += dv * 6.0 * chestAmp * w;
        node.rippleVel.z -= dv * 4.8 * chestAmp * w;
      } else if (node.kind === 'hip' && parts.ass) {
        const w = node.boneWeight * this.lastHipAngleGuard;
        node.angVel.y -= dv * 6.6 * hipAmp * w;
        node.angVel.z += dv * 5.4 * hipAmp * w;
        node.rippleVel.y -= dv * 5.5 * hipAmp * w;
      } else if (node.kind === 'hair' && parts.hair) {
        node.angVel.z -= dv * 5.2 * swayAmp;
        node.angVel.y += dv * 2.2 * swayAmp;
      } else if (node.kind === 'skirt' && parts.skirt) {
        node.angVel.z -= dv * 4.6 * swayAmp;
        node.angVel.y += dv * 1.8 * swayAmp;
      }
    }
  }

  /**
   * Inject rotational 360° horizontal spin inertia & centrifugal whip (driven by Free View 360° slider mode).
   * angAccelY (rad/s²) creates tangential counter-lag; |angVelY| (rad/s) adds subtle outward centrifugal flare.
   */
  injectSpinShake(angAccelY: number, angVelY: number, dt: number, config: JellyPhysicsConfig) {
    if (!config.enabled) return;
    const parts: JigglePartToggles = config.parts || DEFAULT_JIGGLE_PART_TOGGLES;
    const stepDt = Math.min(dt, 0.033);
    const clampedAcc = THREE.MathUtils.clamp(angAccelY, -140, 140);
    const clampedVel = THREE.MathUtils.clamp(angVelY, -28, 28);
    // Tangential impulse at chest/hip radius (~0.12m) opposite to angular acceleration
    const tangDv = -clampedAcc * 0.022 * stepDt;
    // Outward centrifugal kick from spin speed
    const whipScale = THREE.MathUtils.clamp(config.centrifugalWhip ?? 1.0, 0.2, 2.5);
    const centDv = Math.min(0.45, clampedVel * clampedVel * 0.0018) * whipScale * stepDt * 6.0;

    if (Math.abs(tangDv) < 0.0004 && centDv < 0.0004) return;

    const chestAmp = Math.max(0.25, config.chestAmplitude);
    const hipAmp = Math.max(0.25, config.hipAmplitude);
    const thighAmp = Math.max(0.25, config.thighAmplitude ?? 1.0);
    const swayAmp = Math.max(0.1, config.hairSkirtSway);

    // Note: in MMD (+Z front, +X left, +Y up), positive rotY turns front (+Z) toward left (+X).
    // So front chest lags toward -X (tangDv < 0) while back butt (-Z) lags toward +X (-tangDv > 0)!
    if (parts.boobs) {
      const vg = this.lastChestVertexGuard;
      this.fallbackChestVelL.x += (tangDv * 0.52 + centDv * 0.16) * chestAmp * vg;
      this.fallbackChestVelR.x += (tangDv * 0.52 - centDv * 0.16) * chestAmp * vg;
      this.fallbackChestVelL.z += (tangDv * 0.14 + centDv * 0.22) * chestAmp * vg;
      this.fallbackChestVelR.z += (-tangDv * 0.14 + centDv * 0.22) * chestAmp * vg;
      this.fallbackChestVelL.y -= Math.abs(tangDv) * 0.12 * chestAmp * vg;
      this.fallbackChestVelR.y -= Math.abs(tangDv) * 0.12 * chestAmp * vg;
      this.chestImpactEnv = Math.min(1.6, this.chestImpactEnv + Math.abs(tangDv) * 0.38);
    }

    if (parts.ass) {
      const vg = this.lastHipVertexGuard;
      this.fallbackHipVelL.x += (-tangDv * 0.56 + centDv * 0.14) * hipAmp * vg;
      this.fallbackHipVelR.x += (-tangDv * 0.56 - centDv * 0.14) * hipAmp * vg;
      this.fallbackHipVelL.z -= centDv * 0.20 * hipAmp * vg;
      this.fallbackHipVelR.z -= centDv * 0.20 * hipAmp * vg;
      this.assWaveVelL -= tangDv * 0.75 * hipAmp * vg;
      this.assWaveVelR += tangDv * 0.75 * hipAmp * vg;
      this.hipImpactEnv = Math.min(1.6, this.hipImpactEnv + Math.abs(tangDv) * 0.34);
    }

    if (parts.thighs) {
      this.thighVelL.x += tangDv * 0.24 * thighAmp;
      this.thighVelR.x += tangDv * 0.24 * thighAmp;
    }

    if (parts.belly) {
      this.bellyVel.x += tangDv * 0.22 * Math.min(chestAmp, hipAmp);
    }

    for (const node of this.nodes) {
      if (node.kind === 'chest' && parts.boobs) {
        const w = node.boneWeight * this.lastChestAngleGuard;
        node.angVel.y += tangDv * 8.4 * chestAmp * w;
        node.angVel.z -= tangDv * 6.2 * chestAmp * w;
        node.angVel.x -= centDv * 2.2 * chestAmp * w;
        node.rippleVel.y += tangDv * 7.0 * chestAmp * w;
        node.rippleVel.z -= tangDv * 5.2 * chestAmp * w;
      } else if (node.kind === 'hip' && parts.ass) {
        const w = node.boneWeight * this.lastHipAngleGuard;
        node.angVel.y += tangDv * 7.2 * hipAmp * w;
        node.angVel.z -= tangDv * 5.6 * hipAmp * w;
        node.rippleVel.y += tangDv * 6.0 * hipAmp * w;
      } else if (node.kind === 'hair' && parts.hair) {
        // Hair whips dramatically opposite to spin + flares outward centrifugally
        node.angVel.y += tangDv * 7.8 * swayAmp;
        node.angVel.z -= tangDv * 6.4 * swayAmp;
        node.angVel.x += centDv * 3.8 * swayAmp;
        node.rippleVel.z -= tangDv * 4.5 * swayAmp;
      } else if (node.kind === 'skirt' && parts.skirt) {
        node.angVel.y += tangDv * 6.8 * swayAmp;
        node.angVel.z -= tangDv * 5.8 * swayAmp;
        node.angVel.x += centDv * 3.4 * swayAmp;
      }
    }
  }

  /**
   * Inject vertical Y-axis lift/drop inertia (driven by Free View Y / XY Slide test rig).
   * localAccelY > 0 means the character accelerated upward, so soft tissue & hair lag downward (-Y).
   */
  injectVerticalShake(localAccelY: number, dt: number, config: JellyPhysicsConfig) {
    if (!config.enabled) return;
    const parts: JigglePartToggles = config.parts || DEFAULT_JIGGLE_PART_TOGGLES;
    const clampedAcc = THREE.MathUtils.clamp(localAccelY, -70, 70);
    const dv = -clampedAcc * Math.min(dt, 0.033);
    if (Math.abs(dv) < 0.0005) return;

    const chestAmp = Math.max(0.25, config.chestAmplitude);
    const hipAmp = Math.max(0.25, config.hipAmplitude);
    const thighAmp = Math.max(0.25, config.thighAmplitude ?? 1.0);
    const swayAmp = Math.max(0.1, config.hairSkirtSway);
    const assUpBoost = THREE.MathUtils.clamp(config.assUpwardLift ?? 1.0, 0.0, 2.2);

    if (parts.boobs) {
      const vg = this.lastChestVertexGuard;
      this.fallbackChestVelL.y += dv * 0.56 * chestAmp * vg;
      this.fallbackChestVelR.y += dv * 0.56 * chestAmp * vg;
      // Subtle volume-preserving forward/outward bulge on downward impact squish
      const squish = -dv * 0.14;
      this.fallbackChestVelL.z += squish * chestAmp * vg;
      this.fallbackChestVelR.z += squish * chestAmp * vg;
      this.fallbackChestVelL.x += squish * 0.45 * chestAmp * vg;
      this.fallbackChestVelR.x -= squish * 0.45 * chestAmp * vg;
      this.chestImpactEnv = Math.min(1.6, this.chestImpactEnv + Math.abs(dv) * 0.42);
    }

    if (parts.ass) {
      const vg = this.lastHipVertexGuard;
      this.fallbackHipVelL.y += dv * 0.58 * hipAmp * vg;
      this.fallbackHipVelR.y += dv * 0.58 * hipAmp * vg;
      this.fallbackHipVelL.z += dv * 0.14 * hipAmp * vg;
      this.fallbackHipVelR.z += dv * 0.14 * hipAmp * vg;
      this.assWaveVelL += dv * 0.92 * hipAmp * assUpBoost * vg;
      this.assWaveVelR += dv * 0.92 * hipAmp * assUpBoost * vg;
      this.hipImpactEnv = Math.min(1.6, this.hipImpactEnv + Math.abs(dv) * 0.38);
    }

    if (parts.thighs) {
      this.thighVelL.y += dv * 0.42 * thighAmp;
      this.thighVelR.y += dv * 0.42 * thighAmp;
    }

    if (parts.belly) {
      this.bellyVel.y += dv * 0.34 * Math.min(chestAmp, hipAmp);
      this.bellyVel.z -= dv * 0.10 * Math.min(chestAmp, hipAmp);
    }

    for (const node of this.nodes) {
      if (node.kind === 'chest' && parts.boobs) {
        const w = node.boneWeight * this.lastChestAngleGuard;
        node.angVel.x -= dv * 8.4 * chestAmp * w;
        node.rippleVel.x -= dv * 7.2 * chestAmp * w;
        node.rippleVel.z += node.side * dv * 1.4 * chestAmp * w;
      } else if (node.kind === 'hip' && parts.ass) {
        const w = node.boneWeight * this.lastHipAngleGuard;
        node.angVel.x += dv * 7.6 * hipAmp * w;
        node.rippleVel.x += dv * 6.4 * hipAmp * w;
      } else if (node.kind === 'hair' && parts.hair) {
        node.angVel.x -= dv * 5.8 * swayAmp;
      } else if (node.kind === 'skirt' && parts.skirt) {
        node.angVel.x -= dv * 5.2 * swayAmp;
      }
    }
  }

  /**
   * Inject rotational 360° vertical pitch/flip inertia & centrifugal pull (driven by Free View 360°Y / XY Spin).
   */
  injectPitchSpinShake(angAccelX: number, angVelX: number, dt: number, config: JellyPhysicsConfig) {
    if (!config.enabled) return;
    const parts: JigglePartToggles = config.parts || DEFAULT_JIGGLE_PART_TOGGLES;
    const stepDt = Math.min(dt, 0.033);
    const clampedAcc = THREE.MathUtils.clamp(angAccelX, -135, 135);
    const clampedVel = THREE.MathUtils.clamp(angVelX, -26, 26);
    const tangDv = -clampedAcc * 0.021 * stepDt;
    const whipScale = THREE.MathUtils.clamp(config.centrifugalWhip ?? 1.0, 0.2, 2.5);
    const centDv = Math.min(0.42, clampedVel * clampedVel * 0.0017) * whipScale * stepDt * 5.5;

    if (Math.abs(tangDv) < 0.0004 && centDv < 0.0004) return;

    const chestAmp = Math.max(0.25, config.chestAmplitude);
    const hipAmp = Math.max(0.25, config.hipAmplitude);
    const thighAmp = Math.max(0.25, config.thighAmplitude ?? 1.0);
    const swayAmp = Math.max(0.1, config.hairSkirtSway);

    // Positive rotX pitches top forward (+Z): chest (+Y, +Z) lags up/back; butt (-Z) lags down/back
    if (parts.boobs) {
      const vg = this.lastChestVertexGuard;
      this.fallbackChestVelL.y += (tangDv * 0.44 + centDv * 0.22) * chestAmp * vg;
      this.fallbackChestVelR.y += (tangDv * 0.44 + centDv * 0.22) * chestAmp * vg;
      this.fallbackChestVelL.z += (-tangDv * 0.34 + centDv * 0.26) * chestAmp * vg;
      this.fallbackChestVelR.z += (-tangDv * 0.34 + centDv * 0.26) * chestAmp * vg;
      this.chestImpactEnv = Math.min(1.6, this.chestImpactEnv + Math.abs(tangDv) * 0.40);
    }

    if (parts.ass) {
      const vg = this.lastHipVertexGuard;
      this.fallbackHipVelL.y += (-tangDv * 0.42 - centDv * 0.18) * hipAmp * vg;
      this.fallbackHipVelR.y += (-tangDv * 0.42 - centDv * 0.18) * hipAmp * vg;
      this.fallbackHipVelL.z += (-tangDv * 0.28 - centDv * 0.24) * hipAmp * vg;
      this.fallbackHipVelR.z += (-tangDv * 0.28 - centDv * 0.24) * hipAmp * vg;
      this.assWaveVelL -= tangDv * 0.72 * hipAmp * vg;
      this.assWaveVelR -= tangDv * 0.72 * hipAmp * vg;
      this.hipImpactEnv = Math.min(1.6, this.hipImpactEnv + Math.abs(tangDv) * 0.36);
    }

    if (parts.thighs) {
      this.thighVelL.z += tangDv * 0.28 * thighAmp;
      this.thighVelR.z += tangDv * 0.28 * thighAmp;
    }

    if (parts.belly) {
      this.bellyVel.z += centDv * 0.18 * Math.min(chestAmp, hipAmp);
    }

    for (const node of this.nodes) {
      if (node.kind === 'chest' && parts.boobs) {
        const w = node.boneWeight * this.lastChestAngleGuard;
        node.angVel.x += (-tangDv * 8.0 - centDv * 2.4) * chestAmp * w;
        node.rippleVel.x += (-tangDv * 6.4 - centDv * 1.8) * chestAmp * w;
      } else if (node.kind === 'hip' && parts.ass) {
        const w = node.boneWeight * this.lastHipAngleGuard;
        node.angVel.x += (-tangDv * 7.0 + centDv * 2.0) * hipAmp * w;
        node.rippleVel.x += -tangDv * 5.8 * hipAmp * w;
      } else if (node.kind === 'hair' && parts.hair) {
        node.angVel.x += (-tangDv * 8.2 - centDv * 4.2) * swayAmp;
      } else if (node.kind === 'skirt' && parts.skirt) {
        node.angVel.x += (-tangDv * 7.2 + centDv * 3.8) * swayAmp;
      }
    }
  }

  update(
    dt: number,
    config: JellyPhysicsConfig,
    uniforms: JiggleShaderUniforms,
    modelHeight = 1.65,
    suppressTeleport = false,
    boobSizeScale = 1.0,
    assSizeScale = 1.0
  ) {
    const parts: JigglePartToggles = config.parts || DEFAULT_JIGGLE_PART_TOGGLES;

    if (!config.enabled) {
      uniforms.uUseVertexChest.value = 0;
      uniforms.uUseVertexHip.value = 0;
      uniforms.uUseVertexThigh.value = 0;
      uniforms.uUseVertexBelly.value = 0;
      uniforms.uChestOffsetL.value.set(0, 0, 0);
      uniforms.uChestOffsetR.value.set(0, 0, 0);
      uniforms.uHipOffsetL.value.set(0, 0, 0);
      uniforms.uHipOffsetR.value.set(0, 0, 0);
      uniforms.uAssUpWave.value.set(0, 0);
      uniforms.uThighOffsetL.value.set(0, 0, 0);
      uniforms.uThighOffsetR.value.set(0, 0, 0);
      uniforms.uBellyOffset.value.set(0, 0, 0);
      return;
    }

    // Keep soft-tissue vertex squish active on all models (100% boneless, subtle volume squish on boned)
    uniforms.uUseVertexChest.value = parts.boobs ? 1.0 : 0.0;
    uniforms.uUseVertexHip.value = parts.ass ? 1.0 : 0.0;
    uniforms.uUseVertexThigh.value = parts.thighs ? 1.0 : 0.0;
    uniforms.uUseVertexBelly.value = parts.belly ? 1.0 : 0.0;

    const clampedDt = Math.max(0.002, Math.min(dt, 0.033));
    const maxFreq = Math.max(config.chestFrequency, config.hipFrequency);
    const subSteps = clampedDt > 0.014 || maxFreq > 4.8 ? (clampedDt > 0.022 || maxFreq > 6.5 ? 5 : 4) : maxFreq > 3.2 ? 3 : 2;
    const h = clampedDt / subSteps;

    if (this.chestRefBone) {
      this.chestRefBone.matrixWorld.decompose(_chestWorldPos, _chestWorldQuat, _scratchScale);
    } else if (this.rootRef) {
      this.rootRef.matrixWorld.decompose(_rootPos, _chestWorldQuat, _scratchScale);
      _chestWorldPos.set(_rootPos.x, _rootPos.y + modelHeight * 0.72, _rootPos.z);
    }

    if (this.hipRefBone) {
      this.hipRefBone.matrixWorld.decompose(_hipWorldPos, _hipWorldQuat, _scratchScale);
    } else if (this.rootRef) {
      this.rootRef.matrixWorld.decompose(_rootPos, _hipWorldQuat, _scratchScale);
      _hipWorldPos.set(_rootPos.x, _rootPos.y + modelHeight * 0.50, _rootPos.z);
    }

    // Gimbal-free left/right thigh pitch & pelvic roll relative to rest quaternions (prevents ±π Euler branch flips)
    let thighPitchL = 0;
    let thighPitchR = 0;
    if (this.leftThighBone) {
      _qDelta.copy(this.restQuatThighL).invert().multiply(this.leftThighBone.quaternion);
      _scratchVec.set(0, -1, 0).applyQuaternion(_qDelta);
      thighPitchL = -Math.atan2(_scratchVec.z, -_scratchVec.y);
    }
    if (this.rightThighBone) {
      _qDelta.copy(this.restQuatThighR).invert().multiply(this.rightThighBone.quaternion);
      _scratchVec.set(0, -1, 0).applyQuaternion(_qDelta);
      thighPitchR = -Math.atan2(_scratchVec.z, -_scratchVec.y);
    }
    let hipRoll = 0;
    if (this.pelvisRotBone) {
      _qDelta.copy(this.restQuatPelvis).invert().multiply(this.pelvisRotBone.quaternion);
      _scratchVec.set(1, 0, 0).applyQuaternion(_qDelta);
      hipRoll = Math.atan2(_scratchVec.y, _scratchVec.x);
    }

    const teleportThresholdSq = (modelHeight * 0.20) * (modelHeight * 0.20);
    const isTeleport =
      !suppressTeleport &&
      this.initializedTracking &&
      (_chestWorldPos.distanceToSquared(this.prevChestWorld) > teleportThresholdSq ||
        _hipWorldPos.distanceToSquared(this.prevHipWorld) > teleportThresholdSq);

    this.lastEngineMode = config.engineMode;

    if (!this.initializedTracking || isTeleport) {
      this.prevChestWorld.copy(_chestWorldPos);
      this.prevHipWorld.copy(_hipWorldPos);
      this.prevChestQuat.copy(_chestWorldQuat);
      this.prevHipQuat.copy(_hipWorldQuat);
      this.smoothChestVel.set(0, 0, 0);
      this.smoothHipVel.set(0, 0, 0);
      this.smoothChestAngVel.set(0, 0, 0);
      this.smoothHipAngVel.set(0, 0, 0);
      this.localChestAccel.set(0, 0, 0);
      this.localHipAccel.set(0, 0, 0);
      this.localChestAngAccel.set(0, 0, 0);
      this.localHipAngAccel.set(0, 0, 0);
      this.fastChestVel.set(0, 0, 0);
      this.fastHipVel.set(0, 0, 0);
      this.fastChestAngVel.set(0, 0, 0);
      this.fastHipAngVel.set(0, 0, 0);
      this.fastChestAccel.set(0, 0, 0);
      this.fastHipAccel.set(0, 0, 0);
      this.fastLocalChestAngVel.set(0, 0, 0);
      this.fastLocalHipAngVel.set(0, 0, 0);
      this.fastHipRollVel = 0;
      this.chestImpactEnv = 0;
      this.hipImpactEnv = 0;
      this.prevRawChestAccel.set(0, 0, 0);
      this.prevRawHipAccel.set(0, 0, 0);
      this.prevThighPitchL = thighPitchL;
      this.prevThighPitchR = thighPitchR;
      this.smoothThighVelL = 0;
      this.smoothThighVelR = 0;
      this.smoothThighAccelL = 0;
      this.smoothThighAccelR = 0;
      this.prevHipRoll = hipRoll;
      this.smoothHipRollVel = 0;
      this.assWaveDispL = 0;
      this.assWaveVelL = 0;
      this.assWaveDispR = 0;
      this.assWaveVelR = 0;
      this.initializedTracking = true;
    }

    const invDt = 1 / clampedDt;
    // 2-pole low-pass filtering eliminates 30fps VMD frame discretization spikes & sharp walk cusps
    const velAlpha = 1 - Math.exp(-15 * clampedDt);
    const accAlpha = 1 - Math.exp(-12 * clampedDt);
    const hipAccAlpha = 1 - Math.exp(-14 * clampedDt);
    // High-bandwidth tracking for Jellypie so rapid 140+ BPM left/right dance swings stay crisp & reactive
    const fastVelAlpha = 1 - Math.exp(-32 * clampedDt);
    const fastAccAlpha = 1 - Math.exp(-26 * clampedDt);

    // --- Thigh & Pelvic Roll Stride Signals ---
    const rawThighVelL = THREE.MathUtils.clamp(wrapAngleDiff(thighPitchL, this.prevThighPitchL) * invDt, -10, 10);
    const rawThighVelR = THREE.MathUtils.clamp(wrapAngleDiff(thighPitchR, this.prevThighPitchR) * invDt, -10, 10);
    const prevSmoothVelL = this.smoothThighVelL;
    const prevSmoothVelR = this.smoothThighVelR;
    this.smoothThighVelL += (rawThighVelL - this.smoothThighVelL) * velAlpha;
    this.smoothThighVelR += (rawThighVelR - this.smoothThighVelR) * velAlpha;
    const rawThighAccL = THREE.MathUtils.clamp((this.smoothThighVelL - prevSmoothVelL) * invDt, -40, 40);
    const rawThighAccR = THREE.MathUtils.clamp((this.smoothThighVelR - prevSmoothVelR) * invDt, -40, 40);
    this.smoothThighAccelL += (rawThighAccL - this.smoothThighAccelL) * accAlpha;
    this.smoothThighAccelR += (rawThighAccR - this.smoothThighAccelR) * accAlpha;
    this.prevThighPitchL = thighPitchL;
    this.prevThighPitchR = thighPitchR;

    const rawHipRollVel = THREE.MathUtils.clamp(wrapAngleDiff(hipRoll, this.prevHipRoll) * invDt, -12, 12);
    this.smoothHipRollVel += (rawHipRollVel - this.smoothHipRollVel) * velAlpha;
    this.fastHipRollVel += (rawHipRollVel - this.fastHipRollVel) * fastVelAlpha;
    this.prevHipRoll = hipRoll;

    // --- Chest smooth + fast-dance linear & angular inertia ---
    _rawVel.subVectors(_chestWorldPos, this.prevChestWorld).multiplyScalar(invDt);
    _rawAccel.subVectors(_rawVel, this.smoothChestVel).multiplyScalar(invDt);
    this.smoothChestVel.lerp(_rawVel, velAlpha);
    // High-bandwidth fast-dance velocity/accel difference
    _scratchVec.subVectors(_rawVel, this.fastChestVel).multiplyScalar(invDt);
    this.fastChestVel.lerp(_rawVel, fastVelAlpha);
    this.prevChestWorld.copy(_chestWorldPos);

    // Soft-compress vertical step cusps so walks glide smoothly while keeping dance/drop impacts rich
    _rawAccel.y = Math.tanh(_rawAccel.y / 6.0) * 6.0;
    _rawAccel.clampLength(0, 24);
    _scratchVec.y = Math.tanh(_scratchVec.y / 6.0) * 6.0;
    _scratchVec.clampLength(0, 32);

    _invQuat.copy(this.prevChestQuat).invert();
    _deltaQuat.multiplyQuaternions(_chestWorldQuat, _invQuat);
    if (_deltaQuat.w < 0) _deltaQuat.set(-_deltaQuat.x, -_deltaQuat.y, -_deltaQuat.z, -_deltaQuat.w);
    _rawAngVel.set(_deltaQuat.x, _deltaQuat.y, _deltaQuat.z).multiplyScalar(2 * invDt);
    _rawAngAccel.subVectors(_rawAngVel, this.smoothChestAngVel).multiplyScalar(invDt);
    this.smoothChestAngVel.lerp(_rawAngVel, velAlpha);
    this.fastChestAngVel.lerp(_rawAngVel, fastVelAlpha);
    _rawAngAccel.clampLength(0, 60);
    this.prevChestQuat.copy(_chestWorldQuat);

    _invQuat.copy(_chestWorldQuat).invert();
    _rawAccel.applyQuaternion(_invQuat);
    _scratchVec.applyQuaternion(_invQuat);
    _rawAngAccel.applyQuaternion(_invQuat);
    this.localChestAngVel.copy(this.smoothChestAngVel).applyQuaternion(_invQuat);
    this.fastLocalChestAngVel.copy(this.fastChestAngVel).applyQuaternion(_invQuat);
    this.localChestAccel.lerp(_rawAccel, accAlpha);
    this.fastChestAccel.lerp(_scratchVec, fastAccAlpha);
    this.localChestAngAccel.lerp(_rawAngAccel, accAlpha);

    // Impact transient detector (detects sudden stops, beat slams, and reversals for ZZZ: Impact)
    const chestAccelSpike = Math.max(0, _rawAccel.length() - this.prevRawChestAccel.length() * 0.72);
    const chestReversal = _rawAccel.dot(this.prevRawChestAccel) < -6 ? 0.45 : 0;
    const chestImpactHit = Math.min(1.6, chestAccelSpike * 0.11 + chestReversal);
    this.chestImpactEnv = Math.max(this.chestImpactEnv * Math.exp(-13 * clampedDt), chestImpactHit);
    this.prevRawChestAccel.copy(_rawAccel);

    // Local gravity tilt vector on chest (creates natural sag/shift on dance leans)
    _localGrav.copy(_worldUp).applyQuaternion(_invQuat);

    // --- Hip / Pelvis smooth + fast-dance linear & angular inertia ---
    _rawVel.subVectors(_hipWorldPos, this.prevHipWorld).multiplyScalar(invDt);
    _rawAccel.subVectors(_rawVel, this.smoothHipVel).multiplyScalar(invDt);
    this.smoothHipVel.lerp(_rawVel, velAlpha);
    _scratchVec.subVectors(_rawVel, this.fastHipVel).multiplyScalar(invDt);
    this.fastHipVel.lerp(_rawVel, fastVelAlpha);
    this.prevHipWorld.copy(_hipWorldPos);
    _rawAccel.clampLength(0, 32);
    _scratchVec.clampLength(0, 38);

    _invQuat.copy(this.prevHipQuat).invert();
    _deltaQuat.multiplyQuaternions(_hipWorldQuat, _invQuat);
    if (_deltaQuat.w < 0) _deltaQuat.set(-_deltaQuat.x, -_deltaQuat.y, -_deltaQuat.z, -_deltaQuat.w);
    _rawAngVel.set(_deltaQuat.x, _deltaQuat.y, _deltaQuat.z).multiplyScalar(2 * invDt);
    _rawAngAccel.subVectors(_rawAngVel, this.smoothHipAngVel).multiplyScalar(invDt);
    this.smoothHipAngVel.lerp(_rawAngVel, velAlpha);
    this.fastHipAngVel.lerp(_rawAngVel, fastVelAlpha);
    _rawAngAccel.clampLength(0, 85);
    this.prevHipQuat.copy(_hipWorldQuat);

    _invQuat.copy(_hipWorldQuat).invert();
    _rawAccel.applyQuaternion(_invQuat);
    _scratchVec.applyQuaternion(_invQuat);
    _rawAngAccel.applyQuaternion(_invQuat);
    this.localHipAngVel.copy(this.smoothHipAngVel).applyQuaternion(_invQuat);
    this.fastLocalHipAngVel.copy(this.fastHipAngVel).applyQuaternion(_invQuat);
    this.localHipAccel.lerp(_rawAccel, hipAccAlpha);
    this.fastHipAccel.lerp(_scratchVec, fastAccAlpha);
    this.localHipAngAccel.lerp(_rawAngAccel, hipAccAlpha);

    const hipAccelSpike = Math.max(0, _rawAccel.length() - this.prevRawHipAccel.length() * 0.72);
    const hipReversal = _rawAccel.dot(this.prevRawHipAccel) < -8 ? 0.45 : 0;
    const hipImpactHit = Math.min(1.6, hipAccelSpike * 0.095 + hipReversal);
    this.hipImpactEnv = Math.max(this.hipImpactEnv * Math.exp(-13 * clampedDt), hipImpactHit);
    this.prevRawHipAccel.copy(_rawAccel);

    // --- 2 Dedicated Engine Mode Profiles (ZZZ: Impact & Jellypie) ---
    const activeMode = normalizeEngineMode(config.engineMode);
    this.lastEngineMode = activeMode;
    const isZZZ = activeMode === 'zzz_impact';
    const isJellypie = !isZZZ;

    const chestSoft = config.chestSoftness ?? config.jellySoftness ?? 1.65;
    const hipSoft = config.hipSoftness ?? config.jellySoftness ?? 1.65;
    const whipGain = config.centrifugalWhip ?? 1.25;
    const assUpBoost = THREE.MathUtils.clamp(config.assUpwardLift ?? 1.0, 0.0, 2.5);

    const chestStiffScale = isZZZ ? 1.42 : 0.74;
    const chestLatStiffScale = isJellypie ? 0.56 : chestStiffScale;
    const chestDampScale = isZZZ ? 1.18 : 0.64;
    const chestLatDampScale = isJellypie ? 0.52 : chestDampScale;

    const hipStiffScale = isZZZ ? 1.38 : 0.74;
    const hipLatStiffScale = isJellypie ? 0.58 : hipStiffScale;
    const hipDampScale = isZZZ ? 1.18 : 0.65;
    const hipLatDampScale = isJellypie ? 0.54 : hipDampScale;

    const effChestSize = Math.max(1.0, this.chestSizeRatio * Math.max(1.0, boobSizeScale));
    const effHipSize = Math.max(1.0, this.hipSizeRatio * Math.max(1.0, assSizeScale));
    const chestExcess = Math.max(0, effChestSize - 1.16);
    const hipExcess = Math.max(0, effHipSize - 1.16);

    const chestAngleGuard =
      chestExcess > 0 ? THREE.MathUtils.clamp(1 / Math.pow(effChestSize / 1.16, 0.72), 0.34, 1.0) : 1.0;
    const chestFreqGuard =
      chestExcess > 0 ? THREE.MathUtils.clamp(1 / Math.pow(effChestSize / 1.16, 0.24), 0.70, 1.0) : 1.0;
    const chestDampBoost =
      chestExcess > 0 ? THREE.MathUtils.clamp(1 + chestExcess * 0.32, 1.0, 1.65) : 1.0;
    const chestVertexGuard =
      chestExcess > 0
        ? this.hasChestBones
          ? THREE.MathUtils.clamp(1 - chestExcess * 0.65, 0.14, 1.0)
          : THREE.MathUtils.clamp(1 / Math.pow(effChestSize / 1.16, 0.24), 0.72, 1.0)
        : 1.0;

    const hipAngleGuard =
      hipExcess > 0 ? THREE.MathUtils.clamp(1 / Math.pow(effHipSize / 1.16, 0.68), 0.38, 1.0) : 1.0;
    const hipFreqGuard =
      hipExcess > 0 ? THREE.MathUtils.clamp(1 / Math.pow(effHipSize / 1.16, 0.22), 0.72, 1.0) : 1.0;
    const hipDampBoost =
      hipExcess > 0 ? THREE.MathUtils.clamp(1 + hipExcess * 0.30, 1.0, 1.60) : 1.0;
    const hipVertexGuard =
      hipExcess > 0
        ? this.hasHipBones
          ? THREE.MathUtils.clamp(1 - hipExcess * 0.65, 0.16, 1.0)
          : THREE.MathUtils.clamp(1 / Math.pow(effHipSize / 1.16, 0.22), 0.74, 1.0)
        : 1.0;

    this.lastChestAngleGuard = chestAngleGuard;
    this.lastHipAngleGuard = hipAngleGuard;
    this.lastChestVertexGuard = chestVertexGuard;
    this.lastHipVertexGuard = hipVertexGuard;

    const inversionDot = _localGrav.y;
    const isInverted = inversionDot < 0;
    const invGravMult = isInverted ? 0.45 : 1.0;
    const invDampBoost = isInverted ? 0.18 : 0.0;

    const omegaChest = Math.PI * 2 * config.chestFrequency * chestFreqGuard;
    const kChestX = omegaChest * omegaChest * chestStiffScale;
    const kChestLat = omegaChest * omegaChest * chestLatStiffScale;
    const cChestX = 2 * Math.min(0.85, config.chestDamping * chestDampBoost + invDampBoost) * omegaChest * chestDampScale;
    const cChestLat = 2 * Math.min(0.85, config.chestDamping * chestDampBoost + invDampBoost) * omegaChest * chestLatDampScale;

    const safeHipFreq = Math.min(4.5, config.hipFrequency) * hipFreqGuard;
    const safeHipDamping = Math.max(0.18, config.hipDamping * hipDampBoost);
    const omegaHip = Math.PI * 2 * safeHipFreq;
    const kHipX = omegaHip * omegaHip * hipStiffScale;
    const kHipLat = omegaHip * omegaHip * hipLatStiffScale;
    const cHipX = 2 * Math.min(0.85, safeHipDamping) * omegaHip * hipDampScale;
    const cHipLat = 2 * Math.min(0.85, safeHipDamping) * omegaHip * hipLatDampScale;

    const omegaChestRipple = omegaChest * (isZZZ ? 2.10 : 1.22);
    const kChestRipple = omegaChestRipple * omegaChestRipple;
    const cChestRipple =
      2 *
      Math.max(isZZZ ? 0.34 : 0.11, config.chestDamping * (isZZZ ? 2.05 : 0.78)) *
      omegaChestRipple;
    const chestCouplingK = kChestX * (isZZZ ? 0.78 : 0.55);

    const omegaHipRipple = omegaHip * (isZZZ ? 2.10 : 1.24);
    const kHipRipple = omegaHipRipple * omegaHipRipple;
    const cHipRipple =
      2 *
      Math.max(isZZZ ? 0.32 : 0.11, config.hipDamping * (isZZZ ? 2.05 : 0.78)) *
      omegaHipRipple;
    const hipCouplingK = kHipX * (isZZZ ? 0.72 : 0.52);

    const omegaSway = Math.PI * 2 * (isJellypie ? 1.65 : 2.20);
    const kSway = omegaSway * omegaSway;
    const cSway = 2 * (isJellypie ? 0.28 : 0.42) * omegaSway;

    const spinSpeedSq =
      this.smoothHipAngVel.x * this.smoothHipAngVel.x +
      this.smoothHipAngVel.y * this.smoothHipAngVel.y +
      this.smoothHipAngVel.z * this.smoothHipAngVel.z;

    const chestSpinSpeedSq =
      this.smoothChestAngVel.x * this.smoothChestAngVel.x +
      this.smoothChestAngVel.y * this.smoothChestAngVel.y +
      this.smoothChestAngVel.z * this.smoothChestAngVel.z;

    // Alternating stride phase signal (use fastHipRollVel in Jellypie for crisp fast-dance left/right swing)
    const activeHipRollVel = isJellypie ? this.fastHipRollVel : this.smoothHipRollVel;
    const thighAngleDiff = Math.tanh(wrapAngleDiff(thighPitchL, thighPitchR) / 0.65) * 0.65;
    const thighVelDiff = Math.tanh((this.smoothThighVelL - this.smoothThighVelR) / 3.2) * 3.2;
    const safeHipRoll = Math.tanh(hipRoll / 0.35) * 0.35;
    const safeHipRollVel = Math.tanh(activeHipRollVel / 2.6) * 2.6;

    // Jellypie high-sensitivity lateral/yaw dance drive (smoothly saturated so rapid left-right shakes glide cleanly)
    const fastChestLatAcc = Math.tanh(this.fastChestAccel.x / 16.0) * 16.0;
    const fastChestYawVel = Math.tanh(this.fastLocalChestAngVel.y / 6.5) * 6.5;
    const fastHipLatAcc = Math.tanh(this.fastHipAccel.x / 18.0) * 18.0;
    const fastHipYawVel = Math.tanh(this.fastLocalHipAngVel.y / 6.5) * 6.5;

    // Transient impact overdrive boost (strongest in ZZZ: Impact)
    const zzzChestBoost = isZZZ ? 1.0 + this.chestImpactEnv * 0.72 : 1.0;
    const zzzHipBoost = isZZZ ? 1.0 + this.hipImpactEnv * 0.68 : 1.0;

    let chestBoneAvgX = 0;
    let chestBoneAvgY = 0;
    let chestBoneAvgZ = 0;
    let chestBoneCount = 0;
    let hipBoneAvgX = 0;
    let hipBoneAvgY = 0;
    let hipBoneAvgZ = 0;
    let hipBoneCount = 0;

    // Ass Bottom-Then-Up Hip-Shake Momentum Wave Integration (Left & Right cheeks)
    if (parts.ass) {
      const activeLatAcc = isJellypie ? fastHipLatAcc : this.localHipAccel.x;
      const softVertAcc = Math.tanh(this.localHipAccel.y / 6.5) * 6.5;
      const shakeEnergy = Math.min(
        18,
        Math.abs(activeLatAcc) * 0.72 + Math.abs(fastHipYawVel) * 1.4 + Math.abs(safeHipRollVel) * 2.2
      );
      const gainFactor = Math.min(1.85, config.hipAmplitude * 0.85);
      const omegaWave = Math.PI * 2 * THREE.MathUtils.clamp(config.hipFrequency * 1.15, 1.4, 4.8);
      const kWave = omegaWave * omegaWave;
      const cWave = 2 * THREE.MathUtils.clamp(config.hipDamping * 0.95, 0.14, 0.55) * omegaWave;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        const sideKick = -side * (activeLatAcc * 0.62 + safeHipRollVel * 2.1 + safeHipRoll * 4.5);
        const drive = (sideKick + -softVertAcc * 0.95 - shakeEnergy * 0.16) * gainFactor;
        let d = sideIdx === 0 ? this.assWaveDispL : this.assWaveDispR;
        let v = sideIdx === 0 ? this.assWaveVelL : this.assWaveVelR;
        for (let s = 0; s < subSteps; s++) {
          const asym = d > 0 ? 0.72 : 1.48;
          const hard = Math.min(3.6, asym * (1 + 5.5 * d * d));
          const a = -kWave * d * hard - cWave * v + drive;
          v = THREE.MathUtils.clamp(v + a * h, -12, 12);
          d = THREE.MathUtils.clamp(d + v * h, -0.32, 0.48);
        }
        if (sideIdx === 0) {
          this.assWaveDispL = d;
          this.assWaveVelL = v;
        } else {
          this.assWaveDispR = d;
          this.assWaveVelR = v;
        }
      }
    } else {
      this.assWaveDispL = 0;
      this.assWaveVelL = 0;
      this.assWaveDispR = 0;
      this.assWaveVelR = 0;
    }

    for (const node of this.nodes) {
      if (node.kind === 'hair' || node.kind === 'skirt') {
        const enabled = node.kind === 'hair' ? parts.hair : parts.skirt;
        if (!enabled) {
          node.angle.set(0, 0, 0);
          node.angVel.set(0, 0, 0);
          node.bone.position.copy(node.restPos);
          continue;
        }
        const acc = node.kind === 'skirt' ? this.localHipAccel : this.localChestAccel;
        const fastLat = node.kind === 'skirt' ? fastHipLatAcc : fastChestLatAcc;
        const angAcc = node.kind === 'skirt' ? this.localHipAngAccel : this.localChestAngAccel;
        const gain = config.hairSkirtSway * (isJellypie ? 1.18 : 1.05);
        const maxSway = (node.kind === 'skirt' ? 0.22 : 0.16) * (isJellypie ? 1.15 : 1.0);
        const effLatX = isJellypie ? fastLat * 1.45 : acc.x;

        const torqueX = (acc.z * 1.8 + acc.y * 0.60 + angAcc.x * 0.30) * gain;
        const torqueY = (-effLatX * 1.6 - this.localChestAngVel.y * 1.2 + angAcc.y * 0.32) * gain;
        const torqueZ = (-effLatX * 2.0 - angAcc.z * 0.42) * gain;

        for (let s = 0; s < subSteps; s++) {
          const speed = node.angVel.length();
          const cEff = cSway + 0.10 * speed;
          const ax = -kSway * node.angle.x * (1 + 5 * node.angle.x * node.angle.x) - cEff * node.angVel.x + torqueX;
          const ay = -kSway * node.angle.y * (1 + 5 * node.angle.y * node.angle.y) - cEff * node.angVel.y + torqueY;
          const az = -kSway * node.angle.z * (1 + 5 * node.angle.z * node.angle.z) - cEff * node.angVel.z + torqueZ;
          node.angVel.x += ax * h;
          node.angVel.y += ay * h;
          node.angVel.z += az * h;
          node.angle.x += node.angVel.x * h;
          node.angle.y += node.angVel.y * h;
          node.angle.z += node.angVel.z * h;
        }

        node.bone.position.copy(node.restPos);
        _jiggleEuler.set(
          maxSway * Math.tanh(node.angle.x / maxSway),
          maxSway * 0.85 * Math.tanh(node.angle.y / (maxSway * 0.85)),
          maxSway * Math.tanh(node.angle.z / maxSway),
          'XYZ'
        );
        _jiggleQuat.setFromEuler(_jiggleEuler);
        node.bone.quaternion.multiply(_jiggleQuat);
        continue;
      }

      if (node.kind === 'head') {
        const enabled = parts.head;
        if (!enabled) {
          node.angle.set(0, 0, 0);
          node.angVel.set(0, 0, 0);
          node.bone.position.copy(node.restPos);
          continue;
        }
        const omegaPart = Math.PI * 2 * 2.5;
        const kPart = omegaPart * omegaPart;
        const cPart = 2 * 0.42 * omegaPart;
        const maxPart = 0.055;
        const driveGain = 0.30;

        const torqueX = (this.localChestAccel.z * 0.60 + this.localChestAngAccel.x * 0.22) * driveGain;
        const torqueY = (-this.localChestAccel.x * 0.55 - this.localChestAngVel.y * 1.2) * driveGain;
        const torqueZ = (-this.localChestAccel.x * 0.65 + (node.side !== 0 ? node.side * this.localChestAccel.y * 0.30 : 0)) * driveGain;

        for (let s = 0; s < subSteps; s++) {
          const ax = -kPart * node.angle.x - cPart * node.angVel.x + torqueX;
          const ay = -kPart * node.angle.y - cPart * node.angVel.y + torqueY;
          const az = -kPart * node.angle.z - cPart * node.angVel.z + torqueZ;
          node.angVel.x += ax * h;
          node.angVel.y += ay * h;
          node.angVel.z += az * h;
          node.angle.x += node.angVel.x * h;
          node.angle.y += node.angVel.y * h;
          node.angle.z += node.angVel.z * h;
        }

        node.bone.position.copy(node.restPos);
        _jiggleEuler.set(
          maxPart * Math.tanh(node.angle.x / maxPart),
          maxPart * Math.tanh(node.angle.y / maxPart),
          maxPart * Math.tanh(node.angle.z / maxPart),
          'XYZ'
        );
        _jiggleQuat.setFromEuler(_jiggleEuler);
        node.bone.quaternion.multiply(_jiggleQuat);
        continue;
      }

      if (node.kind === 'chest') {
        if (!parts.boobs) {
          node.angle.set(0, 0, 0);
          node.angVel.set(0, 0, 0);
          node.rippleAngle.set(0, 0, 0);
          node.rippleVel.set(0, 0, 0);
          node.bone.position.copy(node.restPos);
          continue;
        }

        const gain = config.chestAmplitude;
        const nodeScale = node.boneWeight * chestAngleGuard;
        const effGain = Math.min(2.6, gain * (isZZZ ? 1.12 : 1.08)) * nodeScale;
        const gravScale = isJellypie ? 1.32 : 0.90;
        const eqPitch = config.gravity * gravScale * (0.042 + _localGrav.z * 0.048) * effGain;
        const eqRoll = config.gravity * gravScale * _localGrav.x * 0.042 * effGain;
        const side = node.side; // -1 Left (+X), 1 Right (-X)

        // Drive inputs: Jellypie feeds high-bandwidth fast-dance lateral & yaw signals!
        const latAccX = isJellypie ? fastChestLatAcc : this.localChestAccel.x;
        const yawVelY = isJellypie ? fastChestYawVel : this.localChestAngVel.y;

        const lagMultiplier = isZZZ ? 1.35 * zzzChestBoost : 1.22 * zzzChestBoost;
        const lagAngX = (-this.localChestAngVel.x * 1.45 - this.localChestAngAccel.x * 0.75 - side * this.localChestAngAccel.z * 0.55) * lagMultiplier;
        const lagAngY = (-yawVelY * (isJellypie ? 4.2 : 2.6) - this.localChestAngAccel.y * (isJellypie ? 1.45 : 1.15)) * lagMultiplier;
        const lagAngZ = (-this.localChestAngVel.z * 1.65 - this.localChestAngAccel.z * 0.85) * lagMultiplier;

        let torqueX =
          (this.localChestAccel.y * (isZZZ ? 4.4 : 3.2) * zzzChestBoost +
            this.localChestAccel.z * (isZZZ ? 5.2 : 4.3) * zzzChestBoost +
            lagAngX) *
          effGain;

        const latDriveMult = (isJellypie ? 8.4 : 5.2) * zzzChestBoost;
        const lateralYaw = -latAccX * latDriveMult + lagAngY;
        const dropSpreadY = Math.max(0, -this.localChestAccel.y) * (isJellypie ? 0.95 : 1.15) * (side !== 0 ? -side : 0);
        let torqueY = (lateralYaw + dropSpreadY) * effGain;

        const latRollMult = (isJellypie ? 5.4 : 3.2) * zzzChestBoost;
        const lateralRoll = side !== 0 ? side * latAccX * latRollMult : 0;
        const bounceRoll = side !== 0 ? side * Math.abs(this.localChestAccel.y) * (isJellypie ? 0.75 : 0.85) : 0;
        let torqueZ = (lateralRoll + bounceRoll + lagAngZ) * effGain;

        const whipLatMult = isJellypie ? 1.45 : 0.85;
        const centrifugalPitch = -Math.min(22, chestSpinSpeedSq) * 0.036 * whipGain * (isZZZ ? 0.85 : 1.0) * nodeScale;
        const centrifugalRoll =
          (side !== 0 ? side * Math.min(22, chestSpinSpeedSq) * 0.048 : 0) * whipGain * whipLatMult * nodeScale;
        torqueX += centrifugalPitch;
        torqueZ += centrifugalRoll;

        // Soft cleavage collision boundary so L/R never intersect across center sternum (tighter on large busts)
        const cleavageLimit = Math.min(0.045 * this.chestHalfX, 0.035 * chestAngleGuard);
        if (side === -1 && node.angle.y < -cleavageLimit) {
          torqueY += (-node.angle.y - cleavageLimit) * 38.0;
        } else if (side === 1 && node.angle.y > cleavageLimit) {
          torqueY -= (node.angle.y - cleavageLimit) * 38.0;
        }

        const upStiff = isZZZ ? 1.75 : 1.15;
        const downGive = isZZZ ? 0.88 : 0.68;

        for (let s = 0; s < subSteps; s++) {
          const speed = node.angVel.length();
          const speedDrag = isZZZ ? 0.42 : 0.10;
          const cEffX = cChestX + speedDrag * speed;
          const cEffLat = cChestLat + (isJellypie ? 0.08 : speedDrag) * speed;

          const deltaX = node.angle.x - eqPitch;
          const deltaZ = node.angle.z - eqRoll;

          const asymX = deltaX < 0 ? upStiff : downGive;
          const nonlinX = isZZZ ? 11.0 : 3.5;
          const nonlinLat = isZZZ ? 10.5 : 2.8;

          const hardX = Math.min(5.0, asymX * (1 + nonlinX * deltaX * deltaX));
          const hardY = Math.min(5.0, 1 + nonlinLat * node.angle.y * node.angle.y);
          const hardZ = Math.min(5.0, 1 + nonlinLat * deltaZ * deltaZ);

          const ax = -kChestX * deltaX * hardX - cEffX * node.angVel.x + torqueX;
          const ay = -kChestLat * node.angle.y * hardY - cEffLat * node.angVel.y + torqueY;
          const az = -kChestLat * deltaZ * hardZ - cEffLat * node.angVel.z + torqueZ;

          node.angVel.x = THREE.MathUtils.clamp(node.angVel.x + ax * h, -22, 22);
          node.angVel.y = THREE.MathUtils.clamp(node.angVel.y + ay * h, -22, 22);
          node.angVel.z = THREE.MathUtils.clamp(node.angVel.z + az * h, -22, 22);
          node.angle.x = THREE.MathUtils.clamp(node.angle.x + node.angVel.x * h, -1.1, 1.1);
          node.angle.y = THREE.MathUtils.clamp(node.angle.y + node.angVel.y * h, -0.95, 0.95);
          node.angle.z = THREE.MathUtils.clamp(node.angle.z + node.angVel.z * h, -0.95, 0.95);

          const ripGainY = isJellypie ? 1.85 : 1.15;
          const ripGainZ = isJellypie ? 1.45 : 0.85;
          const ripDrag = isZZZ ? 3.2 : 1.6;

          const driveRipX = (this.localChestAccel.y * 0.78 + this.localChestAccel.z * 0.95) * nodeScale - node.angVel.x * ripDrag;
          const driveRipY = -latAccX * ripGainY * nodeScale - node.angVel.y * ripDrag;
          const driveRipZ = (side !== 0 ? side * latAccX * ripGainZ * nodeScale : 0) - node.angVel.z * ripDrag;

          const ripAx = -kChestRipple * node.rippleAngle.x - cChestRipple * node.rippleVel.x - chestCouplingK * (node.rippleAngle.x - deltaX) + driveRipX;
          const ripAy = -kChestRipple * node.rippleAngle.y - cChestRipple * node.rippleVel.y - chestCouplingK * (node.rippleAngle.y - node.angle.y) + driveRipY;
          const ripAz = -kChestRipple * node.rippleAngle.z - cChestRipple * node.rippleVel.z - chestCouplingK * (node.rippleAngle.z - deltaZ) + driveRipZ;

          node.rippleVel.x = THREE.MathUtils.clamp(node.rippleVel.x + ripAx * h, -20, 20);
          node.rippleVel.y = THREE.MathUtils.clamp(node.rippleVel.y + ripAy * h, -20, 20);
          node.rippleVel.z = THREE.MathUtils.clamp(node.rippleVel.z + ripAz * h, -20, 20);
          node.rippleAngle.x = THREE.MathUtils.clamp(node.rippleAngle.x + node.rippleVel.x * h, -0.85, 0.85);
          node.rippleAngle.y = THREE.MathUtils.clamp(node.rippleAngle.y + node.rippleVel.y * h, -0.75, 0.75);
          node.rippleAngle.z = THREE.MathUtils.clamp(node.rippleAngle.z + node.rippleVel.z * h, -0.75, 0.75);
        }

        if (!Number.isFinite(node.angle.x) || !Number.isFinite(node.angle.y) || !Number.isFinite(node.angle.z)) {
          node.angle.set(0, 0, 0);
          node.angVel.set(0, 0, 0);
          node.rippleAngle.set(0, 0, 0);
          node.rippleVel.set(0, 0, 0);
        }

        const maxAngle = Math.max(0.025, (isZZZ ? 0.36 : 0.44) * nodeScale);
        const yawCap = maxAngle * (isJellypie ? 1.05 : 0.74);
        const rollCap = maxAngle * (isJellypie ? 0.92 : 0.60);

        let totalX = node.angle.x;
        let totalY = node.angle.y;
        let totalZ = node.angle.z;
        if (isZZZ) {
          totalX += node.rippleAngle.x * (chestSoft * 0.36);
          totalY += node.rippleAngle.y * (chestSoft * 0.32);
          totalZ += node.rippleAngle.z * (chestSoft * 0.28);
        } else {
          totalX += node.rippleAngle.x * (chestSoft * 0.48);
          totalY += node.rippleAngle.y * (chestSoft * 0.72);
          totalZ += node.rippleAngle.z * (chestSoft * 0.66);
        }

        _jiggleEuler.set(
          maxAngle * Math.tanh(totalX / maxAngle),
          yawCap * Math.tanh(totalY / yawCap),
          rollCap * Math.tanh(totalZ / rollCap),
          'XYZ'
        );
        _jiggleQuat.setFromEuler(_jiggleEuler);
        this.applySoftBodyTransform(node, _jiggleQuat);

        chestBoneAvgX += isJellypie ? node.rippleAngle.y * 0.7 + node.rippleAngle.x * 0.5 : node.rippleAngle.x;
        chestBoneAvgY += node.rippleAngle.y;
        chestBoneAvgZ += node.rippleAngle.z;
        chestBoneCount++;
        continue;
      }

      // HIP / GLUTES: Biomechanical Left-Up / Right-Down stride & hip sway + mode-authentic wave
      if (!parts.ass) {
        node.angle.set(0, 0, 0);
        node.angVel.set(0, 0, 0);
        node.rippleAngle.set(0, 0, 0);
        node.rippleVel.set(0, 0, 0);
        node.bone.position.copy(node.restPos);
        continue;
      }

      const gain = config.hipAmplitude;
      const hipNodeScale = node.boneWeight * hipAngleGuard;
      const effGain = Math.min(2.40, gain * (isZZZ ? 0.96 : 0.98)) * hipNodeScale;
      const hipGravScale = isJellypie ? 1.25 : 0.90;
      const eqPitch = -config.gravity * hipGravScale * 0.036 * effGain;

      const acc = this.localHipAccel;
      const angAcc = this.localHipAngAccel;
      const angVel = isJellypie ? this.fastLocalHipAngVel : this.localHipAngVel;
      const side = node.side; // -1 for Left, 1 for Right, 0 for Center

      const hipLatAccX = isJellypie ? fastHipLatAcc : acc.x;
      const hipYawVelY = isJellypie ? fastHipYawVel : angVel.y;

      const myThighVel = Math.tanh((side < 0 ? this.smoothThighVelL : side > 0 ? this.smoothThighVelR : 0) / 3.2) * 3.2;
      const myThighAcc = Math.tanh((side < 0 ? this.smoothThighAccelL : side > 0 ? this.smoothThighAccelR : 0) / 14.0) * 14.0;
      const strideLatBoost = isJellypie ? 1.25 : 1.10;
      const walkAlternatingPitch =
        side !== 0
          ? side *
              (thighVelDiff * (isZZZ ? 2.8 : 2.2) +
                safeHipRollVel * (isZZZ ? 3.6 : 4.0) +
                thighAngleDiff * (isZZZ ? 9.2 : 7.8) +
                safeHipRoll * (isZZZ ? 10.8 : 9.2)) +
            myThighVel * 1.1 -
            myThighAcc * 0.10
          : 0;
      const walkAlternatingRoll =
        side !== 0
          ? -side * (safeHipRollVel * (isJellypie ? 3.4 : 2.5) + thighVelDiff * 1.4 + safeHipRoll * 6.8) * strideLatBoost
          : 0;

      // Smoothly capped vertical & sagittal drive so Ass Bounce looks heavy & cohesive without snapping or inverting
      const softHipAccY = Math.tanh(acc.y / 6.5) * 6.5;
      const assWaveSide =
        side < 0
          ? this.assWaveDispL
          : side > 0
          ? this.assWaveDispR
          : (this.assWaveDispL + this.assWaveDispR) * 0.5;
      let torqueX =
        (-softHipAccY * (isZZZ ? 6.6 : 5.5) * zzzHipBoost +
          acc.z * (isZZZ ? 5.2 : 4.6) * zzzHipBoost -
          angAcc.x * 1.3 -
          angVel.x * 1.8 +
          walkAlternatingPitch +
          assWaveSide * 14.0 * assUpBoost) *
        effGain;

      const hipLatMult = (isJellypie ? 7.6 : 4.6) * zzzHipBoost;
      const lateralYaw = -hipLatAccX * hipLatMult + angAcc.y * 0.9 - hipYawVelY * (isJellypie ? 2.8 : 1.8);
      const verticalSpreadY = Math.max(0, -softHipAccY) * 1.35 * side;
      let torqueY = (lateralYaw + verticalSpreadY) * effGain;

      const hipRollMult = (isJellypie ? 4.6 : 2.5) * zzzHipBoost;
      const lateralRoll = side !== 0 ? -side * hipLatAccX * hipRollMult : 0;
      const bounceRoll = side !== 0 ? -side * Math.abs(softHipAccY) * 0.95 : 0;
      const pelvicRoll = -angAcc.z * 0.7 + walkAlternatingRoll;
      let torqueZ = (lateralRoll + bounceRoll + pelvicRoll) * effGain;

      const whipLatMult = isJellypie ? 1.40 : 0.85;
      const centrifugalPitch = -Math.min(18, spinSpeedSq) * 0.032 * whipGain * hipNodeScale;
      const centrifugalRoll = (side !== 0 ? -side * Math.min(18, spinSpeedSq) * 0.042 : 0) * whipGain * whipLatMult * hipNodeScale;
      torqueX += centrifugalPitch;
      torqueZ += centrifugalRoll;

      const cleftLimit = 0.04 * hipAngleGuard;
      if (side === -1 && node.angle.y > cleftLimit) {
        torqueY -= (node.angle.y - cleftLimit) * 38.0;
      } else if (side === 1 && node.angle.y < -cleftLimit) {
        torqueY -= (node.angle.y + cleftLimit) * 38.0;
      }

      const hipUpStiff = isZZZ ? 1.35 : 1.12;
      const hipDownGive = isZZZ ? 0.90 : 0.76;

      for (let s = 0; s < subSteps; s++) {
        const speed = node.angVel.length();
        const speedDrag = isZZZ ? 0.42 : 0.11;
        const cEffX = cHipX + speedDrag * speed;
        const cEffLat = cHipLat + (isJellypie ? 0.09 : speedDrag) * speed;

        const deltaX = node.angle.x - eqPitch;
        const asymHipX = deltaX > 0 ? hipUpStiff : hipDownGive;
        const nonlinX = isZZZ ? 9.2 : 4.0;
        const nonlinLat = isZZZ ? 9.2 : 3.2;
        const hardX = Math.min(4.5, asymHipX * (1 + nonlinX * deltaX * deltaX));
        const hardY = Math.min(4.5, 1 + nonlinLat * node.angle.y * node.angle.y);
        const hardZ = Math.min(4.5, 1 + nonlinLat * node.angle.z * node.angle.z);

        const ax = -kHipX * deltaX * hardX - cEffX * node.angVel.x + torqueX;
        const ay = -kHipLat * node.angle.y * hardY - cEffLat * node.angVel.y + torqueY;
        const az = -kHipLat * node.angle.z * hardZ - cEffLat * node.angVel.z + torqueZ;

        node.angVel.x = THREE.MathUtils.clamp(node.angVel.x + ax * h, -24, 24);
        node.angVel.y = THREE.MathUtils.clamp(node.angVel.y + ay * h, -24, 24);
        node.angVel.z = THREE.MathUtils.clamp(node.angVel.z + az * h, -24, 24);
        node.angle.x = THREE.MathUtils.clamp(node.angle.x + node.angVel.x * h, -1.2, 1.2);
        node.angle.y = THREE.MathUtils.clamp(node.angle.y + node.angVel.y * h, -1.0, 1.0);
        node.angle.z = THREE.MathUtils.clamp(node.angle.z + node.angVel.z * h, -1.0, 1.0);

        const hipGuardLimit = 0.62 * hipAngleGuard;
        if (Math.abs(node.angle.x) > hipGuardLimit * 0.70) {
          const over = Math.abs(node.angle.x) - hipGuardLimit * 0.70;
          node.angle.x = Math.sign(node.angle.x) * (hipGuardLimit * 0.70 + over * 0.35);
        }

        const ripDrag = isZZZ ? 3.1 : 1.6;
        const driveRipX = -softHipAccY * 0.75 + acc.z * 0.65 - node.angVel.x * ripDrag + walkAlternatingPitch * 0.11 + assWaveSide * 5.2 * assUpBoost;
        const driveRipY = -hipLatAccX * (isJellypie ? 1.55 : 0.92) - node.angVel.y * ripDrag;
        const driveRipZ = walkAlternatingRoll * (isJellypie ? 0.15 : 0.11) - node.angVel.z * ripDrag;

        const ripAx = -kHipRipple * node.rippleAngle.x - cHipRipple * node.rippleVel.x - hipCouplingK * (node.rippleAngle.x - deltaX) + driveRipX;
        const ripAy = -kHipRipple * node.rippleAngle.y - cHipRipple * node.rippleVel.y - hipCouplingK * (node.rippleAngle.y - node.angle.y) + driveRipY;
        const ripAz = -kHipRipple * node.rippleAngle.z - cHipRipple * node.rippleVel.z - hipCouplingK * (node.rippleAngle.z - node.angle.z) + driveRipZ;

        node.rippleVel.x = THREE.MathUtils.clamp(node.rippleVel.x + ripAx * h, -24, 24);
        node.rippleVel.y = THREE.MathUtils.clamp(node.rippleVel.y + ripAy * h, -24, 24);
        node.rippleVel.z = THREE.MathUtils.clamp(node.rippleVel.z + ripAz * h, -24, 24);
        node.rippleAngle.x = THREE.MathUtils.clamp(node.rippleAngle.x + node.rippleVel.x * h, -0.9, 0.9);
        node.rippleAngle.y = THREE.MathUtils.clamp(node.rippleAngle.y + node.rippleVel.y * h, -0.8, 0.8);
        node.rippleAngle.z = THREE.MathUtils.clamp(node.rippleAngle.z + node.rippleVel.z * h, -0.8, 0.8);
      }

      if (!Number.isFinite(node.angle.x) || !Number.isFinite(node.angle.y) || !Number.isFinite(node.angle.z)) {
        node.angle.set(0, 0, 0);
        node.angVel.set(0, 0, 0);
        node.rippleAngle.set(0, 0, 0);
        node.rippleVel.set(0, 0, 0);
      }

      const maxAngle = Math.max(0.025, (isZZZ ? 0.28 : 0.34) * hipNodeScale);
      const yawCap = maxAngle * (isJellypie ? 1.05 : 0.74);
      const rollCap = maxAngle * (isJellypie ? 0.90 : 0.64);

      let totalX = node.angle.x;
      let totalY = node.angle.y;
      let totalZ = node.angle.z;
      if (isZZZ) {
        totalX += node.rippleAngle.x * (hipSoft * 0.28) * hipNodeScale;
        totalY += node.rippleAngle.y * (hipSoft * 0.25) * hipNodeScale;
        totalZ += node.rippleAngle.z * (hipSoft * 0.22) * hipNodeScale;
      } else {
        totalX += node.rippleAngle.x * (hipSoft * 0.38) * hipNodeScale;
        totalY += node.rippleAngle.y * (hipSoft * 0.58) * hipNodeScale;
        totalZ += node.rippleAngle.z * (hipSoft * 0.52) * hipNodeScale;
      }

      _jiggleEuler.set(
        maxAngle * Math.tanh(totalX / maxAngle),
        yawCap * Math.tanh(totalY / yawCap),
        rollCap * Math.tanh(totalZ / rollCap),
        'XYZ'
      );
      _jiggleQuat.setFromEuler(_jiggleEuler);
      this.applySoftBodyTransform(node, _jiggleQuat);

      hipBoneAvgX += node.rippleAngle.x;
      hipBoneAvgY += node.rippleAngle.y;
      hipBoneAvgZ += node.rippleAngle.z;
      hipBoneCount++;
    }

    // 2. Bilateral Gaussian Vertex Soft-Body Springs:
    // Full displacement on boneless PMX; volume-preserving squishy bulge on boned models!
    if (parts.boobs) {
      const modeVertexGain = isZZZ ? 1.32 * zzzChestBoost : 1.25 * zzzChestBoost;
      const latVertexMult = isJellypie ? 1.75 : 1.0;
      const fGain = config.chestAmplitude * (this.hasChestBones ? 0.38 : 0.95) * modeVertexGain * chestVertexGuard;
      const chestVertexLatX = isJellypie ? fastChestLatAcc : this.localChestAccel.x;
      const chestVertexYawY = isJellypie ? fastChestYawVel : this.localChestAngVel.y;

      const baseFx = (-chestVertexLatX * 0.48 * latVertexMult + chestVertexYawY * 0.28 * latVertexMult) * fGain;
      const baseFy = (-this.localChestAccel.y * 0.38 + this.localChestAngVel.x * 0.24) * fGain;
      const baseFz = (-this.localChestAccel.z * 0.52 - this.localChestAngVel.x * 0.22) * fGain;

      const maxChestDisp =
        modelHeight * (this.hasChestBones ? 0.013 : 0.026) * (isJellypie ? 1.25 : 1.15) * chestVertexGuard;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const disp = sideIdx === 0 ? this.fallbackChestDispL : this.fallbackChestDispR;
        const vel = sideIdx === 0 ? this.fallbackChestVelL : this.fallbackChestVelR;
        const sideSign = sideIdx === 0 ? -1 : 1;
        const rippleSquish = chestBoneCount > 0 ? (chestBoneAvgX / chestBoneCount) * 0.015 * chestSoft : 0;
        const rippleLat = chestBoneCount > 0 ? (chestBoneAvgY / chestBoneCount) * 0.014 * chestSoft : 0;
        const fxDrive = baseFx + sideSign * this.localChestAngVel.z * 0.18 * fGain - sideSign * rippleSquish * 8.0 + (isJellypie ? rippleLat * 12.0 : 0);
        const fyDrive = baseFy - sideSign * this.localChestAngVel.z * 0.18 * fGain;
        const fzDrive = baseFz + Math.abs(rippleSquish) * (isZZZ ? 9.5 : 6.0);
        for (let s = 0; s < subSteps; s++) {
          const cEff = cChestX + (isZZZ ? 0.38 : 0.14) * vel.length();
          const cEffLat = cChestLat + (isJellypie ? 0.09 : 0.14) * vel.length();
          const fx = -kChestLat * disp.x * (1 + 22 * disp.x * disp.x) - cEffLat * vel.x + fxDrive;
          const fy = -kChestX * disp.y * (1 + 26 * disp.y * disp.y) - cEff * vel.y + fyDrive;
          const fz = -kChestX * disp.z * (1 + 26 * disp.z * disp.z) - cEff * vel.z + fzDrive;
          vel.x += fx * h; vel.y += fy * h; vel.z += fz * h;
          vel.clampLength(0, 4.5);
          disp.x += vel.x * h; disp.y += vel.y * h; disp.z += vel.z * h;
        }
        disp.clampLength(0, maxChestDisp);
      }
      uniforms.uChestOffsetL.value.copy(this.fallbackChestDispL);
      uniforms.uChestOffsetR.value.copy(this.fallbackChestDispR);
    } else {
      uniforms.uChestOffsetL.value.set(0, 0, 0);
      uniforms.uChestOffsetR.value.set(0, 0, 0);
    }

    // 3. Bilateral Gaussian Vertex Soft-Body Springs for Glutes (Left-Up / Right-Down + Cheek Squish)
    if (parts.ass) {
      const modeVertexGain = isZZZ ? 1.28 * zzzHipBoost : 1.22 * zzzHipBoost;
      const latVertexMult = isJellypie ? 1.65 : 1.0;
      const hGain = config.hipAmplitude * (this.hasHipBones ? 0.24 : 0.82) * modeVertexGain * hipVertexGuard;
      const softVertexHipY = Math.tanh(this.localHipAccel.y / 7.0) * 7.0;
      const softVertexHipZ = Math.tanh(this.localHipAccel.z / 7.5) * 7.5;
      const softVertexHipX = Math.tanh((isJellypie ? fastHipLatAcc : this.localHipAccel.x) / 9.5) * 9.5;

      const maxHipDisp =
        modelHeight * (this.hasHipBones ? 0.011 : 0.028) * (isJellypie ? 1.20 : 1.12) * hipVertexGuard;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const disp = sideIdx === 0 ? this.fallbackHipDispL : this.fallbackHipDispR;
        const vel = sideIdx === 0 ? this.fallbackHipVelL : this.fallbackHipVelR;
        const side = sideIdx === 0 ? -1 : 1;
        const walkShiftY = side * (thighVelDiff * 0.30 + safeHipRollVel * 0.42 + thighAngleDiff * 1.05);
        const rippleSquish = hipBoneCount > 0 ? (hipBoneAvgX / hipBoneCount) * 0.012 * hipSoft : 0;
        const rippleLat = hipBoneCount > 0 ? (hipBoneAvgY / hipBoneCount) * 0.012 * hipSoft : 0;
        const fxDrive =
          (-softVertexHipX * 0.72 * latVertexMult +
            (isJellypie ? fastHipYawVel : this.localHipAngVel.y) * 0.30 * latVertexMult -
            side * rippleSquish * 4.8 +
            (isJellypie ? rippleLat * 10.0 : 0)) *
          hGain;
        const assWaveSide = sideIdx === 0 ? this.assWaveDispL : this.assWaveDispR;
        const fyDrive = (-softVertexHipY * 0.78 - this.localHipAngAccel.x * 0.18 + walkShiftY + assWaveSide * 1.40 * assUpBoost) * hGain;
        const fzDrive = (-softVertexHipZ * 0.78 + this.localHipAngAccel.x * 0.16 + side * this.localHipAngVel.y * 0.22) * hGain;

        for (let s = 0; s < subSteps; s++) {
          const cEff = cHipX + (isZZZ ? 0.38 : 0.16) * vel.length();
          const cEffLat = cHipLat + (isJellypie ? 0.10 : 0.16) * vel.length();
          const hx = Math.min(4.0, 1 + 16 * disp.x * disp.x);
          const hy = Math.min(4.0, 1 + 18 * disp.y * disp.y);
          const hz = Math.min(4.0, 1 + 18 * disp.z * disp.z);
          const fx = -kHipLat * disp.x * hx - cEffLat * vel.x + fxDrive;
          const fy = -kHipX * disp.y * hy - cEff * vel.y + fyDrive;
          const fz = -kHipX * disp.z * hz - cEff * vel.z + fzDrive;
          vel.x += fx * h; vel.y += fy * h; vel.z += fz * h;
          vel.clampLength(0, 4.5);
          disp.x += vel.x * h; disp.y += vel.y * h; disp.z += vel.z * h;
        }
        disp.clampLength(0, maxHipDisp);
      }
      uniforms.uHipOffsetL.value.copy(this.fallbackHipDispL);
      uniforms.uHipOffsetR.value.copy(this.fallbackHipDispR);
      const hScale = Math.max(0.25, modelHeight / 1.66);
      const waveGuard = this.hasHipBones ? hipVertexGuard : Math.max(0.62, hipVertexGuard);
      const waveUnit = 0.068 * hScale * assUpBoost * Math.min(1.6, config.hipAmplitude * 0.78) * waveGuard;
      uniforms.uAssUpWave.value.set(
        THREE.MathUtils.clamp(this.assWaveDispL * waveUnit, -0.028 * hScale * waveGuard, 0.044 * hScale * waveGuard),
        THREE.MathUtils.clamp(this.assWaveDispR * waveUnit, -0.028 * hScale * waveGuard, 0.044 * hScale * waveGuard)
      );
    } else {
      uniforms.uHipOffsetL.value.set(0, 0, 0);
      uniforms.uHipOffsetR.value.set(0, 0, 0);
      uniforms.uAssUpWave.value.set(0, 0);
    }

    // 4. Dedicated Thigh Soft-Flesh Jiggle (independent Left & Right legs)
    if (parts.thighs) {
      const tGain = (config.thighAmplitude ?? 1.20) * (isZZZ ? 0.92 : 0.88);
      const omegaThigh = Math.PI * 2 * (isZZZ ? 2.65 : 1.95);
      const kThigh = omegaThigh * omegaThigh;
      const cThigh = 2 * (isZZZ ? 0.24 : 0.13) * omegaThigh;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const disp = sideIdx === 0 ? this.thighDispL : this.thighDispR;
        const vel = sideIdx === 0 ? this.thighVelL : this.thighVelR;
        const side = sideIdx === 0 ? -1 : 1;
        const myThighAcc = sideIdx === 0 ? this.smoothThighAccelL : this.smoothThighAccelR;
        const myThighVel = sideIdx === 0 ? this.smoothThighVelL : this.smoothThighVelR;
        const thighLatAcc = isJellypie ? fastHipLatAcc * 1.45 : this.localHipAccel.x;

        const fxDrive = (-thighLatAcc * 0.48 - side * Math.abs(myThighAcc) * 0.06) * tGain;
        const fyDrive = (-this.localHipAccel.y * 0.50 - myThighAcc * 0.10) * tGain;
        const fzDrive = (-this.localHipAccel.z * 0.45 - myThighVel * 0.25) * tGain;

        for (let s = 0; s < subSteps; s++) {
          const cEff = cThigh + 0.14 * vel.length();
          const fx = -kThigh * disp.x * (1 + 28 * disp.x * disp.x) - cEff * vel.x + fxDrive;
          const fy = -kThigh * disp.y * (1 + 28 * disp.y * disp.y) - cEff * vel.y + fyDrive;
          const fz = -kThigh * disp.z * (1 + 28 * disp.z * disp.z) - cEff * vel.z + fzDrive;
          vel.x += fx * h; vel.y += fy * h; vel.z += fz * h;
          disp.x += vel.x * h; disp.y += vel.y * h; disp.z += vel.z * h;
        }
        disp.clampLength(0, modelHeight * 0.018);
      }
      uniforms.uThighOffsetL.value.copy(this.thighDispL);
      uniforms.uThighOffsetR.value.copy(this.thighDispR);
    } else {
      uniforms.uThighOffsetL.value.set(0, 0, 0);
      uniforms.uThighOffsetR.value.set(0, 0, 0);
    }

    // 5. Dedicated Belly / Waist Soft-Tissue Jiggle
    if (parts.belly) {
      const bGain = Math.min(2.0, (config.chestAmplitude + config.hipAmplitude) * 0.32);
      const omegaBelly = Math.PI * 2 * (isZZZ ? 2.50 : 1.85);
      const kBelly = omegaBelly * omegaBelly;
      const cBelly = 2 * (isZZZ ? 0.25 : 0.14) * omegaBelly;

      const fxDrive = -(isJellypie ? fastHipLatAcc * 1.45 : this.localHipAccel.x) * 0.35 * bGain;
      const fyDrive = -this.localHipAccel.y * 0.35 * bGain;
      const fzDrive = (-this.localHipAccel.z * 0.42 - this.localChestAccel.z * 0.24) * bGain;

      for (let s = 0; s < subSteps; s++) {
        const cEff = cBelly + 0.14 * this.bellyVel.length();
        const fx = -kBelly * this.bellyDisp.x * (1 + 30 * this.bellyDisp.x * this.bellyDisp.x) - cEff * this.bellyVel.x + fxDrive;
        const fy = -kBelly * this.bellyDisp.y * (1 + 30 * this.bellyDisp.y * this.bellyDisp.y) - cEff * this.bellyVel.y + fyDrive;
        const fz = -kBelly * this.bellyDisp.z * (1 + 30 * this.bellyDisp.z * this.bellyDisp.z) - cEff * this.bellyVel.z + fzDrive;
        this.bellyVel.x += fx * h; this.bellyVel.y += fy * h; this.bellyVel.z += fz * h;
        this.bellyDisp.x += this.bellyVel.x * h; this.bellyDisp.y += this.bellyVel.y * h; this.bellyDisp.z += this.bellyVel.z * h;
      }
      this.bellyDisp.clampLength(0, modelHeight * 0.014);
      uniforms.uBellyOffset.value.copy(this.bellyDisp);
    } else {
      uniforms.uBellyOffset.value.set(0, 0, 0);
    }
  }

  /**
   * Zero-allocation live telemetry snapshot of spring displacements, angles, velocities,
   * anti-tear clamp saturation, cleavage convergence, and inversion state.
   */
  sampleTelemetry(
    out: LivePhysicsSample,
    modelHeight: number,
    chestHalfX: number,
    chestRadius: number,
    hipRadius: number,
    boobSize: number,
    assSize: number,
    config: JellyPhysicsConfig,
    rootPitchRad: number,
    rootYawRad: number
  ) {
    const isJellypie = config.engineMode === 'jellypie';
    const maxChestDisp = Math.max(
      0.004,
      modelHeight * (this.hasChestBones ? 0.013 : 0.026) * (isJellypie ? 1.25 : 1.15) * this.lastChestVertexGuard
    );
    const maxHipDisp = Math.max(
      0.004,
      modelHeight * (this.hasHipBones ? 0.011 : 0.028) * (isJellypie ? 1.20 : 1.12) * this.lastHipVertexGuard
    );

    const cLenL = this.fallbackChestDispL.length();
    const cLenR = this.fallbackChestDispR.length();
    const hLenL = this.fallbackHipDispL.length();
    const hLenR = this.fallbackHipDispR.length();

    let cAngL = 0;
    let cAngR = 0;
    let hAngL = 0;
    let hAngR = 0;
    let hairAng = 0;
    let skirtAng = 0;
    let cNodeCount = 0;
    let hNodeCount = 0;
    let hairNodeCount = 0;
    let skirtNodeCount = 0;
    let maxChestAngVel = 0;
    let maxHipAngVel = 0;
    let cSignX = 0;
    let cSignY = 0;
    let hSignY = 0;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const mag = Math.sqrt(n.angle.x * n.angle.x + n.angle.y * n.angle.y + n.angle.z * n.angle.z);
      if (n.kind === 'chest') {
        cNodeCount++;
        if (n.side <= 0) {
          if (mag > cAngL) cAngL = mag;
        } else {
          if (mag > cAngR) cAngR = mag;
        }
        const av = n.angVel.length();
        if (av > maxChestAngVel) {
          maxChestAngVel = av;
          cSignX = n.angVel.y > 0.08 ? 1 : n.angVel.y < -0.08 ? -1 : 0;
          cSignY = n.angVel.x > 0.08 ? 1 : n.angVel.x < -0.08 ? -1 : 0;
        }
      } else if (n.kind === 'hip') {
        hNodeCount++;
        if (n.side <= 0) {
          if (mag > hAngL) hAngL = mag;
        } else {
          if (mag > hAngR) hAngR = mag;
        }
        const av = n.angVel.length();
        if (av > maxHipAngVel) {
          maxHipAngVel = av;
          hSignY = n.angVel.x > 0.08 ? 1 : n.angVel.x < -0.08 ? -1 : 0;
        }
      } else if (n.kind === 'hair') {
        hairNodeCount++;
        if (mag > hairAng) hairAng = mag;
      } else if (n.kind === 'skirt') {
        skirtNodeCount++;
        if (mag > skirtAng) skirtAng = mag;
      }
    }

    const radToDeg = 180 / Math.PI;
    const effChestRad = Math.max(0.04, chestRadius * (0.78 + boobSize * 0.28));
    const effHipRad = Math.max(0.05, hipRadius * (0.80 + assSize * 0.25));

    // Combine vertex offset + estimated bone tip arc displacement (lever arm ~0.78 * radius)
    const chestArcL = cLenL + Math.sin(Math.min(1.2, cAngL)) * effChestRad * 0.78;
    const chestArcR = cLenR + Math.sin(Math.min(1.2, cAngR)) * effChestRad * 0.78;
    const hipArcL = hLenL + Math.sin(Math.min(1.2, hAngL)) * effHipRad * 0.65;
    const hipArcR = hLenR + Math.sin(Math.min(1.2, hAngR)) * effHipRad * 0.65;

    // Cleavage inward convergence: Left (+X) moving -X and Right (-X) moving +X toward sternum
    const inwardL = Math.max(0, -this.fallbackChestDispL.x);
    const inwardR = Math.max(0, this.fallbackChestDispR.x);
    const boneInward = (Math.max(0, cAngL) + Math.max(0, cAngR)) * effChestRad * 0.18;
    const baseGap = Math.max(0.028, chestHalfX * 1.45 - Math.max(0, boobSize - 1.0) * 0.018);

    const vtxChestVel = Math.max(this.fallbackChestVelL.length(), this.fallbackChestVelR.length());
    const vtxHipVel = Math.max(this.fallbackHipVelL.length(), this.fallbackHipVelR.length());

    if (!this.hasChestBones) {
      cSignX = this.fallbackChestVelL.x > 0.01 ? 1 : this.fallbackChestVelL.x < -0.01 ? -1 : 0;
      cSignY = this.fallbackChestVelL.y > 0.01 ? 1 : this.fallbackChestVelL.y < -0.01 ? -1 : 0;
    }
    if (!this.hasHipBones) {
      hSignY = this.fallbackHipVelL.y > 0.01 ? 1 : this.fallbackHipVelL.y < -0.01 ? -1 : 0;
    }

    out.chestDispMmL = chestArcL * 1000;
    out.chestDispMmR = chestArcR * 1000;
    out.chestAngleDegL = cAngL * radToDeg;
    out.chestAngleDegR = cAngR * radToDeg;
    out.chestVel = this.hasChestBones ? maxChestAngVel : vtxChestVel * 8;
    out.chestStretchRatio = Math.max(chestArcL, chestArcR) / effChestRad;
    out.chestClampHit =
      cLenL >= maxChestDisp * 0.94 ||
      cLenR >= maxChestDisp * 0.94 ||
      Math.max(cAngL, cAngR) >= 0.68 * this.lastChestAngleGuard;
    out.cleavageClipRatio = Math.min(1.5, (inwardL + inwardR + boneInward) / baseGap);

    out.assDispMmL = hipArcL * 1000;
    out.assDispMmR = hipArcR * 1000;
    out.assAngleDegL = hAngL * radToDeg;
    out.assAngleDegR = hAngR * radToDeg;
    out.assVel = this.hasHipBones ? maxHipAngVel : vtxHipVel * 8;
    out.assStretchRatio = Math.max(hipArcL, hipArcR) / effHipRad;
    out.assClampHit =
      hLenL >= maxHipDisp * 0.94 ||
      hLenR >= maxHipDisp * 0.94 ||
      Math.max(hAngL, hAngR) >= 0.56 * this.lastHipAngleGuard;

    out.thighDispMm = Math.max(this.thighDispL.length(), this.thighDispR.length()) * 1000;
    out.bellyDispMm = this.bellyDisp.length() * 1000;
    out.hairAngleDeg = hairAng * radToDeg;
    out.skirtAngleDeg = skirtAng * radToDeg;

    out.hasChestBones = this.hasChestBones;
    out.hasHipBones = this.hasHipBones;
    out.chestNodeCount = cNodeCount;
    out.hipNodeCount = hNodeCount;
    out.hairNodeCount = hairNodeCount;
    out.skirtNodeCount = skirtNodeCount;
    out.chestSizeRatio = this.chestSizeRatio;
    out.hipSizeRatio = this.hipSizeRatio;
    out.chestAngleGuard = this.lastChestAngleGuard;
    out.hipAngleGuard = this.lastHipAngleGuard;
    out.chestVertexGuard = this.lastChestVertexGuard;
    out.hipVertexGuard = this.lastHipVertexGuard;

    out.chestSignX = cSignX;
    out.chestSignY = cSignY;
    out.assSignY = hSignY;
    out.modelInverted = Math.cos(rootPitchRad) < -0.15;
    out.rootPitchDeg = rootPitchRad * radToDeg;
    out.rootYawDeg = rootYawRad * radToDeg;
  }
}

