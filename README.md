# Поток — визуальный редактор квизов

«Поток» — React-приложение для создания ветвящихся квизов, публикации, аналитики и экспорта готового квиза в HTML.

## Архитектура

- Frontend: React 19, TypeScript, Vite, Zustand и React Flow.
- Статика: Yandex Object Storage и Yandex CDN.
- API: Yandex API Gateway, функция маршрутизации и отдельная функция публичного каталога.
- Данные и авторизация: Yandex Managed PostgreSQL.
- Media: Yandex Object Storage.
- Письма подтверждения и восстановления: Yandex Cloud Postbox.
- Вход через Яндекс: прямой Yandex ID OAuth 2.0 с `state` и PKCE S256.

Авторизация использует server-side opaque sessions. Браузер получает только cookie `qf_session` с атрибутами `HttpOnly`, `Secure` и `SameSite=Lax`; в PostgreSQL хранится SHA-256 токена. UUID из `public.users.id` остаётся каноническим идентификатором пользователя.

См. [устройство движка и экспорта](QUIZ_ENGINE_ARCHITECTURE.md). Старые обзоры в `README_DOCUMENTATION.md`, `Plan.md` и `TEST_RESULTS.md` сохраняют историю проекта. Для текущего запуска и выпуска используйте этот файл и [руководство по выпуску](deploy/README.md).

## Локальный запуск

Для сборки нужны Node.js 22 и npm. У приложения и функций отдельные lock-файлы. Установите оба набора зависимостей из корня проекта.

```sh
npm ci
npm run install:functions
npm --prefix yc-functions run build
VITE_API_URL=/api npm run build
```

Для стенда используйте локальный PostgreSQL 16. В примере нужны утилиты PostgreSQL, доступ на создание БД и настроенная локальная аутентификация. Замените имя пользователя и порт при необходимости. Следующие команды предназначены только для новой пустой базы.

```sh
export PG_HOST=127.0.0.1 PG_PORT=5432 PG_USER=postgres PG_DATABASE=quizflow_local_test
export PGHOST="$PG_HOST" PGPORT="$PG_PORT" PGUSER="$PG_USER"
createdb "$PG_DATABASE" && (
  set -e
  for migration in yc_migration.sql yc-functions/migrations/00[3-7]_*.sql; do
    psql -X -v ON_ERROR_STOP=1 -d "$PG_DATABASE" -f "$migration"
  done
)
```

После успешной инициализации запустите `npm run start:local`. При парольной аутентификации передайте процессу Node переменную `PG_PASSWORD`. [Локальный сервер](scripts/local-server.mjs) обслуживает сборку, API и каталог на http://127.0.0.1:4173. Он не меняет схему и не создаёт аккаунты. Без заданных `OTP_PEPPER` и `SESSION_PEPPER` сервер генерирует временные значения на каждый запуск. Почта, платежи, хранилище и ИИ требуют своих настроек. Не используйте боевые ключи для тестов.

Сервер, проверка схемы и миграции используют [одни настройки TLS](yc-functions/_shared/postgres-ssl.cjs). Задайте точный адрес сервера в `PG_HOST` и доверенный сертификат в `PG_CA_CERT`. Имя или IP должны совпадать с сертификатом. Только для локального стенда и тестов вне `NODE_ENV=production` допустим `PG_DISABLE_SSL=true` с `127.0.0.1`, `::1` или `localhost`. Скрипты локального запуска и интеграций задают этот флаг сами.

Для разработки запустите во втором терминале следующую команду. Vite перенаправит запросы /api на локальный стенд.

```sh
DEV_API_TARGET=http://127.0.0.1:4173 VITE_API_URL=/api npm run dev -- --host 127.0.0.1
```

В браузер попадают публичные переменные `VITE_*`. В production используйте `/api` при настроенном маршруте CDN или полный адрес API. Серверные секреты остаются в Lockbox. См. [настройку авторизации](deploy/AUTH_CUTOVER.md) и [тарифы](SUBSCRIPTIONS.md).

## Экспорт экранной викторины

В редакторе откройте меню файла и выберите «Видео MP4». Разрешите открыть окно викторины. Нажмите «Выбрать окно» и укажите это окно в системном диалоге. Если нужен звук и браузер предлагает его передавать, включите эту опцию. Затем нажмите «Начать запись». Закрытие окна или остановка демонстрации отменяет экспорт. Браузеру нужны захват экрана и поддержка H.264 через WebCodecs. Без доступной дорожки или кодировщика AAC файл сохранится без звука.

Браузерный тест создаёт видеопоток из canvas, проверяет активацию по клику, отказы, завершение потока, декодирование и перемотку MP4. Перед выпуском на целевой ОС проверьте выбор окна и звук с реальным системным диалогом.

## Проверки

```sh
npm run lint
npm run test:coverage
npm run lint:functions
npm --prefix yc-functions run test:coverage
npm --prefix yc-functions run build
npm run check:assets
npm run build
npm run test:deployment
npx playwright install chromium firefox webkit
npm run test:cache
npm run test:landing:e2e
npm run test:editor:e2e
for browser in chromium firefox webkit; do
  PLAYER_BROWSER="$browser" npm run test:player:e2e || exit 1
done
RELEASE_ORIGIN=http://127.0.0.1:4173 npm run check:release
```

Проверка выпуска требует запущенного стенда с опубликованными квизами. После пересборки перезапустите сервер, чтобы обновился список файлов. Проверка ресурсов CDN требует сети. Для локального теста обоих сценариев развёртывания нужен PowerShell 7.

**Интеграционные тесты пересоздают схему public.** Создайте четыре пустые базы в отдельном локальном кластере, как в [verify.yml](.github/workflows/verify.yml). Переменные подключения те же, что выше. Не подключайте эти команды к базе стенда.

```sh
PG_DATABASE=quizflow_admin_test npm --prefix yc-functions run test:integration
PG_DATABASE=quizflow_ai_quota_test npm --prefix yc-functions run test:ai-quota:integration
PG_DATABASE=quizflow_results_test npm --prefix yc-functions run test:results:integration
PG_DATABASE=quizflow_seo_test npm run test:seo:integration
PG_DATABASE=quizflow_admin_test npm run test:admin:e2e
```

В изолированной базе SEO проверяется и поставляемая программа миграций 004–007. Тест сравнивает SQL с исходниками, проверяет откат при ошибке, параллельный запуск, повторное применение и отказ при изменении уже применённого файла.

Административные интеграции и браузерные тесты админки используют одну базу. Запускайте их последовательно.

[Проверка оплаты без ключей магазина](deploy/BILLING.md#как-проверить-локально) входит в эти два прогона. PostgreSQL выполняет транзакции на тестовых данных. Ответы ЮKassa задаёт тестовый код. На обычном локальном стенде без реквизитов магазина создать платёж нельзя.

## Развёртывание

Перед выпуском проверьте [порядок развёртывания и отката](deploy/README.md), [функцию каталога](deploy/PUBLIC-QUIZ-SEO.md) и [настройку входа](deploy/AUTH_CUTOVER.md). Сохраните резервную копию БД, комплект предыдущей статики и идентификаторы версий функций. Изменения в main запускают workflow публикации.
