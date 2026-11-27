import crypto from 'crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { datasheets } from './schema.ts';
import type {
  DatasheetDocument,
  InstrumentCategory,
  SavedDatasheetRecord,
  SavedDatasheetSummary,
} from '../types/datasheet.ts';
import { normalizeDatasheet } from '../utils/normalizeDoc.ts';

function rowToSummary(row: {
  id: string;
  tag: string;
  documentTitle: string;
  equipmentType: string;
  project: string;
  category: string;
  createdAt: Date;
  updatedAt: Date;
}): SavedDatasheetSummary {
  return {
    id: row.id,
    tag: row.tag,
    documentTitle: row.documentTitle,
    equipmentType: row.equipmentType,
    project: row.project,
    category: row.category as InstrumentCategory,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listDatasheetsForUser(
  userId: number,
  isAdmin: boolean
): Promise<SavedDatasheetSummary[]> {
  try {
    const rows = isAdmin
      ? await db
          .select({
            id: datasheets.id,
            tag: datasheets.tag,
            documentTitle: datasheets.documentTitle,
            equipmentType: datasheets.equipmentType,
            project: datasheets.project,
            category: datasheets.category,
            createdAt: datasheets.createdAt,
            updatedAt: datasheets.updatedAt,
          })
          .from(datasheets)
          .orderBy(desc(datasheets.updatedAt))
      : await db
          .select({
            id: datasheets.id,
            tag: datasheets.tag,
            documentTitle: datasheets.documentTitle,
            equipmentType: datasheets.equipmentType,
            project: datasheets.project,
            category: datasheets.category,
            createdAt: datasheets.createdAt,
            updatedAt: datasheets.updatedAt,
          })
          .from(datasheets)
          .where(eq(datasheets.userId, userId))
          .orderBy(desc(datasheets.updatedAt));

    return rows.map(rowToSummary);
  } catch (error) {
    console.error('Database listDatasheets failed:', error);
    throw new Error('Error al consultar la lista de datasheets.', { cause: error });
  }
}

export async function getDatasheetById(
  id: string,
  userId: number,
  isAdmin: boolean
): Promise<SavedDatasheetRecord | null> {
  try {
    const rows = await db
      .select()
      .from(datasheets)
      .where(isAdmin ? eq(datasheets.id, id) : and(eq(datasheets.id, id), eq(datasheets.userId, userId)))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const normalized = normalizeDatasheet(row.document);
    return {
      ...rowToSummary(row),
      document: { ...normalized, id: row.id },
    };
  } catch (error) {
    console.error('Database getDatasheetById failed:', error);
    throw new Error('Error al leer el datasheet.', { cause: error });
  }
}

export async function createDatasheet(
  userId: number,
  rawDoc: unknown
): Promise<SavedDatasheetRecord> {
  const doc = normalizeDatasheet(rawDoc);
  const id = `ds-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const docWithId: DatasheetDocument = { ...doc, id };

  try {
    const inserted = await db
      .insert(datasheets)
      .values({
        id,
        userId,
        tag: docWithId.header.tag || 'SIN-TAG',
        documentTitle: docWithId.header.documentTitle || 'DATA SHEET',
        equipmentType: docWithId.header.equipmentType || '',
        project: docWithId.header.project || '',
        category: docWithId.category,
        document: docWithId,
      })
      .returning();

    const row = inserted[0];
    return {
      ...rowToSummary(row),
      document: { ...docWithId, id: row.id },
    };
  } catch (error) {
    console.error('Database createDatasheet failed:', error);
    throw new Error('Error al guardar el datasheet en la base de datos.', { cause: error });
  }
}

export async function updateDatasheet(
  id: string,
  userId: number,
  isAdmin: boolean,
  rawDoc: unknown
): Promise<SavedDatasheetRecord | null> {
  const doc = normalizeDatasheet(rawDoc);
  const docWithId: DatasheetDocument = { ...doc, id };

  try {
    const updated = await db
      .update(datasheets)
      .set({
        tag: docWithId.header.tag || 'SIN-TAG',
        documentTitle: docWithId.header.documentTitle || 'DATA SHEET',
        equipmentType: docWithId.header.equipmentType || '',
        project: docWithId.header.project || '',
        category: docWithId.category,
        document: docWithId,
        updatedAt: new Date(),
      })
      .where(isAdmin ? eq(datasheets.id, id) : and(eq(datasheets.id, id), eq(datasheets.userId, userId)))
      .returning();

    const row = updated[0];
    if (!row) return null;

    return {
      ...rowToSummary(row),
      document: { ...docWithId, id: row.id },
    };
  } catch (error) {
    console.error('Database updateDatasheet failed:', error);
    throw new Error('Error al actualizar el datasheet en la base de datos.', { cause: error });
  }
}

export async function deleteDatasheetById(
  id: string,
  userId: number,
  isAdmin: boolean
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(datasheets)
      .where(isAdmin ? eq(datasheets.id, id) : and(eq(datasheets.id, id), eq(datasheets.userId, userId)))
      .returning({ id: datasheets.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Database deleteDatasheetById failed:', error);
    throw new Error('Error al eliminar el datasheet de la base de datos.', { cause: error });
  }
}
