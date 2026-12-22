import { storeEvents } from './storeEvents';
import { create } from "zustand";
import { buildCurrentQuizData, savedQuizName, useQuizDataStore } from "./useQuizDataStore";
import { useAuthStore } from "./useAuthStore";
import type { AutosavePayload, QuizData } from "../types";
type Backup = AutosavePayload & {
  timestamp: string;
  id: string;
  revision?: number;
};
const prefix = () =>
  `potok_backups_v2:${useAuthStore.getState().session?.user.id || "guest"}:`;
const key = (id = useQuizDataStore.getState().currentQuizId) =>
  prefix() + (id || "new");
const storageError = "Резервная копия не записана. Проверьте доступ и место в хранилище или скачайте квиз в файл.";
interface AutosaveState {
  autosavedData: Backup | null;
  versions: Backup[];
  lastAutosave: Date | null;
  storageError: string | null;
  autosaveCurrentQuiz: () => boolean;
  checkForAutosave: () => void;
  restoreAutosave: (id?: string) => void;
  clearAutosave: () => void;
  reset: () => void;
}
function isBackup(entry: unknown, quizId: string | null): entry is Backup {
  if (!entry || typeof entry !== 'object') return false;
  const v = entry as Partial<Backup>;
  return v.currentQuizId === quizId && typeof v.id === 'string' && v.id.length > 0 &&
    typeof v.currentQuizName === 'string' && Array.isArray(v.nodes) && Array.isArray(v.edges) &&
    (v.draftKey === undefined || (typeof v.draftKey === 'string' && v.draftKey.length > 0)) &&
    (v.revision == null || Number.isSafeInteger(v.revision)) &&
    typeof v.timestamp === 'string' && Number.isFinite(Date.parse(v.timestamp));
}

// Older v2 records have no project key. Only a specifically restored record
// can be associated with the new project, never the entire legacy bucket.
function draftId(backup: Backup) {
  return backup.draftKey ?? 'legacy:' + backup.id;
}

function partitionBackups(raw: string | null, quizId: string | null, draftKey?: string) {
  const entries: unknown = JSON.parse(raw ?? '[]');
  if (!Array.isArray(entries)) throw new Error('Некорректный формат резервных копий');
  const versions: Backup[] = [];
  const other: unknown[] = [];
  for (const entry of entries) {
    if (isBackup(entry, quizId) && (draftKey === undefined || draftId(entry) === draftKey)) {
      versions.push(entry);
    } else {
      other.push(entry);
    }
  }
  return { versions, other };
}

function read(): Backup[] {
  try {
    const id = useQuizDataStore.getState().currentQuizId;
    return partitionBackups(localStorage.getItem(key(id)), id).versions;
  } catch {
    return [];
  }
}
// v2 stored the document twice. Reconstruct older backups without losing extensions.
function backupDocument(backup: Backup): QuizData {
  const { quizDataBase, draftKey: _draftKey, revision: _revision, id: _id, timestamp: _timestamp,
    currentQuizId: _quizId, currentQuizVisibility: _visibility, ...document } = backup;
  return { ...quizDataBase, ...document };
}

function sameDocument(a: QuizData, b: QuizData) {
  // JSONB may reorder object keys when a document returns from PostgreSQL.
  const signature = (value: QuizData) => JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
      : item);
  return signature(a) === signature(b);
}

function shouldOfferBackup(backup: Backup) {
  const { revision, lastServerSave, currentQuizId } = useQuizDataStore.getState();
  // The two clocks can disagree. Use timestamps only for pre-revision data.
  if (backup.revision != null && revision != null) {
    if (backup.revision < revision) return false;
  } else if (lastServerSave && Date.parse(backup.timestamp) <= Date.parse(lastServerSave)) {
    return false;
  }
  const normalise = (doc: QuizData) => currentQuizId
    ? { ...doc, currentQuizName: savedQuizName(doc.currentQuizName) }
    : doc;
  return !sameDocument(normalise(backupDocument(backup)), normalise(buildCurrentQuizData()));
}

export const useAutosaveStore = create<AutosaveState>((set, get) => ({
  autosavedData: null,
  versions: [],
  lastAutosave: null,
  storageError: null,
  autosaveCurrentQuiz: () => {
    const state = useQuizDataStore.getState();
    const doc = buildCurrentQuizData();
    const backup: Backup = {
      ...doc,
      templateId: state.templateId,
      currentQuizName: state.currentQuizName,
      currentQuizId: state.currentQuizId,
      draftKey: state.currentQuizId ? undefined : state.draftKey,
      currentQuizVisibility: state.currentQuizVisibility,
      revision: state.revision,
      timestamp: new Date().toISOString(),
      id: crypto.randomUUID(),
    };
    try {
      const target = key(state.currentQuizId);
      const { versions: previous, other } = partitionBackups(
        localStorage.getItem(target), state.currentQuizId, backup.draftKey,
      );
      const [draft, ...checkpoints] = previous;
      if (draft && draft.revision === state.revision &&
          draft.currentQuizVisibility === state.currentQuizVisibility &&
          sameDocument(backupDocument(draft), doc)) {
        set({ versions: previous, storageError: null });
        return true;
      }
      // Compare the outgoing draft with the last fixed checkpoint. Typing
      // repeatedly advances the draft timestamp but never moves a checkpoint.
      if (draft && (!checkpoints.length ||
          Date.parse(draft.timestamp) - Date.parse(checkpoints[0].timestamp) >= 30_000)) {
        checkpoints.unshift(draft);
      }
      const versions = [backup, ...checkpoints].slice(0, 5);
      localStorage.setItem(target, JSON.stringify([...versions, ...other]));
      set({ versions, lastAutosave: new Date(), storageError: null });
      return true;
    } catch {
      set({ storageError });
      return false;
    }
  },
  checkForAutosave: () => {
    const versions = read();
    const latest = versions[0];
    set({
      versions,
      autosavedData: latest && shouldOfferBackup(latest) ? latest : null,
    });
  },
  restoreAutosave: (id) => {
    // Another tab may have replaced the draft or evicted a checkpoint.
    const wanted = id ?? get().autosavedData?.id;
    const backup = wanted && read().find(version => version.id === wanted);
    if (!backup) return;
    storeEvents.emit('AUTOSAVE_RESTORE', {
      ...backup, draftKey: backup.currentQuizId ? undefined : draftId(backup),
      quizDataBase: backupDocument(backup),
    });
    set({ autosavedData: null });
  },
  // Dismissal never deletes the user's backups.
  clearAutosave: () => set({ autosavedData: null }),
  reset: () =>
    set({
      autosavedData: null,
      versions: [],
      lastAutosave: null,
      storageError: null,
    }),
}));

storeEvents.on('SIGNED_OUT', () => useAutosaveStore.getState().reset());

storeEvents.on('QUIZ_CREATED', ({draftKey, quizId, revision, visibility}) => {
  // Copy before removing. A failed write must leave the recoverable source
  // intact, and a second tab may still be working on another new project.
  const active = useQuizDataStore.getState().currentQuizId === quizId;
  try {
    const source = key(null);
    const raw = localStorage.getItem(source);
    if (!raw || !draftKey || localStorage.getItem(key(quizId)) !== null) return;
    const { versions: drafts, other } = partitionBackups(raw, null, draftKey);
    const versions = drafts.map(v => ({
      ...v, draftKey: undefined, currentQuizId: quizId, currentQuizVisibility: visibility, revision,
    }));
    if (!versions.length) return;
    localStorage.setItem(key(quizId), JSON.stringify(versions));
    if (localStorage.getItem(source) === raw) {
      if (other.length) localStorage.setItem(source, JSON.stringify(other));
      else localStorage.removeItem(source);
    }
    if (active) useAutosaveStore.setState({versions, autosavedData: null, storageError: null});
  } catch {
    if (active) useAutosaveStore.setState({storageError});
  }
});
