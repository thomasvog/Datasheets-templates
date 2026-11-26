import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  DatasheetDocument,
  InstrumentCategory,
  SavedDatasheetRecord,
  SavedDatasheetSummary,
} from '../types/datasheet';
import { normalizeDatasheet } from '../utils/normalizeDoc';

const COLLECTION_NAME = 'datasheets';
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  const base = trimmed.length > 0 ? trimmed : fallback;
  return base.slice(0, max);
}

function timestampToIso(ts: unknown): string {
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (
    ts &&
    typeof ts === 'object' &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

function buildSanitizedDocument(rawDoc: DatasheetDocument, recordId: string): DatasheetDocument {
  const normalized = normalizeDatasheet(rawDoc);
  const sanitized: DatasheetDocument = {
    id: recordId,
    category: normalized.category,
    density: normalized.density,
    header: stripUndefinedDeep(normalized.header),
    leftSections: stripUndefinedDeep(normalized.leftSections.slice(0, 30)),
    rightSections: stripUndefinedDeep(normalized.rightSections.slice(0, 30)),
    notes: stripUndefinedDeep(normalized.notes.slice(0, 60)),
    approvals: stripUndefinedDeep(normalized.approvals.slice(0, 20)),
  };
  if (typeof normalized.showWatermark === 'boolean') {
    sanitized.showWatermark = normalized.showWatermark;
  }
  if (typeof normalized.watermarkText === 'string' && normalized.watermarkText.trim().length > 0) {
    sanitized.watermarkText = normalized.watermarkText.trim().slice(0, 100);
  }
  return sanitized;
}

function buildMetadata(docData: DatasheetDocument) {
  return {
    tag: clampStr(docData.header.tag, 60, 'SIN-TAG'),
    documentTitle: clampStr(docData.header.documentTitle, 160, 'DATA SHEET'),
    equipmentType: clampStr(docData.header.equipmentType, 160, ''),
    project: clampStr(docData.header.project, 160, ''),
    category: docData.category as InstrumentCategory,
  };
}

export function generateDatasheetId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `ds-${Date.now().toString(36)}-${rand}`;
}

export function isCloudAdmin(user: User | null): boolean {
  return Boolean(user && user.emailVerified && user.email === ADMIN_EMAIL);
}

export function subscribeDatasheets(
  user: User,
  onList: (items: SavedDatasheetSummary[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, COLLECTION_NAME);
  const q = isCloudAdmin(user)
    ? query(colRef)
    : query(colRef, where('ownerId', '==', user.uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedDatasheetSummary[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          tag: typeof d.tag === 'string' ? d.tag : 'SIN-TAG',
          documentTitle: typeof d.documentTitle === 'string' ? d.documentTitle : 'DATA SHEET',
          equipmentType: typeof d.equipmentType === 'string' ? d.equipmentType : '',
          project: typeof d.project === 'string' ? d.project : '',
          category: (d.category as InstrumentCategory) || 'valve',
          createdAt: timestampToIso(d.createdAt),
          updatedAt: timestampToIso(d.updatedAt),
        };
      });
      items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onList(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      } catch (wrappedErr) {
        if (onError) {
          onError(wrappedErr instanceof Error ? wrappedErr : new Error(String(wrappedErr)));
        }
      }
    }
  );
}

export async function createCloudDatasheet(
  user: User,
  rawDoc: DatasheetDocument
): Promise<SavedDatasheetRecord> {
  if (!user.emailVerified) {
    throw new Error('Tu cuenta de Google debe tener el correo verificado.');
  }
  const id = generateDatasheetId();
  if (!VALID_ID_REGEX.test(id) || !VALID_ID_REGEX.test(user.uid)) {
    throw new Error('Identificador inválido.');
  }

  const sanitizedDoc = buildSanitizedDocument(rawDoc, id);
  const meta = buildMetadata(sanitizedDoc);
  const path = `${COLLECTION_NAME}/${id}`;

  try {
    await setDoc(doc(db, COLLECTION_NAME, id), {
      id,
      ownerId: user.uid,
      ...meta,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      document: sanitizedDoc,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    id,
    ...meta,
    createdAt: nowIso,
    updatedAt: nowIso,
    document: sanitizedDoc,
  };
}

export async function updateCloudDatasheet(
  user: User,
  id: string,
  rawDoc: DatasheetDocument
): Promise<SavedDatasheetRecord> {
  if (!user.emailVerified) {
    throw new Error('Tu cuenta de Google debe tener el correo verificado.');
  }
  if (!VALID_ID_REGEX.test(id)) {
    throw new Error('ID de datasheet inválido.');
  }

  const sanitizedDoc = buildSanitizedDocument(rawDoc, id);
  const meta = buildMetadata(sanitizedDoc);
  const path = `${COLLECTION_NAME}/${id}`;

  try {
    await updateDoc(doc(db, COLLECTION_NAME, id), {
      ...meta,
      updatedAt: serverTimestamp(),
      document: sanitizedDoc,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    id,
    ...meta,
    createdAt: nowIso,
    updatedAt: nowIso,
    document: sanitizedDoc,
  };
}

export async function loadCloudDatasheet(id: string): Promise<SavedDatasheetRecord> {
  if (!VALID_ID_REGEX.test(id)) {
    throw new Error('ID de datasheet inválido.');
  }
  const path = `${COLLECTION_NAME}/${id}`;
  let snap;
  try {
    snap = await getDoc(doc(db, COLLECTION_NAME, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    throw new Error('Datasheet no encontrado en la nube.');
  }

  const d = snap.data();
  const normalizedDoc = normalizeDatasheet(d.document);
  return {
    id: typeof d.id === 'string' ? d.id : snap.id,
    tag: typeof d.tag === 'string' ? d.tag : normalizedDoc.header.tag || 'SIN-TAG',
    documentTitle:
      typeof d.documentTitle === 'string'
        ? d.documentTitle
        : normalizedDoc.header.documentTitle || 'DATA SHEET',
    equipmentType:
      typeof d.equipmentType === 'string'
        ? d.equipmentType
        : normalizedDoc.header.equipmentType || '',
    project: typeof d.project === 'string' ? d.project : normalizedDoc.header.project || '',
    category: (d.category as InstrumentCategory) || normalizedDoc.category,
    createdAt: timestampToIso(d.createdAt),
    updatedAt: timestampToIso(d.updatedAt),
    document: { ...normalizedDoc, id: snap.id },
  };
}

export async function deleteCloudDatasheet(
  id: string,
  password: string
): Promise<{ ok: boolean; error?: string }> {
  if (!VALID_ID_REGEX.test(id)) {
    return { ok: false, error: 'ID de datasheet inválido.' };
  }

  // Server-side password verification (keeps admin1234 off the client)
  const verifyRes = await fetch('/api/datasheets/verify-delete-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const verifyData = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok || !verifyData.success) {
    return {
      ok: false,
      error: verifyData.error || 'Contraseña incorrecta. No se puede eliminar el datasheet.',
    };
  }

  const path = `${COLLECTION_NAME}/${id}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
