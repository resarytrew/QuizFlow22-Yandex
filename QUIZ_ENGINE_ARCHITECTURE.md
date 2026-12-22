# Как устроено прохождение квиза

## Выбор движка

[Каталог](services/templates/catalog.ts) задаёт способ запуска и загрузчик каждого шаблона. Участник видит один плеер.

| Режим | Шаблоны | Исполнение |
|---|---|---|
| `shared` | default, ww2, economic, yandex | Общий движок из `src/engine/index.ts`. HTML содержит маркер `%%QUIZ_SCRIPT%%` |
| `custom` | army, science, history, math, newyear | Собственные сценарии и общие правила из `services/templates/runtime.ts` |
| `presentation` | screenQuiz | Автоматический показ по таймеру без записи результата участника |

Браузер использует [асинхронный генератор](services/quizGenerator/lazy.ts) и загружает только выбранный шаблон. [Синхронный интерфейс](services/quizGenerator/index.ts) остаётся для совместимости. Оба передают данные в `composeHtml`. Для неизвестного шаблона выбирается default.

В маршруте `/#/play/UUID` загрузчик один раз получает опубликованный документ и передаёт его в `QuizPlayer`. Отдельная страница `/play.html?play=UUID` запускает [play.ts](play.ts). Обе используют [loadQuizForPlayer](services/loadQuizForPlayer.ts). Превью редактора не должно записывать результат участника. Сам факт запуска в iframe не отличает превью от прохождения. Для записи важен переданный идентификатор квиза.

## Структура

```text
src/engine/
├── index.ts                 bootstrap и загрузка quizData
├── constants.ts             общие ограничения и списки типов
├── types.ts                 контракт runtime
├── indexing.ts              индексы нод и рёбер
├── state.ts                 очки, переменные, путь, достижения
├── choiceHandle.js          выходы для множества выбранных ответов
├── branchRules.js           выбор связи и её эффекты
├── resultSender.js          подтверждение записи и повтор
├── navigation.ts            переходы, группы и защита от циклов
├── logic.ts                 служебные логические ноды
├── expression.ts            безопасная арифметика без eval
├── globalTimer.ts           глобальный таймер квиза
├── render.ts                оболочка экрана и dispatch renderer-а
├── renderers/
│   ├── index.ts             реестр renderer-ов
│   ├── types.ts             контракт renderer-а
│   ├── common.ts            общие DOM-компоненты
│   ├── choices.ts           question и multipleChoice
│   ├── arrangement.ts       matching и timeline
│   ├── input.ts             textInput, collectInfo, allocator
│   └── basic.ts             dialogue, timer, result, default
├── media.ts                 звук, RuTube и блокировка видео
├── design.ts                применение оформления
├── sanitize.ts              HTML и URL sanitization
├── persistence.ts           результаты и abandonment beacon
└── hud.ts                   обновление HUD
```

## Сборка и доставка

### Предпросмотр и плеер SPA

Внутри `srcdoc` действует политика приложения `script-src 'self'`. В [плагине Vite](vite-plugin-quiz-engine.ts) общий движок собирается через esbuild. [Сборщик сценариев](build/template-runners.ts) отдельно компилирует скрипты пяти интерактивных шаблонов и экранной викторины из исходников проекта. Шаблон разбирается до подстановки авторского текста. Данные в элементе `#quiz-data` имеют тип `application/json`.

В готовой сборке имя скрипта содержит первые 16 шестнадцатеричных символов SHA-256 его байтов. Для общего движка это `/assets/__quiz_engine-<хеш>.js`, для собственного сценария — `/assets/__quiz_template_runner_<шаблон>-<хеш>.js`. Изменение одного шаблона обновляет его адрес. Сервер разработки отдаёт скрипты по постоянным адресам с перепроверкой. Оба старых адреса движка и `/assets/__quiz_template_runner.js` поддерживаются для ранее открытых клиентов с перепроверкой кэша. Корневая копия универсального загрузчика не использовалась. `npm run check:delivery` отклоняет её и ссылки нового кода на постоянные адреса.

### Отдельная страница и экспорт

Rollup собирает `src/engine/index.ts` в `.generated/quizEngine.iife.js`. Адаптер `services/quizEngine.ts` импортирует этот файл через `?raw`. Генератор встраивает его только для режима `shared`. Остальные шаблоны содержат свои сценарии. Стили Tailwind включены в HTML. Внешние ресурсы, включая медиа и дополнительные эффекты, могут требовать сети. При открытии через `file:` плеер сообщает об автономном режиме и не подтверждает отправку.

Сайт использует `VITE_API_URL` или `/api`. При повторе после ошибки отправляется прежняя попытка. Полученный ответ должен подтвердить именно эту сессию. Отсутствие перехода показывает предупреждение без применения эффектов другого ответа. Итоговый экран показывает 100 процентов независимо от числа альтернативных финалов.

## Проверка

```sh
npm run lint
npm test
npm run build
npm run test:cache
npm run test:player:e2e
PLAYER_DEV_SERVER=1 npm run test:player:e2e -- --project=390 --grep "spa " --workers=1
```

Для тестов браузера установите Playwright по [инструкции](README.md). Повторите проверку с `PLAYER_BROWSER=firefox` и `PLAYER_BROWSER=webkit`. Скрипты `predev`, `pretest`, `pretest:coverage` и сборка пересоздают IIFE.

При добавлении шаблона обновите каталог, синхронный реестр, проверку перечня файлов в `deploy/static-files.mjs` и тесты. Не вставляйте обработчики нод в адаптер, middleware и шаблоны режима `shared`. Декларации типов для общих JS-модулей должны соответствовать экспортируемым функциям.

## Как добавить UI-ноду

1. Добавить или проверить тип в корневом `types.ts`.
2. Добавить данные ноды в `src/engine/types.ts` либо использовать локальный
   структурный тип renderer-а.
3. Создать renderer в подходящем файле `src/engine/renderers`.
4. Зарегистрировать его в `src/engine/renderers/index.ts`.
5. Для перехода использовать только `context.continueFrom(node, handle)`.
6. Для прямого перехода использовать `context.navigateTo(nodeId)`.
7. Пользовательский текст выводить через `textContent` или `parseText`.
8. URL пропускать через `sanitizeAssetUrl`.
9. Добавить runtime-тест в `services/__tests__/quizEngineNodes.test.ts`.

## Как добавить логическую ноду

1. Добавить тип в `LOGIC_TYPES` внутри `src/engine/constants.ts`.
2. Добавить ветку в `executeLogic` внутри `src/engine/logic.ts`.
3. Возвращать ID следующей ноды, не вызывать `processNode` напрямую.
4. Добавить тест true/false/default веток.

## Требования безопасности

- Запрещены `eval` и `new Function`.
- Нельзя вставлять пользовательские данные необработанным `innerHTML`.
- Формулы без MathJS поддерживают числа, переменные, скобки и `+ - * / %`.
- Внешние изображения, аудио и видео проходят URL sanitization.
- Предпросмотр должен работать без `unsafe-inline` и `unsafe-eval` в директиве `script-src`.

## Обязательная проверка

После изменения движка должны пройти:

- тест регистрации всех редакторских нод;
- runtime-тесты UI и логических нод;
- тесты реальных шаблонов;
- TypeScript;
- production build.
