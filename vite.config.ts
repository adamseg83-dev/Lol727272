import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { build as viteBuild, defineConfig, type Plugin } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

interface CompiledAPKPayload {
  indexHtml: string;
  appJs: string;
  styleCss: string;
}

function getLatestSrcMtime(dir: string): number {
  let latest = 0;
  if (!fs.existsSync(dir)) return 0;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = getLatestSrcMtime(full);
      if (sub > latest) latest = sub;
    } else {
      const st = fs.statSync(full);
      if (st.mtimeMs > latest) latest = st.mtimeMs;
    }
  }
  return latest;
}

function buildOfflineIndexHtml(rawHtml: string): string {
  // Strip Vite dev/ESM module scripts, external Google Fonts links, and special chars (&, em-dash) that can break APK XML generators
  const cleaned = rawHtml
    .replace(/<script\b[^>]*type=["']module["'][^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*rel=["'](stylesheet|manifest|icon|apple-touch-icon|modulepreload)["'][^>]*>/gi, '')
    .replace(/<link\b[^>]*fonts\.googleapis\.com[^>]*>/gi, '')
    .replace(/<link\b[^>]*fonts\.gstatic\.com[^>]*>/gi, '')
    .replace(/<title>[\s\S]*?<\/title>/i, '<title>MMD Studio</title>')
    .replace(
      /<meta\b[^>]*name=["']description["'][^>]*>/i,
      '<meta name="description" content="Offline MMD 3D Model, Motion and Physics Studio" />'
    )
    .replace(
      /<meta\b[^>]*property=["']og:title["'][^>]*>/i,
      '<meta property="og:title" content="MMD Studio" />'
    )
    .replace(
      /<meta\b[^>]*property=["']og:description["'][^>]*>/i,
      '<meta property="og:description" content="Offline MMD 3D Model, Motion and Physics Studio" />'
    )
    .replace(
      '</head>',
      [
        '    <link rel="icon" type="image/png" sizes="512x512" href="./icon.png" />',
        '    <link rel="manifest" href="./manifest.json" />',
        '    <link rel="stylesheet" href="./style.css" />',
        '  </head>',
      ].join('\n')
    )
    .replace(
      '</body>',
      ['    <script src="./app.js"></script>', '  </body>'].join('\n')
    );
  return cleaned;
}

async function compileFreeWebToAPKPayload(): Promise<CompiledAPKPayload> {
  const prevFlag = process.env.MMD_APK_SUBBUILD;
  process.env.MMD_APK_SUBBUILD = '1';
  try {
    const result = await viteBuild({
      configFile: false,
      root: rootDir,
      logLevel: 'silent',
      plugins: [react(), tailwindcss()],
      resolve: {
        alias: {
          '@': rootDir,
        },
      },
      define: {
        'import.meta.url': '""',
        'import.meta': '{}',
      },
      build: {
        write: false,
        emptyOutDir: false,
        cssCodeSplit: false,
        assetsInlineLimit: 10 * 1024 * 1024,
        rollupOptions: {
          output: {
            format: 'iife',
            inlineDynamicImports: true,
          },
        },
      },
    });

    const outputs = Array.isArray(result) ? result[0].output : (result as { output: any[] }).output;
    let appJs = '';
    let styleCss = '';
    let rawHtml = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');

    for (const item of outputs) {
      if (item.type === 'chunk' && item.isEntry) {
        appJs = item.code || '';
      } else if (item.type === 'asset') {
        if (item.fileName.endsWith('.css')) {
          styleCss += typeof item.source === 'string' ? item.source : '';
        } else if (item.fileName === 'index.html') {
          rawHtml = typeof item.source === 'string' ? item.source : rawHtml;
        }
      }
    }

    return {
      indexHtml: buildOfflineIndexHtml(rawHtml),
      appJs,
      styleCss,
    };
  } finally {
    if (prevFlag === undefined) {
      delete process.env.MMD_APK_SUBBUILD;
    } else {
      process.env.MMD_APK_SUBBUILD = prevFlag;
    }
  }
}

function freewebtoapkPackagerPlugin(): Plugin {
  let cachedPayload: string | null = null;
  let cachedMtime = 0;

  return {
    name: 'freewebtoapk-offline-packager',
    configureServer(server) {
      server.middlewares.use('/freewebtoapk-bundle.json', async (_req, res) => {
        try {
          const currentMtime = Math.max(
            getLatestSrcMtime(path.resolve(rootDir, 'src')),
            fs.statSync(path.resolve(rootDir, 'index.html')).mtimeMs
          );
          if (!cachedPayload || currentMtime > cachedMtime) {
            const payload = await compileFreeWebToAPKPayload();
            cachedPayload = JSON.stringify(payload);
            cachedMtime = currentMtime;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(cachedPayload);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'APK compile failed' }));
        }
      });
    },
    async closeBundle(error?: Error) {
      if (error || process.env.MMD_APK_SUBBUILD === '1') {
        return;
      }
      const distDir = path.resolve(rootDir, 'dist');
      if (!fs.existsSync(distDir)) return;
      const payload = await compileFreeWebToAPKPayload();
      fs.writeFileSync(
        path.resolve(distDir, 'freewebtoapk-bundle.json'),
        JSON.stringify(payload),
        'utf-8'
      );
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      freewebtoapkPackagerPlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
