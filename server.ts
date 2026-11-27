import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { templates } from './src/data/templates.js';
import { validateDatasheetFit } from './src/utils/pageBudget.js';
import { normalizeDatasheet } from './src/utils/normalizeDoc.js';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  createDatasheet,
  deleteDatasheetById,
  getDatasheetById,
  listDatasheetsForUser,
  updateDatasheet,
} from './src/db/datasheets.ts';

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

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const ADMIN_EMAIL = 'vogelthomas97@gmail.com';
const DELETE_SALT = 'isa20_ds_del_v1';
const DEFAULT_DELETE_HASH_HEX =
  '4ecb7979f6192be4d3ba8e7f197ef6394d696b52d2247caacb364165a8440f4746d2e442bce95c7d00ffc3bddc9f572a9e4dffda64834821942e3e8b9d9efa24';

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

async function resolveAuthenticatedUser(req: AuthRequest) {
  const decoded = req.user;
  if (!decoded?.uid) {
    throw new Error('Usuario no autenticado.');
  }
  const email = decoded.email || `${decoded.uid}@firebase.local`;
  const dbUser = await getOrCreateUser(decoded.uid, email);
  const isAdmin = decoded.email_verified === true && decoded.email === ADMIN_EMAIL;
  return { dbUser, isAdmin };
}

async function startServer() {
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

  // GET /api/datasheets - list saved datasheets for authenticated user (or all for admin)
  app.get('/api/datasheets', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { dbUser, isAdmin } = await resolveAuthenticatedUser(req);
      const datasheets = await listDatasheetsForUser(dbUser.id, isAdmin);
      return res.json({ success: true, datasheets });
    } catch (err: unknown) {
      console.error('Error listing datasheets:', err);
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Error al listar datasheets guardados.',
      });
    }
  });

  // GET /api/datasheets/:id - load one saved datasheet
  app.get('/api/datasheets/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!SAFE_ID_REGEX.test(req.params.id)) {
      return res.status(400).json({ success: false, error: 'ID de datasheet inválido.' });
    }
    try {
      const { dbUser, isAdmin } = await resolveAuthenticatedUser(req);
      const record = await getDatasheetById(req.params.id, dbUser.id, isAdmin);
      if (!record) {
        return res.status(404).json({ success: false, error: 'Datasheet no encontrado.' });
      }
      return res.json({ success: true, record });
    } catch (err: unknown) {
      console.error('Error loading datasheet:', err);
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Error al leer el datasheet guardado.',
      });
    }
  });

  // POST /api/datasheets - create a new saved datasheet
  app.post('/api/datasheets', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { dbUser } = await resolveAuthenticatedUser(req);
      const rawDoc = req.body?.document ?? req.body;
      const record = await createDatasheet(dbUser.id, rawDoc);
      return res.status(201).json({ success: true, record });
    } catch (err: unknown) {
      console.error('Error creating datasheet:', err);
      return res.status(400).json({
        success: false,
        error: err instanceof Error ? err.message : 'No se pudo guardar el datasheet.',
      });
    }
  });

  // PUT /api/datasheets/:id - update an existing saved datasheet
  app.put('/api/datasheets/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!SAFE_ID_REGEX.test(req.params.id)) {
      return res.status(400).json({ success: false, error: 'ID de datasheet inválido.' });
    }
    try {
      const { dbUser, isAdmin } = await resolveAuthenticatedUser(req);
      const rawDoc = req.body?.document ?? req.body;
      const record = await updateDatasheet(req.params.id, dbUser.id, isAdmin, rawDoc);
      if (!record) {
        return res.status(404).json({ success: false, error: 'Datasheet no encontrado o sin permiso para actualizar.' });
      }
      return res.json({ success: true, record });
    } catch (err: unknown) {
      console.error('Error updating datasheet:', err);
      return res.status(400).json({
        success: false,
        error: err instanceof Error ? err.message : 'No se pudo actualizar el datasheet.',
      });
    }
  });

  // DELETE /api/datasheets/:id - delete saved datasheet (password + auth required)
  app.delete('/api/datasheets/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const password = req.body?.password ?? req.headers['x-delete-password'];
    if (!verifyDeletePassword(password)) {
      return res.status(401).json({
        success: false,
        error: 'Contraseña incorrecta. No se puede eliminar el datasheet.',
      });
    }
    if (!SAFE_ID_REGEX.test(req.params.id)) {
      return res.status(400).json({ success: false, error: 'ID de datasheet inválido.' });
    }
    try {
      const { dbUser, isAdmin } = await resolveAuthenticatedUser(req);
      const deleted = await deleteDatasheetById(req.params.id, dbUser.id, isAdmin);
      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Datasheet no encontrado.' });
      }
      return res.json({ success: true });
    } catch (err: unknown) {
      console.error('Error deleting datasheet:', err);
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Error al eliminar el datasheet.',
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
