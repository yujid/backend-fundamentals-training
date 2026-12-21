# Регистрация, аутентификация, авторизация и профиль пользователя

Практические задания 1.1.0, 1.1.1, 2.1.2, 2.1.3 и 2.1.4 на NestJS, Fastify и PostgreSQL. Для локальной разработки нужны Docker с Compose, Node.js 24 и OpenSSL.

## Запуск в Docker

Запустите Docker Desktop и выполните в корне проекта.

```sh
npm run env:init
docker compose up -d --build --wait
docker compose ps
curl --cacert .local-tls/localhost.crt https://localhost:3007/health
```

Команда `env:init` создаёт `.env` с шестью независимыми ключами и самоподписанный сертификат для localhost в `.local-tls`. Существующие ключи и настройки сохраняются. Сертификат нужен для входа по HTTPS. Доверие к нему можно указать для конкретного запроса через `curl --cacert`.

| Сервис | Адрес |
| --- | --- |
| NestJS | `https://localhost:3007` |
| OpenAPI | `https://localhost:3007/openapi.json` |
| PostgreSQL 18 | `127.0.0.1:5432` |
| Письма Mailpit | `http://localhost:8025` |
| SMTP Mailpit | `127.0.0.1:1025` |

При первом запуске Compose собирает API и ждёт готовности PostgreSQL. Миграции применяются автоматически при `POSTGRES_MIGRATIONS_RUN=true`. Оставьте `POSTGRES_SYNCHRONIZE=false`. В контейнере API обращается к базе и почтовому серверу по именам `postgres` и `mailpit`. С хоста доступны только локальные порты.

```sh
docker compose logs -f api          # Логи приложения
docker compose down                 # Остановить сервисы, сохранив данные
docker compose up -d --wait         # Запустить снова
docker compose up -d --build --wait # Пересобрать после изменений кода
```

Данные PostgreSQL сохраняются в именованном томе `postgres_data`. Флаг `-v` у `docker compose down` удаляет том вместе с базой.

## Разработка с перезапуском NestJS

Чтобы запустить API на хосте и оставить базу и почту в Docker, освободите порт API и запустите dev-сервер.

```sh
docker compose stop api
docker compose up -d --wait postgres mailpit
npm ci
npm run start:dev
```

Перед возвратом к полному запуску в Docker остановите dev-сервер. Для ручной работы с миграциями доступны `npm run migration:show`, `npm run migration:generate`, `npm run migration:run` и `npm run migration:revert`. Последняя команда откатывает последнюю миграцию и может удалить данные.

## Структура

- `src/modules/users` содержит сущность пользователя, обработчики чтения профиля и адаптеры хранилища фотографий.
- `src/modules/registration` отвечает за создание и активацию аккаунта, повторную отправку письма.
- `src/modules/auth` отвечает за вход, подтверждение входа, JWT, cookies и аудит.
- `src/modules/authorization` проверяет сессию, CSRF, доступ к операциям и владение ресурсом.
- `src/modules/rbac` управляет ролями, разрешениями и назначениями и проверяет права по актуальной версии политики.
- `src/core` содержит настройки Joi, подключение TypeORM, SMTP, проверку готовности и общие компоненты HTTP. DTO проверяет Nest `ValidationPipe`. Fastify проверяет origin, HTTPS и лимиты по IP до разбора тела запроса. Размер тела ограничен 8 КиБ.
- `src/database` содержит конфигурацию TypeORM CLI и миграции. Сущности лежат рядом с кодом своих модулей. Для транзакций используется `@Transactional()`.
- `src/assets` содержит две страницы подтверждения по ссылке. Nest CLI копирует их при сборке.

## Тесты

```sh
npm ci
docker compose up -d --wait postgres
npm test             # Модульные тесты без базы
npm run test:e2e     # HTTP через Fastify и реальный PostgreSQL
npm run test:cov     # Оба набора и проверка покрытия строк от 80%
npm run lint
```

Для e2e нужен доступ к базе `postgres` и право создавать базы. По умолчанию подходят параметры из Docker Compose. Для другого тестового сервера передайте `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER` и `POSTGRES_PASSWORD` через окружение процесса. Jest игнорирует локальный `.env`. Каждый тест запускает миграции в отдельной временной базе и удаляет её после проверки. Письма остаются в памяти теста.

## Запросы

| Запрос | JSON | Успех |
| --- | --- | --- |
| `POST /auth/register` | `email`, `password` | `201` с активным аккаунтом или `202` с данными попытки |
| `POST /auth/register/confirm` | `attemptId` и `code` для OTP, либо `token` для ссылки | `200` с активным аккаунтом |
| `POST /auth/register/resend` | `email` | `202` с данными обновлённой попытки |

```sh
curl -i --cacert .local-tls/localhost.crt https://localhost:3007/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":" Learner+demo@Example.com ","password":"пример123"}'
```

Пароль должен содержать от 8 до 128 символов, включая хотя бы одну букву и одну цифру. Пробелы сохраняются. Повторная регистрация возвращает `409` для активного аккаунта и для аккаунта, ожидающего подтверждения.

## Подтверждение по email

Установите `REGISTRATION_EMAIL_CONFIRMATION_ENABLED=true` и выберите `otp` или `magic_link` в `REGISTRATION_EMAIL_CONFIRMATION_METHOD`. После изменения `.env` выполните `docker compose up -d --wait api` или перезапустите локальный NestJS. Mailpit принимает письма внутри проекта без отправки внешним получателям.

Письма появятся в `http://localhost:8025`. Ссылка ведёт на страницу по адресу `PUBLIC_BASE_URL`. Секрет передаётся во фрагменте URL. Аккаунт активируется после нажатия кнопки подтверждения. При работе через браузер с другого origin задайте его в `CORS_ORIGIN` и добавьте `X-CSRF-Protection: 1` к POST-запросам.

Код и ссылка действуют 10 минут. Повторная отправка доступна через 60 секунд, в том числе после истечения срока или исчерпания попыток OTP. Она заменяет секрет и сохраняет способ первоначальной регистрации. При сбое SMTP API возвращает `503`, а аккаунт и попытка остаются в базе для повторной отправки.

С одного IP разрешено до 10 запросов повторной отправки за минуту. Порог регистрации за минуту задаётся в `REGISTRATION_RATE_LIMIT` и по умолчанию равен 10. Эти ограничения действуют в пределах процесса.

## Аутентификация

При терминации TLS на обратном прокси задайте его доверенный IP или подсеть в `TRUST_PROXY` и публичный HTTPS-адрес в `PUBLIC_BASE_URL`. Для отдельного браузерного origin задайте `CORS_ORIGIN`. Запросы с этого origin должны отправляться с `credentials: "include"`, а POST также должен содержать `X-CSRF-Protection: 1`.

| Запрос | Данные | Успех |
| --- | --- | --- |
| `POST /auth/login` | `email`, `password` активного пользователя | `204` и две cookies, либо `202` с `attemptId` |
| `POST /auth/login/confirm` | `attemptId` и `code` для OTP, либо `token` из фрагмента ссылки | `204` и две cookies |
| `POST /auth/login/resend` | `attemptId` | `202` после паузы 60 секунд |
| `POST /auth/refresh` | cookie `refresh_token` | `204` и новая пара cookies |
| `POST /auth/logout` | Пустое тело | `204` и очистка cookies |

```sh
curl -i --cacert .local-tls/localhost.crt -c .local-tls/cookies.txt \
  https://localhost:3007/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"learner+demo@example.com","password":"пример123"}'
```

Для подтверждения входа через Mailpit выставьте `LOGIN_EMAIL_CONFIRMATION_ENABLED=true` и выберите `otp` или `magic_link` в `LOGIN_EMAIL_CONFIRMATION_METHOD`. Настройки подтверждения регистрации и входа независимы. Лимиты входа и refresh действуют в пределах процесса.

## Авторизация

У каждой операции должен быть один декоратор `@Access`. Fastify проверяет доступ до разбора тела запроса.

- `@Access({ public: true })` пропускает проверку access-cookie и прав.
- `@Access({ permission: 'users', action: 'read' })` требует активного пользователя и права `users@read`. Обработчик получает `request.userId`. После загрузки ресурса он может вызвать `authorization.requireOwner(request, resource.ownerId)`.
- `@Access({ receipt: 'Deletion-Receipt', permission: 'users', action: 'delete' })` передаёт проверку квитанции обработчику, если заголовок есть. Без заголовка проверяется право `users@delete`.

Отсутствующая или недействительная сессия даёт `401`, отказ в доступе — `403`. При ошибке конфигурации или недоступности данных для проверки сервер отвечает `503`. Версия политики сверяется при каждом решении, поэтому изменение прав действует без нового JWT.

Для защищённых запросов браузера создайте один экземпляр `createProtectedFetch(apiOrigin, ui)` из `src/client/protected-fetch.ts`. При `401 invalid_session` параллельные запросы ждут один refresh и после успеха повторяются по одному разу. В `ui.onSessionExpired` клиент очищает состояние и показывает вход, в `ui.onUnavailable` предлагает повторить позже.

## Просмотр профиля

После [настройки RBAC](#первый-запуск) и входа подставьте в команду `id` из ответа регистрации.

```sh
USER_ID='<UUID пользователя>'
curl --cacert .local-tls/localhost.crt -b .local-tls/cookies.txt \
  "https://localhost:3007/users/$USER_ID"
```

`GET /users/{userId}` возвращает `id`, `email`, `displayName`, `photoUrl`, `status`, `createdAt` и `updatedAt`. У старых аккаунтов обе даты при миграции заполняются временем её применения.

`GET /users/{userId}/photo` возвращает WebP. Если фото нет или аккаунт в статусе `deleting` либо `deleted`, в профиле будет `photoUrl: null`, а запрос фото вернёт `404`. Загрузка фотографий в это задание не входит.

Оба запроса требуют cookie `access_token` и права `users@read`. Для чужих данных дополнительно нужно `users@read_any`. Лимит на пользователя общий для профиля и фото в пределах процесса. За минуту доступно 120 запросов к своим данным и 60 ко всем чужим.

Для ссылки на фото используется `PUBLIC_API_BASE_URL`. По умолчанию берётся HTTPS-адрес из `PUBLIC_BASE_URL`, локально — `https://localhost:3007`. Для одного экземпляра в разработке файлы читаются из `.local-photos/` по ключу из `users.photo_key`. В production обязателен S3-бакет `PHOTO_S3_BUCKET`. Укажите `AWS_REGION` и предоставьте доступ через стандартную цепочку учётных данных AWS SDK. Для своего S3-совместимого сервиса задайте `AWS_ENDPOINT_URL_S3`.

## Роли и разрешения

### Первый запуск

1. Выберите активный аккаунт для первого администратора. На пустой базе зарегистрируйте его по инструкции выше. При включённом подтверждении сначала активируйте аккаунт.
2. Укажите в `.env` значение `RBAC_BOOTSTRAP_ADMIN_USER_ID=<UUID аккаунта>`. При регистрации без подтверждения UUID приходит в поле `id`.
3. Выполните `docker compose up -d --build --wait api`. Проверьте готовность через `curl --cacert .local-tls/localhost.crt https://localhost:3007/health/ready`.

Пока политика не создана, `/health/ready` отвечает `503`. Регистрация и вход доступны. Первый зарегистрированный пользователь автоматически администратором не становится.

При первом запуске с указанным ID приложение создаёт роли `admin` и `user`. Администратор получает `rbac@manage` и все действия `users`. Остальные существующие аккаунты без ролей, кроме `pending`, получают `user` с действиями `read`, `update` и `delete` для `users`. Дальше регистрация назначает `user` при активации. Если переименовать или удалить эту роль, активация вернёт `503` до восстановления роли.

Начальная настройка выполняется один раз. После неё переменную можно убрать. Повторный запуск сохраняет назначения, включая пустой список ролей.

### API управления

Все маршруты требуют `rbac@manage`. После входа под администратором можно использовать файл cookies из примера выше.

```sh
curl --cacert .local-tls/localhost.crt -b .local-tls/cookies.txt \
  https://localhost:3007/admin/rbac/roles
```

| Ресурс | Список и создание | Замена и удаление |
| --- | --- | --- |
| Роли | `GET`, `POST /admin/rbac/roles` | `PUT`, `DELETE /admin/rbac/roles/{roleId}` |
| Разрешения | `GET`, `POST /admin/rbac/permissions` | `PUT`, `DELETE /admin/rbac/permissions/{permissionId}` |
| Назначения | `GET`, `POST /admin/rbac/grants` | `PUT`, `DELETE /admin/rbac/grants/{grantId}` |

Для ролей пользователя доступны `GET` и `PUT /admin/rbac/users/{userId}/roles`. Запрос `PUT` полностью заменяет список. Пустой `roleIds` снимает все роли. Если после изменения никто из активных пользователей не сможет управлять RBAC, сервер вернёт `409` и отменит изменение.

В назначении пустой или пропущенный список `actions` даёт все текущие и будущие действия разрешения. Явный список даёт только перечисленные действия. Схемы запросов и ответов доступны в `/openapi.json`.
