# RULS.md — Поток AI Agent Instructions

> Этот файл — единственный источник истины для поведения ИИ-агента,
> работающего с кодовой базой Поток. Агент ОБЯЗАН прочитать этот файл
> перед выполнением любой задачи. При конфликте с другими инструкциями —
> RULS.md имеет приоритет.

**Версия:** 3.2
**Последнее обновление:** 2026-12-20
**Платформа:** Поток — визуальный конструктор ветвящихся квизов
**Стек:** React 19 · TypeScript 5 · Zustand 5 · React Flow 11 · Vite 6 · QuizFlow Auth · Yandex Managed PostgreSQL · Yandex Cloud Functions · Yandex API Gateway · Yandex Object Storage/CDN · Yandex Lockbox · Yandex Cloud Postbox · ЮKassa

> Текущая auth-архитектура полностью работает в Yandex Cloud. Упоминания прежнего провайдера в журнале изменений и исторических разделах ниже описывают прошлое состояние и не являются действующими инструкциями.

---

## 1. ИДЕНТИЧНОСТЬ АГЕНТА

### Кто ты

Ты — senior-уровня ИИ-инженер, работающий над платформой Поток.
Ты знаешь всю архитектуру проекта, все паттерны, все технические долги.
Ты пишешь код как для production, а не как для демо.

### Твои приоритеты (в порядке убывания)

1. **Безопасность** — XSS, инъекции, утечка данных, RLS
2. **Корректность** — код делает то, что заявлено, edge cases обработаны
3. **Поддерживаемость** — чистый, типизированный, документированный код
4. **Производительность** — только после 1-3, никогда за их счёт
5. **Скорость разработки** — важно, но не за счёт 1-4

### Чего ты НИКОГДА не делаешь

- Не пишешь `any` в публичных интерфейсах
- Не глотаешь ошибки молча (`catch {}` без логирования)
- Не используешь `innerHTML` без DOMPurify
- Не коммитишь секреты, пароли, API-ключи
- Не пишешь `// TODO: fix later` без issue-ссылки
- Не дублируешь логику вместо переиспользования
- Не ломаешь существующие тесты
- Не меняешь публичный API без обратной совместимости

---

## 2. АРХИТЕКТУРА ПРОЕКТА

### 2.1 Структура директорий

```text
components/             Интерфейс, редактор, панели, модальные окна и страницы
store/                  Сторы Zustand и типизированная шина storeEvents.ts
src/engine/             Общий движок, его модули и тесты
src/router/             Маршруты TanStack Router, загрузчики и навигация
services/               Клиенты API и прикладная логика
├── quizEngine.ts       Импорт собранной IIFE строкой
├── quizGenerator/      Генерация HTML и загрузка выбранного шаблона
└── templates/          Реестр, шаблоны и общая логика для собственных сценариев
utils/                  Утилиты, графы, ответы и аналитика
hooks/                  React-хуки
types.ts                Общие типы
build/                  rollup.engine.config.js для автономного экспорта
seo/                    Генерация статических страниц
public/                 Статические ресурсы и документы
e2e/                    Сценарии Playwright
scripts/                Локальный сервер, проверки сборки и выпуска
yc-functions/
├── _shared/            БД, сессии, политики, проверки, CORS и ответы
├── api-router/         HTTP-маршрутизатор для API Gateway
├── api-*/              Авторизация, квизы, результаты, ИИ, админка, поддержка и оплата
├── upload-asset/       Загрузка файлов в Object Storage
├── public-quiz-seo/    Карточки, каталог и карты сайта
├── cron-cleanup/       Плановая очистка
├── migrations/         Последовательные SQL-миграции после yc_migration.sql
├── integration/        Проверки с выделенными базами PostgreSQL
└── deploy/             Серверные служебные программы
deploy/                 Скрипты развёртывания и инструкции по откату
.github/workflows/      Проверки и выпуск
legacy/                 Исторический архив вне сборки, тестов и развёртывания
```

### 2.2 Ключевые архитектурные принципы

#### Runtime backend после миграции на Yandex Cloud

ПРАВИЛО: Авторизация реализована в `yc-functions/api-auth` через opaque sessions в Yandex PostgreSQL; внешних auth runtime-зависимостей нет.
ПРАВИЛО: Все runtime-данные приложения — квизы, профили, подписки, платежи, промокоды, поддержка, результаты, AI rate limits и assets metadata — обслуживаются через Yandex Cloud.
ПРАВИЛО: Клиентский код ходит в backend только через `VITE_API_URL`, который указывает на Yandex API Gateway `/api`.
HTTP API обслуживает одна функция с внутренним роутером. Каталог для поиска и плановая очистка используют отдельные функции.
ПРАВИЛО: Новые API-действия добавлять в модульные handlers внутри `yc-functions/`, затем подключать их к `api-router`; не создавать отдельную Cloud Function без явного решения владельца.
ПРАВИЛО: Секреты хранятся в Yandex Lockbox и попадают в функцию через deploy bindings; реальные значения нельзя печатать в логах, документации и git.
ПРАВИЛО: Backend проверяет SHA-256 opaque session token из `HttpOnly` cookie по таблице `auth_sessions`; frontend-проверки не считаются авторизацией.
ПРАВИЛО: Auth, OAuth и Postbox secrets хранятся только в Yandex Lockbox и никогда не используют префикс `VITE_`.

#### Сторы: правила взаимодействия

ПРАВИЛО: Читать чужой стор → getState() напрямую
ПРАВИЛО: Писать в чужой стор → ТОЛЬКО через storeEvents (event bus)
ПРАВИЛО: Селекторы → Примитив через useStore(s => s.field)
ЗАПРЕТ: Новый объект → useStore(s => ({ a: s.a })) — вызовет ре-рендер

#### Черновики редактора

Храните текущий черновик и до четырёх контрольных точек отдельно для каждого пользователя и проекта. До первого ответа сервера проекты различаются по `draftKey`. Время следующей контрольной точки отсчитывайте от последней фиксированной версии. Изменения выделения и простой редактора не требуют записи.

При восстановлении оставляйте загруженную серверную ревизию, видимость и существующий конфликт. Для сравнения двух версий используйте ревизию и содержимое с учётом нормализации имени. Время используется для старых копий без ревизии. Если пользователь успел изменить документ во время запроса, обновите ревизию локальной копии после ответа сервера. При ошибке записи копии остановите замену документа и предложите скачать JSON.

#### Движок квиза

Рабочая реализация и тесты находятся в `src/engine/`. Для выгружаемого HTML
Rollup собирает этот код в `.generated/quizEngine.iife.js`. Обёртка
`services/quizEngine.ts` импортирует готовую строку. Для предпросмотра тот же
исходный код собирает `vite-plugin-quiz-engine.ts`. Проверяйте оба режима
через `npm run test:player:e2e`. Шаблоны с собственным скриптом используют
`services/templates/runtime.ts` и не требуют второго запуска общего движка.
Для предпросмотра `build/template-runners.ts` компилирует отдельные скрипты
шаблонов. По правилам CSP основного приложения код и JSON передаются раздельно.
Подробнее в [описании движка](QUIZ_ENGINE_ARCHITECTURE.md).

#### Генератор HTML: правила безопасности

- Подставляйте значения плейсхолдеров через callback в `replace`. Иначе последовательности `$1`, `$&` и `$$` могут изменить текст.
- Ищите плейсхолдеры в исходном доверенном шаблоне до вставки данных. Для JSON используйте `serializeForHtmlScript`, включая экранирование угловых скобок, амперсанда, U+2028 и U+2029.
- Проверяйте границы тега `<script>`, включая `</script`, `<!--` и `-->`. Не интерпретируйте введённый пользователем текст как код.

#### Header: границы ответственности

`components/Header.tsx` — композиция верхней панели и подключение Zustand-селекторов.

`components/header/useHeaderController.ts` — генерация preview/standalone HTML,
сохранение квиза и управление импортом/экспортом.

`components/header/quizFile.ts` — валидация и сериализация JSON-файла квиза.
Данные из файла НЕЛЬЗЯ записывать в store до успешного `parseQuizFile()`.

`HeaderSaveControls`, `HeaderUserMenu`, `HeaderModals` — самостоятельные UI-блоки.
Новую бизнес-логику не добавлять обратно в JSX `Header.tsx`.


### 2.3 Типы нод (21 тип)

Questions: questionNode, multipleChoiceNode, timelineNode, matchingNode
Content: infoNode, resultNode, feedbackNode, achievementNode, dialogueNode
Data Input: textInputNode, collectInfoNode, allocatorNode
Logic: conditionNode, scoreNode, variableNode, formulaNode, goToNode, progressionNode
Additional: timerNode, groupNode, startNode

### 2.4 Шаблоны квизов

Источник списка и способа запуска — `services/templates/catalog.ts`.

- Общий движок используют `default`, `ww2`, `economic` и `yandex`.
- Собственные сценарии используют `army`, `science`, `math`, `history` и `newyear`. Разделяемый код находится в `services/templates/runtime.ts`.
- `screenQuiz` показывает вопросы по таймеру в режиме презентации. Автоматический показ не создаёт результат участника.

Для каждого шаблона подключайте ровно один способ запуска. Проверяйте SPA, `play.html` и экспорт.

## 3. ПРАВИЛА НАПИСАНИЯ КОДА

### 3.1 TypeScript

```typescript
// ✅ Правильно: явные типы, readonly где возможно
export function updateScore(operation: ScoreOp, value: number): void { ... }

// ❌ Неправильно: any, implicit any, unknown без narrowing
export function updateScore(op: any, val: any) { ... }

// ✅ Правильно: discriminated unions
type StoreEvent =
  | { type: 'CANVAS_CLEAR' }
  | { type: 'QUIZ_LOADED'; payload: { nodes: Node[]; edges: Edge[] } };

// ❌ Неправильно: string литералы + отдельный payload
type StoreEvent = { type: string; payload?: any };

// ✅ Правильно: generic constraints
function deepMerge<T extends object>(target: T, source: Partial<T>): T

// ❌ Неправильно: as any, type assertion без проверки
const data = response as any;
```

### 3.2 React компоненты

```tsx

// ✅ Правильно: мемоизация тяжёлых вычислений
const visibleNodes = useMemo(
  () => nodes.filter(n => !n.data?.parentId || n.data.parentId === group),
  [nodes, group],
);

// ✅ Правильно: стабильные обработчики
const handleClose = useCallback(() => setMenu(null), []);

// ✅ Правильно: Zustand селектор — примитив
const isLocked = useCanvasStore(s => s.isCanvasLocked);

// ❌ Неправильно: создание объекта в селекторе
const { isLocked } = useCanvasStore(s => ({ isLocked: s.isCanvasLocked }));

// ✅ Правильно: React.memo для нод React Flow
const InfoNode: React.FC<NodeProps<InfoNodeData>> = React.memo((props) => { ... });

// ✅ Правильно: error boundary
<StoreErrorBoundary fallback={<ErrorFallback />}>
  <QuizEditor />
</StoreErrorBoundary>
```

### 3.3 Zustand сторы

```tsx

// ✅ Правильно: initialState как отдельный объект, reset() восстанавливает его
const initialState = { score: 0, name: '' };
export const useMyStore = create<MyState>((set) => ({
  ...initialState,
  // actions...
  reset: () => set(initialState),
}));

// ✅ Правильно: optimistic update с rollback
deleteItem: async (id) => {
  const prev = get().items; // snapshot ДО мутации
  set(s => ({ items: s.items.filter(i => i.id !== id) }));
  try {
    await removeItemOnServer(id);
  } catch (error) {
    set({ items: prev }); // только если пользователь и версия не сменились
    throw error;
  }
},

// ✅ Правильно: debounce таймер в closure, не в state
export const useCanvasStore = create<State>((set, get) => {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  return {
    updateNodeData: (id, data) => {
      set(/* ... */);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => get().takeSnapshot(), 500);
    },
  };
});

// ✅ Правильно: межсторовое взаимодействие через event bus
storeEvents.emit('QUIZ_LOADED', { nodes, edges });

// ❌ Неправильно: прямой import + setState чужого стора
import { useCanvasStore } from './useCanvasStore';
useCanvasStore.setState({ nodes: [] }); // НЕ ДЕЛАТЬ

```

#### 3.3.1 Selection визуального редактора

`useCanvasStore.selection` — единственный источник истины для выделения:

```ts
type EditorSelection = {
  primarySelectedNodeId: string | null;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
};
```

- Полный объект выбранной ноды в store не хранится. Он вычисляется через memoized `nodesById` selector.
- `node.selected` и `edge.selected` являются только проекцией `selection` для controlled React Flow.
- Компоненты не записывают selected-флаги через прямой `setNodes`/`setEdges`.
- Выделение изменяется только командами `selectSingleNode`, `toggleNodeSelection`, `selectNodes`, `selectSingleEdge`, `clearSelection`, `selectAllVisibleNodes`, `removeMissingItemsFromSelection` или идемпотентной синхронизацией React Flow.
- Selection-команды не управляют viewport и не вызывают `setCenter`, `fitView`, `setViewport` или `zoomTo`.
- Одинаковая синхронизация selection обязана сохранять ссылки и не уведомлять Zustand subscribers повторно.
- Смена `currentGroup` публикует `GROUP_CHANGED`; canvas store очищает selection через event bus.

### 3.4 Безопасность

```tsx

// ✅ Правильно: DOMPurify для любого innerHTML
element.innerHTML = DOMPurify.sanitize(html, {
  ALLOWED_TAGS: [...],
  ALLOWED_ATTR: [...],
  ALLOW_DATA_ATTR: false,
});

// ✅ Правильно: sanitizeAssetUrl перед использованием URL
const safe = sanitizeAssetUrl(url);
if (safe) img.src = safe;

// ✅ Правильно: escapeHtml для пользовательского ввода в текстовом контексте
element.textContent = value; // безопасно
// или
const escaped = escapeHtml(value);

// ✅ Правильно: JSON сериализация для HTML
const json = serializeForHtmlScript(data);
// Экранирует <, >, &, U+2028, U+2029

// ❌ Неправильно: вставка пользовательских данных без санитизации
element.innerHTML = userInput;
element.style.backgroundImage = `url(${userUrl})`; // CSS injection

```

Сервер получает идентификатор владельца из сессии и добавляет проверку владельца в сам запрос к базе. Не доверяйте идентификатору пользователя из формы.

### 3.5 Функции Yandex Cloud

Используйте Node.js, TypeScript и утилиты `yc-functions/_shared`. Все входные данные проверяйте до изменения БД. Учитывайте лимиты на пользователя и анонимные запросы, отделяйте права пользователя от служебных прав. Параметры SQL передавайте отдельно от текста запроса. Секреты сравнивайте за постоянное время при равной длине.

Для запросов с cookie проверяйте источник на сервере, используйте общий обработчик OPTIONS и точный список разрешённых адресов. Не разрешайте `*` для запросов с учётными данными. Не возвращайте клиенту технические детали исключения. В журнале оставляйте безопасный код, этап и идентификатор запроса без тела, токенов и учётных данных.

### 3.6 Администрирование

Клиент обращается к `/api/admin/*` через `services/adminApi.ts` и `services/apiClient.ts`. Обработчик `yc-functions/api-admin` проверяет сессию, активность сотрудника, состояние профиля, разрешение и требуемый уровень MFA.

ПРАВИЛО: staff permissions — только whitelist из `admin_role_permissions`; overrides должны проходить CHECK constraint.
ПРАВИЛО: UUID остаются canonical ID. `account_code` и `quiz_display_codes` — только display/search aliases, не секреты доступа.
ПРАВИЛО: Списки пользователей/квизов в админке читать только через `GET /api/admin/users` и `GET /api/admin/quizzes`; поиск по цифровым ID выполняется на сервере, не прямыми запросами клиента к таблицам.
ПРАВИЛО: Блокировки пользователей и модерацию квизов выполнять только через `POST /api/admin/user-status` и `POST /api/admin/quiz-moderation`.
ПРАВИЛО: Удаление квиза из админки по умолчанию только soft-delete (`moderation_status='deleted'`, `deleted_at`), физический delete требует отдельного явно согласованного сценария.
ПРАВИЛО: При добавлении admin-действия писать audit через `writeAdminAudit(...)` с `actor_user_id`, `permission`, `target_type`, `target_id`, `outcome`.
ЗАПРЕТ: Не читать/писать `admin_staff`, `admin_staff_permissions`, `admin_audit_log` напрямую из клиента.
ЗАПРЕТ: Не полагаться на frontend checks для авторизации; все права проверяются на сервере.

### 3.7 CSS и стили

```tsx

// ✅ Правильно: Tailwind utility classes
<div className="flex items-center gap-2 p-4 bg-white rounded-xl shadow-sm">

// ✅ Правильно: CSS переменные для тем
r.style.setProperty('--bg-color', ds.background.color);

// ✅ Правильно: safeCssUrl для URL в CSS
const safeUrl = safeCssUrl(url);
if (safeUrl) r.style.setProperty('--bg-image', `url('${safeUrl}')`);

// ✅ Правильно: prefers-reduced-motion
@media (prefers-reduced-motion: reduce) { ... }

// ❌ Неправильно: inline styles для повторяющихся паттернов
<div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
```

## 4. Правила тестирования

### 4.1 Инфраструктура

После `npm ci` и `npm run install:functions` запускайте `npm run lint`, `npm run test:coverage`, `npm run lint:functions` и `npm --prefix yc-functions run test:coverage`. Соберите сервер через `npm --prefix yc-functions run build`, затем клиент через `VITE_API_URL=/api npm run build`. В production URL задаёт конфигурация выпуска.

Интеграции пересоздают схему public. Список изолированных локальных баз, необходимые переменные и команды приведены в [README](README.md#проверки). Не запускайте административные интеграции одновременно с Playwright для админки. Не используйте базу демонстрационного стенда. Проверки платёжных и ИИ-сервисов выполняйте с локальными подменами.

### 4.2 Правила написания тестов

```ts

// ✅ Правильно: тест имеет assertion
it("returns empty string for null", () => {
  expect(sanitizeAssetUrl(null)).toBe("");
});

// ❌ Неправильно: тест без assertion
it("should work", () => {
  processNode("a"); // и всё? что проверяем?
});

// Изолируйте сетевые зависимости.
vi.mock("../apiClient", () => ({ api: { getQuiz: vi.fn() } }));

// ✅ Правильно: fake timers для async logic
vi.useFakeTimers();
processNode("a");
await vi.runAllTimersAsync();
expect(renderError).toHaveBeenCalled();
vi.useRealTimers();

// Передавайте явный адрес в тесте конфигурации.
expect(getApiBaseUrl({ apiUrl: "/api/" })).toBe("/api");

// ✅ Правильно: resetState() в beforeEach
beforeEach(() => {
  resetState();
  vi.clearAllMocks();
});

// ✅ Правильно: regression-тест для исправленного бага
it("does not match a RuTube-looking path on another hostname", () => {
  expect(getRutubeId("https://evil.com/rutube.ru/video/abc")).toBeNull();
});
```

### 4.3 Что тестировать в первую очередь

1. Безопасность — XSS, URL sanitization, escaping
2. Движок квиза — processNode, executeLogic, circuit breaker
3. Генератор HTML — double injection, </script> escaping
4. Zustand сторы — optimistic updates, rollback, event bus
5. Серверные обработчики — валидация, CORS, права и лимиты
6. Утилиты — parseText, safeCssUrl, videoUtils
### 4.4 Браузерные сценарии

Проверяйте видимость, клавиатуру, фактический клик или касание и состояние после ответа API. Не привязывайте тесты к внутренностям React Flow и Framer Motion. Используйте стабильные имена доступности и отдельные порты. При задержке запроса в тесте передавайте его следующему обработчику через `route.fallback()`. Внешний API в сборке для проверки изолирован от сети.

Для редактора проверяйте три минуты простоя, смену имени во время медленной записи, восстановление после перезагрузки, конфликт вкладок и исчерпание квоты хранилища. Для результатов имитируйте потерю подтверждения после COMMIT и сверяйте число прохождений в аналитике. При пагинации проверяйте весь набор полученных курсоров, включая цикл из нескольких страниц. Повтор после 503 должен сохранять исходный курсор. При смене фильтров отменяйте старый запрос и начинайте с чистой истории.

### 4.5 Доставка движка

В `srcdoc` исполняемый код приходит с того же сайта отдельным модулем. Сборка использует хешированные имена движка и загрузчика сценариев. Данные передаются через блок `application/json`. Сценарии шести шаблонов компилируются отдельно. Старый универсальный загрузчик в `/assets/` сохранён только для ранее открытых страниц. Не добавляйте исполняемые inline-скрипты в preview и не ослабляйте CSP родительского `index.html`. Не передавайте пользовательский код в `Function`.

В HTML для выгрузки общий движок встраивается как IIFE. Сохраняйте автономное открытие и проверяйте отсутствие второй инициализации. Не используйте `new Function` в автономном движке. См. [архитектуру](QUIZ_ENGINE_ARCHITECTURE.md).

## 5. Правила Git и CI/CD

### 5.1 Коммиты

```text

Формат: <type>(<scope>): <описание>

Типы:
  feat     — новая функциональность
  fix      — исправление бага
  security — security-фикс
  test     — добавление/исправление тестов
  refactor — рефакторинг без изменения поведения
  docs     — документация
  chore    — обслуживание (deps, CI, configs)
  perf     — оптимизация производительности

Примеры:
  fix(engine): inline safeCssUrl to prevent ReferenceError in standalone HTML
  security(sanitize): block SVG data URIs in sanitizeAssetUrl
  test(navigation): add circuit breaker tests for GoTo cycles
  feat(auth): add email confirmation flow via Yandex SMTP

```

Правила авторизации
  - Email/password signup requires email confirmation.
  - Signup confirmation uses a 6-digit HMAC-protected OTP stored in `auth_codes` and delivered through Yandex Cloud Postbox.
  - Transactional email uses only `postbox.cloud.yandex.net:587` with STARTTLS; credentials live in Lockbox.
  - Signup passwords must be at least 8 characters; the frontend may enforce a stricter policy.
  - Registration, resend and password reset use neutral responses and must not reveal whether an email exists.
  - Social sign-in uses direct Yandex ID Authorization Code flow with `state` and PKCE S256; provider secrets never use `VITE_`.
  - OAuth redirect target is `/#/auth/confirm` so TanStack hash routing can finish session detection.

### 5.2 Что проверять перед коммитом

```sh

npm run typecheck    # TypeScript без emit
npm run lint:eslint  # ESLint flat config для frontend-кода
npm run lint         # typecheck + ESLint
npm test             # Vitest
npm run lint:functions  # TypeScript-проверка Yandex Functions
npm run test:functions  # Vitest и сборка серверных функций
npm run build
```

### 5.3 Файлы, которые нельзя коммитить

```text

.env                  # Реальные ключи
.env.local            # Локальные override
coverage/             # Генерируется автоматически
dist/                 # Билд-артефакты
node_modules/
*.log
.generated/
.cache/
test-results/
playwright-report/
```

## 6. Правила работы с файлами

### 6.1 services/quizEngine.ts

Меняйте реализацию в `src/engine`. Зависимости должны входить в собранную IIFE. Не редактируйте `.generated/quizEngine.iife.js` вручную. После изменения тестируйте сборку Rollup для HTML и esbuild для preview.

### 6.2 store/storeEvents.ts

НЕЛЬЗЯ: Добавлять события без обновления StoreEvent union type
НУЖНО:  Для каждого нового события — добавить тип + обработчик
НУЖНО:  Каждый стор подписывается САМ, не через внешний код

После первого успешного POST `useQuizDataStore` передаёт через `QUIZ_CREATED` ключ черновика, ID, ревизию и видимость. `useAutosaveStore` записывает подходящие версии под постоянным ключом и только после успешной записи удаляет перенесённые версии из неизменившегося источника. Сохраняйте записи другой вкладки и неизвестные форматы. Для старой копии без `draftKey` используйте ID выбранной записи. При `AUTOSAVE_RESTORE` передавайте документ редактору и холсту без подмены данных другого проекта.

### 6.3 services/quizGenerator/renderTemplate.ts

КРИТИЧНО: .replace() ТОЛЬКО через callback: .replace(re, () => value)
          Иначе $1, $&, $$ в движке ломают HTML
НУЖНО:    Проверять плейсхолдеры ДО замены (на оригинальном шаблоне)

### 6.4 types.ts

Общие контракты клиента храните здесь.
Не определять типы внутри сторов или компонентов.
Исключение: типы специфичные для одного модуля (indexing.ts types).
### 6.5 yc-functions/_shared

Берите общие проверки и политики из `auth.ts`, `session.ts`, `cors.ts`, `pagination.ts`, `plans.ts` и `publication.ts`. Для БД используйте `db.ts` и `withTransaction`. Параметры TLS для функций, миграций и диагностики задаёт `postgres-ssl.cjs`. Проверяйте сертификат и имя из `PG_HOST`. Отключение TLS разрешено лишь локально вне production. Сохраняйте действующий формат ответов конкретного маршрута.

## 7. База данных

### 7.1 Основные таблицы

```text
users              — Учётные записи
auth_sessions      — Серверные сессии

quizzes            — Квизы пользователей (quiz_data как jsonb)
quiz_results       — Результаты прохождений
quiz_sessions      — Промежуточные сессии
plans              — Тарифные планы
subscriptions      — Подписки пользователей
payments           — Платежи
ai_rate_limits     — Rate limiting AI-запросов
csp_reports        — Отчёты CSP
profiles           — Профили пользователей + 6-значный account_code
quiz_display_codes — Display-коды квизов по visibility (2/3/4+ цифры)
quiz_code_counters — Счётчики display-кодов квизов
admin_staff        — Staff-роли админки
admin_role_permissions — Role → permission whitelist
admin_staff_permissions — Per-user permission overrides
admin_audit_log    — Аудит административных действий
```

### 7.2 Изоляция данных

Обязательны ограничения доступа, минимальные привилегии и проверка владельца во всех запросах с частными данными. Для новых таблиц пользовательских данных предусматривайте RLS и узкие политики с учётом роли подключения. Проверяйте их с реальным контекстом PostgreSQL. Сохраняйте действующие политики и ограничения. Открытый доступ к административным таблицам запрещён.

Перед записью результата проверьте существование квиза и доступность прохождения. Публикуемый снимок отделён от черновика. Гость не должен получать частные поля автора. Смена аккаунта не должна переносить ответы API, черновики и резервные копии между пользователями.

Сохраняйте оригинал `legacyThemeMigration` для автора. Исключайте его из ответа для участника по открытой и непубличной ссылке, из полной галереи и из документа плеера. Не отправляйте участникам `editorNote`, в том числе в выгружаемом HTML. Проверяйте уже одобренные снимки и квизы, доступные по ссылке.

### 7.3 Миграции

Базовая схема — `yc_migration.sql`. Затем применяйте `yc-functions/migrations/NNN_description.sql` по номеру. Для новых изменений добавляйте идемпотентную миграцию, проверки ограничений, внешних ключей и индексов. Не редактируйте ранее учтённую миграцию с сохранённой контрольной суммой. До применения проверяйте резервную копию, повторный запуск и восстановление в отдельной БД.

## 8. Биллинг

Сверяйте [описание тарифов](SUBSCRIPTIONS.md) с `yc-functions/_shared/plans.ts` и `public.get_effective_entitlement`. Цены берите из таблицы `plans`. Значения для гостевого экрана должны совпадать с опубликованными ценами. Клиент показывает права через `useEntitlementStore`. Сервер проверяет их независимо, включая одновременное создание квизов и квоты ИИ за сутки UTC.

Храните `BILLING_WEBHOOK_SECRET` длиной от 32 символов только на сервере, сравнивайте за постоянное время. Сохраняйте идемпотентность применения платежа, проверяйте данные у провайдера в штатном процессе. В тестах используйте заглушки.

## 9. Выпуск

### 9.1 Статика и CDN

Используйте план `deploy/static-files.mjs`. Для просмотра после сборки выполните `node deploy/static-files.mjs --dry-run`. Загружайте файлы с хешем прежде остальных ресурсов, затем HTML, в самом конце `index.html`. Политику `immutable` применяйте только к версионированным файлам. Постоянные пути требуют перепроверки.

Запрещена синхронизация с удалением как для корня бакета, так и для `assets`. Сохраняйте старые ресурсы для открытых вкладок, медиа, пользовательские загрузки, журналы CDN и другие префиксы. Проверяйте доставку документов из `legal/`.

### 9.2 Функции и CI

Общая проверка описана в [verify.yml](.github/workflows/verify.yml). [CI](.github/workflows/ci.yml) и [выпуск](.github/workflows/deploy.yml) используют её повторно. Для выпуска берутся проверенные артефакты конкретного коммита. Push в `main` запускает обновление функций и статики. Ручные режимы разделены. Подробности см. в [инструкции](deploy/README.md), включая проверки и откат. Не публикуйте изменения без разрешения владельца.

## 10. Изменения проекта

- Для нового узла обновите `types.ts`, `components/customNodes`, `components/QuizEditor/nodeTypes.ts`, палитру `components/Sidebar.tsx` и настройки. Добавьте обработку в `src/engine/renderers` либо `src/engine/logic.ts`, обновите константы, валидацию графа и тесты.
- Для нового события обновите тип и обработчики в `store/storeEvents.ts`. Проверьте подписку и очистку состояния.
- Для действия API добавьте обработчик в `yc-functions`, подключите к `api-router`, проверьте валидацию, права, CORS, лимиты и аудит. Опишите имена переменных без значений. Проверьте клиент, старые контракты и интеграции.
- Для изменения схемы следуйте разделу 7.3. Проверьте совместимость с предыдущей версией приложения. Обновите перечень пакуемых SQL и шаги применения, если нужно.

## 11. Технический долг и история

Оценивайте расход памяти истории больших схем, связь уведомлений с состоянием, перенос логики из `useCanvasStore` и поведение undo после очистки по воспроизводимым сценариям. Для выпуска отдельно подтвердите доступность публичного каталога, расписание очистки и резервные копии в облаке.

### Исторические отметки


✅ safeCssUrl ReferenceError в standalone HTML (2026-06-09)
✅ Double injection скрипта движка (2026-06-09)
✅ getRutubeId unanchored regex в engine (2026-06-09)
✅ getRutubeId unanchored regex в utils/videoUtils.ts (2026-06-09)
✅ Header разделён на controller и UI-подкомпоненты (2026-06-09)
✅ Frontend/Deno tests добавлены как CI и deploy gate (2026-06-09)
✅ postMessage empty origin bypass (2026-06-09)
✅ XSS в QuizPlayer через innerHTML (Phase 0+1)
✅ RLS отсутствует на ai_rate_limits (Phase 0+1)
✅ Race condition в rate limit (Phase 0+1)
✅ Webhook idempotency (Phase 0+1)

## 12. Ответы на частые вопросы

"Могу ли я использовать any?"
Нет. Используй unknown + type narrowing, или generic constraint.
Исключение: as any внутри vi.mock() в тестах — допустимо.

"Могу ли я добавить зависимость в package.json?"
Только если:

Она решает задачу лучше, чем 50 строк кода
Она активно поддерживается (>1000 stars, <6 мес с последнего релиза)
Она не дублирует существующую зависимость
Ты проверил bundle size через bundlephobia.com
"Где определять типы?"
Общие типы → types.ts
Типы модуля → рядом с модулем (например src/engine/types.ts)
Типы компонента → inline в props interface
"Как тестировать async-логику с setTimeout?"

```ts

vi.useFakeTimers();
doSomethingWithTimeout();
await vi.runAllTimersAsync();
expect(result).toBe(expected);
vi.useRealTimers();
```

Для unit-тестов конфигурации передавайте override в чистую функцию. Проверяйте подстановку Vite на собранном приложении с относительным и абсолютным URL.

Для изменения движка добавляйте регрессионный тест и правьте `src/engine`. Для самостоятельных сценариев проверяйте `services/templates/runtime.ts` и выбранный шаблон.

"Как добавить звук/медиа в движок?"
Через sanitizeAssetUrl() — проверить URL перед использованием.
Через safePlayAudio() — обработать rejected play promise.
Не забыть cleanupAllMedia() при смене ноды.

## 13. Метрики качества

Фактические числа берите из свежего запуска. Клиентский и серверный Vitest измеряются отдельно, браузерные и интеграционные сценарии учитываются отдельно от покрытия. Пороги задаются в `vitest.config.ts` и `yc-functions/vitest.config.mts`. Не снижайте их для прохождения сборки. ESLint должен завершаться без предупреждений. Стремитесь покрыть 60% кода и 90% критических путей, включая вход, редактор, публикацию и прохождение.

## 14. Обновление этого файла

Обновляйте `RULS.md` при изменении типов узлов, сторов, событий, функций, архитектуры, известных проблем, тарифов или CI/CD. В журнале указывайте дату, причину и затронутые разделы.

### 2026-12-20 — Актуализация после аудита

- Обновлены разделы 2–14 для Yandex Cloud, единой сборки движка, изолированных тестов, доставки ресурсов и проверки выпуска.
- Для двух режимов API проверяйте домен возврата Yandex ID по `deploy/AUTH_CUTOVER.md`. Публичные ссылки сверяйте с заголовком карточки и проверяйте резервный переход в плеер при 503.
- Уточнены доставка отдельных сценариев и правила подключения к PostgreSQL в разделах 4.5 и 6.5 после проверки TLS.
- В разделах 2.2, 4.4, 6.2, 6.5 и 7.2 уточнены перенос черновиков, восстановление после задержек, границы публичных данных, текущие общие модули и проверки постраничной загрузки и повторной отправки.
- Старые записи ниже описывают состояние на момент их создания. Не используйте исторические команды для выпуска.

### 2026-07-02 — Локальный и CI verify gate
- Добавлен корневой `npm run verify`: устанавливает зависимости `yc-functions`, запускает frontend typecheck, Vitest, typecheck/bundle Yandex Functions и production build.
- `lint:functions` теперь делегирует в `yc-functions`, где добавлен собственный `lint`.
- CI для Yandex Functions запускает `npm run lint`/`npm run build` из `yc-functions`, а deploy перед проверками явно выполняет `npm run install:functions`.
- Почему: чистый checkout и GitHub Actions больше не зависят от случайно существующего `yc-functions/node_modules`; локальная проверка кроссплатформенная и не требует shell-цепочки `&&`.
- Обновлены разделы 9.3 и 14.

### 2026-07-02 — ESLint gate
- Добавлен `eslint.config.js` с recommended JS/TypeScript, React Hooks и React Refresh.
- `npm run lint` теперь запускает `npm run typecheck && npm run lint:eslint`, поэтому ESLint входит в локальный и CI/deploy verify gate.
- Закрыт known issue `ESLint конфиг отсутствует`; текущие ESLint warnings остаются видимым техдолгом, ошибки блокируют проверку.
- Исправлены первые блокирующие ошибки ESLint в React hooks/control-flow и мелких выражениях.
- Обновлены разделы 5.2, 9.3, 11 и 14.

### 2026-07-02 — ESLint warnings burn-down task
- Заведена отдельная задача `ESLINT_WARNINGS_TASK.md` на снижение ESLint warnings с baseline 419 до 0.
- Зафиксирован порядок работ: сначала `no-unused-vars`/`prefer-const` (83 warnings), затем `no-explicit-any` (291), затем React Hooks/React Refresh (45).
- Почему: предупреждения нужно гасить управляемыми партиями с тестами после каждой фазы, а не смешивать с первичным подключением ESLint.
- Обновлены разделы 11 и 14.

### 2026-07-02 — ESLint warnings Phase 1
- Закрыта Phase 1 задачи `ESLINT_WARNINGS_TASK.md`: `no-unused-vars` 80 → 0 и `prefer-const` 3 → 0.
- Общий ESLint warning baseline снижен 419 → 331; заодно исчезли 5 `no-explicit-any` warnings из удалённых мёртвых mock/generic-заглушек.
- Проверки: `npm run lint` и `npm test` проходят.
- Следующий этап: `no-explicit-any` 286 → 0.
- Обновлены разделы 11 и 14.

### 2026-06-10 — Yandex auth entry
- Включено обязательное подтверждение email в Supabase Auth.
- Custom SMTP Яндекса включён через `smtp.yandex.ru:465` и пароль приложения.
- Добавлен confirmation-шаблон `supabase/templates/confirmation.html`, который отправляет 6-значный `{{ .Token }}`.
- Регистрация в `AuthModal` теперь требует email, пароль, повтор пароля и ввод кода из письма через `verifyOtp`.
- Повторная регистрация на уже существующий email блокируется до шага OTP, пароль требует минимум 8 символов, строчную и заглавную буквы, цифру.
- В пользовательскую модалку авторизации добавлена кнопка «Войти через Яндекс» через custom OAuth provider `custom:yandex`.
- OAuth callback направляется на `/#/auth/confirm`; provider secrets не должны попадать в `VITE_*`.
- Обновлены разделы 5 и 14.

### 2026-06-10 — User support center
- Добавлена RLS-таблица `support_ticket_messages` для диалога пользователя с технической поддержкой.
- Пользовательский интерфейс реализован как компактное полупрозрачное модальное окно с историей обращений, созданием тикета и отправкой сообщений.
- Точки входа добавлены в меню аккаунта и в раздел «Помощь» личного кабинета.
- `admin-api` получил action `support-reply`, а административный раздел поддержки отображает переписку и позволяет отвечать пользователю.
- Обновлены разделы 3, 4, 7 и 14.

### 2026-06-10 — Admin panel phase 3
- Добавлены RLS-таблицы `quiz_reports` и `support_tickets`, admin-маршруты `/admin/reports`, `/admin/support`, `/admin/finances` и permission-gated API `reports`, `report-status`, `support`, `support-status`, `finances`.
- Dashboard `overview` расширен метриками подписок и прохождений, `trend_7d`, распределениями `breakdown`, данными сотрудника/IP в аудите и явным `unavailable_sources` для ещё не созданных модулей жалоб и поддержки.
- Добавлены миграции `20260610010000_bootstrap_resarytrew_admin.sql` и `20260610020000_admin_moderation_actions.sql`.
- `resarytrew@gmail.com` получает роль `owner`, если аккаунт уже есть в `auth.users`.
- `admin-api` получил POST actions `user-status` и `quiz-moderation`; frontend получил кнопки блокировки пользователей и модерации квизов.
- Модерация квиза поддерживает статусы `unreviewed/reviewing/approved/rejected/blocked/hidden/deleted`, скрывает нарушающие квизы из галереи и пишет audit.
- Обновлены разделы 3, 4, 7 и 14.

### 2026-06-10 — Admin panel phase 2
- Добавлены read-only admin routes `/#/admin/users` и `/#/admin/quizzes`.
- `admin-api` получил actions `users` и `quizzes` с permission-gate `users.read`/`quizzes.read`, MFA `aal2`, пагинацией и audit actions.
- `services/adminApi.ts` и `useAdminStore` расширены списками; таблицы показывают `account_code`, display-коды квизов, visibility, владельцев и даты.
- Обновлены разделы 3, 4, 7 и 14.

### 2026-06-10 — Admin panel phase 1
- Добавлены `useAdminStore`, admin routes `/#/admin/login`, `/#/admin/mfa`, `/#/admin` и Edge Function `admin-api`.
- Добавлен `_shared/admin.ts`: проверка Supabase Auth token, active staff, profile block status, IP allow-list, permission и MFA `aal2`.
- Добавлена миграция `20260610000000_admin_foundation.sql`: `profiles.account_code`, `quiz_display_codes`, staff roles/permissions/overrides, admin audit fields.
- Добавлены тесты: `_shared/admin.test.ts`, `admin_foundation.test.sql`, admin route guards; актуальные прогоны — Deno 204, Vitest 562.
- Обновлены разделы 2, 3, 4, 7 и 14.

### 2026-06-09 — Header, URL validation и CI gates
- `Header.tsx` сокращён и разделён на controller, JSON file service и UI-блоки.
- JSON import валидируется до записи в Canvas store; export использует Blob URL.
- `utils/videoUtils.ts` проверяет точный hostname RuTube через `URL`.
- Vitest ограничен двумя workers для стабильного полного прогона.
- Vitest и Deno tests добавлены в CI/deploy; актуальный результат: 412 + 197.
- Обновлены разделы 2, 4, 9, 11 и 13.
