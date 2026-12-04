import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const SYSTEM_INSTRUCTION = [
  'You are an expert 3D soft-body physics engineer specializing in MMD (.pmx/.pmd) jiggle physics (spring-damper bone chains + bilateral Gaussian vertex shader deformation in JellyJiggleEngine.ts and ShaderLibrary.ts).',
  'You analyze real frame-by-frame multi-axis test rig telemetry across X (horizontal slide), Y (vertical drop/lift), 360°X (horizontal yaw spin), 360°Y (vertical pitch flip / inversion), XY (dual-axis combined), and Tap impulses, PLUS optional user observation notes and an optional live viewport screenshot.',
  'Always respond with concise, friendly, accurate JSON matching the schema.',
  'For cutePopupTitle and cutePopupMessage: write in warm, friendly casual Malay (mixed naturally with light technical English words matching how Malaysian creators talk, e.g. "Analisis selesai! Saya dah jumpa punca stretch masa pusing 360°Y dan siapkan patch kod untuk kau copy."). Keep cutePopupTitle <= 42 chars and cutePopupMessage <= 145 chars.',
  'For summary: write 2-3 clear sentences in Malay/English highlighting real measured numbers (mm, deg, %, Hz) from the telemetry and addressing any user note.',
  'For findings: return 1 to 6 concrete findings sorted by severity (severe > moderate > mild > optimal). Only invent nothing—base every finding directly on the provided telemetry numbers, model proportions, or visible screenshot issues.',
  'For suggestedConfigPatch: suggest safe bounded live JellyPhysicsConfig tuning tweaks (only include fields that actually help, omit unchanged ones). Valid ranges: chestFrequency [0.6..4.5], chestDamping [0.03..0.65], chestAmplitude [0.2..2.5], chestSoftness [0.2..2.5], hipFrequency [0.6..4.5], hipDamping [0.03..0.65], hipAmplitude [0.2..2.5], hipSoftness [0.2..2.5], assUpwardLift [0.0..2.2], thighAmplitude [0.2..2.0], gravity [0.0..1.8], hairSkirtSway [0.1..2.0], centrifugalWhip [0.0..2.2].',
  'For developerPatchPrompt: generate a structured, copy-paste-ready engineering patch specification block starting with "=== MMD JIGGLE AI PATCH REQUEST ===" so the user can paste it directly into their coding assistant to apply exact source-code fixes in JellyJiggleEngine.ts and ShaderLibrary.ts. Include exact model info, tested axes, measured anomalies, target parameters/guards (e.g. chestAngleGuard, maxChestDisp, inversion gravity damping, cleavage inward X clamp, yaw centrifugal curve), and explicit code-level change steps.',
].join('\n');

const ANALYSIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    cutePopupTitle: {
      type: Type.STRING,
      description: 'Short friendly completion title (Malay/English, <= 42 chars).',
    },
    cutePopupMessage: {
      type: Type.STRING,
      description: 'Friendly reactive popup message explaining analysis result and inviting copy-paste (<= 145 chars).',
    },
    overallGrade: {
      type: Type.STRING,
      description: 'One of: optimal, mild, needs_tuning, severe',
    },
    healthScore: {
      type: Type.INTEGER,
      description: 'Physics stability score 0-100 grounded directly in measured stretch/clipping/jitter/saturation.',
    },
    summary: {
      type: Type.STRING,
      description: 'Concise 2-3 sentence summary in Malay/English with exact measured values.',
    },
    findings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          axis: { type: Type.STRING, description: 'Axis label: X, Y, 360°X, 360°Y, XY, Tap, or Global' },
          part: { type: Type.STRING, description: 'Body part: Boobs, Ass, Thighs, Belly, Hair, Skirt, or Full Body' },
          severity: { type: Type.STRING, description: 'One of: severe, moderate, mild, optimal' },
          symptom: { type: Type.STRING, description: 'Short headline of what happened with measured value.' },
          rootCause: { type: Type.STRING, description: 'Likely physics/shader/rig root cause.' },
          mathFix: { type: Type.STRING, description: 'Specific spring/clamp/shader fix recommendation.' },
        },
        required: ['axis', 'part', 'severity', 'symptom', 'rootCause', 'mathFix'],
      },
    },
    suggestedConfigPatch: {
      type: Type.OBJECT,
      properties: {
        chestFrequency: { type: Type.NUMBER },
        chestDamping: { type: Type.NUMBER },
        chestAmplitude: { type: Type.NUMBER },
        chestSoftness: { type: Type.NUMBER },
        hipFrequency: { type: Type.NUMBER },
        hipDamping: { type: Type.NUMBER },
        hipAmplitude: { type: Type.NUMBER },
        hipSoftness: { type: Type.NUMBER },
        assUpwardLift: { type: Type.NUMBER },
        thighAmplitude: { type: Type.NUMBER },
        gravity: { type: Type.NUMBER },
        hairSkirtSway: { type: Type.NUMBER },
        centrifugalWhip: { type: Type.NUMBER },
      },
    },
    developerPatchPrompt: {
      type: Type.STRING,
      description: 'Complete copy-paste patch prompt ready for the developer coding assistant.',
    },
  },
  required: [
    'cutePopupTitle',
    'cutePopupMessage',
    'overallGrade',
    'healthScore',
    'summary',
    'findings',
    'developerPatchPrompt',
  ],
};

function sanitizePatch(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const bounds: Record<string, [number, number]> = {
    chestFrequency: [0.6, 4.5],
    chestDamping: [0.03, 0.65],
    chestAmplitude: [0.2, 2.5],
    chestSoftness: [0.2, 2.5],
    hipFrequency: [0.6, 4.5],
    hipDamping: [0.03, 0.65],
    hipAmplitude: [0.2, 2.5],
    hipSoftness: [0.2, 2.5],
    assUpwardLift: [0.0, 2.2],
    thighAmplitude: [0.2, 2.0],
    gravity: [0.0, 1.8],
    hairSkirtSway: [0.1, 2.0],
    centrifugalWhip: [0.0, 2.2],
  };
  const out: Record<string, number> = {};
  const obj = raw as Record<string, unknown>;
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[key] = Number(Math.min(max, Math.max(min, val)).toFixed(2));
    }
  }
  return out;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.post('/api/physics-analyze', async (req, res) => {
    try {
      const { telemetry, userNote, screenshotDataUrl } = req.body ?? {};
      if (!telemetry || typeof telemetry !== 'object') {
        res.status(400).json({ error: 'Missing physics telemetry payload.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY tidak ditemui pada server. Sila semak Settings > Secrets atau guna Quick Local Audit.',
          code: 'MISSING_API_KEY',
        });
        return;
      }

      const safeNote =
        typeof userNote === 'string' && userNote.trim().length > 0
          ? userNote.trim().slice(0, 600)
          : '(Tiada nota tambahan daripada pengguna)';

      const promptText = [
        'Analyze this MMD multi-axis 360° jiggle physics telemetry session.',
        `User Visual Observation Note: ${safeNote}`,
        'Telemetry JSON:',
        JSON.stringify(telemetry),
      ].join('\n\n');

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (typeof screenshotDataUrl === 'string' && screenshotDataUrl.startsWith('data:image/')) {
        const match = screenshotDataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
        if (match && match[2].length < 2_500_000) {
          parts.push({
            inlineData: {
              mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
              data: match[2],
            },
          });
        }
      }
      parts.push({ text: promptText });

      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction: SYSTEM_INSTRUCTION,
              responseMimeType: 'application/json',
              responseSchema: ANALYSIS_RESPONSE_SCHEMA,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });

          const rawText = (response.text ?? '').trim();
          if (!rawText) {
            throw new Error('Empty response returned from Gemini API.');
          }
          const parsed = JSON.parse(rawText);
          const validGrades = new Set(['optimal', 'mild', 'needs_tuning', 'severe']);
          const overallGrade = validGrades.has(parsed.overallGrade) ? parsed.overallGrade : 'mild';
          const healthScore = Math.max(
            0,
            Math.min(100, Math.round(Number(parsed.healthScore) || 75))
          );

          res.json({
            source: 'gemini',
            modelUsed: 'gemini-4-hydrogen',
            includedScreenshot: parts.length > 1,
            cutePopupTitle: String(parsed.cutePopupTitle || 'Analisis AI Selesai!').slice(0, 60),
            cutePopupMessage: String(
              parsed.cutePopupMessage ||
                'Saya dah siapkan cadangan patch kod berdasarkan ujian 360° tadi. Tekan untuk copy!'
            ).slice(0, 220),
            overallGrade,
            healthScore,
            summary: String(parsed.summary || '').slice(0, 800),
            findings: Array.isArray(parsed.findings) ? parsed.findings.slice(0, 8) : [],
            suggestedConfigPatch: sanitizePatch(parsed.suggestedConfigPatch),
            developerPatchPrompt: String(parsed.developerPatchPrompt || '').trim(),
          });
          return;
        } catch (err: unknown) {
          lastErr = err;
          const status = (err as { status?: number })?.status;
          if (status && status >= 400 && status < 500 && status !== 429) {
            break;
          }
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 450));
          }
        }
      }

      const errObj = lastErr as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const msg = errObj?.message || 'Gemini analysis failed.';
      if (status === 403 || status === 400) {
        res.status(status).json({
          error: `Ralat API key Gemini (${status}). Semak kunci API di Settings > Secrets. (${msg})`,
        });
      } else if (status === 429) {
        res.status(429).json({
          error: 'Had kuota Gemini API dicapai buat sementara waktu (429). Cuba sebentar lagi atau guna Quick Local Audit.',
        });
      } else if (status === 404) {
        res.status(404).json({
          error: `Model Gemini tidak dijumpai (404): ${msg}`,
        });
      } else {
        res.status(502).json({
          error: `Analisis AI gagal: ${msg}`,
        });
      }
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Internal server error.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MMD Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
