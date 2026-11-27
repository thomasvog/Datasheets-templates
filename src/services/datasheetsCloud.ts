import type { User } from 'firebase/auth';
import type {
  DatasheetDocument,
  SavedDatasheetRecord,
  SavedDatasheetSummary,
} from '../types/datasheet';

async function authHeaders(user: User, json = false): Promise<Record<string, string>> {
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (json) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export async function listCloudDatasheets(user: User): Promise<SavedDatasheetSummary[]> {
  const res = await fetch('/api/datasheets', {
    headers: await authHeaders(user),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !Array.isArray(data.datasheets)) {
    throw new Error(data.error || 'No se pudieron obtener los datasheets guardados.');
  }
  return data.datasheets;
}

export async function createCloudDatasheet(
  user: User,
  rawDoc: DatasheetDocument
): Promise<SavedDatasheetRecord> {
  const res = await fetch('/api/datasheets', {
    method: 'POST',
    headers: await authHeaders(user, true),
    body: JSON.stringify({ document: rawDoc }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.record) {
    throw new Error(data.error || 'No se pudo guardar el datasheet.');
  }
  return data.record;
}

export async function updateCloudDatasheet(
  user: User,
  id: string,
  rawDoc: DatasheetDocument
): Promise<SavedDatasheetRecord> {
  const res = await fetch(`/api/datasheets/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: await authHeaders(user, true),
    body: JSON.stringify({ document: rawDoc }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.record) {
    throw new Error(data.error || 'No se pudo actualizar el datasheet.');
  }
  return data.record;
}

export async function loadCloudDatasheet(user: User, id: string): Promise<SavedDatasheetRecord> {
  const res = await fetch(`/api/datasheets/${encodeURIComponent(id)}`, {
    headers: await authHeaders(user),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.record?.document) {
    throw new Error(data.error || 'No se pudo cargar el datasheet.');
  }
  return data.record;
}

export async function deleteCloudDatasheet(
  user: User,
  id: string,
  password: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/datasheets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: await authHeaders(user, true),
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    return {
      ok: false,
      error: data.error || 'No se pudo eliminar el datasheet.',
    };
  }
  return { ok: true };
}
