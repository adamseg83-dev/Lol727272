import JSZip from 'jszip';
import { loadShaderSettingsMap } from './ShaderLibrary';
import { loadUserJellyConfig } from './JellyJiggleEngine';

// Vite eager raw source globs so the downloaded .zip includes the complete source code cleanly
const sourceModules = import.meta.glob(
  [
    '/src/**/*.{ts,tsx,css}',
    '/public/**/*',
    '/index.html',
    '/package.json',
    '/tsconfig.json',
    '/vite.config.ts',
    '/metadata.json',
  ],
  { query: '?raw', import: 'default', eager: true }
) as Record<string, string>;

interface CompiledAPKPayload {
  indexHtml: string;
  appJs: string;
  styleCss: string;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function fetchCompiledAPKPayload(): Promise<CompiledAPKPayload> {
  const res = await fetch('./freewebtoapk-bundle.json', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Packager returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as Partial<CompiledAPKPayload>;
  if (!data.indexHtml || !data.appJs) {
    throw new Error('Compiled FreeWebToAPK payload was incomplete.');
  }
  return {
    indexHtml: data.indexHtml,
    appJs: data.appJs,
    styleCss: data.styleCss || '',
  };
}

function createCleanManifestJson(): string {
  return JSON.stringify(
    {
      name: 'MMD Studio',
      short_name: 'MMD Studio',
      description: 'Offline MMD 3D Model, Motion and Physics Studio',
      start_url: './index.html',
      display: 'standalone',
      orientation: 'any',
      background_color: '#0b0d12',
      theme_color: '#0b0d12',
      icons: [
        {
          src: './icon.png',
          sizes: '512x512',
          type: 'image/png',
        },
      ],
    },
    null,
    2
  );
}

async function createAppIconPngBlob(): Promise<Uint8Array | null> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Rounded dark background
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, 512, 512);

    // Neon cyan M emblem
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 40;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 368);
    ctx.lineTo(128, 144);
    ctx.lineTo(256, 256);
    ctx.lineTo(384, 144);
    ctx.lineTo(384, 368);
    ctx.stroke();

    // Neon rose accent dot
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.arc(256, 144, 24, 0, Math.PI * 2);
    ctx.fill();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

function injectUserShaderDefaults(content: string, settings: Record<string, any>): string {
  const targetRegex = /export const DEFAULT_PER_SHADER_PARAMS: Record<ShaderId, ShaderParams> = \{[\s\S]*?\n\};/;
  if (!targetRegex.test(content)) return content;
  const formatted = `export const DEFAULT_PER_SHADER_PARAMS: Record<ShaderId, ShaderParams> = ${JSON.stringify(
    settings,
    null,
    2
  )};`;
  return content.replace(targetRegex, formatted);
}

function injectUserPhysicsDefaults(content: string, cfg: Record<string, any>): string {
  const targetRegex = /export const DEFAULT_JELLY_CONFIG_FACTORY: JellyPhysicsConfig = \{[\s\S]*?\n\};/;
  if (!targetRegex.test(content)) return content;
  const formatted = `export const DEFAULT_JELLY_CONFIG_FACTORY: JellyPhysicsConfig = ${JSON.stringify(
    cfg,
    null,
    2
  )};`;
  return content.replace(targetRegex, formatted);
}

function injectPreseedScript(html: string, shaders: Record<string, any>, physics: Record<string, any>): string {
  const scriptTag = `  <script>
    // Offline pre-seeded user shader & physics defaults for FreeWebToAPK
    (function() {
      try {
        var s = ${JSON.stringify(shaders)};
        var j = ${JSON.stringify(physics)};
        if (!localStorage.getItem('mmd_studio_custom_shader_defaults_v1')) {
          localStorage.setItem('mmd_studio_custom_shader_defaults_v1', JSON.stringify(s));
        }
        if (!localStorage.getItem('mmd_studio_user_shader_presets_v1')) {
          localStorage.setItem('mmd_studio_user_shader_presets_v1', JSON.stringify(s));
        }
        if (!localStorage.getItem('mmd_studio_user_physics_defaults_v2')) {
          localStorage.setItem('mmd_studio_user_physics_defaults_v2', JSON.stringify(j));
        }
      } catch (e) {}
    })();
  </script>`;

  if (html.includes('</head>')) {
    return html.replace('</head>', `${scriptTag}\n</head>`);
  }
  if (html.includes('<body')) {
    return html.replace('<body', `${scriptTag}\n<body`);
  }
  return scriptTag + '\n' + html;
}

async function populateCompiledRootFiles(
  zip: JSZip,
  payload: CompiledAPKPayload,
  shaders: Record<string, any>,
  physics: Record<string, any>
): Promise<number> {
  let count = 0;

  const patchedIndexHtml = injectPreseedScript(payload.indexHtml, shaders, physics);
  zip.file('index.html', patchedIndexHtml);
  count++;

  zip.file('app.js', payload.appJs);
  count++;

  zip.file('style.css', payload.styleCss);
  count++;

  zip.file('manifest.json', createCleanManifestJson());
  count++;

  const pngBytes = await createAppIconPngBlob();
  if (pngBytes) {
    zip.file('icon.png', pngBytes);
    count++;
  }

  return count;
}

export async function downloadFreeWebToAPKBundle(): Promise<{ fileCount: number }> {
  const shaders = loadShaderSettingsMap();
  const physics = loadUserJellyConfig();
  const payload = await fetchCompiledAPKPayload();
  const zip = new JSZip();
  const count = await populateCompiledRootFiles(zip, payload, shaders, physics);

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });
  triggerBlobDownload(blob, `mmd-studio-freewebtoapk-${Date.now()}.zip`);
  return { fileCount: count };
}

export async function downloadFullSourceZip(): Promise<{ fileCount: number }> {
  const zip = new JSZip();
  let count = 0;

  const shaders = loadShaderSettingsMap();
  const physics = loadUserJellyConfig();

  // Put compiled WebFreeAPK / FreeWebToAPK entry files directly at ZIP root so uploading this ZIP works immediately
  const payload = await fetchCompiledAPKPayload();
  count += await populateCompiledRootFiles(zip, payload, shaders, physics);

  // Place editable Vite + React + TypeScript project cleanly under source/
  for (const [rawPath, content] of Object.entries(sourceModules)) {
    if (typeof content === 'string') {
      const cleanPath = rawPath.startsWith('/') ? rawPath.slice(1) : rawPath;
      let finalContent = content;

      if (cleanPath === 'src/mmd/ShaderLibrary.ts') {
        finalContent = injectUserShaderDefaults(content, shaders);
      } else if (cleanPath === 'src/mmd/JellyJiggleEngine.ts') {
        finalContent = injectUserPhysicsDefaults(content, physics);
      } else if (cleanPath === 'index.html') {
        finalContent = injectPreseedScript(content, shaders, physics);
      }

      zip.file(`source/${cleanPath}`, finalContent);
      count++;
    }
  }

  zip.file(
    'README.txt',
    [
      'MMD Studio - WebFreeAPK / FreeWebToAPK Ready + Full Source Code',
      '================================================================',
      '',
      'Root files (index.html, app.js, style.css, icon.png, manifest.json):',
      '- Already compiled for WebFreeAPK / FreeWebToAPK (upload this .zip directly).',
      '- In WebFreeAPK / FreeWebToAPK: enable JavaScript, DOM Storage, File Access, and Hardware Acceleration.',
      '- Set Minimum Android SDK to Android 5.0 (API 21) or 7.0 (API 24) if your phone shows an APK parse error.',
      '',
      'Editable TypeScript/Vite source code is located in the source/ folder:',
      '1. cd source',
      '2. npm install',
      '3. npm run build',
    ].join('\n')
  );
  count++;

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });
  triggerBlobDownload(blob, `mmd-studio-source-${Date.now()}.zip`);
  return { fileCount: count };
}
