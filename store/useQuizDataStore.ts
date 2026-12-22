import { screenQuizDefaults } from '../utils/screenQuizDefaults';
import { migrateLegacyTheme } from '../utils/migrateLegacyTheme';
import { create } from 'zustand';
import {
  GlobalTimer,
  DesignSettings,
  Quiz,
  QuizTemplateId,
  PublicQuiz,
  QuizPassport,
  QuizTemplate,
  AutosavePayload,
  QuizVisibility,
  QuizData,
} from '../types';
import { api } from '../services/apiClient';
import toast from 'react-hot-toast';
import { useCanvasStore } from './useCanvasStore';
import { useAuthStore } from './useAuthStore';
import { storeEvents } from './storeEvents';
import { normalizeQuizKeywords } from '../utils/quizKeywords';

function deepMerge<T extends object>(target: T, source: Partial<T>): T {
  const result = { ...target };
  for (const key of Object.keys(source) as (keyof T)[]) {
    const val = source[key];
    if (
      val !== null &&
      val !== undefined &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      typeof result[key] === 'object' &&
      result[key] !== null
    ) {
      result[key] = deepMerge(result[key] as object, val as object) as T[keyof T];
    } else if (val !== undefined) {
      result[key] = val as T[keyof T];
    }
  }
  return result;
}

const TEMPLATE_IDS = new Set<QuizTemplateId>([
  'default',
  'ww2',
  'economic',
  'yandex',
  'army',
  'science',
  'math',
  'history',
  'newyear',
  'screenQuiz',
]);

function normalizeTemplateId(value: unknown): QuizTemplateId {
  return typeof value === 'string' && TEMPLATE_IDS.has(value as QuizTemplateId)
    ? (value as QuizTemplateId)
    : 'default';
}

interface QuizDataStoreState {
  editorKey: string;
  draftKey: string;
  quizDataBase: Partial<QuizData>;
  revision?: number;
  saveStatus: "idle" | "dirty" | "saving" | "saved" | "local" | "error" | "conflict";
  saveError: string | null;
  lastServerSave: string | null;
  currentQuizId: string | null;
  setCurrentQuizId: (id: string | null) => void;
  currentQuizName: string;
  setCurrentQuizName: (name: string) => void;
  currentQuizVisibility: QuizVisibility | null;
  setCurrentQuizVisibility: (v: QuizVisibility | null) => void;
  templateId: QuizTemplateId;
  setTemplateId: (id: QuizTemplateId) => void;

  globalTimer: GlobalTimer;
  setGlobalTimer: (timer: Partial<GlobalTimer>) => void;
  designSettings: DesignSettings;
  updateDesignSettings: (settings: Partial<DesignSettings>) => void;

  userQuizzes: Quiz[];
  fetchUserQuizzes: (forceRefresh?: boolean) => Promise<void>;
  ensureQuizLoaded: (id: string) => Promise<Quiz | null>;
  isQuizzesLoading: boolean;
  analyticsQuizId: string | null;
  setAnalyticsQuizId: (id: string | null) => void;

  saveQuiz: (opts?: { visibility?: QuizVisibility }) => Promise<string | null>;
  loadQuiz: (quiz: Quiz) => void;
  deleteQuiz: (id: string) => Promise<void>;
  duplicateQuiz: (id: string) => Promise<string | null>;
  createNewQuiz: () => void;
  toggleQuizFavorite: (id: string) => Promise<void>;
  updateQuizVisibility: (
    id: string,
    data: { visibility: QuizVisibility; description?: string; cover_image_url?: string; keywords?: string[] }
  ) => Promise<boolean>;
  updateQuizPassport: (id: string, passport: QuizPassport) => Promise<void>;
  cloneAndEditPublicQuiz: (publicQuiz: PublicQuiz, signal?: AbortSignal) => Promise<string | null>;
  autosaveQuiz: (opts?: { visibility?: QuizVisibility }) => Promise<string | null>;

  pendingTemplate: QuizTemplate | null;
  setPendingTemplate: (data: QuizTemplate | null) => void;

  restoreFromAutosave: (data: AutosavePayload) => void;

  reset: () => void;
}

const createInitialState = () => ({
  editorKey: crypto.randomUUID(),
  draftKey: crypto.randomUUID() as string,
  quizDataBase: {} as Partial<QuizData>,
  revision: undefined as number | undefined,
  saveStatus: "idle" as QuizDataStoreState["saveStatus"],
  saveError: null as string | null,
  lastServerSave: null as string | null,
  currentQuizId: null as string | null,
  currentQuizName: '',
  currentQuizVisibility: null as QuizVisibility | null,
  templateId: 'default' as QuizTemplateId,
  globalTimer: {
    enabled: false,
    duration: 0,
    onTimeoutNodeId: null,
  } as GlobalTimer,
  designSettings: {
    brand: { logoUrl: '', avatarUrl: '', brandName: '', scoreLabel: 'Очки', primaryColor: '#2f5d50', accentColor: '#b9852b', neutralColor: '#1d1a16', experiencePreset: 'conversational' },
    background: { color: '#f6f3ee', imageUrl: '', overlayColor: '#f6f3ee', overlayOpacity: 0, mode: 'solid', gradientFrom: '#f6f3ee', gradientTo: '#ebe5db', imageFit: 'cover', texture: 'grain' },
    typography: { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", displayFontFamily: "'Newsreader', Georgia, serif", headingColor: '#1d1a16', bodyTextColor: '#615d54', headingWeight: 650, bodyWeight: 450, headingScale: 1, bodyScale: 1, lineHeight: 1.55, letterSpacing: 0, headingLineHeight: 1.04, paragraphWidth: 680 },
    layout: { preset: 'classic', interfacePreset: 'studio', contentWidth: 920, cardRadius: 28, cardPadding: 32, cardOpacity: 0.94, mediaPosition: 'top', surfaceStyle: 'paper', questionAlign: 'left', verticalAlign: 'center', density: 'balanced', chrome: 'full', blocks: { topbar: true, brand: true, logo: true, title: true, progress: true, timer: true, description: true, media: true, achievements: true, variables: true, stats: true, resultStats: true, backgroundDecor: true } },
    questionCard: { backgroundColor: '#fffefa', borderColor: '#dfd8cc', textColor: '#24211c', radius: 28, padding: 32, shadow: 'none', mediaPosition: 'top', mediaWidth: 42, mediaRadius: 22, mediaFit: 'cover' },
    buttons: { backgroundColor: '#2f5d50', textColor: '#ffffff', hoverBackgroundColor: '#25493f', hoverTextColor: '#ffffff', borderRadius: 18, style: 'solid', height: 52, shadow: 'soft', fontWeight: 800, width: 'auto', textTransform: 'none' },
    answerCards: { backgroundColor: '#fffefa', textColor: '#24211c', hoverBackgroundColor: '#f7f4ed', hoverTextColor: '#171512', selectedBackgroundColor: '#e5f0ea', selectedTextColor: '#183b32', borderRadius: 18, style: 'card', borderColor: '#dfd8cc', selectedBorderColor: '#2f5d50', spacing: 12, markerStyle: 'letters', columns: 1, minHeight: 58, mediaAspectRatio: 'auto' },
    progress: { style: 'bar', position: 'top', color: '#2f5d50', trackColor: '#e4ded2', showPercent: true, showStepLabel: true, height: 8 },
    result: { preset: 'card', backgroundColor: '#fffefa', textColor: '#1d1a16', accentColor: '#2f5d50', showScore: true, showShare: true, scoreStyle: 'badge' },
    advanced: { customCss: '', reducedMotion: false, highContrast: false },
    screenQuiz: { ...screenQuizDefaults },
    sound: { volume: 0.5 },
  } as DesignSettings,
  userQuizzes: [] as Quiz[],
  isQuizzesLoading: false,
  analyticsQuizId: null as string | null,
  pendingTemplate: null as QuizTemplate | null,
});

let listRequest: AbortController | undefined;
let listOwner: string | undefined;
function cancelList() {
  listRequest?.abort();
  listRequest = undefined;
  listOwner = undefined;
}

const limitMessage = 'Достигнут лимит Free. Удалите один из трёх квизов или перейдите на PRO.';
function isLimitError(error: unknown) {
  return (error as {code?: string})?.code === 'quiz_limit_reached';
}

type QuizSummaryRow = Pick<Quiz, 'id' | 'name' | 'created_at' | 'updated_at'> &
  Partial<Pick<Quiz, 'user_id' | 'published_at' | 'is_favorite' | 'moderation_status' | 'revision' | 'has_published_version' | 'node_count' | 'question_count'>> & {
    visibility?: QuizVisibility | string;
    template_id?: string;
    description?: string;
    cover_image_url?: string;
  };

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeQuizVisibility(value: unknown): QuizVisibility {
  return value === 'private' || value === 'unlisted' || value === 'public'
    ? value
    : 'private';
}

export function createQuizSummary(row: QuizSummaryRow): Quiz {
  const defaults = createInitialState();
  return {
    id: row.id,
    user_id: row.user_id || row.id,
    name: row.name,
    created_at: row.created_at,
    updated_at: row.updated_at,
    is_published: row.visibility === 'public' && (row.has_published_version === true || row.moderation_status === 'approved'),
    moderation_status: row.moderation_status,
    revision: row.revision,
    has_published_version: row.has_published_version,
    published_at: row.published_at,
    is_favorite: row.is_favorite || false,
    visibility: normalizeQuizVisibility(row.visibility),
    node_count: row.node_count,
    question_count: row.question_count,
    quiz_data_loaded: false,
    quiz_data: {
      nodes: [],
      edges: [],
      globalTimer: defaults.globalTimer,
      designSettings: defaults.designSettings,
      templateId: normalizeTemplateId(row.template_id),
      description: row.description,
      cover_image_url: row.cover_image_url,
      currentQuizName: row.name,
    },
  };
}

function currentAccount() {
  return useAuthStore.getState().session?.user.id;
}

export const useQuizDataStore = create<QuizDataStoreState>((set, get) => ({
  ...createInitialState(),

  setCurrentQuizId: (id) => set({ currentQuizId: id }),
  setCurrentQuizName: (name) => set({ currentQuizName: name }),
  setCurrentQuizVisibility: (v) => set({ currentQuizVisibility: v }),
  setTemplateId: (id) => set({ templateId: id }),
  setGlobalTimer: (timer) =>
    set((state) => ({ globalTimer: { ...state.globalTimer, ...timer } })),

  updateDesignSettings: (settings) => {
    const before = get().designSettings;
    const after = deepMerge(before, settings);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    useCanvasStore.getState().recordDesignChange(before, after);
    set({ designSettings: after });
  },

  setAnalyticsQuizId: (id) => set({ analyticsQuizId: id }),
  setPendingTemplate: (data) => set({ pendingTemplate: data }),

  fetchUserQuizzes: async (forceRefresh = false) => {
    const userId = useAuthStore.getState().session?.user.id;
    if (!userId) return;
    if (listOwner === userId && !forceRefresh && (listRequest || get().userQuizzes.length)) return;
    const switchedAccount = listOwner !== userId;
    cancelList();
    listOwner = userId;
    const controller = new AbortController();
    listRequest = controller;
    const active = () => !controller.signal.aborted && useAuthStore.getState().session?.user.id === userId;
    set({ isQuizzesLoading: true, ...(switchedAccount ? { userQuizzes: [] } : {}) });
    try {
      const data = await api.listQuizzes(undefined, controller.signal);
      if (!active()) return;
      const byId = new Map(get().userQuizzes.map(quiz => [quiz.id, quiz]));
      const summaries = data.map(row => {
        const previous = byId.get(row.id);
        if (previous && previous.quiz_data_loaded !== false && previous.updated_at === row.updated_at) {
          return { ...previous, ...row, user_id: userId, visibility: normalizeQuizVisibility(row.visibility) };
        }
        return createQuizSummary({ ...row, user_id: userId });
      });
      set({ userQuizzes: summaries });
    } catch (error) {
      if (active()) toast.error('Ошибка загрузки квизов: ' + getErrorMessage(error));
    } finally {
      if (listRequest === controller) {
        listRequest = undefined;
        set({ isQuizzesLoading: false });
      }
    }
  },

  ensureQuizLoaded: async (id) => {
    const account = useAuthStore.getState().session?.user.id;
    if (!account) return null;
    const cached = get().userQuizzes.find((quiz) => quiz.id === id && quiz.user_id === account);
    if (cached && cached.quiz_data_loaded !== false) return cached;

    try {
      const data = await api.getQuiz(id);
      if (account !== currentAccount() || data.user_id !== account) return null;
      const loadedQuiz = { ...(data as Quiz), quiz_data_loaded: true };
      set((state) => ({
        userQuizzes: state.userQuizzes.map((quiz) =>
          quiz.id === id ? loadedQuiz : quiz
        ),
      }));
      return loadedQuiz;
    } catch {
      if (account === currentAccount()) toast.error('Ошибка загрузки квиза');
      return null;
    }
  },

  saveQuiz: (opts) => persistEditor(opts, true),
  autosaveQuiz: (opts) => persistEditor(opts, false),

  loadQuiz: (quiz) => {
    const defaults = createInitialState();
    const quizData = migrateLegacyTheme(quiz.quiz_data);
    storeEvents.emit('QUIZ_LOADED', {
      nodes: quizData.nodes || [],
      edges: quizData.edges || [],
    });

    set({
      editorKey: crypto.randomUUID(),
      quizDataBase: quizData,
      revision: quiz.revision,
      saveStatus: "saved",
      saveError: null,
      lastServerSave: quiz.updated_at,
      currentQuizId: quiz.id,
      currentQuizName: quiz.name,
      currentQuizVisibility: (quiz.visibility as QuizVisibility) ?? (quiz.is_published ? 'public' : 'private'),
      globalTimer: {
        ...defaults.globalTimer,
        ...(quizData.globalTimer ?? {}),
      },
      designSettings: deepMerge(
        defaults.designSettings,
        quizData.designSettings ?? {},
      ),
      templateId: normalizeTemplateId(quizData.templateId),
    });
  },

  deleteQuiz: async (id) => {
    const session = useAuthStore.getState().session;
    const { currentQuizId } = get();
    if (!session) return;

    const prevQuizzes = get().userQuizzes;
    set((s) => ({
      userQuizzes: s.userQuizzes.filter((q) => q.id !== id),
    }));

    try {
      await api.deleteQuiz(id);
      if (session.user.id !== currentAccount()) return;
      toast.success('Квиз удалён');
      if (currentQuizId === id) {
        set({ currentQuizId: null });
      }
    } catch (e: unknown) {
      if (session.user.id !== currentAccount()) return;
      const deleted = prevQuizzes.find(q => q.id === id);
      if (deleted) set(s => ({ userQuizzes: [deleted, ...s.userQuizzes.filter(q => q.id !== id)] }));
      toast.error('Ошибка удаления: ' + getErrorMessage(e));
    }
  },

  duplicateQuiz: async (id): Promise<string | null> => {
    const session = useAuthStore.getState().session;
    const quiz = await get().ensureQuizLoaded(id);
    if (!quiz || !session || session.user.id !== currentAccount()) return null;

    const newName = `${quiz.name} (Копия)`;
    const sourceVisibility: QuizVisibility = 'private';

    try {
      const data = await api.createQuiz({
        name: newName,
        quiz_data: quiz.quiz_data,
        visibility: sourceVisibility,
      });
      if (session.user.id !== currentAccount()) return null;

      set((s) => ({
        userQuizzes: [data as Quiz, ...s.userQuizzes],
      }));
      toast.success('Квиз дублирован');
      return data.id;
    } catch (e: unknown) {
      if (isLimitError(e)) toast.error(limitMessage);
      else if (/visibility_requires_pro/i.test(getErrorMessage(e))) {
        toast.error('Дублирование с этим уровнем доступа требует PRO');
      } else {
        toast.error('Ошибка дублирования');
      }
      return null;
    }
  },

  createNewQuiz: () => {
    const { userQuizzes } = get();
    storeEvents.emit('CANVAS_CLEAR');
    set({
      ...createInitialState(),
      userQuizzes,
    });
  },

  toggleQuizFavorite: async (id) => {
    const quiz = get().userQuizzes.find((q) => q.id === id);
    if (!quiz) return;
    const session = useAuthStore.getState().session;
    if (!session) return;
    const newVal = !quiz.is_favorite;

    set({
      userQuizzes: get().userQuizzes.map((q) =>
        q.id === id ? { ...q, is_favorite: newVal } : q
      ),
    });

    try {
      const saved = await api.updateQuiz(id, { is_favorite: newVal, expected_revision: quiz.revision });
      if (session.user.id !== currentAccount()) return;
      set(s => ({
        revision: s.currentQuizId === id && s.revision === quiz.revision ? saved.revision : s.revision,
        userQuizzes: s.userQuizzes.map(q => q.id === id && q.revision === quiz.revision
          ? { ...q, revision: saved.revision, updated_at: saved.updated_at } : q),
      }));
    } catch {
      if (session.user.id !== currentAccount()) return;
      set({
        userQuizzes: get().userQuizzes.map((q) =>
          q.id === id ? { ...q, is_favorite: !newVal } : q
        ),
      });
      toast.error('Не удалось обновить избранное. Обновите список квизов.');
    }
  },

  updateQuizVisibility: async (id, data) => {
    const account = currentAccount();
    if (!account) return false;
    const quiz = await get().ensureQuizLoaded(id);
    if (!quiz || account !== currentAccount()) return false;

    // The server merges metadata into the document under the revision guard.
    // Never replace a full graph using a list summary or stale copy.
    const metadata = {
      ...(data.description !== undefined && { description: data.description }),
      ...(data.cover_image_url !== undefined && { cover_image_url: data.cover_image_url }),
      ...(data.keywords !== undefined && { keywords: normalizeQuizKeywords(data.keywords) }),
    };
    try {
      const saved = await api.updateQuiz(id, {
        visibility: data.visibility,
        expected_revision: quiz.revision,
        quiz_data: metadata,
      });
      if (account !== currentAccount()) return false;
      set(s => ({
        userQuizzes: s.userQuizzes.map(q => q.id === id
          ? { ...saved, quiz_data_loaded: true, visibility: normalizeQuizVisibility(saved.visibility), user_id: account }
          : q),
        ...(s.currentQuizId === id && s.revision === quiz.revision ? {
          quizDataBase: { ...s.quizDataBase, ...metadata },
          revision: saved.revision,
          currentQuizVisibility: data.visibility,
        } : {}),
      }));
      toast.success('Настройки доступа обновлены');
      return true;
    } catch (error) {
      if (account !== currentAccount()) return false;
      if (/visibility_requires_pro/i.test(getErrorMessage(error))) {
        toast.error('Этот уровень доступа доступен только с подпиской PRO');
      } else if (/revision_conflict/.test(getErrorMessage(error))) {
        toast.error('Квиз изменён в другой вкладке. Обновите список перед повторным сохранением.');
        void get().fetchUserQuizzes(true);
      } else {
        toast.error('Ошибка обновления доступа: ' + getErrorMessage(error));
      }
      return false;
    }
  },

  updateQuizPassport: async (id, passportData) => {
    const account = currentAccount();
    const quiz = await get().ensureQuizLoaded(id);
    if (!quiz || !account || account !== currentAccount()) return;
    try {
      const saved = await api.updateQuiz(id, { quiz_data: {passport: passportData}, expected_revision: quiz.revision });
      if (account !== currentAccount()) return;
      if (get().currentQuizId === id && get().revision === quiz.revision) {
        set({ quizDataBase: { ...get().quizDataBase, passport: passportData }, revision: saved.revision });
      }
      toast.success('Паспорт квиза сохранен');
      get().fetchUserQuizzes(true);
    } catch {
      toast.error('Ошибка сохранения паспорта');
    }
  },

  cloneAndEditPublicQuiz: async (publicQuiz, signal): Promise<string | null> => {
    const session = useAuthStore.getState().session;
    if (!session) return null;

    const newName = `${publicQuiz.name} (Копия)`;

    try {
      const source = publicQuiz.is_summary ? await api.getQuiz(publicQuiz.id, 'player') : publicQuiz;
      if (signal?.aborted || session.user.id !== currentAccount()) return null;
      const data = await api.createQuiz({
        name: newName,
        quiz_data: source.quiz_data,
        visibility: 'private',
      });

      if (signal?.aborted || session.user.id !== currentAccount()) return null;
      toast.success('Квиз скопирован в вашу коллекцию');
      set((s) => ({
        userQuizzes: [data as Quiz, ...s.userQuizzes],
      }));
      get().loadQuiz(data as Quiz);
      return data.id;
    } catch (error) {
      if (signal?.aborted || session.user.id !== currentAccount()) return null;
      toast.error(isLimitError(error) ? limitMessage : 'Ошибка копирования квиза');
      return null;
    }
  },

  restoreFromAutosave: (data) => {
    const current = get();
    if (data.currentQuizId !== current.currentQuizId) return;
    const defaults = createInitialState();
    // A checkpoint only supplies content. The loaded revision guards the next
    // write, including restores of older backups without a revision field.
    const conflict = current.saveStatus === "conflict";
    set({
      editorKey: crypto.randomUUID(),
      draftKey: data.draftKey ?? defaults.draftKey,
      quizDataBase: data.quizDataBase || {},
      saveStatus: conflict ? "conflict" : "dirty",
      saveError: conflict ? current.saveError : null,
      globalTimer: {
        ...defaults.globalTimer,
        ...(data.globalTimer ?? {}),
      },
      designSettings: deepMerge(defaults.designSettings, data.designSettings ?? {}),
      templateId: normalizeTemplateId(data.templateId),
      currentQuizName: data.currentQuizName,
    });
  },

  reset: () => { cancelList(); set(createInitialState()); },
}));


/** Preserve document extensions; transient selection/drag state is never content. */
export function buildCurrentQuizData(
  state: Pick<QuizDataStoreState, 'quizDataBase' | 'globalTimer' | 'designSettings' | 'templateId' | 'currentQuizName'> = useQuizDataStore.getState(),
  canvas: Pick<ReturnType<typeof useCanvasStore.getState>, 'nodes' | 'edges'> = useCanvasStore.getState(),
): QuizData {
  return {
    ...state.quizDataBase,
    nodes: canvas.nodes.map(n => {
      const copy = { ...n }; delete copy.selected; delete copy.dragging; delete copy.width; delete copy.height; delete copy.positionAbsolute; return copy;
    }),
    edges: canvas.edges.map(e => { const copy = { ...e }; delete copy.selected; return copy; }),
    globalTimer: state.globalTimer, designSettings: state.designSettings,
    templateId: state.templateId, currentQuizName: state.currentQuizName,
  };
}

storeEvents.on('DESIGN_HISTORY_RESTORE', designSettings => {
  useQuizDataStore.setState({ designSettings });
});

export function savedQuizName(name?: string) {
  return name?.trim() || 'Без названия';
}

let saveQueue: Promise<unknown> = Promise.resolve();
function persistEditor(opts: { visibility?: QuizVisibility } | undefined, manual: boolean): Promise<string | null> {
  const captured = useQuizDataStore.getState();
  const account = useAuthStore.getState().session?.user.id;
  if (!account) {
    useQuizDataStore.setState({ saveStatus: 'local' });
    if (manual) toast.error('Войдите, чтобы сохранить квиз на сервере');
    return Promise.resolve(null);
  }
  const payload = { name: savedQuizName(captured.currentQuizName), quiz_data: buildCurrentQuizData() };
  const task = async () => {
    const current = useQuizDataStore.getState();
    if (useAuthStore.getState().session?.user.id !== account) return null;
    // A delayed save must never capture another document after navigation.
    if (current.editorKey !== captured.editorKey && !captured.currentQuizId) return null;
    const sameEditor = current.editorKey === captured.editorKey;
    const id = captured.currentQuizId || (sameEditor ? current.currentQuizId : null);
    if (sameEditor && current.saveStatus === 'conflict') return null;
    if (sameEditor) useQuizDataStore.setState({ saveStatus: 'saving', saveError: null });
    try {
      const saved = id
        ? await api.updateQuiz(id, { ...payload, ...(opts?.visibility ? { visibility: opts.visibility } : {}), expected_revision: sameEditor ? current.revision : captured.revision })
        : await api.createQuiz({ ...payload, visibility: opts?.visibility || captured.currentQuizVisibility || 'private' });
      if (useAuthStore.getState().session?.user.id !== account) return null;
      useQuizDataStore.setState(s => ({
        userQuizzes: [{ ...saved, quiz_data_loaded: true } as Quiz, ...s.userQuizzes.filter(q => q.id !== saved.id)],
        ...(s.editorKey === captured.editorKey ? {
          currentQuizId: saved.id, revision: saved.revision,
          currentQuizVisibility: saved.visibility as QuizVisibility,
          lastServerSave: saved.updated_at, saveStatus: JSON.stringify(buildCurrentQuizData()) === JSON.stringify(payload.quiz_data) ? 'saved' as const : 'dirty' as const, saveError: null,
        } : {}),
      }));
      if (!id) storeEvents.emit('QUIZ_CREATED', {
        draftKey: captured.draftKey, quizId: saved.id, revision: saved.revision,
        visibility: saved.visibility as QuizVisibility,
      });
      if (manual) toast.success('Сохранено на сервере');
      return saved.id;
    } catch (error) {
      const conflict = /revision_conflict/.test(getErrorMessage(error));
      const message = isLimitError(error) ? limitMessage : conflict ? 'Квиз изменён в другой вкладке. Сохраните копию в файл и загрузите актуальную версию.' : 'Не удалось сохранить на сервере. Изменения остаются на устройстве.';
      if (useAuthStore.getState().session?.user.id !== account) return null;
      if (useQuizDataStore.getState().editorKey === captured.editorKey)
        useQuizDataStore.setState({ saveStatus: conflict ? 'conflict' : 'error', saveError: message });
      if (manual || isLimitError(error)) toast.error(message);
      return null;
    }
  };
  const result = saveQueue.then(task, task);
  saveQueue = result;
  return result;
}

storeEvents.on('SIGNED_OUT', () => useQuizDataStore.getState().reset());
storeEvents.on('AUTOSAVE_RESTORE', data => useQuizDataStore.getState().restoreFromAutosave(data));
