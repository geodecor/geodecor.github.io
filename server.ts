import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ADMIN_EMAIL = 'geodecorcnc@gmail.com';
const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'application/pdf',
]);
const MAX_BASE64_CHARS = 9_500_000; // ~7 MB decoded binary limit

interface FirebaseAppletConfig {
  apiKey?: string;
  projectId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return {};
  }
}

const firebaseConfig = loadFirebaseConfig();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyAdminBearerToken(req: Request): Promise<{ ok: true; user: VerifiedCaller } | { ok: false; status: number; error: string }> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'ავტორიზაცია აუცილებელია (შედით ადმინის ანგარიშით).' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) {
    return { ok: false, status: 401, error: 'არასწორი ავტორიზაციის ტოკენი.' };
  }
  if (!firebaseConfig.apiKey) {
    return { ok: false, status: 500, error: 'სერვერის Firebase კონფიგურაცია ვერ მოიძებნა.' };
  }

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!lookupRes.ok) {
      return { ok: false, status: 401, error: 'სესია ვადაგასულია — გთხოვთ თავიდან შეხვიდეთ.' };
    }
    const lookupData = (await lookupRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const account = lookupData.users?.[0];
    if (!account || !account.localId || !account.email) {
      return { ok: false, status: 401, error: 'მომხმარებელი ვერ დადასტურდა.' };
    }
    if (!account.emailVerified || account.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      return { ok: false, status: 403, error: 'ეს ფუნქცია მხოლოდ ადმინისტრატორისთვისაა ხელმისაწვდომი.' };
    }
    return {
      ok: true,
      user: {
        uid: account.localId,
        email: account.email,
        emailVerified: Boolean(account.emailVerified),
      },
    };
  } catch {
    return { ok: false, status: 502, error: 'ავტორიზაციის შემოწმება ვერ მოხერხდა.' };
  }
}

interface ExtractedDimensionItem {
  length: number;
  width: number;
  qty: number;
  unit: 'mm' | 'cm' | 'm';
  label: string;
}

const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    detectedUnit: {
      type: 'string',
      enum: ['mm', 'cm', 'm'],
      description: 'Most likely default unit used in the image/document (mm, cm, or m).',
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          length: {
            type: 'number',
            description: 'First/larger dimension value as written (positive number, > 0).',
          },
          width: {
            type: 'number',
            description: 'Second/smaller dimension value as written (0 if purely 1D linear length).',
          },
          qty: {
            type: 'integer',
            description: 'Piece quantity (default 1 if not specified).',
          },
          unit: {
            type: 'string',
            enum: ['mm', 'cm', 'm'],
            description: 'Unit for this row (mm, cm, or m).',
          },
          label: {
            type: 'string',
            description: 'Optional short part name/note written next to the dimension (keep in original Georgian/Russian/English). Empty string if none.',
          },
        },
        required: ['length', 'width', 'qty', 'unit', 'label'],
      },
    },
    warnings: {
      type: 'string',
      description: 'Optional short Georgian note if anything in the handwriting/photo was unclear, or empty string.',
    },
  },
  required: ['detectedUnit', 'items', 'warnings'],
};

function sanitizeExtractedItems(rawItems: unknown): ExtractedDimensionItem[] {
  if (!Array.isArray(rawItems)) return [];
  const out: ExtractedDimensionItem[] = [];
  for (const raw of rawItems.slice(0, 120)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const length = Number(obj.length);
    const width = Number(obj.width ?? 0);
    const rawQty = Number(obj.qty ?? 1);
    const rawUnit = String(obj.unit || 'mm');
    const unit: 'mm' | 'cm' | 'm' = rawUnit === 'cm' || rawUnit === 'm' ? rawUnit : 'mm';
    const label = String(obj.label || '').trim().slice(0, 80);

    if (!Number.isFinite(length) || length <= 0 || length > 50000) continue;
    const safeWidth = Number.isFinite(width) && width >= 0 && width <= 50000 ? width : 0;
    const qty = Number.isFinite(rawQty) ? Math.min(10000, Math.max(1, Math.round(rawQty))) : 1;

    out.push({
      length: Number(length.toFixed(3)),
      width: Number(safeWidth.toFixed(3)),
      qty,
      unit,
      label,
    });
  }
  return out;
}

const app = express();
app.disable('x-powered-by');

app.post(
  '/api/extract-dimensions',
  express.json({ limit: '10mb' }),
  async (req: Request, res: Response) => {
    const authResult = await verifyAdminBearerToken(req);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'სერვერზე GEMINI_API_KEY არ არის მითითებული (შეამოწმეთ Settings → Secrets).',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const mimeType = String(body.mimeType || '').trim().toLowerCase();
    const rawBase64 = String(body.base64Data || '').trim();
    const defaultUnitRaw = String(body.defaultUnit || 'mm');
    const defaultUnit: 'mm' | 'cm' | 'm' =
      defaultUnitRaw === 'cm' || defaultUnitRaw === 'm' ? defaultUnitRaw : 'mm';

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(400).json({ error: 'მხარდაჭერილია მხოლოდ JPG, PNG, WEBP, GIF, HEIC ან PDF ფაილი.' });
      return;
    }

    // Strip optional data URL prefix if sent by accident
    const cleanedBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    if (!cleanedBase64 || cleanedBase64.length > MAX_BASE64_CHARS || !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
      res.status(400).json({ error: 'ფაილის ზომა ან ფორმატი არასწორია (მაქს. 7 MB).' });
      return;
    }

    const inputBlock =
      mimeType === 'application/pdf'
        ? { type: 'document' as const, mime_type: mimeType, data: cleanedBase64 }
        : { type: 'image' as const, mime_type: mimeType, data: cleanedBase64 };

    const promptText = [
      'Extract every CNC woodworking / furniture cutting dimension list row visible in this image or document.',
      'Handle handwritten Georgian, Russian, or English notes, screenshots, printed tables, and WhatsApp photos.',
      'Common formats: "1200x600 - 4 ც.", "2000×800 = 2", "72x56 3 ცალი", tables with columns like სიგრძე / სიგანე / რაოდენობა or Length / Width / Qty.',
      'If a number is written with a comma decimal like 1,2 or 0,85, convert it to 1.2 or 0.85.',
      'If the thickness (like 18mm, 18 მმ, x18) appears as a 3rd dimension in a sheet list, DO NOT put thickness as quantity.',
      `If no explicit unit is shown on a row, prefer "${defaultUnit}" unless the magnitude clearly indicates cm (e.g., 40-280 for door panels) or mm (e.g., 300-3000) or m (e.g., 0.3-3.5).`,
      'Return only actual cut/part dimension entries. Do not invent numbers that are not clearly visible.',
      'If any number or handwriting was ambiguous, write a brief note in Georgian in "warnings".',
    ].join(' ');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [inputBlock, { type: 'text', text: promptText }],
        system_instruction:
          'You are a precise OCR extractor for CNC furniture and MDF cutting lists. Return strictly valid JSON matching the requested schema.',
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EXTRACTION_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim() || '';
      if (!rawText) {
        res.status(502).json({ error: 'სურათიდან ზომების ამოკითხვა ვერ მოხერხდა.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        detectedUnit?: string;
        items?: unknown;
        warnings?: string;
      };
      const items = sanitizeExtractedItems(parsed.items);
      const detectedUnit: 'mm' | 'cm' | 'm' =
        parsed.detectedUnit === 'cm' || parsed.detectedUnit === 'm'
          ? parsed.detectedUnit
          : defaultUnit;
      const warnings = typeof parsed.warnings === 'string' ? parsed.warnings.trim().slice(0, 300) : '';

      res.json({
        detectedUnit,
        items,
        warnings,
      });
    } catch (err) {
      const status =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 502;
      const msg = err instanceof Error ? err.message : 'Gemini API error';
      if (status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error: 'API გასაღების შეცდომა — შეამოწმეთ Settings → Secrets.',
        });
        return;
      }
      if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'API ლიმიტი დროებით ამოწურულია — სცადეთ ცოტა მოგვიანებით.',
        });
        return;
      }
      console.error('[extract-dimensions] upstream error:', msg);
      res.status(502).json({
        error: 'სურათიდან ზომების ამოკითხვისას მოხდა შეცდომა.',
      });
    }
  },
);

const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  if (!isProd) {
    const viteClientShim = `
const sheetsMap = new Map();
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`.trimStart();

    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(viteClientShim);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GeoDecor CNC server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
