import * as THREE from 'three';
import {
  LoadedMMDModel,
  ModelAnatomyBounds,
  ModelPartInfo,
  PMXGrantData,
  PMXIKData,
  PMXIKLink,
} from '../types';
import { createMMDShaderMaterial, JiggleShaderUniforms, precomputeSoftBodyAttributes } from './ShaderLibrary';
import { classifyPartCategory, translateMMDName } from './AutoTranslator';

const utf16Decoder = new TextDecoder('utf-16le', { fatal: false });
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const shiftJisDecoder = new TextDecoder('shift-jis', { fatal: false });

const MMD_SCALE = 0.08;

export function detectBoneSide(name: string): -1 | 0 | 1 {
  const n = name.trim();
  const hasJaL = /左/.test(n);
  const hasJaR = /右/.test(n);
  if (hasJaL && !hasJaR) return -1;
  if (hasJaR && !hasJaL) return 1;

  if (/(?:^|[^a-z])(left|l)(?:[^a-z]|$)|(?:尻|胸|乳|臀|butt|ass|glute|breast|boob|bust|oppai|leg|thigh|arm|knee|elbow|shoulder|foot|eye|wink)[_.\-\s]*l(?:\d|$)|^l[_.\-\s]*(?:尻|胸|乳|臀|butt|ass|glute|breast|boob|bust|oppai|leg|thigh|arm|knee|elbow|shoulder|foot)/i.test(n)) {
    return -1;
  }
  if (/(?:^|[^a-z])(right|r)(?:[^a-z]|$)|(?:尻|胸|乳|臀|butt|ass|glute|breast|boob|bust|oppai|leg|thigh|arm|knee|elbow|shoulder|foot|eye|wink)[_.\-\s]*r(?:\d|$)|^r[_.\-\s]*(?:尻|胸|乳|臀|butt|ass|glute|breast|boob|bust|oppai|leg|thigh|arm|knee|elbow|shoulder|foot)/i.test(n)) {
    return 1;
  }
  return 0;
}

export function isBreastBone(name: string): boolean {
  const n = name.trim().toLowerCase();
  // Exclude center spine / thorax / torso bones
  if (/^(胸|胸部|chest|spine.*|upper.*chest)$/i.test(n)) return false;
  // Exclude accessories / armor / clothes / bra / bikini / detail / nipple / helper / collider bones
  if (
    /飾り|当て|甲|紐|ボタン|ribbon|tie|cloth|armor|deco|acc|補助|dummy|ダミー|軸|ik|ｉｋ|親|parent|collider|rigid|剛体|補正|scale|ctrl|control|target|乳首|乳輪|乳頭|谷間|nipple|areola|cleavage|follow|追従|操作|slider|morph|phys_?end|ブラ|ビキニ|水着|\bbra\b|bikini|strap|hook|pin|seam/i.test(
      n
    )
  ) {
    return false;
  }
  // Exclude tips / end bones
  if (/先$|tip$|end$|nub$/i.test(n)) return false;

  // Must match breast keywords: 胸, 乳, breast, boob, bust, oppai
  const hasBreastWord = /胸|乳|breast|boob|bust|oppai/i.test(n);
  if (!hasBreastWord) return false;

  // Has side indication or explicit breast naming
  const hasSide = detectBoneSide(name) !== 0;
  return hasSide || /(breast|boob|bust|oppai)/i.test(n);
}

export function isGluteBone(name: string): boolean {
  const n = name.trim().toLowerCase();
  // Exclude center spine / pelvis / lower body / center / groove / master
  if (/^(腰|下半身|pelvis|hips?|center|センター|root|groove|グルーブ|全ての親)$/i.test(n)) return false;
  // Exclude legs, thighs, feet, knees
  if (/足|ひざ|膝|knee|leg|foot|thigh/i.test(n)) return false;
  // Exclude skirts, ribbons, tails, accessories, underwear
  if (/飾り|スカート|skirt|ribbon|cloth|tail|しっぽ|尾|acc|deco|パンツ|下着|ビキニ|水着|panty|pantsu|panties|bikini|strap/i.test(n)) {
    return false;
  }
  // Exclude helper / dummy / axis / parent / collider / control / cleft / seam detail bones
  if (
    /補助|dummy|ダミー|軸|ik|ｉｋ|親|parent|collider|rigid|剛体|補正|scale|ctrl|control|target|肛|股|割れ目|谷間|crotch|crack|cleft|seam|follow|追従|操作|slider|morph|pin/i.test(
      n
    )
  ) {
    return false;
  }
  // Exclude tips
  if (/先$|tip$|end$|nub$/i.test(n)) return false;

  // Must match glute keywords: 尻, 臀, butt, glute, ass (with boundary)
  const hasAssWord = /尻|臀|butt|glute|\bass\b|\bass_|\bass\.|_ass\b|\.ass\b/i.test(n);
  if (!hasAssWord) return false;

  return true;
}

function computeAnatomyFromBones(
  bones: THREE.Bone[],
  worldPositions: THREE.Vector3[],
  baseMinY: number,
  height: number,
  positions?: Float32Array
): ModelAnatomyBounds {
  const findPos = (predicate: (bone: THREE.Bone) => boolean): THREE.Vector3 | null => {
    for (let i = 0; i < bones.length; i++) {
      if (predicate(bones[i])) return worldPositions[i];
    }
    return null;
  };

  const breastL = findPos((b) => isBreastBone(b.name) && detectBoneSide(b.name) < 0);
  const breastR = findPos((b) => isBreastBone(b.name) && detectBoneSide(b.name) > 0);
  const upperChest =
    findPos((b) => /^上半身2$|upper_chest|spine2/i.test(b.name)) ||
    findPos((b) => /^上半身$|upper_body|spine$/i.test(b.name));

  const gluteL = findPos((b) => isGluteBone(b.name) && detectBoneSide(b.name) < 0);
  const gluteR = findPos((b) => isGluteBone(b.name) && detectBoneSide(b.name) > 0);
  const lowerBody =
    findPos((b) => /^下半身$|lower_body|lowerbody/i.test(b.name)) ||
    findPos((b) => /^腰$|pelvis|hips$/i.test(b.name));

  const thighL = findPos((b) => /^(左足|thigh_l|leg_l|l_leg|l_thigh)$/i.test(b.name.trim()));
  const thighR = findPos((b) => /^(右足|thigh_r|leg_r|r_leg|r_thigh)$/i.test(b.name.trim()));
  const kneeL = findPos((b) => /左ひざ|左膝|knee.*l|l_knee/i.test(b.name));
  const kneeR = findPos((b) => /右ひざ|右膝|knee.*r|r_knee/i.test(b.name));

  const hScale = Math.max(0.25, height / 1.66);
  const rawChestY = breastL?.y ?? breastR?.y ?? (upperChest ? upperChest.y + height * 0.04 : baseMinY + height * 0.72);
  const chestCenterY = THREE.MathUtils.clamp(rawChestY, baseMinY + height * 0.60, baseMinY + height * 0.77);
  let chestCenterZ = breastL?.z ?? breastR?.z ?? height * 0.044;
  let chestHalfX =
    breastL && breastR
      ? THREE.MathUtils.clamp(Math.abs(breastL.x - breastR.x) * 0.5, 0.028 * height, 0.115 * height)
      : height * 0.042;

  const thighTopY = thighL?.y ?? thighR?.y ?? (lowerBody ? lowerBody.y - height * 0.04 : baseMinY + height * 0.49);
  const kneeY = kneeL?.y ?? kneeR?.y ?? (baseMinY + height * 0.25);
  const thighHalfX =
    thighL && thighR
      ? Math.max(0.035 * height, Math.abs(thighL.x - thighR.x) * 0.5)
      : height * 0.054;
  const thighCenterZ = thighL?.z ?? thighR?.z ?? 0;

  // Keep glute vertical center anchored inside pelvic anatomy while allowing generous depth/width for curvy models
  const rawHipY = gluteL?.y ?? gluteR?.y ?? (lowerBody ? lowerBody.y - height * 0.03 : baseMinY + height * 0.50);
  const minSafeHipY = Math.max(baseMinY + height * 0.41, thighTopY - height * 0.05);
  const maxSafeHipY = baseMinY + height * 0.57;
  let hipCenterY = THREE.MathUtils.clamp(rawHipY, minSafeHipY, Math.max(minSafeHipY + 0.02 * height, maxSafeHipY));

  const rawHipZ = gluteL?.z ?? gluteR?.z ?? -height * 0.032;
  let hipCenterZ = THREE.MathUtils.clamp(rawHipZ, -height * 0.16, -height * 0.022);
  let hipHalfX =
    gluteL && gluteR
      ? THREE.MathUtils.clamp(Math.abs(gluteL.x - gluteR.x) * 0.5, 0.028 * height, 0.115 * height)
      : height * 0.041;

  let chestRadius = 0.088 * hScale;
  let hipRadius = 0.105 * hScale;
  let chestVolumeRatio = 1.0;
  let hipVolumeRatio = 1.0;

  // Measure actual anterior chest & posterior glute surface bounds from mesh vertices
  // so large-proportioned models get cohesive, full-dome soft-body radii instead of mid-breast/mid-cheek creases
  if (positions && positions.length >= 36) {
    const vCount = (positions.length / 3) | 0;
    const stride = vCount > 24000 ? Math.max(1, (vCount / 16000) | 0) : 1;

    // 1. Posterior glute surface refinement & extent
    const bandMinY = hipCenterY - height * 0.095;
    const bandMaxY = hipCenterY + height * 0.075;
    const minAbsX = height * 0.010;
    const maxAbsX = height * 0.19;
    const minBackZ = -height * 0.008;
    const pelvisRefZ = lowerBody ? lowerBody.z : 0;
    let sumY = 0;
    let sumZ = 0;
    let sumX = 0;
    let sumW = 0;
    let hitCount = 0;
    const hipBackDepths: number[] = [];

    // 2. Anterior chest protrusion measurement
    const cBandMinY = chestCenterY - height * 0.115;
    const cBandMaxY = chestCenterY + height * 0.065;
    const cMaxAbsX = height * 0.175;
    const spineRefZ = upperChest ? upperChest.z : 0;
    const chestFrontDepths: number[] = [];
    let cSumZ = 0;
    let cSumX = 0;
    let cSumW = 0;
    let cHits = 0;

    for (let i = 0; i < vCount; i += stride) {
      const o = i * 3;
      const vx = positions[o];
      const vy = positions[o + 1];
      const vz = positions[o + 2];
      const ax = Math.abs(vx);

      if (vy >= bandMinY && vy <= bandMaxY && vz <= minBackZ && ax >= minAbsX && ax <= maxAbsX) {
        const backDepth = Math.max(0, pelvisRefZ - vz);
        // Ignore wildly distant capes/skirts/tails (> 28% of model height behind pelvis)
        if (backDepth <= height * 0.28) {
          const w = Math.max(0.01, backDepth);
          sumY += vy * w;
          sumZ += vz * w;
          sumX += ax * w;
          sumW += w;
          hitCount++;
          hipBackDepths.push(backDepth);
        }
      }

      if (vy >= cBandMinY && vy <= cBandMaxY && vz > spineRefZ + height * 0.025 && ax <= cMaxAbsX) {
        const frontDepth = vz - spineRefZ;
        // Ignore dangling forward sleeves/weapons/long ribbons (> 28% of model height in front of spine)
        if (frontDepth <= height * 0.28) {
          chestFrontDepths.push(frontDepth);
          if (ax >= height * 0.014) {
            const cw = frontDepth * frontDepth;
            cSumZ += vz * cw;
            cSumX += ax * cw;
            cSumW += cw;
            cHits++;
          }
        }
      }
    }

    if (hitCount >= 16 && sumW > 0) {
      const surfY = sumY / sumW;
      const surfZ = sumZ / sumW;
      const surfX = sumX / sumW;
      hipCenterY = THREE.MathUtils.clamp(
        hipCenterY * 0.45 + surfY * 0.55,
        minSafeHipY,
        Math.max(minSafeHipY + 0.02 * height, maxSafeHipY)
      );
      hipCenterZ = THREE.MathUtils.clamp(surfZ * 0.78, -height * 0.145, -height * 0.022);
      if (!gluteL || !gluteR) {
        hipHalfX = THREE.MathUtils.clamp(surfX * 0.88, 0.030 * height, 0.105 * height);
      }
      if (hipBackDepths.length >= 16) {
        hipBackDepths.sort((a, b) => a - b);
        const p94Hip = hipBackDepths[Math.min(hipBackDepths.length - 1, Math.floor(hipBackDepths.length * 0.94))];
        // Normal model p94 glute depth is ~0.075–0.115 * hScale; leave normal models strictly at 1.0
        const normalHipDepth = 0.115 * hScale;
        if (p94Hip > normalHipDepth) {
          hipVolumeRatio = THREE.MathUtils.clamp(1.0 + (p94Hip - normalHipDepth) / (0.075 * hScale), 1.0, 2.8);
          const radScale = THREE.MathUtils.clamp(1.0 + (hipVolumeRatio - 1.0) * 0.65, 1.0, 2.25);
          hipRadius = 0.105 * hScale * radScale;
        }
      }
    }

    if (chestFrontDepths.length >= 16) {
      chestFrontDepths.sort((a, b) => a - b);
      const p95Chest = chestFrontDepths[Math.min(chestFrontDepths.length - 1, Math.floor(chestFrontDepths.length * 0.95))];
      // Normal model p95 front chest depth is ~0.085–0.125 * hScale; leave normal models strictly at 1.0
      const normalChestDepth = 0.125 * hScale;
      if (p95Chest > normalChestDepth) {
        chestVolumeRatio = THREE.MathUtils.clamp(1.0 + (p95Chest - normalChestDepth) / (0.072 * hScale), 1.0, 2.8);
        const radScale = THREE.MathUtils.clamp(1.0 + (chestVolumeRatio - 1.0) * 0.68, 1.0, 2.3);
        chestRadius = 0.088 * hScale * radScale;
        if (!breastL && !breastR && cHits >= 12 && cSumW > 0) {
          chestCenterZ = THREE.MathUtils.clamp(cSumZ / cSumW * 0.72, height * 0.04, height * 0.14);
          chestHalfX = THREE.MathUtils.clamp(cSumX / cSumW * 0.92, 0.032 * height, 0.105 * height);
        }
      }
    }
  }

  return {
    minY: baseMinY,
    chestCenterY,
    chestCenterZ,
    chestHalfX,
    hipCenterY,
    hipCenterZ,
    hipHalfX,
    thighTopY,
    kneeY,
    thighHalfX,
    thighCenterZ,
    chestRadius,
    hipRadius,
    chestVolumeRatio,
    hipVolumeRatio,
  };
}

class BinaryReader {
  view: DataView;
  bytes: Uint8Array;
  offset = 0;

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
  }

  readUint8() {
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  readInt8() {
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readUint16() {
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  readInt16() {
    const v = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }

  readUint32() {
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readInt32() {
    const v = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readFloat32() {
    const v = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readIndex(size: number, signed = true): number {
    if (size === 1) return signed ? this.readInt8() : this.readUint8();
    if (size === 2) return signed ? this.readInt16() : this.readUint16();
    return signed ? this.readInt32() : this.readUint32();
  }

  readPMXText(encoding: number): string {
    const len = this.readInt32();
    if (len <= 0) return '';
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return (encoding === 0 ? utf16Decoder : utf8Decoder).decode(slice);
  }

  readShiftJisFixed(len: number): string {
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    const zero = slice.indexOf(0);
    return shiftJisDecoder.decode(zero >= 0 ? slice.subarray(0, zero) : slice).trim();
  }
}

function normalizeTexKey(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop()?.toLowerCase().trim() || '';
}

function findTexture(texPath: string, textureMap: Map<string, THREE.Texture>): THREE.Texture | null {
  if (!texPath) return null;
  const full = texPath.replace(/\\/g, '/').toLowerCase().trim();
  if (textureMap.has(full)) return textureMap.get(full)!;
  const base = normalizeTexKey(texPath);
  if (textureMap.has(base)) return textureMap.get(base)!;
  for (const [k, v] of textureMap.entries()) {
    if (k.endsWith('/' + base) || k === base) return v;
  }
  return null;
}

function materialNeedsAlphaCutout(
  map: THREE.Texture | null,
  uvs: Float32Array,
  indices: Uint32Array,
  start: number,
  count: number
): boolean {
  if (!map || map.userData?.hasAlpha === false) return false;
  const alphaGrid = map.userData?.alphaGrid as Uint8Array | undefined;
  if (!alphaGrid) return true;

  const end = Math.min(indices.length, start + count);
  const triCount = Math.floor((end - start) / 3);
  if (triCount <= 0) return false;

  const step = Math.max(1, Math.floor(triCount / 90));
  const hitsAlpha = (u: number, v: number) => {
    const uu = ((u % 1) + 1) % 1;
    const vv = ((v % 1) + 1) % 1;
    const gx = Math.min(15, Math.floor(uu * 16));
    const gy = Math.min(15, Math.floor((1 - vv) * 16));
    return alphaGrid[gy * 16 + gx] === 1;
  };

  for (let t = 0; t < triCount; t += step) {
    const k = start + t * 3;
    const i0 = indices[k] * 2;
    const i1 = indices[k + 1] * 2;
    const i2 = indices[k + 2] * 2;
    const u0 = uvs[i0] || 0;
    const v0 = uvs[i0 + 1] || 0;
    const u1 = uvs[i1] || 0;
    const v1 = uvs[i1 + 1] || 0;
    const u2 = uvs[i2] || 0;
    const v2 = uvs[i2 + 1] || 0;
    if (
      hitsAlpha(u0, v0) ||
      hitsAlpha(u1, v1) ||
      hitsAlpha(u2, v2) ||
      hitsAlpha((u0 + u1 + u2) / 3, (v0 + v1 + v2) / 3)
    ) {
      return true;
    }
  }
  return false;
}

export function parsePMXOrPMD(
  buffer: ArrayBuffer,
  fileName: string,
  textureMap: Map<string, THREE.Texture>,
  uniforms: JiggleShaderUniforms
): LoadedMMDModel {
  const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
  if (magic.startsWith('PMX')) {
    return parsePMX(buffer, fileName, textureMap, uniforms);
  }
  if (magic.startsWith('Pmd')) {
    return parsePMD(buffer, fileName, textureMap, uniforms);
  }
  throw new Error(`Unsupported model header "${magic}" in ${fileName}`);
}

function parsePMX(
  buffer: ArrayBuffer,
  fileName: string,
  textureMap: Map<string, THREE.Texture>,
  uniforms: JiggleShaderUniforms
): LoadedMMDModel {
  const r = new BinaryReader(buffer);
  r.offset = 4; // skip "PMX "
  r.readFloat32(); // version (2.0 or 2.1)
  const globalsCount = r.readUint8();
  const globals: number[] = [];
  for (let i = 0; i < globalsCount; i++) globals.push(r.readUint8());

  const encoding = globals[0] ?? 0;
  const additionalVec4 = globals[1] ?? 0;
  const vertexIndexSize = globals[2] ?? 2;
  const textureIndexSize = globals[3] ?? 1;
  const materialIndexSize = globals[4] ?? 1;
  const boneIndexSize = globals[5] ?? 2;
  const morphIndexSize = globals[6] ?? 2;

  const modelNameJp = r.readPMXText(encoding);
  const modelNameEn = r.readPMXText(encoding);
  r.readPMXText(encoding); // comment JP
  r.readPMXText(encoding); // comment EN

  // 1. Vertices
  const vertexCount = r.readInt32();
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const skinIndices = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);

  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < vertexCount; i++) {
    const px = r.readFloat32() * MMD_SCALE;
    const py = r.readFloat32() * MMD_SCALE;
    const pz = -r.readFloat32() * MMD_SCALE;
    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;

    normals[i * 3] = r.readFloat32();
    normals[i * 3 + 1] = r.readFloat32();
    normals[i * 3 + 2] = -r.readFloat32();

    uvs[i * 2] = r.readFloat32();
    uvs[i * 2 + 1] = 1.0 - r.readFloat32(); // Flip V for Three.js

    if (additionalVec4 > 0) r.offset += additionalVec4 * 16;

    const weightType = r.readUint8();
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0;
    let w0 = 1, w1 = 0, w2 = 0, w3 = 0;

    if (weightType === 0) {
      // BDEF1
      b0 = Math.max(0, r.readIndex(boneIndexSize, true));
    } else if (weightType === 1) {
      // BDEF2
      const rb0 = r.readIndex(boneIndexSize, true);
      const rb1 = r.readIndex(boneIndexSize, true);
      b0 = Math.max(0, rb0);
      b1 = rb1 < 0 ? b0 : rb1;
      w0 = Math.max(0, r.readFloat32());
      w1 = rb1 < 0 ? 0 : Math.max(0, 1 - w0);
    } else if (weightType === 2 || weightType === 4) {
      // BDEF4 / QDEF
      const rb0 = r.readIndex(boneIndexSize, true);
      const rb1 = r.readIndex(boneIndexSize, true);
      const rb2 = r.readIndex(boneIndexSize, true);
      const rb3 = r.readIndex(boneIndexSize, true);
      w0 = rb0 < 0 ? 0 : Math.max(0, r.readFloat32());
      w1 = rb1 < 0 ? 0 : Math.max(0, r.readFloat32());
      w2 = rb2 < 0 ? 0 : Math.max(0, r.readFloat32());
      w3 = rb3 < 0 ? 0 : Math.max(0, r.readFloat32());
      b0 = Math.max(0, rb0);
      b1 = rb1 < 0 ? b0 : rb1;
      b2 = rb2 < 0 ? b0 : rb2;
      b3 = rb3 < 0 ? b0 : rb3;
    } else if (weightType === 3) {
      // SDEF
      const rb0 = r.readIndex(boneIndexSize, true);
      const rb1 = r.readIndex(boneIndexSize, true);
      b0 = Math.max(0, rb0);
      b1 = rb1 < 0 ? b0 : rb1;
      w0 = Math.max(0, r.readFloat32());
      w1 = rb1 < 0 ? 0 : Math.max(0, 1 - w0);
      r.offset += 36; // C, R0, R1 vec3s
    }

    const wSum = w0 + w1 + w2 + w3;
    if (wSum > 0.00001) {
      skinWeights[i * 4] = w0 / wSum;
      skinWeights[i * 4 + 1] = w1 / wSum;
      skinWeights[i * 4 + 2] = w2 / wSum;
      skinWeights[i * 4 + 3] = w3 / wSum;
    } else {
      skinWeights[i * 4] = 1;
      skinWeights[i * 4 + 1] = 0;
      skinWeights[i * 4 + 2] = 0;
      skinWeights[i * 4 + 3] = 0;
    }
    skinIndices[i * 4] = b0;
    skinIndices[i * 4 + 1] = b1;
    skinIndices[i * 4 + 2] = b2;
    skinIndices[i * 4 + 3] = b3;

    r.readFloat32(); // edge scale
  }

  // 2. Indices (reverse winding for Z inversion)
  const indexCount = r.readInt32();
  const indices = new Uint32Array(indexCount);
  for (let i = 0; i < indexCount; i += 3) {
    const i0 = r.readIndex(vertexIndexSize, false);
    const i1 = r.readIndex(vertexIndexSize, false);
    const i2 = r.readIndex(vertexIndexSize, false);
    indices[i] = i0;
    indices[i + 1] = i2;
    indices[i + 2] = i1;
  }

  // 3. Textures
  const texCount = r.readInt32();
  const texturePaths: string[] = [];
  for (let i = 0; i < texCount; i++) {
    texturePaths.push(r.readPMXText(encoding));
  }

  // 4. Materials & Toggleable Model Parts
  const materialCount = r.readInt32();
  const materials: THREE.Material[] = [];
  const modelParts: ModelPartInfo[] = [];
  const originalMaterials = new Map<THREE.Material, any>();
  const rawGroups: Array<{ start: number; count: number; materialIndex: number }> = [];

  let faceOffset = 0;
  for (let m = 0; m < materialCount; m++) {
    const matNameJp = r.readPMXText(encoding);
    const matNameEn = r.readPMXText(encoding);
    const dr = r.readFloat32();
    const dg = r.readFloat32();
    const db = r.readFloat32();
    const da = r.readFloat32();
    r.offset += 16; // specular rgb + shininess
    r.offset += 12; // ambient rgb
    const bitFlags = r.readUint8();
    r.offset += 20; // edge color + size

    const texIdx = r.readIndex(textureIndexSize, true);
    r.readIndex(textureIndexSize, true); // sphere tex
    r.readUint8(); // sphere mode
    const toonFlag = r.readUint8();
    if (toonFlag === 0) r.readIndex(textureIndexSize, true);
    else r.readUint8();
    r.readPMXText(encoding); // memo
    const matFaceCount = r.readInt32();

    const texPath = texIdx >= 0 && texIdx < texturePaths.length ? texturePaths[texIdx] : '';
    const map = findTexture(texPath, textureMap);

    // Keep white albedo if texture is present so textures render cleanly without tint darkening
    const baseColor = map
      ? new THREE.Color(1, 1, 1)
      : new THREE.Color(dr, dg, db);

    const doubleSided = (bitFlags & 0x01) !== 0;
    const hasAlphaCutout =
      da >= 0.99 && materialNeedsAlphaCutout(map, uvs, indices, faceOffset, matFaceCount);
    const alphaTestVal = hasAlphaCutout ? 0.45 : 0.0;

    const mat = createMMDShaderMaterial(
      baseColor,
      map,
      da < 0.99,
      da,
      alphaTestVal,
      doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      0.55,
      0.08,
      uniforms
    );

    const rawMatName = matNameJp || matNameEn || texPath.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || `Part ${m + 1}`;
    const englishMatName =
      matNameEn && !/[^\x20-\x7E]/.test(matNameEn.trim())
        ? matNameEn.trim()
        : translateMMDName(rawMatName, 'Outfit Part', m + 1);

    modelParts.push({
      id: `part_${m}`,
      materialIndex: m,
      meshIndex: 0,
      rawName: rawMatName,
      name: englishMatName,
      category: classifyPartCategory(rawMatName, englishMatName),
      visible: true,
    });

    originalMaterials.set(mat, {
      color: baseColor.clone(),
      map,
      emissive: new THREE.Color(0, 0, 0),
      transparent: da < 0.99,
      opacity: da,
      alphaTest: alphaTestVal,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      roughness: 0.55,
      metalness: 0.08,
    });

    materials.push(mat);
    rawGroups.push({ start: faceOffset, count: matFaceCount, materialIndex: m });
    faceOffset += matFaceCount;
  }

  // 5. Bones (including Movable flags, Grant/Append inheritance, and IK chains)
  const boneCount = r.readInt32();
  const bones: THREE.Bone[] = [];
  const worldPositions: THREE.Vector3[] = [];
  const parentIndices: number[] = [];
  const movableBones = new Set<THREE.Bone>();
  const grants: PMXGrantData[] = [];
  const rawIKs: PMXIKData[] = [];

  for (let b = 0; b < boneCount; b++) {
    const nameJp = r.readPMXText(encoding);
    const nameEn = r.readPMXText(encoding);
    const px = r.readFloat32() * MMD_SCALE;
    const py = r.readFloat32() * MMD_SCALE;
    const pz = -r.readFloat32() * MMD_SCALE;
    const parentIdx = r.readIndex(boneIndexSize, true);
    r.readInt32(); // layer
    const flags = r.readUint16();

    // Tail bone / offset
    if ((flags & 0x0001) !== 0) r.readIndex(boneIndexSize, true);
    else r.offset += 12;

    // Grant / Append parent (rotation 0x0100 and/or translation 0x0200)
    const grantRotation = (flags & 0x0100) !== 0;
    const grantTranslation = (flags & 0x0200) !== 0;
    if (grantRotation || grantTranslation) {
      const grantParentIdx = r.readIndex(boneIndexSize, true);
      const grantRatio = r.readFloat32();
      if (grantParentIdx >= 0 && grantParentIdx < boneCount && grantParentIdx !== b && grantRatio !== 0) {
        grants.push({
          boneIndex: b,
          parentIndex: grantParentIdx,
          ratio: grantRatio,
          grantRotation,
          grantTranslation,
        });
      }
    }

    if ((flags & 0x0400) !== 0) r.offset += 12; // fixed axis
    if ((flags & 0x0800) !== 0) r.offset += 24; // local axis
    if ((flags & 0x2000) !== 0) r.readInt32(); // external parent

    // IK Chain (0x0020)
    if ((flags & 0x0020) !== 0) {
      const effector = r.readIndex(boneIndexSize, true);
      const iteration = Math.min(40, Math.max(1, r.readInt32()));
      const maxAngle = r.readFloat32();
      const linkCount = r.readInt32();
      const links: PMXIKLink[] = [];

      for (let l = 0; l < linkCount; l++) {
        const linkIdx = r.readIndex(boneIndexSize, true);
        const hasLimit = r.readUint8();
        if (hasLimit === 1) {
          const minX = r.readFloat32();
          const minY = r.readFloat32();
          const minZ = r.readFloat32();
          const maxX = r.readFloat32();
          const maxY = r.readFloat32();
          const maxZ = r.readFloat32();
          const rxMin = -maxX;
          const rxMax = -minX;
          const ryMin = -maxY;
          const ryMax = -minY;
          const rzMin = minZ;
          const rzMax = maxZ;
          links.push({
            index: linkIdx,
            rotationMin: new THREE.Vector3(Math.min(rxMin, rxMax), Math.min(ryMin, ryMax), Math.min(rzMin, rzMax)),
            rotationMax: new THREE.Vector3(Math.max(rxMin, rxMax), Math.max(ryMin, ryMax), Math.max(rzMin, rzMax)),
          });
        } else {
          links.push({ index: linkIdx });
        }
      }

      rawIKs.push({
        target: b,
        effector,
        iteration,
        maxAngle,
        links,
      });
    }

    const bone = new THREE.Bone();
    bone.name = nameJp || nameEn || `Bone_${b}`;
    if ((flags & 0x0004) !== 0) {
      movableBones.add(bone);
    }
    bones.push(bone);
    worldPositions.push(new THREE.Vector3(px, py, pz));
    parentIndices.push(parentIdx);
  }

  // Find standard anatomical parent bones for re-parenting detached/orphaned physics bones
  let upperChestIdx = -1;
  let upperBodyIdx = -1;
  let lowerBodyIdx = -1;
  let waistIdx = -1;

  for (let b = 0; b < boneCount; b++) {
    const bn = bones[b].name;
    if (/^上半身2$|upper_chest|spine2/i.test(bn)) {
      if (upperChestIdx < 0) upperChestIdx = b;
    } else if (/^上半身$|upper_body|spine$/i.test(bn)) {
      if (upperBodyIdx < 0) upperBodyIdx = b;
    } else if (/^下半身$|lower_body|lowerbody/i.test(bn)) {
      if (lowerBodyIdx < 0) lowerBodyIdx = b;
    } else if (/^腰$|pelvis|hips$/i.test(bn)) {
      if (waistIdx < 0) waistIdx = b;
    }
  }

  const breastTargetParent = upperChestIdx >= 0 ? upperChestIdx : upperBodyIdx;
  const gluteTargetParent = lowerBodyIdx >= 0 ? lowerBodyIdx : waistIdx;
  const reparentedBones = new Set<number>();

  for (let b = 0; b < boneCount; b++) {
    const bn = bones[b].name;
    const isBr = isBreastBone(bn);
    const isGl = isGluteBone(bn);

    if (isBr || isGl) {
      // Spring bones must never have their position displaced by conflicting VMD translation tracks
      movableBones.delete(bones[b]);

      const curParent = parentIndices[b];
      const targetParent = isBr ? breastTargetParent : gluteTargetParent;

      // Re-parent if orphaned: parent is root (-1), AllParent (0), Center (1), Groove, or detached root
      const isOrphaned =
        curParent < 0 ||
        curParent === 0 ||
        curParent === 1 ||
        (curParent >= 0 &&
          curParent < boneCount &&
          /全ての親|センター|グルーブ|root|center|groove|master|mother/i.test(bones[curParent].name));

      if (isOrphaned && targetParent >= 0 && targetParent !== b) {
        parentIndices[b] = targetParent;
        reparentedBones.add(b);
      }
    }
  }

  // Filter out redundant grant rotation from the re-parented target to avoid double-rotating
  const validatedGrants = grants.filter((g) => {
    if (reparentedBones.has(g.boneIndex)) {
      const p = g.parentIndex;
      if (
        p === breastTargetParent ||
        p === gluteTargetParent ||
        p === upperBodyIdx ||
        p === waistIdx
      ) {
        return false;
      }
    }
    return true;
  });

  // Build Bone Hierarchy using local relative positions
  const rootBones: THREE.Bone[] = [];
  for (let b = 0; b < boneCount; b++) {
    const parentIdx = parentIndices[b];
    if (parentIdx >= 0 && parentIdx < boneCount && parentIdx !== b) {
      bones[parentIdx].add(bones[b]);
      bones[b].position.copy(worldPositions[b]).sub(worldPositions[parentIdx]);
    } else {
      rootBones.push(bones[b]);
      bones[b].position.copy(worldPositions[b]);
    }
  }

  // Validate IK parent chains so CCDIKSolver never fails on malformed external PMXs
  const iks: PMXIKData[] = rawIKs.filter((ik) => {
    if (ik.target < 0 || ik.target >= boneCount || ik.effector < 0 || ik.effector >= boneCount) {
      return false;
    }
    if (ik.links.length === 0) return false;
    let current = bones[ik.effector];
    for (const link of ik.links) {
      if (link.index < 0 || link.index >= boneCount) return false;
      const linkBone = bones[link.index];
      if (current.parent !== linkBone) return false;
      current = linkBone;
    }
    return true;
  });

  // 6. Morphs (Sparse vertex morphs -> isolate into compact faceMesh when possible so body/clothes skip morph loops)
  const morphNames: string[] = [];
  const morphAliases: Array<{ en: string; index: number }> = [];
  const rawMorphs: Array<{ label: string; vIndices: Uint32Array; vDeltas: Float32Array; count: number }> = [];
  const hasMorphVert = new Uint8Array(vertexCount);

  if (r.offset + 4 <= buffer.byteLength) {
    const morphCount = r.readInt32();

    for (let m = 0; m < morphCount && r.offset < buffer.byteLength; m++) {
      const mNameJp = r.readPMXText(encoding);
      const mNameEn = r.readPMXText(encoding);
      r.readUint8(); // panel
      const morphType = r.readUint8();
      const offsetCount = r.readInt32();

      if (morphType === 1) {
        const label = mNameJp || mNameEn || `Morph_${m}`;
        const vIndices = new Uint32Array(offsetCount);
        const vDeltas = new Float32Array(offsetCount * 3);
        let validCount = 0;

        for (let k = 0; k < offsetCount; k++) {
          const vIdx = r.readIndex(vertexIndexSize, false);
          const dx = r.readFloat32() * MMD_SCALE;
          const dy = r.readFloat32() * MMD_SCALE;
          const dz = -r.readFloat32() * MMD_SCALE;
          if (vIdx < vertexCount) {
            vIndices[validCount] = vIdx;
            const d3 = validCount * 3;
            vDeltas[d3] = dx;
            vDeltas[d3 + 1] = dy;
            vDeltas[d3 + 2] = dz;
            validCount++;
            if (dx !== 0 || dy !== 0 || dz !== 0) {
              hasMorphVert[vIdx] = 1;
            }
          }
        }

        const idx = rawMorphs.length;
        if (mNameEn && mNameEn !== label) {
          morphAliases.push({ en: mNameEn, index: idx });
        }
        rawMorphs.push({ label, vIndices, vDeltas, count: validCount });
        morphNames.push(label);
      } else if (morphType === 0) {
        r.offset += offsetCount * (morphIndexSize + 4);
      } else if (morphType === 2) {
        r.offset += offsetCount * (boneIndexSize + 28);
      } else if (morphType >= 3 && morphType <= 7) {
        r.offset += offsetCount * (vertexIndexSize + 16);
      } else if (morphType === 8) {
        r.offset += offsetCount * (materialIndexSize + 113);
      }
    }
  }

  // Align feet to y = 0 & compute anatomy bounds before building geometry soft-body attributes
  const safeMinY = isFinite(minY) ? minY : 0;
  const height = isFinite(maxY - safeMinY) && maxY > safeMinY ? maxY - safeMinY : 1.65;
  const baseY = -safeMinY;
  const anatomy = computeAnatomyFromBones(bones, worldPositions, safeMinY, height, positions);

  // Determine which material groups touch morphed vertices
  const faceMatIndices = new Set<number>();
  const bodyMatIndices = new Set<number>();
  if (rawMorphs.length > 0) {
    for (const grp of rawGroups) {
      let touchesMorph = false;
      const end = Math.min(indices.length, grp.start + grp.count);
      for (let k = grp.start; k < end; k++) {
        if (hasMorphVert[indices[k]] === 1) {
          touchesMorph = true;
          break;
        }
      }
      if (touchesMorph) faceMatIndices.add(grp.materialIndex);
      else bodyMatIndices.add(grp.materialIndex);
    }
  }

  const root = new THREE.Group();
  root.name = modelNameEn || modelNameJp || fileName;
  root.position.y = baseY;

  const skeleton = new THREE.Skeleton(bones);
  const skinnedMeshes: THREE.SkinnedMesh[] = [];

  const attachMorphDictionary = (targetMesh: THREE.SkinnedMesh) => {
    if (morphAliases.length > 0 && targetMesh.morphTargetDictionary) {
      for (const alias of morphAliases) {
        if (targetMesh.morphTargetDictionary[alias.en] === undefined) {
          targetMesh.morphTargetDictionary[alias.en] = alias.index;
        }
      }
    }
  };

  if (rawMorphs.length > 0 && faceMatIndices.size > 0 && bodyMatIndices.size > 0) {
    const buildSubMesh = (matSet: Set<number>, meshIdx: number, includeMorphs: boolean): THREE.SkinnedMesh => {
      const globalToLocal = new Int32Array(vertexCount).fill(-1);
      let subVertCount = 0;
      let subIndexCount = 0;

      for (const grp of rawGroups) {
        if (!matSet.has(grp.materialIndex)) continue;
        const end = Math.min(indices.length, grp.start + grp.count);
        subIndexCount += Math.max(0, end - grp.start);
        for (let k = grp.start; k < end; k++) {
          const gv = indices[k];
          if (globalToLocal[gv] === -1) {
            globalToLocal[gv] = subVertCount++;
          }
        }
      }

      const subPos = new Float32Array(subVertCount * 3);
      const subNorm = new Float32Array(subVertCount * 3);
      const subUv = new Float32Array(subVertCount * 2);
      const subSkinIdx = new Uint16Array(subVertCount * 4);
      const subSkinWgt = new Float32Array(subVertCount * 4);

      for (let gv = 0; gv < vertexCount; gv++) {
        const lv = globalToLocal[gv];
        if (lv === -1) continue;
        const g3 = gv * 3;
        const l3 = lv * 3;
        subPos[l3] = positions[g3];
        subPos[l3 + 1] = positions[g3 + 1];
        subPos[l3 + 2] = positions[g3 + 2];
        subNorm[l3] = normals[g3];
        subNorm[l3 + 1] = normals[g3 + 1];
        subNorm[l3 + 2] = normals[g3 + 2];

        const g2 = gv * 2;
        const l2 = lv * 2;
        subUv[l2] = uvs[g2];
        subUv[l2 + 1] = uvs[g2 + 1];

        const g4 = gv * 4;
        const l4 = lv * 4;
        subSkinIdx[l4] = skinIndices[g4];
        subSkinIdx[l4 + 1] = skinIndices[g4 + 1];
        subSkinIdx[l4 + 2] = skinIndices[g4 + 2];
        subSkinIdx[l4 + 3] = skinIndices[g4 + 3];
        subSkinWgt[l4] = skinWeights[g4];
        subSkinWgt[l4 + 1] = skinWeights[g4 + 1];
        subSkinWgt[l4 + 2] = skinWeights[g4 + 2];
        subSkinWgt[l4 + 3] = skinWeights[g4 + 3];
      }

      const useU16 = subVertCount <= 65535;
      const subIndices = useU16 ? new Uint16Array(subIndexCount) : new Uint32Array(subIndexCount);
      const subMaterials: THREE.Material[] = [];
      const localMatMap = new Map<number, number>();
      const subGeo = new THREE.BufferGeometry();

      let cursor = 0;
      for (const grp of rawGroups) {
        if (!matSet.has(grp.materialIndex)) continue;
        let localMatIdx = localMatMap.get(grp.materialIndex);
        if (localMatIdx === undefined) {
          localMatIdx = subMaterials.length;
          localMatMap.set(grp.materialIndex, localMatIdx);
          subMaterials.push(materials[grp.materialIndex]);
          const part = modelParts[grp.materialIndex];
          if (part) {
            part.meshIndex = meshIdx;
            part.materialIndex = localMatIdx;
          }
        }
        const end = Math.min(indices.length, grp.start + grp.count);
        const triCount = Math.max(0, end - grp.start);
        for (let k = grp.start; k < end; k++) {
          subIndices[cursor++] = globalToLocal[indices[k]];
        }
        subGeo.addGroup(cursor - triCount, triCount, localMatIdx);
      }

      subGeo.setAttribute('position', new THREE.BufferAttribute(subPos, 3));
      subGeo.setAttribute('normal', new THREE.BufferAttribute(subNorm, 3));
      subGeo.setAttribute('uv', new THREE.BufferAttribute(subUv, 2));
      subGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(subSkinIdx, 4));
      subGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(subSkinWgt, 4));
      subGeo.setIndex(new THREE.BufferAttribute(subIndices, 1));

      if (includeMorphs) {
        subGeo.morphTargetsRelative = true;
        subGeo.morphAttributes.position = rawMorphs.map((rm) => {
          const deltaArr = new Float32Array(subVertCount * 3);
          for (let k = 0; k < rm.count; k++) {
            const lv = globalToLocal[rm.vIndices[k]];
            if (lv !== -1) {
              const l3 = lv * 3;
              const s3 = k * 3;
              deltaArr[l3] = rm.vDeltas[s3];
              deltaArr[l3 + 1] = rm.vDeltas[s3 + 1];
              deltaArr[l3 + 2] = rm.vDeltas[s3 + 2];
            }
          }
          const attr = new THREE.BufferAttribute(deltaArr, 3);
          attr.name = rm.label;
          return attr;
        });
      }

      precomputeSoftBodyAttributes(subGeo, anatomy, height, bones);
      subGeo.computeBoundingBox();
      subGeo.computeBoundingSphere();

      const subMesh = new THREE.SkinnedMesh(subGeo, subMaterials);
      subMesh.castShadow = true;
      subMesh.receiveShadow = false;
      subMesh.frustumCulled = false;
      if (includeMorphs) attachMorphDictionary(subMesh);
      return subMesh;
    };

    const bodyMesh = buildSubMesh(bodyMatIndices, 0, false);
    const faceMesh = buildSubMesh(faceMatIndices, 1, true);
    rootBones.forEach((rb) => bodyMesh.add(rb));
    bodyMesh.bind(skeleton);
    faceMesh.bind(skeleton);
    root.add(bodyMesh);
    root.add(faceMesh);
    skinnedMeshes.push(bodyMesh, faceMesh);
  } else {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    geometry.setIndex(
      vertexCount <= 65535
        ? new THREE.BufferAttribute(new Uint16Array(indices), 1)
        : new THREE.BufferAttribute(indices, 1)
    );
    for (const grp of rawGroups) {
      geometry.addGroup(grp.start, grp.count, grp.materialIndex);
    }

    if (rawMorphs.length > 0) {
      geometry.morphTargetsRelative = true;
      geometry.morphAttributes.position = rawMorphs.map((rm) => {
        const deltaArr = new Float32Array(vertexCount * 3);
        for (let k = 0; k < rm.count; k++) {
          const vIdx = rm.vIndices[k];
          const v3 = vIdx * 3;
          const s3 = k * 3;
          deltaArr[v3] = rm.vDeltas[s3];
          deltaArr[v3 + 1] = rm.vDeltas[s3 + 1];
          deltaArr[v3 + 2] = rm.vDeltas[s3 + 2];
        }
        const attr = new THREE.BufferAttribute(deltaArr, 3);
        attr.name = rm.label;
        return attr;
      });
    }

    precomputeSoftBodyAttributes(geometry, anatomy, height, bones, false);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const skinnedMesh = new THREE.SkinnedMesh(geometry, materials);
    attachMorphDictionary(skinnedMesh);
    skinnedMesh.castShadow = true;
    skinnedMesh.receiveShadow = false;
    skinnedMesh.frustumCulled = false;

    rootBones.forEach((rb) => skinnedMesh.add(rb));
    skinnedMesh.bind(skeleton);
    root.add(skinnedMesh);
    skinnedMeshes.push(skinnedMesh);
  }

  return {
    id: `pmx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: translateMMDName((modelNameEn || modelNameJp || fileName).replace(/\.(pmx|pmd)$/i, ''), 'MMD Model'),
    source: 'pmx',
    root,
    skinnedMeshes,
    bones,
    boneNames: bones.map((b) => b.name),
    morphNames,
    parts: modelParts,
    iks,
    grants: validatedGrants,
    movableBones,
    vertexCount,
    materialCount,
    chestCenterY: anatomy.chestCenterY,
    hipCenterY: anatomy.hipCenterY,
    modelHeight: height,
    baseY,
    anatomy,
    originalMaterials,
  };
}

function parsePMD(
  buffer: ArrayBuffer,
  fileName: string,
  textureMap: Map<string, THREE.Texture>,
  uniforms: JiggleShaderUniforms
): LoadedMMDModel {
  const r = new BinaryReader(buffer);
  r.offset = 3; // "Pmd"
  r.readFloat32(); // version
  const modelName = r.readShiftJisFixed(20);
  r.readShiftJisFixed(256); // comment

  const vertexCount = r.readUint32();
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const skinIndices = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);

  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < vertexCount; i++) {
    const px = r.readFloat32() * MMD_SCALE;
    const py = r.readFloat32() * MMD_SCALE;
    const pz = -r.readFloat32() * MMD_SCALE;
    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;

    normals[i * 3] = r.readFloat32();
    normals[i * 3 + 1] = r.readFloat32();
    normals[i * 3 + 2] = -r.readFloat32();
    uvs[i * 2] = r.readFloat32();
    uvs[i * 2 + 1] = 1 - r.readFloat32();

    const b0 = r.readUint16();
    const b1 = r.readUint16();
    const w0 = r.readUint8() / 100;
    r.readUint8(); // edge flag
    skinIndices[i * 4] = b0;
    skinIndices[i * 4 + 1] = b1;
    skinWeights[i * 4] = w0;
    skinWeights[i * 4 + 1] = 1 - w0;
  }

  const indexCount = r.readUint32();
  const indices = new Uint32Array(indexCount);
  for (let i = 0; i < indexCount; i += 3) {
    const i0 = r.readUint16();
    const i1 = r.readUint16();
    const i2 = r.readUint16();
    indices[i] = i0;
    indices[i + 1] = i2;
    indices[i + 2] = i1;
  }

  const materialCount = r.readUint32();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const materials: THREE.Material[] = [];
  const modelParts: ModelPartInfo[] = [];
  const originalMaterials = new Map<THREE.Material, any>();
  let faceOffset = 0;

  for (let m = 0; m < materialCount; m++) {
    const dr = r.readFloat32();
    const dg = r.readFloat32();
    const db = r.readFloat32();
    const da = r.readFloat32();
    r.offset += 4 + 12 + 12 + 1 + 1; // spec + ambient + toon + edge
    const matFaceCount = r.readUint32();
    const texFile = r.readShiftJisFixed(20).split('*')[0];
    const map = findTexture(texFile, textureMap);
    const baseColor = map ? new THREE.Color(1, 1, 1) : new THREE.Color(dr, dg, db);

    const hasAlphaCutout =
      da >= 0.99 && materialNeedsAlphaCutout(map, uvs, indices, faceOffset, matFaceCount);
    const alphaTestVal = hasAlphaCutout ? 0.45 : 0.0;

    const mat = createMMDShaderMaterial(
      baseColor,
      map,
      da < 0.99,
      da,
      alphaTestVal,
      THREE.DoubleSide,
      0.55,
      0.08,
      uniforms
    );

    const rawMatName = texFile.replace(/\.[^.]+$/, '') || `Part ${m + 1}`;
    const englishMatName = translateMMDName(rawMatName, 'Outfit Part', m + 1);
    modelParts.push({
      id: `part_${m}`,
      materialIndex: m,
      meshIndex: 0,
      rawName: rawMatName,
      name: englishMatName,
      category: classifyPartCategory(rawMatName, englishMatName),
      visible: true,
    });

    originalMaterials.set(mat, {
      color: baseColor.clone(),
      map,
      emissive: new THREE.Color(0, 0, 0),
      transparent: da < 0.99,
      opacity: da,
      alphaTest: alphaTestVal,
      side: THREE.DoubleSide,
      roughness: 0.55,
      metalness: 0.08,
    });
    materials.push(mat);
    geometry.addGroup(faceOffset, matFaceCount, m);
    faceOffset += matFaceCount;
  }

  const boneCount = r.readUint16();
  const bones: THREE.Bone[] = [];
  const worldPositions: THREE.Vector3[] = [];
  const parentIndices: number[] = [];
  const movableBones = new Set<THREE.Bone>();

  for (let b = 0; b < boneCount; b++) {
    const name = r.readShiftJisFixed(20);
    const parentIdx = r.readInt16();
    r.readInt16(); // tail
    const boneType = r.readUint8();
    r.readInt16(); // ik
    const px = r.readFloat32() * MMD_SCALE;
    const py = r.readFloat32() * MMD_SCALE;
    const pz = -r.readFloat32() * MMD_SCALE;

    const bone = new THREE.Bone();
    bone.name = name || `Bone_${b}`;
    if (
      boneType === 1 ||
      boneType === 4 ||
      boneType === 5 ||
      /センター|腰|全ての親|グルーブ|ik|ｉｋ/i.test(bone.name)
    ) {
      movableBones.add(bone);
    }
    bones.push(bone);
    worldPositions.push(new THREE.Vector3(px, py, pz));
    parentIndices.push(parentIdx);
  }

  let upperChestIdx = -1;
  let upperBodyIdx = -1;
  let lowerBodyIdx = -1;
  let waistIdx = -1;

  for (let b = 0; b < boneCount; b++) {
    const bn = bones[b].name;
    if (/^上半身2$|upper_chest|spine2/i.test(bn)) {
      if (upperChestIdx < 0) upperChestIdx = b;
    } else if (/^上半身$|upper_body|spine$/i.test(bn)) {
      if (upperBodyIdx < 0) upperBodyIdx = b;
    } else if (/^下半身$|lower_body|lowerbody/i.test(bn)) {
      if (lowerBodyIdx < 0) lowerBodyIdx = b;
    } else if (/^腰$|pelvis|hips$/i.test(bn)) {
      if (waistIdx < 0) waistIdx = b;
    }
  }

  const breastTargetParent = upperChestIdx >= 0 ? upperChestIdx : upperBodyIdx;
  const gluteTargetParent = lowerBodyIdx >= 0 ? lowerBodyIdx : waistIdx;

  for (let b = 0; b < boneCount; b++) {
    const bn = bones[b].name;
    const isBr = isBreastBone(bn);
    const isGl = isGluteBone(bn);

    if (isBr || isGl) {
      movableBones.delete(bones[b]);
      const curParent = parentIndices[b];
      const targetParent = isBr ? breastTargetParent : gluteTargetParent;
      const isOrphaned =
        curParent < 0 ||
        curParent === 0 ||
        curParent === 1 ||
        (curParent >= 0 &&
          curParent < boneCount &&
          /全ての親|センター|グルーブ|root|center|groove|master|mother/i.test(bones[curParent].name));

      if (isOrphaned && targetParent >= 0 && targetParent !== b) {
        parentIndices[b] = targetParent;
      }
    }
  }

  const rootBones: THREE.Bone[] = [];
  for (let b = 0; b < boneCount; b++) {
    const p = parentIndices[b];
    if (p >= 0 && p < boneCount && p !== b) {
      bones[p].add(bones[b]);
      bones[b].position.copy(worldPositions[b]).sub(worldPositions[p]);
    } else {
      rootBones.push(bones[b]);
      bones[b].position.copy(worldPositions[b]);
    }
  }

  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const skinnedMesh = new THREE.SkinnedMesh(geometry, materials);
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = false;
  skinnedMesh.frustumCulled = false;

  const root = new THREE.Group();
  root.name = modelName || fileName;
  rootBones.forEach((rb) => skinnedMesh.add(rb));
  skinnedMesh.bind(new THREE.Skeleton(bones));
  root.add(skinnedMesh);

  const safeMinY = isFinite(minY) ? minY : 0;
  const height = isFinite(maxY - safeMinY) && maxY > safeMinY ? maxY - safeMinY : 1.65;
  const baseY = -safeMinY;
  root.position.y = baseY;
  const anatomy = computeAnatomyFromBones(bones, worldPositions, safeMinY, height, positions);
  precomputeSoftBodyAttributes(geometry, anatomy, height, bones, false);

  return {
    id: `pmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: translateMMDName((modelName || fileName).replace(/\.pmd$/i, ''), 'MMD Model'),
    source: 'pmd',
    root,
    skinnedMeshes: [skinnedMesh],
    bones,
    boneNames: bones.map((b) => b.name),
    morphNames: [],
    parts: modelParts,
    iks: [],
    grants: [],
    movableBones,
    vertexCount,
    materialCount,
    chestCenterY: anatomy.chestCenterY,
    hipCenterY: anatomy.hipCenterY,
    modelHeight: height,
    baseY,
    anatomy,
    originalMaterials,
  };
}

// Helper to merge multiple sculpted body parts into one unified SkinnedMesh
function buildPart(
  geo: THREE.BufferGeometry,
  matIndex: number,
  boneA: number,
  boneB: number,
  weightA: number,
  offsetX = 0,
  offsetY = 0,
  offsetZ = 0,
  rotX = 0,
  rotY = 0,
  rotZ = 0
) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(offsetX, offsetY, offsetZ),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ)),
    new THREE.Vector3(1, 1, 1)
  );
  g.applyMatrix4(m);
  g.computeVertexNormals();

  const count = g.attributes.position.count;
  const sIdx = new Uint16Array(count * 4);
  const sWgt = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    sIdx[i * 4] = boneA;
    sIdx[i * 4 + 1] = boneB;
    sWgt[i * 4] = weightA;
    sWgt[i * 4 + 1] = 1 - weightA;
  }
  return { g, matIndex, sIdx, sWgt };
}

function renderAnimeFaceCanvas(blinkState: 'open' | 'half' | 'closed'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffe2d1';
  ctx.fillRect(0, 0, 256, 256);

  // Warm rosy cheek blush + subtle anime highlight strokes
  const blushGradL = ctx.createRadialGradient(82, 151, 2, 82, 151, 24);
  blushGradL.addColorStop(0, 'rgba(244, 108, 128, 0.52)');
  blushGradL.addColorStop(1, 'rgba(244, 108, 128, 0)');
  ctx.fillStyle = blushGradL;
  ctx.fillRect(52, 126, 62, 50);

  const blushGradR = ctx.createRadialGradient(174, 151, 2, 174, 151, 24);
  blushGradR.addColorStop(0, 'rgba(244, 108, 128, 0.52)');
  blushGradR.addColorStop(1, 'rgba(244, 108, 128, 0)');
  ctx.fillStyle = blushGradR;
  ctx.fillRect(142, 126, 62, 50);

  // Subtle eyebrows above eyes
  ctx.strokeStyle = '#3b2d44';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(74, 99);
  ctx.quadraticCurveTo(90, 94, 105, 99);
  ctx.moveTo(151, 99);
  ctx.quadraticCurveTo(166, 94, 182, 99);
  ctx.stroke();

  // Anime eyes (open / half-blink / closed blink)
  for (const cx of [90, 166]) {
    const isLeft = cx < 128;
    const outerX = isLeft ? cx - 17 : cx + 17;
    const innerX = isLeft ? cx + 15 : cx - 15;

    if (blinkState === 'closed') {
      // Soft curved closed blink lash arc with subtle upturned corner
      ctx.strokeStyle = '#181a28';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(innerX, 127);
      ctx.quadraticCurveTo(cx, 134, outerX, 125);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(205, 138, 125, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(innerX + (isLeft ? -2 : 2), 118);
      ctx.quadraticCurveTo(cx, 115, outerX + (isLeft ? 3 : -3), 119);
      ctx.stroke();
    } else {
      // Draw full eye first
      ctx.fillStyle = '#181a28';
      ctx.beginPath();
      ctx.ellipse(cx, 126, 15, 19, 0, 0, Math.PI * 2);
      ctx.fill();

      const iris = ctx.createLinearGradient(cx, 110, cx, 144);
      iris.addColorStop(0, '#0ea5e9');
      iris.addColorStop(1, '#22d3ee');
      ctx.fillStyle = iris;
      ctx.beginPath();
      ctx.ellipse(cx, 128, 11, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#090b12';
      ctx.beginPath();
      ctx.arc(cx, 129, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx - 4, 121, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + 4, 135, 2, 0, Math.PI * 2);
      ctx.fill();

      if (blinkState === 'half') {
        // Mask upper half with eyelid skin + lowering eyelash curve
        ctx.fillStyle = '#ffe2d1';
        ctx.fillRect(cx - 19, 104, 38, 22);

        ctx.strokeStyle = '#181a28';
        ctx.lineWidth = 4.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(innerX, 124);
        ctx.quadraticCurveTo(cx, 129, outerX, 123);
        ctx.stroke();
      } else {
        // Upper lash emphasis for bright open eye
        ctx.strokeStyle = '#181a28';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(innerX, 114);
        ctx.quadraticCurveTo(cx, 104, outerX, 114);
        ctx.stroke();
      }
    }
  }

  // Cheerful warm smiling anime mouth
  ctx.fillStyle = 'rgba(232, 108, 120, 0.38)';
  ctx.beginPath();
  ctx.moveTo(116, 162);
  ctx.quadraticCurveTo(128, 174, 140, 162);
  ctx.quadraticCurveTo(128, 167, 116, 162);
  ctx.fill();

  ctx.strokeStyle = '#c85a64';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(115, 162);
  ctx.quadraticCurveTo(128, 174, 141, 162);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAnimeFaceTextures(): [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture] {
  return [
    renderAnimeFaceCanvas('open'),
    renderAnimeFaceCanvas('half'),
    renderAnimeFaceCanvas('closed'),
  ];
}

// Built-In Studio MMD Character with dedicated Breast L/R & Glute/Ass L/R bones + sculpted silhouette
export function createStudioMMDCharacter(
  variant: 'aria_idol' | 'luna_cyber',
  uniforms: JiggleShaderUniforms
): LoadedMMDModel {
  const isAria = variant === 'aria_idol';

  // Bone indices (standard MMD hierarchy with Lower Body + Foot IK chains)
  // 0: 全ての親, 1: センター, 2: グルーブ, 3: 腰, 4: 下半身
  // 5: 上半身, 6: 上半身2, 7: 首, 8: 頭
  // 9: 左胸 (Breast L), 10: 右胸 (Breast R)
  // 11: 左尻 (Ass L), 12: 右尻 (Ass R)
  // 13: 左腕, 14: 左ひじ, 15: 右腕, 16: 右ひじ
  // 17: 左足, 18: 左ひざ, 19: 左足首
  // 20: 右足, 21: 右ひざ, 22: 右足首
  // 23: 左足ＩＫ, 24: 右足ＩＫ
  const boneSpecs: [string, number, [number, number, number], boolean][] = [
    ['全ての親', -1, [0, 0, 0], true],
    ['センター', 0, [0, 0.88, 0], true],
    ['グルーブ', 1, [0, 0, 0], true],
    ['腰', 2, [0, 0, 0], true],
    ['下半身', 3, [0, -0.02, 0], false],
    ['上半身', 3, [0, 0.1, 0], false],
    ['上半身2', 5, [0, 0.18, 0], false],
    ['首', 6, [0, 0.2, 0], false],
    ['頭', 7, [0, 0.1, 0], false],
    ['左胸', 6, [0.068, 0.055, 0.055], false],
    ['右胸', 6, [-0.068, 0.055, 0.055], false],
    ['左尻', 4, [0.058, -0.004, -0.008], false],
    ['右尻', 4, [-0.058, -0.004, -0.008], false],
    ['左腕', 6, [0.16, 0.14, 0], false],
    ['左ひじ', 13, [0.22, 0, 0], false],
    ['右腕', 6, [-0.16, 0.14, 0], false],
    ['右ひじ', 15, [-0.22, 0, 0], false],
    ['左足', 4, [0.09, -0.06, 0], false],
    ['左ひざ', 17, [0, -0.38, 0], false],
    ['左足首', 18, [0, -0.38, 0], false],
    ['右足', 4, [-0.09, -0.06, 0], false],
    ['右ひざ', 20, [0, -0.38, 0], false],
    ['右足首', 21, [0, -0.38, 0], false],
    ['左足ＩＫ', 0, [0.09, 0.04, 0], true],
    ['右足ＩＫ', 0, [-0.09, 0.04, 0], true],
  ];

  const movableBones = new Set<THREE.Bone>();
  const bones: THREE.Bone[] = boneSpecs.map(([name, , pos, movable]) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(pos[0], pos[1], pos[2]);
    if (movable) movableBones.add(b);
    return b;
  });
  boneSpecs.forEach(([, parent], idx) => {
    if (parent >= 0) bones[parent].add(bones[idx]);
  });

  const iks: PMXIKData[] = [
    {
      target: 23, // 左足ＩＫ
      effector: 19, // 左足首
      iteration: 20,
      maxAngle: 1.5,
      links: [
        {
          index: 18, // 左ひざ
          rotationMin: new THREE.Vector3(0.01, 0, 0),
          rotationMax: new THREE.Vector3(2.7, 0, 0),
        },
        { index: 17 }, // 左足
      ],
    },
    {
      target: 24, // 右足ＩＫ
      effector: 22, // 右足首
      iteration: 20,
      maxAngle: 1.5,
      links: [
        {
          index: 21, // 右ひざ
          rotationMin: new THREE.Vector3(0.01, 0, 0),
          rotationMax: new THREE.Vector3(2.7, 0, 0),
        },
        { index: 20 }, // 右足
      ],
    },
  ];

  // Materials: 0 Body Skin, 1 Shirt / Top, 2 Skirt, 3 Hair, 4 Face, 5 Boots
  const faceTextures = createAnimeFaceTextures();
  const faceTex = faceTextures[0];
  const skinCol = new THREE.Color('#ffe0cf');
  const shirtCol = new THREE.Color(isAria ? '#1e2436' : '#0f172a');
  const skirtCol = new THREE.Color(isAria ? '#f43f5e' : '#06b6d4');
  const hairCol = new THREE.Color(isAria ? '#2e1e3d' : '#1b3554');
  const trimCol = new THREE.Color('#0f111a');

  const shirtMat = createMMDShaderMaterial(shirtCol, null, false, 1, 0, THREE.DoubleSide, 0.45, 0.15, uniforms);
  shirtMat.polygonOffset = true;
  shirtMat.polygonOffsetFactor = -1;
  shirtMat.polygonOffsetUnits = -1;

  const skirtMat = createMMDShaderMaterial(skirtCol, null, false, 1, 0, THREE.DoubleSide, 0.32, 0.35, uniforms);
  skirtMat.polygonOffset = true;
  skirtMat.polygonOffsetFactor = -1;
  skirtMat.polygonOffsetUnits = -1;

  const faceMat = createMMDShaderMaterial(new THREE.Color(1, 1, 1), faceTex, false, 1, 0, THREE.FrontSide, 0.68, 0.0, uniforms);
  faceMat.userData.blinkMaps = faceTextures;

  const mats: THREE.Material[] = [
    createMMDShaderMaterial(skinCol, null, false, 1, 0, THREE.FrontSide, 0.65, 0.02, uniforms),
    shirtMat,
    skirtMat,
    createMMDShaderMaterial(hairCol, null, false, 1, 0, THREE.DoubleSide, 0.38, 0.1, uniforms),
    faceMat,
    createMMDShaderMaterial(trimCol, null, false, 1, 0, THREE.FrontSide, 0.25, 0.4, uniforms),
  ];

  const originalMaterials = new Map<THREE.Material, any>();
  mats.forEach((mat) => {
    const std = mat as THREE.MeshStandardMaterial;
    originalMaterials.set(mat, {
      color: std.color.clone(),
      map: std.map,
      emissive: new THREE.Color(0, 0, 0),
      transparent: false,
      opacity: 1,
      alphaTest: 0,
      side: std.side,
      roughness: std.roughness,
      metalness: std.metalness,
    });
  });

  // Sculpted Anatomical Base Body (0) + Removable Shirt (1) & Skirt (2) layers
  const parts = [
    // Inner Sculpted Body Skin (Pelvis, Glutes, Torso, Breasts) so removing Skirt or Shirt leaves clean anatomy
    buildPart(new THREE.CylinderGeometry(0.098, 0.128, 0.22, 20), 0, 4, 3, 0.85, 0, 0.90, 0),
    buildPart(new THREE.SphereGeometry(0.094, 20, 16), 0, 11, 4, 0.88, 0.068, 0.83, -0.048),
    buildPart(new THREE.SphereGeometry(0.094, 20, 16), 0, 12, 4, 0.88, -0.068, 0.83, -0.048),
    buildPart(new THREE.CylinderGeometry(0.128, 0.096, 0.26, 20), 0, 5, 6, 0.5, 0, 1.12, 0),
    buildPart(new THREE.SphereGeometry(0.080, 20, 16), 0, 9, 6, 0.85, 0.070, 1.19, 0.072),
    buildPart(new THREE.SphereGeometry(0.080, 20, 16), 0, 10, 6, 0.85, -0.070, 1.19, 0.072),

    // Removable Shirt / Top (Material 1) — identical bone weights so it jiggles smoothly with body
    buildPart(new THREE.CylinderGeometry(0.138, 0.105, 0.25, 20, 1, false), 1, 5, 6, 0.5, 0, 1.12, 0),
    buildPart(new THREE.SphereGeometry(0.086, 20, 16), 1, 9, 6, 0.85, 0.070, 1.19, 0.073),
    buildPart(new THREE.SphereGeometry(0.086, 20, 16), 1, 10, 6, 0.85, -0.070, 1.19, 0.073),
    buildPart(new THREE.TorusGeometry(0.095, 0.015, 10, 24), 1, 6, 5, 0.9, 0, 1.29, 0.01, Math.PI / 2, 0, 0),

    // Removable Skirt & Waist Belt (Material 2)
    buildPart(new THREE.CylinderGeometry(0.132, 0.146, 0.06, 22, 1, false), 2, 4, 3, 0.85, 0, 0.92, 0),
    buildPart(new THREE.CylinderGeometry(0.144, 0.205, 0.22, 24, 1, true), 2, 4, 11, 0.72, 0, 0.80, 0),

    // Neck & Head (Face UV mapped forward)
    buildPart(new THREE.CylinderGeometry(0.044, 0.052, 0.11, 14), 0, 7, 6, 0.85, 0, 1.38, 0),
    buildPart(new THREE.SphereGeometry(0.132, 24, 20), 4, 8, 7, 0.95, 0, 1.52, 0.01, 0, -Math.PI / 2, 0),

    // Stylized Hair Crown & Twin Tails (Material 3)
    buildPart(new THREE.SphereGeometry(0.142, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), 3, 8, 7, 0.96, 0, 1.54, -0.01, -0.22, 0, 0),
    buildPart(new THREE.ConeGeometry(0.055, 0.42, 14), 3, 8, 6, 0.82, 0.14, 1.38, -0.05, 0.15, 0, -0.25),
    buildPart(new THREE.ConeGeometry(0.055, 0.42, 14), 3, 8, 6, 0.82, -0.14, 1.38, -0.05, 0.15, 0, 0.25),

    // Left Arm + Forearm + Hand
    buildPart(new THREE.CylinderGeometry(0.042, 0.036, 0.23, 12), 0, 13, 14, 0.78, 0.26, 1.28, 0, 0, 0, Math.PI / 2),
    buildPart(new THREE.CylinderGeometry(0.034, 0.028, 0.22, 12), 0, 14, 13, 0.88, 0.48, 1.28, 0, 0, 0, Math.PI / 2),
    buildPart(new THREE.SphereGeometry(0.035, 12, 10), 0, 14, 13, 0.95, 0.60, 1.28, 0),

    // Right Arm + Forearm + Hand
    buildPart(new THREE.CylinderGeometry(0.042, 0.036, 0.23, 12), 0, 15, 16, 0.78, -0.26, 1.28, 0, 0, 0, Math.PI / 2),
    buildPart(new THREE.CylinderGeometry(0.034, 0.028, 0.22, 12), 0, 16, 15, 0.88, -0.48, 1.28, 0, 0, 0, Math.PI / 2),
    buildPart(new THREE.SphereGeometry(0.035, 12, 10), 0, 16, 15, 0.95, -0.60, 1.28, 0),

    // Left Leg (Thigh + Calf + Boot)
    buildPart(new THREE.CylinderGeometry(0.072, 0.052, 0.39, 16), 0, 17, 18, 0.75, 0.09, 0.61, 0),
    buildPart(new THREE.CylinderGeometry(0.050, 0.036, 0.38, 14), 5, 18, 17, 0.9, 0.09, 0.23, 0),
    buildPart(new THREE.BoxGeometry(0.082, 0.065, 0.16), 5, 19, 18, 0.95, 0.09, 0.035, 0.04),

    // Right Leg (Thigh + Calf + Boot)
    buildPart(new THREE.CylinderGeometry(0.072, 0.052, 0.39, 16), 0, 20, 21, 0.75, -0.09, 0.61, 0),
    buildPart(new THREE.CylinderGeometry(0.050, 0.036, 0.38, 14), 5, 21, 20, 0.9, -0.09, 0.23, 0),
    buildPart(new THREE.BoxGeometry(0.082, 0.065, 0.16), 5, 22, 21, 0.95, -0.09, 0.035, 0.04),
  ];

  // Combine parts into single indexed-free multi-group SkinnedMesh
  let totalVerts = 0;
  for (const p of parts) totalVerts += p.g.attributes.position.count;

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  const idxArr = new Uint16Array(totalVerts * 4);
  const wgtArr = new Float32Array(totalVerts * 4);

  const mergedGeo = new THREE.BufferGeometry();
  let cursor = 0;
  for (const p of parts) {
    const count = p.g.attributes.position.count;
    posArr.set(p.g.attributes.position.array as Float32Array, cursor * 3);
    normArr.set(p.g.attributes.normal.array as Float32Array, cursor * 3);
    if (p.g.attributes.uv) {
      uvArr.set(p.g.attributes.uv.array as Float32Array, cursor * 2);
    }
    idxArr.set(p.sIdx, cursor * 4);
    wgtArr.set(p.sWgt, cursor * 4);
    mergedGeo.addGroup(cursor, count, p.matIndex);
    cursor += count;
    p.g.dispose();
  }

  mergedGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  mergedGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  mergedGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idxArr, 4));
  mergedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgtArr, 4));
  mergedGeo.computeBoundingBox();
  mergedGeo.computeBoundingSphere();

  const studioAnatomy: ModelAnatomyBounds = {
    minY: 0,
    chestCenterY: 1.19,
    chestCenterZ: 0.072,
    chestHalfX: 0.070,
    hipCenterY: 0.83,
    hipCenterZ: -0.048,
    hipHalfX: 0.068,
    thighTopY: 0.81,
    kneeY: 0.42,
    thighHalfX: 0.090,
    thighCenterZ: 0.0,
  };
  precomputeSoftBodyAttributes(mergedGeo, studioAnatomy, 1.66, bones, false);

  const mesh = new THREE.SkinnedMesh(mergedGeo, mats);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));

  const root = new THREE.Group();
  root.name = isAria ? 'Aria (Studio Idol)' : 'Luna (Cyber Rig)';
  root.add(mesh);

  const modelParts: ModelPartInfo[] = [
    { id: 'part_1', materialIndex: 1, meshIndex: 0, rawName: 'シャツ', name: 'Shirt', category: 'clothing', visible: true },
    { id: 'part_2', materialIndex: 2, meshIndex: 0, rawName: 'スカート', name: 'Skirt', category: 'clothing', visible: true },
    { id: 'part_3', materialIndex: 3, meshIndex: 0, rawName: '髪', name: 'Hair', category: 'hair', visible: true },
    { id: 'part_5', materialIndex: 5, meshIndex: 0, rawName: 'ブーツ', name: 'Boots', category: 'clothing', visible: true },
    { id: 'part_0', materialIndex: 0, meshIndex: 0, rawName: '肌', name: 'Body Skin', category: 'body', visible: true },
    { id: 'part_4', materialIndex: 4, meshIndex: 0, rawName: '顔', name: 'Face', category: 'face', visible: true },
  ];

  return {
    id: `builtin_${variant}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    name: root.name,
    source: 'builtin',
    root,
    skinnedMeshes: [mesh],
    bones,
    boneNames: bones.map((b) => b.name),
    morphNames: [],
    parts: modelParts,
    iks,
    grants: [],
    movableBones,
    vertexCount: totalVerts,
    materialCount: mats.length,
    chestCenterY: 1.19,
    hipCenterY: 0.84,
    modelHeight: 1.66,
    baseY: 0,
    anatomy: studioAnatomy,
    originalMaterials,
  };
}
