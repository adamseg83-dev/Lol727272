import * as THREE from 'three';
import JSZip from 'jszip';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { linkMotionToAudio, saveCachedAsset } from './AssetCache';
import { parsePMXOrPMD } from './PMXParser';
import { createGlobalShaderUniforms } from './ShaderLibrary';

export interface ImportedBundleResult {
  modelFile?: { name: string; buffer: ArrayBuffer; textures: Map<string, THREE.Texture>; cacheId: string };
  modelFiles: { name: string; buffer: ArrayBuffer; textures: Map<string, THREE.Texture>; cacheId: string }[];
  vmdFiles: { name: string; buffer: ArrayBuffer; cacheId: string }[];
  audioFiles: { name: string; buffer: ArrayBuffer; mimeType: string; cacheId: string }[];
  summary: string;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tga']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus', 'weba']);

function extOf(name: string): string {
  return name.split('.').pop()?.toLowerCase() || '';
}

function isJunkEntryPath(pathOrName: string): boolean {
  const norm = pathOrName.replace(/\\/g, '/').toLowerCase();
  const segments = norm.split('/').filter(Boolean);
  if (segments.some((seg) => seg === '__macosx')) return true;
  const base = segments[segments.length - 1] || '';
  return base.startsWith('._') || base === '.ds_store' || base === 'thumbs.db' || base === 'desktop.ini';
}

function guessAudioMime(ext: string): string {
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'ogg' || ext === 'oga') return 'audio/ogg';
  if (ext === 'm4a') return 'audio/mp4';
  if (ext === 'aac') return 'audio/aac';
  if (ext === 'flac') return 'audio/flac';
  if (ext === 'opus') return 'audio/opus';
  if (ext === 'weba') return 'audio/webm';
  return 'audio/mpeg';
}

function guessImageMime(ext: string): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'bmp') return 'image/bmp';
  if (ext === 'gif') return 'image/gif';
  return 'image/jpeg';
}

function getMaxTextureDim(): number {
  const isMobile = typeof window !== 'undefined' && (window.innerWidth < 820 || /Android|Mobile/i.test(navigator.userAgent));
  // 1024px on mobile GPUs (Helio G96 / Mali-G57) cuts VRAM usage by up to 16x vs 4K textures with crisp look
  return isMobile ? 1024 : 2048;
}

function downscaleImageIfNeeded(img: HTMLImageElement, maxDim: number): HTMLImageElement | HTMLCanvasElement {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w <= maxDim && h <= maxDim) return img;
  const scale = maxDim / Math.max(w, h);
  const nw = Math.max(1, Math.round(w * scale));
  const nh = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = nw;
  canvas.height = nh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return img;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, nw, nh);
  return canvas;
}

let _alphaProbeCanvas: HTMLCanvasElement | null = null;
let _alphaProbeCtx: CanvasRenderingContext2D | null = null;

function detectImageAlphaInfo(
  source: HTMLImageElement | HTMLCanvasElement,
  ext: string
): { hasAlpha: boolean; alphaGrid?: Uint8Array } {
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'bmp') return { hasAlpha: false };
  try {
    if (!_alphaProbeCanvas) {
      _alphaProbeCanvas = document.createElement('canvas');
      _alphaProbeCanvas.width = 64;
      _alphaProbeCanvas.height = 64;
      _alphaProbeCtx = _alphaProbeCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!_alphaProbeCtx) return { hasAlpha: true };
    _alphaProbeCtx.clearRect(0, 0, 64, 64);
    _alphaProbeCtx.drawImage(source, 0, 0, 64, 64);
    const data = _alphaProbeCtx.getImageData(0, 0, 64, 64).data;
    const alphaGrid = new Uint8Array(256);
    let alphaPixels = 0;
    for (let py = 0; py < 64; py++) {
      const gy = py >> 2;
      const rowOff = py * 64;
      for (let px = 0; px < 64; px++) {
        if (data[(rowOff + px) * 4 + 3] < 210) {
          alphaPixels++;
          alphaGrid[gy * 16 + (px >> 2)] = 1;
        }
      }
    }
    // Require meaningful alpha pixels (>= 16 of 4096) so 1-2 border pixels don't disable hardware Early-Z/FPK
    if (alphaPixels < 16) return { hasAlpha: false };
    return { hasAlpha: true, alphaGrid };
  } catch {
    return { hasAlpha: true };
  }
}

function detectRawRgbaHasAlpha(data: ArrayLike<number> | undefined): boolean {
  if (!data || !data.length) return false;
  const step = Math.max(4, Math.floor(data.length / 4096) * 4);
  let alphaPixels = 0;
  for (let i = 3; i < data.length; i += step) {
    if (data[i] < 210) {
      alphaPixels++;
      if (alphaPixels >= 12) return true;
    }
  }
  return false;
}

async function decodeTexture(name: string, buffer: ArrayBuffer): Promise<THREE.Texture | null> {
  const ext = extOf(name);
  const maxDim = getMaxTextureDim();
  const isMobile = maxDim <= 1024;

  if (ext === 'tga') {
    try {
      const loader = new TGALoader();
      const parsed = loader.parse(buffer);
      const tex = new THREE.DataTexture(
        parsed.data,
        parsed.width,
        parsed.height,
        THREE.RGBAFormat
      );
      tex.flipY = true;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = isMobile ? 1 : 4;
      tex.userData.hasAlpha = detectRawRgbaHasAlpha(parsed.data);
      tex.needsUpdate = true;
      return tex;
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    const blob = new Blob([buffer], { type: guessImageMime(ext) });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const source = downscaleImageIfNeeded(img, maxDim);
      const tex = new THREE.Texture(source);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = isMobile ? 1 : 4;
      const alphaInfo = detectImageAlphaInfo(source, ext);
      tex.userData.hasAlpha = alphaInfo.hasAlpha;
      if (alphaInfo.alphaGrid) tex.userData.alphaGrid = alphaInfo.alphaGrid;
      tex.needsUpdate = true;
      URL.revokeObjectURL(url);
      resolve(tex);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

async function decodeTexturesBatched(
  rawImages: { path: string; buffer: ArrayBuffer }[],
  batchSize = 4
): Promise<Map<string, THREE.Texture>> {
  const textures = new Map<string, THREE.Texture>();
  for (let i = 0; i < rawImages.length; i += batchSize) {
    const batch = rawImages.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (img) => {
        const tex = await decodeTexture(img.path, img.buffer);
        if (tex) {
          textures.set(img.path, tex);
          const base = img.path.split('/').pop();
          if (base && !textures.has(base)) textures.set(base, tex);
        }
      })
    );
  }
  return textures;
}

export async function processImportedFiles(fileList: FileList | File[]): Promise<ImportedBundleResult> {
  const files = Array.from(fileList);
  const rawImages: { path: string; buffer: ArrayBuffer; mimeType: string }[] = [];
  const rawModels: { name: string; buffer: ArrayBuffer }[] = [];
  const rawVmds: { name: string; buffer: ArrayBuffer }[] = [];
  const rawAudios: { name: string; buffer: ArrayBuffer; mimeType: string }[] = [];

  for (const file of files) {
    const relOrName = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (isJunkEntryPath(relOrName)) continue;
    const ext = extOf(file.name);

    if (ext === 'zip') {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const entries = Object.values(zip.files).filter((entry) => !entry.dir && !isJunkEntryPath(entry.name));
      for (const entry of entries) {
        const eExt = extOf(entry.name);
        if (eExt === 'pmx' || eExt === 'pmd') {
          const buffer = await entry.async('arraybuffer');
          if (buffer.byteLength > 0) {
            rawModels.push({ name: entry.name.split('/').pop() || entry.name, buffer });
          }
        } else if (eExt === 'vmd') {
          const buffer = await entry.async('arraybuffer');
          if (buffer.byteLength > 0) {
            rawVmds.push({ name: entry.name.split('/').pop() || entry.name, buffer });
          }
        } else if (IMAGE_EXTS.has(eExt)) {
          const buffer = await entry.async('arraybuffer');
          if (buffer.byteLength > 0) {
            rawImages.push({
              path: entry.name.replace(/\\/g, '/').toLowerCase(),
              buffer,
              mimeType: guessImageMime(eExt),
            });
          }
        } else if (AUDIO_EXTS.has(eExt)) {
          const buffer = await entry.async('arraybuffer');
          if (buffer.byteLength > 0) {
            rawAudios.push({
              name: entry.name.split('/').pop() || entry.name,
              buffer,
              mimeType: guessAudioMime(eExt),
            });
          }
        }
      }
    } else if (ext === 'pmx' || ext === 'pmd') {
      const buffer = await file.arrayBuffer();
      if (buffer.byteLength > 0) {
        rawModels.push({ name: file.name, buffer });
      }
    } else if (ext === 'vmd') {
      const buffer = await file.arrayBuffer();
      if (buffer.byteLength > 0) {
        rawVmds.push({ name: file.name, buffer });
      }
    } else if (IMAGE_EXTS.has(ext)) {
      const buffer = await file.arrayBuffer();
      if (buffer.byteLength > 0) {
        rawImages.push({
          path: relOrName.replace(/\\/g, '/').toLowerCase(),
          buffer,
          mimeType: guessImageMime(ext),
        });
      }
    } else if (AUDIO_EXTS.has(ext)) {
      const buffer = await file.arrayBuffer();
      if (buffer.byteLength > 0) {
        rawAudios.push({
          name: file.name,
          buffer,
          mimeType: file.type && file.type.startsWith('audio/') ? file.type : guessAudioMime(ext),
        });
      }
    }
  }

  // Batched texture decode + mobile VRAM size cap to prevent OOM reloads on low-RAM phones
  const textures = await decodeTexturesBatched(rawImages, 4);

  // Cache imported assets in IndexedDB for offline library
  const modelFiles: ImportedBundleResult['modelFiles'] = [];
  for (const mod of rawModels) {
    const cacheId = `model_${mod.name}_${mod.buffer.byteLength}`;
    modelFiles.push({ name: mod.name, buffer: mod.buffer, textures, cacheId });
    await saveCachedAsset({
      id: cacheId,
      name: mod.name,
      kind: 'model',
      mimeType: 'application/octet-stream',
      buffer: mod.buffer,
      textures: rawImages,
      createdAt: Date.now(),
    });
  }

  // Prioritize the largest / real music track first so short/broken entries don't shadow the main song
  rawAudios.sort((a, b) => b.buffer.byteLength - a.buffer.byteLength);

  const audioFiles: ImportedBundleResult['audioFiles'] = [];
  for (const audio of rawAudios) {
    const cacheId = `audio_${audio.name}_${audio.buffer.byteLength}`;
    audioFiles.push({ name: audio.name, buffer: audio.buffer, mimeType: audio.mimeType, cacheId });
    await saveCachedAsset({
      id: cacheId,
      name: audio.name,
      kind: 'audio',
      mimeType: audio.mimeType,
      buffer: audio.buffer,
      createdAt: Date.now(),
    });
  }

  const primaryAudioId = audioFiles[0]?.cacheId;
  const vmdFiles: ImportedBundleResult['vmdFiles'] = [];
  for (const vmd of rawVmds) {
    const cacheId = `vmd_${vmd.name}_${vmd.buffer.byteLength}`;
    vmdFiles.push({ name: vmd.name, buffer: vmd.buffer, cacheId });
    if (primaryAudioId) {
      linkMotionToAudio(cacheId, primaryAudioId);
    }
    await saveCachedAsset({
      id: cacheId,
      name: vmd.name,
      kind: 'motion',
      mimeType: 'application/octet-stream',
      buffer: vmd.buffer,
      linkedAudioId: primaryAudioId,
      createdAt: Date.now(),
    });
  }

  const modelFile = modelFiles[0];
  const summaryParts: string[] = [];
  if (modelFiles.length > 0) {
    summaryParts.push(`Model: ${modelFiles.map((m) => m.name).join(', ')} (${textures.size} tex)`);
  }
  if (vmdFiles.length > 0) summaryParts.push(`Motion: ${vmdFiles.map((v) => v.name).join(', ')}`);
  if (audioFiles.length > 0) summaryParts.push(`Audio: ${audioFiles.map((a) => a.name).join(', ')}`);

  return {
    modelFile,
    modelFiles,
    vmdFiles,
    audioFiles,
    summary: summaryParts.length > 0 ? summaryParts.join(' · ') : 'No supported PMX/PMD, VMD, or audio files detected.',
  };
}

export async function decodeTexturesFromCache(
  rawImages: { path: string; buffer: ArrayBuffer }[]
): Promise<Map<string, THREE.Texture>> {
  return decodeTexturesBatched(rawImages, 4);
}

export type ImportedStageResult =
  | { type: '3d_mesh'; object: THREE.Object3D; name: string; format: string }
  | { type: 'panorama'; texture: THREE.Texture; name: string; format: string };

export async function processImportedStageFile(file: File): Promise<ImportedStageResult> {
  const ext = extOf(file.name);
  const baseName = file.name.replace(/\.[^/.]+$/, '');

  // 1. Image Panorama / Skybox Backdrop
  if (IMAGE_EXTS.has(ext)) {
    const url = URL.createObjectURL(file);
    const tex = await new Promise<THREE.Texture>((resolve, reject) => {
      new THREE.TextureLoader().load(url, resolve, undefined, reject);
    });
    URL.revokeObjectURL(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { type: 'panorama', texture: tex, name: baseName, format: ext };
  }

  // 2. GLTF / GLB Stage
  if (ext === 'glb' || ext === 'gltf') {
    const buffer = await file.arrayBuffer();
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buffer, '');
    return { type: '3d_mesh', object: gltf.scene, name: baseName, format: ext };
  }

  // 3. OBJ Stage
  if (ext === 'obj') {
    const text = await file.text();
    const loader = new OBJLoader();
    const obj = loader.parse(text);
    return { type: '3d_mesh', object: obj, name: baseName, format: 'obj' };
  }

  // 4. Standalone PMX / PMD Stage
  if (ext === 'pmx' || ext === 'pmd') {
    const buffer = await file.arrayBuffer();
    const uniforms = createGlobalShaderUniforms();
    const model = parsePMXOrPMD(buffer, file.name, new Map(), uniforms);
    return { type: '3d_mesh', object: model.root, name: model.name || baseName, format: ext };
  }

  // 5. ZIP Stage Archive (PMX + textures or GLTF + textures)
  if (ext === 'zip') {
    const zip = await JSZip.loadAsync(file);
    const rawImages: { path: string; buffer: ArrayBuffer }[] = [];
    let stageModelBuffer: { name: string; buffer: ArrayBuffer; ext: string } | null = null;

    for (const [path, entry] of Object.entries(zip.files)) {
      if (entry.dir || isJunkEntryPath(path)) continue;
      const entryExt = extOf(entry.name);
      if (entryExt === 'pmx' || entryExt === 'pmd' || entryExt === 'glb' || entryExt === 'gltf' || entryExt === 'obj') {
        if (!stageModelBuffer || entryExt === 'pmx') {
          const buf = await entry.async('arraybuffer');
          stageModelBuffer = { name: entry.name, buffer: buf, ext: entryExt };
        }
      } else if (IMAGE_EXTS.has(entryExt)) {
        const buf = await entry.async('arraybuffer');
        rawImages.push({ path: entry.name, buffer: buf });
      }
    }

    if (!stageModelBuffer) {
      throw new Error('No 3D stage model (.pmx, .glb, .obj) found inside zip archive.');
    }

    if (stageModelBuffer.ext === 'glb' || stageModelBuffer.ext === 'gltf') {
      const loader = new GLTFLoader();
      const gltf = await loader.parseAsync(stageModelBuffer.buffer, '');
      return { type: '3d_mesh', object: gltf.scene, name: baseName, format: stageModelBuffer.ext };
    }

    if (stageModelBuffer.ext === 'obj') {
      const text = new TextDecoder().decode(stageModelBuffer.buffer);
      const loader = new OBJLoader();
      const obj = loader.parse(text);
      return { type: '3d_mesh', object: obj, name: baseName, format: 'obj' };
    }

    const textures = await decodeTexturesBatched(rawImages, 4);
    const uniforms = createGlobalShaderUniforms();
    const model = parsePMXOrPMD(stageModelBuffer.buffer, stageModelBuffer.name, textures, uniforms);
    return { type: '3d_mesh', object: model.root, name: model.name || baseName, format: stageModelBuffer.ext };
  }

  throw new Error(`Unsupported stage file format: .${ext}. Please use .pmx, .glb, .obj, .zip, or image backdrops.`);
}

