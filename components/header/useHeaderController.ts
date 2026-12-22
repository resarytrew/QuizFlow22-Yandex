import {
  type ChangeEvent,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import toast from 'react-hot-toast';
import { useAppNavigation } from '../../src/router/useAppNavigation';
import { generateQuizHtml } from '../../services/quizGenerator/lazy';
import { estimateScreenQuizVideoDurationMs, exportScreenQuizToMp4 } from '../../services/screenQuizVideoExport';
import { useCanvasStore } from '../../store/useCanvasStore';
import { buildCurrentQuizData, useQuizDataStore } from '../../store/useQuizDataStore';
import type { QuizVisibility } from '../../types';
import { migrateLegacyTheme } from '../../utils/migrateLegacyTheme';
import {
  downloadQuizFile,
  parseQuizFile,
  serializeQuizFile,
} from './quizFile';

interface UseHeaderControllerOptions {
  currentQuizId: string | null;
  currentQuizName: string;
  importLocked: boolean;
  saveQuiz: (options?: {
    visibility?: QuizVisibility;
  }) => Promise<string | null>;
  setCanvasLoading: (loading: boolean) => void;
  setNodes: ReturnType<typeof useCanvasStore.getState>['setNodes'];
  setEdges: ReturnType<typeof useCanvasStore.getState>['setEdges'];
}

function buildQuizHtml(preview: boolean) {
  const canvas = useCanvasStore.getState();
  const quiz = useQuizDataStore.getState();
  return generateQuizHtml({
    nodes: canvas.nodes,
    edges: canvas.edges,
    globalTimer: quiz.globalTimer,
    designSettings: quiz.designSettings as unknown as Record<string, unknown>,
    quizId: preview ? null : quiz.currentQuizId,
    templateId: quiz.templateId,
    currentQuizName: quiz.currentQuizName,
  }, { preview });
}

export function buildScreenQuizMp4Html() {
  return buildQuizHtml(true);
}

export function useHeaderController({
  currentQuizId,
  currentQuizName,
  importLocked,
  saveQuiz,
  setCanvasLoading,
  setNodes,
  setEdges,
}: UseHeaderControllerOptions) {
  const nav = useAppNavigation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [generatedHtml, setGeneratedHtml] = useState('');
  const [isHtmlModalOpen, setIsHtmlModalOpen] = useState(false);
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [isGlobalSettingsModalOpen, setIsGlobalSettingsModalOpen] =
    useState(false);
  const [isConfirmClearModalOpen, setIsConfirmClearModalOpen] = useState(false);
  const [isSaveAsModalOpen, setIsSaveAsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setCanvasLoading(isPending);
  }, [isPending, setCanvasLoading]);

  const generation = useRef(0);
  const generateHtml = async (preview: boolean) => {
    const request = ++generation.current;
    const editor = useQuizDataStore.getState().editorKey;
    try {
      const html = await buildQuizHtml(preview);
      if (request !== generation.current || editor !== useQuizDataStore.getState().editorKey) return;
      setGeneratedHtml(html);
      if (preview) setIsPreviewModalOpen(true);
      else setIsHtmlModalOpen(true);
    } catch {
      toast.error('Не удалось загрузить шаблон. Проверьте подключение и повторите.');
    }
  };

  const handleExportJson = () => {
    downloadQuizFile(
      serializeQuizFile(buildCurrentQuizData()),
      currentQuizName,
    );
  };

  const handleExportMp4 = async () => {
    const canvas = useCanvasStore.getState();
    const quiz = useQuizDataStore.getState();

    if (quiz.templateId !== 'screenQuiz') {
      toast.error('Экспорт MP4 доступен только для шаблона «Экранная викторина».');
      return;
    }

    const toastId = toast.loading('Готовлю MP4. Продолжите в окне викторины.');
    try {
      const durationMs = estimateScreenQuizVideoDurationMs(canvas.nodes, quiz.designSettings);
      await exportScreenQuizToMp4({
        htmlContent: buildScreenQuizMp4Html,
        fileName: quiz.currentQuizName || currentQuizName,
        durationMs,
      });
      toast.success('MP4 экспортирован', { id: toastId });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось экспортировать MP4.', { id: toastId });
    }
  };

  const handleImportClick = () => {
    if (importLocked) {
      toast.error('Импорт JSON доступен только в PRO');
      void nav.goToBilling();
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        toast.error('Не удалось прочитать JSON-файл.');
        return;
      }

      try {
        const quizFile = migrateLegacyTheme(parseQuizFile(reader.result));
        startTransition(() => {
          setNodes(quizFile.nodes);
          setEdges(quizFile.edges);
          const quizStore = useQuizDataStore.getState();
          useQuizDataStore.setState({quizDataBase:{legacyThemeMigration:quizFile.legacyThemeMigration,description:quizFile.description,cover_image_url:quizFile.cover_image_url,keywords:quizFile.keywords,passport:quizFile.passport,editorOrder:quizFile.editorOrder}});
          if (quizFile.globalTimer) {
            quizStore.setGlobalTimer(quizFile.globalTimer);
          }
          if (quizFile.designSettings) {
            quizStore.updateDesignSettings(quizFile.designSettings);
          }
          if (quizFile.templateId) {
            quizStore.setTemplateId(quizFile.templateId === 'importantTalks' ? 'default' : quizFile.templateId);
          }
          if (quizFile.currentQuizName) {
            quizStore.setCurrentQuizName(quizFile.currentQuizName);
          }
        });
        toast.success('Шаблон загружен');
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Ошибка при чтении JSON-файла.',
        );
      }
    };
    reader.onerror = () => toast.error('Не удалось прочитать JSON-файл.');
    reader.readAsText(file);
  };

  const handleSave = async () => {
    if (!currentQuizId) {
      setIsSaveAsModalOpen(true);
      return;
    }

    setIsSaving(true);
    try {
      await saveQuiz();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAsConfirm = async (visibility: QuizVisibility) => {
    setIsSaving(true);
    try {
      const savedQuizId = await saveQuiz({ visibility });
      if (savedQuizId && !currentQuizId) {
        await nav.goToEditor(savedQuizId);
      }
      if (savedQuizId) setIsSaveAsModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  return {
    fileInputRef,
    generatedHtml,
    isHtmlModalOpen,
    setIsHtmlModalOpen,
    isPreviewModalOpen,
    setIsPreviewModalOpen,
    isGlobalSettingsModalOpen,
    setIsGlobalSettingsModalOpen,
    isConfirmClearModalOpen,
    setIsConfirmClearModalOpen,
    isSaveAsModalOpen,
    setIsSaveAsModalOpen,
    isSaving,
    handleGenerate: () => generateHtml(false),
    handlePreview: () => generateHtml(true),
    handleExportMp4,
    handleExportJson,
    handleImportClick,
    handleFileChange,
    handleSave,
    handleSaveAsConfirm,
  };
}
