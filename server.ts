import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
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
