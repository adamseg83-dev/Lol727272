import {
  CustomShader,
  ShaderParams,
  StudioGlobalSettings,
} from '../types';
import {
  DEFAULT_BODY_PROPORTIONS,
  DEFAULT_PER_SHADER_PARAMS,
  createDefaultShaderSettingsMap,
  sanitizeShaderId,
} from './ShaderLibrary';
import { DEFAULT_JELLY_CONFIG } from './JellyJiggleEngine';

function sanitizeCustomShadersList(raw: unknown): CustomShader[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: CustomShader[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const cs = item as Partial<CustomShader>;
    if (!cs.id || !cs.name) continue;
    const safeBase = sanitizeShaderId(cs.baseShader, 'dlss5');
    cleaned.push({
      id: String(cs.id),
      name: String(cs.name),
      baseShader: safeBase,
      badge: typeof cs.badge === 'string' ? cs.badge : `Custom · ${safeBase}`,
      swatch: typeof cs.swatch === 'string' ? cs.swatch : '#22d3ee',
      params: {
        ...DEFAULT_PER_SHADER_PARAMS[safeBase],
        ...(cs.params && typeof cs.params === 'object' ? cs.params : {}),
      },
      createdAt: typeof cs.createdAt === 'number' ? cs.createdAt : Date.now(),
    });
  }
  return cleaned;
}

function mergeSafeShaderSettings(
  incoming?: Record<string, ShaderParams>
): Record<string, ShaderParams> {
  const defaults = createDefaultShaderSettingsMap();
  if (!incoming || typeof incoming !== 'object') return defaults;
  return {
    dlss5: { ...defaults.dlss5, ...(incoming.dlss5 || {}) },
    metallic: { ...defaults.metallic, ...(incoming.metallic || {}) },
  };
}

export const STUDIO_SETTINGS_KEY = 'mmd_studio_user_settings_v2';
export const CUSTOM_SHADERS_STORAGE_KEY = 'mmd_studio_custom_shaders_v2';

export const DEFAULT_STUDIO_SETTINGS: StudioGlobalSettings = {
  version: 2,
  bodyProportions: { ...DEFAULT_BODY_PROPORTIONS },
  shaderId: 'dlss5',
  activeCustomShaderId: null,
  customShaders: [],
  shaderSettings: createDefaultShaderSettingsMap(),
  backdrop: 'obsidian',
  cameraMode: 'free360',
  gazeAtCamera: true,
  jellyConfig: {
    ...DEFAULT_JELLY_CONFIG,
    parts: { ...DEFAULT_JELLY_CONFIG.parts },
  },
  playbackSpeed: 1.0,
  uiOpacity: 0.75,
  characterTransform: { posX: 0, posZ: 0, rotationY: 0 },
  importedStageState: null,
  lastSavedAt: Date.now(),
};

/**
 * Load all user-configured settings from localStorage.
 * If no saved settings exist, returns defaults.
 */
export function loadStudioGlobalSettings(): StudioGlobalSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_STUDIO_SETTINGS };

  try {
    const raw = localStorage.getItem(STUDIO_SETTINGS_KEY);
    if (!raw) {
      // Also check if any custom shaders exist in the dedicated key
      const customShaders = loadCustomShaders();
      return { ...DEFAULT_STUDIO_SETTINGS, customShaders };
    }

    const parsed = JSON.parse(raw) as Partial<StudioGlobalSettings>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_STUDIO_SETTINGS };
    }

    // Merge safely with defaults and migrate removed shader IDs (toon/simple_anime)
    const customShaders = Array.isArray(parsed.customShaders)
      ? sanitizeCustomShadersList(parsed.customShaders)
      : loadCustomShaders();

    const mergedShaderSettings = mergeSafeShaderSettings(parsed.shaderSettings);

    return {
      version: 2,
      bodyProportions: {
        ...DEFAULT_BODY_PROPORTIONS,
        ...(parsed.bodyProportions || {}),
      },
      shaderId: sanitizeShaderId(parsed.shaderId, 'dlss5'),
      activeCustomShaderId: parsed.activeCustomShaderId ?? null,
      customShaders,
      shaderSettings: mergedShaderSettings,
      backdrop: parsed.backdrop || 'obsidian',
      cameraMode: parsed.cameraMode || 'free360',
      gazeAtCamera: parsed.gazeAtCamera !== undefined ? Boolean(parsed.gazeAtCamera) : true,
      jellyConfig: {
        ...DEFAULT_JELLY_CONFIG,
        ...(parsed.jellyConfig || {}),
        parts: {
          ...DEFAULT_JELLY_CONFIG.parts,
          ...(parsed.jellyConfig?.parts || {}),
        },
      },
      playbackSpeed: typeof parsed.playbackSpeed === 'number' ? parsed.playbackSpeed : 1.0,
      uiOpacity: typeof parsed.uiOpacity === 'number' ? parsed.uiOpacity : 0.75,
      characterTransform: {
        posX: typeof parsed.characterTransform?.posX === 'number' ? parsed.characterTransform.posX : 0,
        posZ: typeof parsed.characterTransform?.posZ === 'number' ? parsed.characterTransform.posZ : 0,
        rotationY: typeof parsed.characterTransform?.rotationY === 'number' ? parsed.characterTransform.rotationY : 0,
      },
      importedStageState: parsed.importedStageState ?? null,
      lastSavedAt: parsed.lastSavedAt || Date.now(),
    };
  } catch (err) {
    console.warn('[SettingsStorage] Failed to read from localStorage:', err);
    return { ...DEFAULT_STUDIO_SETTINGS };
  }
}

/**
 * Persist studio settings to localStorage immediately.
 */
export function saveStudioGlobalSettings(settings: StudioGlobalSettings): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const toSave: StudioGlobalSettings = {
      ...settings,
      lastSavedAt: Date.now(),
    };
    localStorage.setItem(STUDIO_SETTINGS_KEY, JSON.stringify(toSave));

    // Also persist custom shaders to dedicated key for quick lookup
    if (Array.isArray(settings.customShaders)) {
      saveCustomShaders(settings.customShaders);
    }
    return true;
  } catch (err) {
    console.warn('[SettingsStorage] Failed to save to localStorage:', err);
    return false;
  }
}

/**
 * Load standalone custom shaders list from storage.
 */
export function loadCustomShaders(): CustomShader[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_SHADERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeCustomShadersList(parsed);
  } catch {
    return [];
  }
}

/**
 * Save custom shaders list to storage.
 */
export function saveCustomShaders(shaders: CustomShader[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_SHADERS_STORAGE_KEY, JSON.stringify(shaders));
  } catch (err) {
    console.warn('[SettingsStorage] Failed to save custom shaders:', err);
  }
}

/**
 * Export all studio settings and custom shaders as a JSON file download for phone storage.
 */
export function exportSettingsToFile(settings: StudioGlobalSettings): void {
  const data = JSON.stringify(
    {
      ...settings,
      exportedAt: new Date().toISOString(),
      appName: 'MMD Studio',
    },
    null,
    2
  );

  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `mmd_studio_settings_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Parse an imported settings JSON file and return validated StudioGlobalSettings.
 */
export async function importSettingsFromFile(file: File): Promise<StudioGlobalSettings> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<StudioGlobalSettings>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid settings JSON format');
  }

  // Validate and merge with defaults
  const merged: StudioGlobalSettings = {
    version: 2,
    bodyProportions: {
      ...DEFAULT_BODY_PROPORTIONS,
      ...(parsed.bodyProportions || {}),
    },
    shaderId: sanitizeShaderId(parsed.shaderId, 'dlss5'),
    activeCustomShaderId: parsed.activeCustomShaderId ?? null,
    customShaders: sanitizeCustomShadersList(parsed.customShaders),
    shaderSettings: mergeSafeShaderSettings(parsed.shaderSettings),
    backdrop: parsed.backdrop || 'obsidian',
    cameraMode: parsed.cameraMode || 'free360',
    gazeAtCamera: parsed.gazeAtCamera !== undefined ? Boolean(parsed.gazeAtCamera) : true,
    jellyConfig: {
      ...DEFAULT_JELLY_CONFIG,
      ...(parsed.jellyConfig || {}),
      parts: {
        ...DEFAULT_JELLY_CONFIG.parts,
        ...(parsed.jellyConfig?.parts || {}),
      },
    },
    playbackSpeed: typeof parsed.playbackSpeed === 'number' ? parsed.playbackSpeed : 1.0,
    uiOpacity: typeof parsed.uiOpacity === 'number' ? parsed.uiOpacity : 0.75,
    characterTransform: {
      posX: typeof parsed.characterTransform?.posX === 'number' ? parsed.characterTransform.posX : 0,
      posZ: typeof parsed.characterTransform?.posZ === 'number' ? parsed.characterTransform.posZ : 0,
      rotationY: typeof parsed.characterTransform?.rotationY === 'number' ? parsed.characterTransform.rotationY : 0,
    },
    importedStageState: parsed.importedStageState ?? null,
    lastSavedAt: Date.now(),
  };

  saveStudioGlobalSettings(merged);
  return merged;
}
