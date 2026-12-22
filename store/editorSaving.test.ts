import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { useQuizDataStore, buildCurrentQuizData } from "./useQuizDataStore";
import { useCanvasStore } from "./useCanvasStore";
import { useAuthStore } from "./useAuthStore";
import { useAutosaveStore } from "./useAutosaveStore";
import { storeEvents } from './storeEvents';
import { api } from "../services/apiClient";
import type { Quiz } from "../types";
const data = () => ({
  ...buildCurrentQuizData(),
  description: "Keep me",
  cover_image_url: "https://example.test/image.jpg",
  keywords: ["tag"],
  passport: { projectName: "Passport" } as import("../types").ProjectPassport,
});
beforeEach(() => {
  useQuizDataStore.getState().reset();
  useCanvasStore.getState().reset();
  useAutosaveStore.getState().reset();
  localStorage.clear();
  const auth = useAuthStore.getState();
  vi.spyOn(useAuthStore, "getState").mockReturnValue({
    ...auth,
    session: { user: { id: "author" } },
  } as ReturnType<typeof useAuthStore.getState>);
});
afterEach(() => vi.restoreAllMocks());
it.each([2, undefined])('restores content without reverting server metadata for a backup at revision %s', async (revision) => {
  const store = useQuizDataStore.getState();
  const backups = useAutosaveStore.getState();
  useQuizDataStore.setState({
    currentQuizId: 'draft', currentQuizName: 'Local', currentQuizVisibility: 'public',
    quizDataBase: data(), revision,
  });
  expect(backups.autosaveCurrentQuiz()).toBe(true);
  const id = useAutosaveStore.getState().versions[0].id;
  useQuizDataStore.setState({
    currentQuizName: 'Server', currentQuizVisibility: 'private', revision: 4, saveStatus: 'saved',
  });
  backups.restoreAutosave(id);
  expect(useQuizDataStore.getState()).toMatchObject({
    currentQuizName: 'Local', currentQuizVisibility: 'private', revision: 4, saveStatus: 'dirty',
  });
  const update = vi.spyOn(api, 'updateQuiz').mockRejectedValue(new Error('revision_conflict'));
  await store.autosaveQuiz();
  expect(update).toHaveBeenCalledWith('draft', expect.objectContaining({expected_revision: 4}));
  expect(update.mock.calls[0][1]).not.toHaveProperty('visibility');
  backups.restoreAutosave(id);
  expect(useQuizDataStore.getState().saveStatus).toBe('conflict');
  await store.autosaveQuiz();
  expect(update).toHaveBeenCalledTimes(1);
});

it('does not offer another document or a malformed entry stored under the current key', () => {
  const backups = useAutosaveStore.getState();
  useQuizDataStore.setState({ currentQuizId:'one', currentQuizName:'One' });
  expect(backups.autosaveCurrentQuiz()).toBe(true);
  const key = 'potok_backups_v2:author:one';
  const [backup] = JSON.parse(localStorage.getItem(key)!);
  localStorage.setItem(key, JSON.stringify([{...backup, currentQuizId:'two'}, null, backup]));
  backups.checkForAutosave();
  expect(useAutosaveStore.getState().versions).toEqual([backup]);
});
it('moves only this tab’s checkpoints when the first server save finishes', () => {
  const backups = useAutosaveStore.getState();
  const editor = useQuizDataStore.getState();
  editor.setCurrentQuizName('Initial');
  expect(backups.autosaveCurrentQuiz()).toBe(true);
  editor.setCurrentQuizName('First');
  expect(backups.autosaveCurrentQuiz()).toBe(true);
  editor.createNewQuiz();
  editor.setCurrentQuizName('Second');
  expect(backups.autosaveCurrentQuiz()).toBe(true);
  storeEvents.emit('QUIZ_CREATED', {draftKey: editor.draftKey, quizId:'one', revision:1, visibility:'private'});
  backups.checkForAutosave();
  expect(useAutosaveStore.getState().versions.map(v=>v.currentQuizName)).toEqual(['Second']);
  useQuizDataStore.setState({currentQuizId:'one', revision:1, currentQuizVisibility:'private'});
  backups.checkForAutosave();
  const versions = useAutosaveStore.getState().versions;
  expect(versions.map(v=>v.currentQuizName)).toEqual(['First', 'Initial']);
  expect(versions[0]).toMatchObject({currentQuizId:'one',revision:1,currentQuizVisibility:'private'});
  backups.restoreAutosave(versions[0].id);
  expect(buildCurrentQuizData()).not.toHaveProperty('draftKey');
});

it('keeps the original new draft when assigning its permanent key exceeds quota', () => {
  const backups = useAutosaveStore.getState();
  const {draftKey} = useQuizDataStore.getState();
  useQuizDataStore.getState().setCurrentQuizName('Survives quota');
  expect(backups.autosaveCurrentQuiz()).toBe(true);
  const before = localStorage.getItem('potok_backups_v2:author:new');
  expect(before).toContain('Survives quota');
  useQuizDataStore.setState({currentQuizId:'one'});
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
  storeEvents.emit('QUIZ_CREATED', {draftKey, quizId:'one', revision:1, visibility:'private'});
  expect(localStorage.getItem('potok_backups_v2:author:new')).toBe(before);
  expect(useAutosaveStore.getState().storageError).toContain('не записана');
});

it('moves only the selected legacy draft and preserves unrecognised entries and extensions', () => {
  const backups = useAutosaveStore.getState();
  const source = 'potok_backups_v2:author:new';
  const doc = data();
  const old = {
    ...doc, currentQuizId: null, currentQuizName: 'First legacy', id: 'a',
    timestamp: new Date().toISOString(), quizDataBase: {...doc, extra: 'original'},
  };
  const other = { ...old, id: 'b', currentQuizName: 'Second legacy' };
  const unknown = { id: 'unknown', nodes: 'unrecognised' };
  localStorage.setItem(source, JSON.stringify([old, other, unknown]));
  backups.checkForAutosave();
  backups.restoreAutosave('a');
  expect(buildCurrentQuizData()).toMatchObject({currentQuizName:'First legacy', extra:'original'});
  const editor = useQuizDataStore.getState();
  editor.setCurrentQuizName('Renamed');
  expect(backups.autosaveCurrentQuiz()).toBe(true);
  storeEvents.emit('QUIZ_CREATED', {draftKey: editor.draftKey, quizId:'one', revision:1, visibility:'private'});
  expect(JSON.parse(localStorage.getItem(source)!)).toEqual([other, unknown]);
  useQuizDataStore.setState({currentQuizId:'one'});
  backups.checkForAutosave();
  const versions = useAutosaveStore.getState().versions;
  expect(versions.map(v => v.currentQuizName)).toEqual(['Renamed','First legacy']);
  backups.restoreAutosave(versions[1].id);
  expect(buildCurrentQuizData()).toMatchObject({currentQuizName:'First legacy', extra:'original'});
});

it('retains a second unsaved project while rotating the five checkpoints of the active one', () => {
  vi.useFakeTimers();
  try {
    const backups = useAutosaveStore.getState();
    const editor = useQuizDataStore.getState();
    editor.setCurrentQuizName('Other tab');
    backups.autosaveCurrentQuiz();
    editor.createNewQuiz();
    const {draftKey} = useQuizDataStore.getState();
    for (let i = 0; i < 8; i++) {
      editor.setCurrentQuizName('Current ' + i);
      backups.autosaveCurrentQuiz();
      vi.advanceTimersByTime(31000);
    }
    storeEvents.emit('QUIZ_CREATED', {draftKey, quizId:'one', revision:1, visibility:'private'});
    backups.checkForAutosave();
    expect(useAutosaveStore.getState().versions.map(v => v.currentQuizName)).toEqual(['Other tab']);
    useQuizDataStore.setState({currentQuizId:'one'});
    backups.checkForAutosave();
    expect(useAutosaveStore.getState().versions.map(v => v.currentQuizName))
      .toEqual(['Current 7', 'Current 6', 'Current 5', 'Current 4', 'Current 3']);
  } finally { vi.useRealTimers(); }
});

it('does not overwrite a concurrently changed source while transferring checkpoints', () => {
  const backups = useAutosaveStore.getState();
  const {draftKey} = useQuizDataStore.getState();
  const source = 'potok_backups_v2:author:new';
  backups.autosaveCurrentQuiz();
  const [original] = JSON.parse(localStorage.getItem(source)!);
  const changed = JSON.stringify([{...original, draftKey:'other', id:'other'}, original]);
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    write.call(this, key, value);
    if (key.endsWith(':one')) write.call(this, source, changed);
  });
  storeEvents.emit('QUIZ_CREATED', {draftKey, quizId:'one', revision:1, visibility:'private'});
  expect(localStorage.getItem(source)).toBe(changed);
  expect(JSON.parse(localStorage.getItem('potok_backups_v2:author:one')!)[0].id).toBe(original.id);
});

it('offers a renamed draft based on the current revision despite clock skew and ignores a normalised saved name', () => {
  const backups = useAutosaveStore.getState();
  useQuizDataStore.setState({currentQuizId:'one', currentQuizName:'Renamed', revision:4});
  backups.autosaveCurrentQuiz();
  useQuizDataStore.setState({currentQuizName:'Server', lastServerSave:'2099-01-01T00:00:00Z'});
  backups.checkForAutosave();
  expect(useAutosaveStore.getState().autosavedData?.currentQuizName).toBe('Renamed');
  useQuizDataStore.setState({currentQuizName:'  Server  '});
  backups.autosaveCurrentQuiz();
  useQuizDataStore.setState({currentQuizName:'Server', lastServerSave:'2020-01-01T00:00:00Z'});
  backups.checkForAutosave();
  expect(useAutosaveStore.getState().autosavedData).toBeNull();
});

it("manual and automatic saves preserve metadata and share one create operation", async () => {
  useQuizDataStore.setState({ quizDataBase: data() });
  const create = vi
    .spyOn(api, "createQuiz")
    .mockImplementation(
      async (payload) =>
        ({
          id: "new",
          name: "New",
          user_id: "author",
          created_at: "",
          updated_at: "",
          visibility: "private",
          is_favorite: false,
          revision: 1,
          quiz_data: payload.quiz_data!,
        }) as Awaited<ReturnType<typeof api.createQuiz>>,
    );
  const update = vi
    .spyOn(api, "updateQuiz")
    .mockImplementation(
      async (id, payload) =>
        ({
          id,
          name: "New",
          user_id: "author",
          created_at: "",
          updated_at: "",
          visibility: "private",
          is_favorite: false,
          revision: 2,
          quiz_data: payload.quiz_data!,
        }) as Awaited<ReturnType<typeof api.updateQuiz>>,
    );
  await Promise.all([
    useQuizDataStore.getState().autosaveQuiz(),
    useQuizDataStore.getState().saveQuiz(),
  ]);
  expect(create).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0][1]).toMatchObject({
    expected_revision: 1,
    quiz_data: { description: "Keep me", keywords: ["tag"] },
  });
});
it("does not report a server failure as saved and stops conflict retries", async () => {
  useQuizDataStore
    .getState()
    .loadQuiz({
      id: "q",
      name: "Q",
      quiz_data: data(),
      revision: 3,
    } as unknown as Quiz);
  const update = vi
    .spyOn(api, "updateQuiz")
    .mockRejectedValue(new Error("revision_conflict"));
  await useQuizDataStore.getState().autosaveQuiz();
  expect(useQuizDataStore.getState().saveStatus).toBe("conflict");
  await useQuizDataStore.getState().autosaveQuiz();
  expect(update).toHaveBeenCalledTimes(1);
});
it("keeps backups separate per quiz, retains old checkpoints and reports quota errors", () => {
  useQuizDataStore.setState({
    currentQuizId: "one",
    currentQuizName: "One",
    quizDataBase: data(),
  });
  useAutosaveStore.getState().autosaveCurrentQuiz();
  useQuizDataStore.setState({ currentQuizId: "two", currentQuizName: "Two" });
  useAutosaveStore.getState().autosaveCurrentQuiz();
  useQuizDataStore.setState({ currentQuizId: "one" });
  useAutosaveStore.getState().checkForAutosave();
  expect(useAutosaveStore.getState().versions[0].currentQuizName).toBe("One");
  const key = "potok_backups_v2:author:one";
  const backups = JSON.parse(localStorage.getItem(key)!);
  backups[0].timestamp = "2020-01-01T00:00:00Z";
  localStorage.setItem(key, JSON.stringify(backups));
  useAutosaveStore.getState().checkForAutosave();
  expect(useAutosaveStore.getState().versions).toHaveLength(1);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  useAutosaveStore.getState().autosaveCurrentQuiz();
  expect(useAutosaveStore.getState().storageError).toContain("не записана");
});

it('retains spaced checkpoints during continuous input and stores metadata once', () => {
  vi.useFakeTimers();
  try {
    const backups = useAutosaveStore.getState();
    useQuizDataStore.setState({ currentQuizId: 'draft', quizDataBase: data(), revision: 2 });
    for (let i = 0; i <= 120; i++) {
      useQuizDataStore.setState({ currentQuizName: String(i) });
      expect(backups.autosaveCurrentQuiz()).toBe(true);
      vi.advanceTimersByTime(1000);
    }
    const versions = useAutosaveStore.getState().versions;
    expect(versions.map(v => v.currentQuizName)).toEqual(['120','90','60','30','0']);
    expect(versions[0]).not.toHaveProperty('quizDataBase');
    backups.checkForAutosave();
    expect(useAutosaveStore.getState().autosavedData).toBeNull();
    useQuizDataStore.setState({ currentQuizName: 'Server', revision: 3 });
    backups.checkForAutosave();
    expect(useAutosaveStore.getState().autosavedData).toBeNull();
    backups.restoreAutosave(versions[2].id);
    expect(buildCurrentQuizData()).toMatchObject({description: 'Keep me', currentQuizName: '60'});
  } finally { vi.useRealTimers(); }
});
