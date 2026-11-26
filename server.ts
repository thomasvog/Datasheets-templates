import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { templates } from './src/data/templates.js';
import { validateDatasheetFit } from './src/utils/pageBudget.js';
import { normalizeDatasheet } from './src/utils/normalizeDoc.js';
import type { SavedDatasheetRecord, SavedDatasheetSummary } from './src/types/datasheet.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// Model is configurable: set GEMINI_MODEL in env if overriding the default.
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';

// Lazy client: only created when a key exists, so the server starts cleanly without one.
let aiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return aiClient;
}

const SAVED_DATASHEETS_DIR = path.resolve(__dirname, 'data', 'datasheets');
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const DELETE_SALT = 'isa20_ds_del_v1';
const DEFAULT_DELETE_HASH_HEX =
  '4ecb7979f6192be4d3ba8e7f197ef6394d696b52d2247caacb364165a8440f4746d2e442bce95c7d00ffc3bddc9f572a9e4dffda64834821942e3e8b9d9efa24';

function ensureSavedDir(): void {
  fs.mkdirSync(SAVED_DATASHEETS_DIR, { recursive: true });
}

function resolveSavedFilePath(id: string): string | null {
  if (!SAFE_ID_REGEX.test(id)) return null;
  const resolved = path.resolve(SAVED_DATASHEETS_DIR, `${id}.json`);
  if (!resolved.startsWith(SAVED_DATASHEETS_DIR + path.sep)) return null;
  return resolved;
}

function toSummary(record: SavedDatasheetRecord): SavedDatasheetSummary {
  return {
    id: record.id,
    tag: record.tag,
    documentTitle: record.documentTitle,
    equipmentType: record.equipmentType,
    project: record.project,
    category: record.category,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function verifyDeletePassword(candidate: unknown): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  const envPass = process.env.DELETE_PASSWORD;
  if (envPass && envPass.trim().length > 0) {
    const expected = crypto.scryptSync(envPass, 'env_delete_check', 64);
    const actual = crypto.scryptSync(candidate, 'env_delete_check', 64);
    return crypto.timingSafeEqual(expected, actual);
  }
  const expected = Buffer.from(DEFAULT_DELETE_HASH_HEX, 'hex');
  const actual = crypto.scryptSync(candidate, DELETE_SALT, 64);
  return actual.length === expected.length && crypto.timingSafeEqual(expected, actual);
}

async function startServer() {
  ensureSavedDir();
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // API Routes
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'online',
      service: 'Industrial Datasheet Generator API',
      standard: 'ISA-TR20.00.01 / ISA-20',
      timestamp: new Date().toISOString(),
    });
  });

  // GET /api/templates - list available templates
  app.get('/api/templates', (_req: Request, res: Response) => {
    const list = Object.values(templates).map((t) => ({
      id: t.id,
      category: t.category,
      tag: t.header.tag,
      title: t.header.documentTitle,
      equipmentType: t.header.equipmentType,
      equipmentFunction: t.header.equipmentFunction,
      density: t.density,
    }));
    res.json({ success: true, count: list.length, templates: list });
  });

  // GET /api/templates/:id - get specific template
  app.get('/api/templates/:id', (req: Request, res: Response) => {
    const template = Object.prototype.hasOwnProperty.call(templates, req.params.id)
      ? templates[req.params.id]
      : undefined;
    if (!template) {
      return res.status(404).json({ success: false, error: 'Template not found' });
    }
    return res.json({ success: true, template });
  });

  // POST /api/datasheet/validate - validate single page constraint
  app.post('/api/datasheet/validate', (req: Request, res: Response) => {
    try {
      let doc;
      try {
        doc = normalizeDatasheet(req.body);
      } catch (e: unknown) {
        return res
          .status(400)
          .json({ success: false, error: e instanceof Error ? e.message : 'Invalid datasheet document structure' });
      }
      const validation = validateDatasheetFit(doc);
      return res.json({ success: true, validation });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ success: false, error: msg });
    }
  });

  // GET /api/datasheets - list all saved datasheets
  app.get('/api/datasheets', (_req: Request, res: Response) => {
    try {
      ensureSavedDir();
      const files = fs.readdirSync(SAVED_DATASHEETS_DIR).filter((f) => f.endsWith('.json'));
      const datasheets: SavedDatasheetSummary[] = [];

      for (const file of files) {
        try {
          const fullPath = path.resolve(SAVED_DATASHEETS_DIR, file);
          if (!fullPath.startsWith(SAVED_DATASHEETS_DIR + path.sep)) continue;
          const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as SavedDatasheetRecord;
          if (parsed && typeof parsed.id === 'string' && parsed.document) {
            datasheets.push(toSummary(parsed));
          }
        } catch {
          // Ignore malformed entry
        }
      }

      datasheets.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      return res.json({ success: true, datasheets });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Error al listar datasheets guardados',
      });
    }
  });

  // GET /api/datasheets/:id - load one saved datasheet
  app.get('/api/datasheets/:id', (req: Request, res: Response) => {
    const filePath = resolveSavedFilePath(req.params.id);
    if (!filePath) {
      return res.status(400).json({ success: false, error: 'ID de datasheet inválido.' });
    }
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, error: 'Datasheet no encontrado.' });
    }
    try {
      const record = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as SavedDatasheetRecord;
      return res.json({ success: true, record });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Error al leer el datasheet guardado',
      });
    }
  });

  // POST /api/datasheets - create a new saved datasheet
  app.post('/api/datasheets', (req: Request, res: Response) => {
    try {
      ensureSavedDir();
      const rawDoc = req.body?.document ?? req.body;
      const doc = normalizeDatasheet(rawDoc);
      const id = `ds-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const filePath = resolveSavedFilePath(id);
      if (!filePath) {
        return res.status(400).json({ success: false, error: 'No se pudo generar un ID válido.' });
      }
      const now = new Date().toISOString();
      const record: SavedDatasheetRecord = {
        id,
        tag: doc.header.tag || 'SIN-TAG',
        documentTitle: doc.header.documentTitle || 'DATA SHEET',
        equipmentType: doc.header.equipmentType || '',
        project: doc.header.project || '',
        category: doc.category,
        createdAt: now,
        updatedAt: now,
        document: { ...doc, id },
      };
      fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf-8');
      return res.status(201).json({ success: true, record });
    } catch (err: unknown) {
      return res.status(400).json({
        success: false,
        error: err instanceof Error ? err.message : 'No se pudo guardar el datasheet',
      });
    }
  });

  // PUT /api/datasheets/:id - update an existing saved datasheet
  app.put('/api/datasheets/:id', (req: Request, res: Response) => {
    const filePath = resolveSavedFilePath(req.params.id);
    if (!filePath) {
      return res.status(400).json({ success: false, error: 'ID de datasheet inválido.' });
    }
    try {
      ensureSavedDir();
      const rawDoc = req.body?.document ?? req.body;
      const doc = normalizeDatasheet(rawDoc);
      let createdAt = new Date().toISOString();
      if (fs.existsSync(filePath)) {
        try {
          const existing = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as SavedDatasheetRecord;
          if (existing?.createdAt) createdAt = existing.createdAt;
        } catch {
          // Use current timestamp fallback
        }
      }
      const now = new Date().toISOString();
      const record: SavedDatasheetRecord = {
        id: req.params.id,
        tag: doc.header.tag || 'SIN-TAG',
        documentTitle: doc.header.documentTitle || 'DATA SHEET',
        equipmentType: doc.header.equipmentType || '',
        project: doc.header.project || '',
        category: doc.category,
        createdAt,
        updatedAt: now,
        document: { ...doc, id: req.params.id },
      };
      fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf-8');
      return res.json({ success: true, record });
    } catch (err: unknown) {
      return res.status(400).json({
        success: false,
        error: err instanceof Error ? err.message : 'No se pudo actualizar el datasheet',
      });
    }
  });

  // POST /api/datasheets/verify-delete-password - verify admin password server-side before Firestore delete
  app.post('/api/datasheets/verify-delete-password', (req: Request, res: Response) => {
    const password = req.body?.password ?? req.headers['x-delete-password'];
    if (!verifyDeletePassword(password)) {
      return res.status(401).json({
        success: false,
        error: 'Contraseña incorrecta. No se puede eliminar el datasheet.',
      });
    }
    return res.json({ success: true });
  });

  // DELETE /api/datasheets/:id - delete saved datasheet (password required)
  app.delete('/api/datasheets/:id', (req: Request, res: Response) => {
    const password = req.body?.password ?? req.headers['x-delete-password'];
    if (!verifyDeletePassword(password)) {
      return res.status(401).json({
        success: false,
        error: 'Contraseña incorrecta. No se puede eliminar el datasheet.',
      });
    }
    const filePath = resolveSavedFilePath(req.params.id);
    if (!filePath) {
      return res.status(400).json({ success: false, error: 'ID de datasheet inválido.' });
    }
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, error: 'Datasheet no encontrado.' });
    }
    try {
      fs.unlinkSync(filePath);
      return res.json({ success: true });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Error al eliminar el datasheet',
      });
    }
  });

  // POST /api/ai/suggest-specs - AI assistant using Gemini
  app.post('/api/ai/suggest-specs', async (req: Request, res: Response) => {
    const { prompt, category, currentDoc } = req.body;

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ success: false, error: 'Prompt is required' });
    }

    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        success: false,
        error: 'GEMINI_API_KEY no está configurada en el servidor. Verificala en Settings > Secrets o en las variables de entorno del servidor.',
      });
    }

    try {
      const systemInstruction = `You are a Senior Instrumentation & Process Control Engineer specialized in ISA-20 / ISA-TR20.00.01 specification datasheets for industrial instrumentation and valves (control valves, ball valves, butterfly valves, coriolis flowmeters, magnetic flowmeters, vortex meters, pressure transmitters, temperature transmitters).

Your job is to generate or adapt an authentic, realistic, professional single-page ISA-20 datasheet according to the user request.
Follow strict industrial engineering conventions:
- Use standard materials: ASTM A216 WCB, ASTM A351 CF8M, Hastelloy C-276, Monel 400, Inconel 625, Devlon V, PEEK, Stellite 6, etc.
- Pressure classes: ASME Class 150, 300, 600, 900, 1500 or PN16, PN40.
- Standards: API 598, API 607, IEC 61508 (SIL 2/3), NACE MR0175, ASME B16.5, ASME B16.10, ASME B16.34, ATEX / IECEx Ex db / Ex ia.
- Keep the number of rows balanced between Left and Right columns so the datasheet strictly fits onto 1 single A4 page (no more than 35-40 total rows per column).
- Respond ONLY with valid JSON matching the DatasheetDocument structure without markdown fences or extraneous text.`;

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `Create or update the industrial datasheet according to this specification:
User prompt: ${JSON.stringify(prompt)}
Instrument Category: ${category || 'valve'}
Reference Document to base upon: ${JSON.stringify(currentDoc || templates['ball-valve'])}

Output strictly valid JSON with keys:
{
  "id": string,
  "category": "valve" | "flowmeter" | "pressure" | "temperature",
  "density": "compact",
  "header": { "companyName", "project", "location", "tag", "documentTitle", "standard", "equipmentType", "equipmentFunction", "pidRef", "lineNo", "poNo", "revision", "revDesc", "date", "sheet", "status" },
  "leftSections": [ { "id", "name", "isScenarioTable", "scenarios": [...], "rows": [{"num", "label", "unit", "value"}] } ],
  "rightSections": [ { "id", "name", "isScenarioTable", "scenarios": [...], "rows": [{"num", "label", "unit", "value"}] } ],
  "notes": [ {"num", "text"} ],
  "approvals": [ {"role", "name", "signatureDate", "company"} ]
}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
        },
      });

      // Tolerate accidental markdown fences, then validate/normalize the structure
      const responseText = (response.text || '{}')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      const datasheet = normalizeDatasheet(JSON.parse(responseText));

      return res.json({ success: true, datasheet });
    } catch (err: unknown) {
      console.error('Error generating AI specs:', err);
      const msg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ success: false, error: msg });
    }
  });

  // Setup Vite middleware in dev or static files in prod
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Backend server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
