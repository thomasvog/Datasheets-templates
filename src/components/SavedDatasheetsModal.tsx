import React, { useState, useEffect } from 'react';
import {
  X,
  FolderOpen,
  Edit3,
  Trash2,
  Lock,
  Search,
  Loader2,
  Save,
  AlertCircle,
  Cloud,
  LogIn,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { SavedDatasheetSummary } from '../types/datasheet';

interface SavedDatasheetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedList: SavedDatasheetSummary[];
  activeSavedId: string | null;
  isLoading: boolean;
  onLoadSaved: (id: string) => Promise<void>;
  onDeleteSaved: (id: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCurrentAsNew: () => Promise<void>;
  user: User | null;
  isSigningIn: boolean;
  onSignIn: () => void;
}

export const SavedDatasheetsModal: React.FC<SavedDatasheetsModalProps> = ({
  isOpen,
  onClose,
  savedList,
  activeSavedId,
  isLoading,
  onLoadSaved,
  onDeleteSaved,
  onSaveCurrentAsNew,
  user,
  isSigningIn,
  onSignIn,
}) => {
  const [search, setSearch] = useState('');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setDeleteTargetId(null);
      setPasswordInput('');
      setDeleteError(null);
      setBusyId(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const q = search.trim().toLowerCase();
  const filtered = q
    ? savedList.filter(
        (item) =>
          item.tag.toLowerCase().includes(q) ||
          item.documentTitle.toLowerCase().includes(q) ||
          item.equipmentType.toLowerCase().includes(q) ||
          item.project.toLowerCase().includes(q)
      )
    : savedList;

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const handleOpenDeletePrompt = (id: string) => {
    setDeleteTargetId(id);
    setPasswordInput('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!passwordInput) {
      setDeleteError('Debes ingresar la contraseña para borrar.');
      return;
    }
    setBusyId(id);
    setDeleteError(null);
    const result = await onDeleteSaved(id, passwordInput);
    setBusyId(null);
    if (result.ok) {
      setDeleteTargetId(null);
      setPasswordInput('');
    } else {
      setDeleteError(result.error || 'Contraseña incorrecta.');
    }
  };

  const handleEdit = async (id: string) => {
    setBusyId(id);
    try {
      await onLoadSaved(id);
      onClose();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs select-none">
      <div className="bg-neutral-900 border border-neutral-800 rounded-xl shadow-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden text-neutral-100">
        {/* Header */}
        <div className="p-4 border-b border-neutral-800 flex items-center justify-between bg-neutral-950">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-blue-600/20 border border-blue-500/40 rounded-lg text-blue-400">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Datasheets Guardados ({savedList.length})</span>
                {user && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-800/70">
                    <Cloud className="w-3 h-3" />
                    <span>Nube</span>
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-neutral-400">
                {user
                  ? `Sincronizado en Firestore (${user.email || user.displayName}). Carga para editar o elimina con contraseña.`
                  : 'Inicia sesión con Google para guardar y consultar datasheets en la nube.'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!user ? (
          <div className="p-8 flex flex-col items-center justify-center text-center space-y-4 flex-1">
            <div className="w-12 h-12 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Cloud className="w-6 h-6" />
            </div>
            <div className="space-y-1.5 max-w-sm">
              <h3 className="text-sm font-bold text-white">
                Base de Datos en la Nube (Firestore)
              </h3>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Conectate con tu cuenta de Google para guardar tus datasheets de forma permanente y acceder a ellos desde cualquier navegador.
              </p>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2.5 rounded-lg shadow transition-colors"
            >
              {isSigningIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              <span>{isSigningIn ? 'Conectando...' : 'Iniciar sesión con Google'}</span>
            </button>
          </div>
        ) : (
          <>
            {/* Search & Quick Save New */}
            <div className="p-3 border-b border-neutral-800 flex items-center gap-2 bg-neutral-900/80">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por TAG, equipo o proyecto..."
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={onSaveCurrentAsNew}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Guardar Copia Nueva</span>
              </button>
            </div>

            {/* List */}
            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {isLoading ? (
                <div className="py-12 flex flex-col items-center justify-center text-neutral-400 text-xs gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                  <span>Cargando datasheets guardados...</span>
                </div>
              ) : filtered.length === 0 ? (
                <div className="py-12 text-center text-neutral-500 text-xs border border-dashed border-neutral-800 rounded-lg">
                  {savedList.length === 0
                    ? 'Todavía no hay datasheets guardados en la nube. Usa el botón "Guardar" en la barra superior para guardar tu trabajo.'
                    : 'No se encontraron datasheets que coincidan con la búsqueda.'}
                </div>
              ) : (
            filtered.map((item) => {
              const isActive = item.id === activeSavedId;
              const isDeletingThis = deleteTargetId === item.id;
              const isBusy = busyId === item.id;

              return (
                <div
                  key={item.id}
                  className={`p-3 rounded-lg border transition-colors ${
                    isActive
                      ? 'bg-blue-950/20 border-blue-700/70'
                      : 'bg-neutral-950 border-neutral-800 hover:border-neutral-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-neutral-800 text-blue-300 border border-neutral-700">
                          {item.tag || 'SIN-TAG'}
                        </span>
                        <span className="font-semibold text-xs text-white truncate">
                          {item.equipmentType || item.documentTitle}
                        </span>
                        {isActive && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                            Abierto
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-neutral-400 truncate">
                        {item.project || item.documentTitle}
                      </div>
                      <div className="text-[10px] text-neutral-500">
                        Última actualización: {formatDate(item.updatedAt)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleEdit(item.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-blue-600/20 hover:bg-blue-600/40 border border-blue-600/50 text-blue-300 text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        {isBusy && !isDeletingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Edit3 className="w-3.5 h-3.5" />
                        )}
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          isDeletingThis
                            ? setDeleteTargetId(null)
                            : handleOpenDeletePrompt(item.id)
                        }
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/70 text-rose-300 text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Borrar</span>
                      </button>
                    </div>
                  </div>

                  {/* Password prompt for delete */}
                  {isDeletingThis && (
                    <form
                      onSubmit={(e) => handleConfirmDelete(e, item.id)}
                      className="mt-3 pt-3 border-t border-neutral-800 space-y-2"
                    >
                      <div className="flex items-center gap-1.5 text-[11px] text-amber-300 font-semibold">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Ingresa la contraseña para eliminar "{item.tag}":</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          autoFocus
                          value={passwordInput}
                          onChange={(e) => {
                            setPasswordInput(e.target.value);
                            if (deleteError) setDeleteError(null);
                          }}
                          placeholder="Contraseña..."
                          className="flex-1 bg-neutral-900 border border-neutral-700 rounded px-2.5 py-1.5 text-xs text-white focus:border-rose-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors disabled:opacity-50"
                        >
                          {isBusy ? 'Borrando...' : 'Confirmar Borrado'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteTargetId(null);
                            setDeleteError(null);
                          }}
                          className="px-2.5 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                      {deleteError && (
                        <div className="flex items-center gap-1.5 text-[11px] text-rose-400 font-medium">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{deleteError}</span>
                        </div>
                      )}
                    </form>
                  )}
                </div>
              );
            })
              )}
            </div>
          </>
        )}

        {/* Footer */}
        <div className="p-3 border-t border-neutral-800 flex justify-end bg-neutral-950">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-medium"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
