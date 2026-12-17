# Регистрация и аутентификация

API на Node.js 24, NestJS (TypeScript), Prisma и SQLite. Для новых функций используйте модули NestJS. Письма с подтверждением регистрации и входа отправляются через SMTP.

Объявляйте локальные переменные через `const`. Используйте Zod для схем API. Валидация, типы TypeScript и документация OpenAPI опираются на одну схему.

## Запуск

```sh
npm ci
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Запишите сгенерированный ключ в `REGISTRATION_HMAC_KEY` в `.env`. Тем же способом сгенерируйте четыре отдельных значения для `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `LOGIN_CHALLENGE_HMAC_KEY` и `AUTH_AUDIT_HMAC_KEY`. Заполните `JWT_ISSUER` и `JWT_AUDIENCE` значениями из примера. Сохраните ключи между перезапусками, чтобы выданные коды, ссылки и токены оставались действительными. `DATABASE_PATH` задаёт файл SQLite. По умолчанию это `registration.sqlite`.

Если файл уже создан предыдущей версией приложения и содержит таблицы регистрации, сначала укажите его в `DATABASE_PATH` и один раз отметьте начальную миграцию как применённую. Следующая миграция обновит таблицы в том же файле и сохранит записи.

```sh
npm run prisma -- migrate resolve --applied 0_init
```

Примените миграции и запустите приложение. При обычном перезапуске достаточно `npm start`.

```sh
npm run db:migrate
npm start
```

API по умолчанию слушает `http://localhost:3000`. Описание доступно по `/openapi.json`, проверка сервиса по `/health`.

## Структура приложения

В `src/registration` находятся регистрация и активация аккаунта, в `src/auth` — вход, подтверждение входа, проверка и обновление токенов. Каждый модуль хранит пути и описание операций OpenAPI в `*.api.ts`, схемы Zod и типы запросов в `*.dto.ts`. Prisma и SMTP подключаются через `DatabaseModule` и `SmtpModule`.

Глобальная проверка CSRF выполняется до обработки запроса в модуле. Модули подключают `parseJsonBody` через `MiddlewareConsumer`, так как для входа и обновления токенов HTTPS и лимит по IP проверяются до разбора JSON. Размер тела ограничен 8 КиБ.

## Тесты

`npm test` проверяет конфигурацию, регистрацию и аутентификацию через HTTP. Для тестов используются временные базы SQLite с миграциями Prisma и подменённая отправка писем. Локальный `.env` и SMTP-сервер для запуска тестов не нужны. `npm run test:coverage` дополнительно проверяет, что покрыто не менее 80% строк в измеряемых модулях приложения.

## Запросы

| Запрос | JSON | Успех |
| --- | --- | --- |
| `POST /auth/register` | `email`, `password` | `201` с активным аккаунтом или `202` с данными попытки |
| `POST /auth/register/confirm` | `attemptId` и `code` для OTP, либо `token` для ссылки | `200` с активным аккаунтом |
| `POST /auth/register/resend` | `email` | `202` с данными обновлённой попытки |

```sh
curl -i http://localhost:3000/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":" Learner+demo@Example.com ","password":"пример123"}'
```

Пароль должен содержать от 8 до 128 символов, включая хотя бы одну букву и одну цифру. Пробелы сохраняются. Повторная регистрация возвращает `409` для активного аккаунта и для аккаунта, ожидающего подтверждения.

## Подтверждение по email

Установите `REGISTRATION_EMAIL_CONFIRMATION_ENABLED=true` и выберите `otp` или `magic_link` в `REGISTRATION_EMAIL_CONFIRMATION_METHOD`. Для локальной проверки можно запустить Mailpit. Настройки SMTP из `.env.example` подходят для этой команды.

```sh
docker run --rm -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

Письма появятся в `http://localhost:8025`. Ссылка ведёт на страницу по адресу `PUBLIC_BASE_URL`. Аккаунт активируется после нажатия кнопки подтверждения. При работе через браузер с другого origin задайте его в `CORS_ORIGIN` и добавьте `X-CSRF-Protection: 1` к POST-запросам.

Код и ссылка действуют 10 минут. Повторная отправка доступна через 60 секунд, в том числе после истечения срока или исчерпания попыток OTP. Она заменяет секрет и сохраняет способ первоначальной регистрации. При сбое SMTP API возвращает `503`, а аккаунт и попытка остаются в базе для повторной отправки.

С одного IP разрешено до 10 запросов повторной отправки за минуту. Порог регистрации за минуту задаётся в `REGISTRATION_RATE_LIMIT` и по умолчанию равен 10. Эти ограничения действуют в пределах процесса.

## Аутентификация

Маршруты аутентификации требуют HTTPS. Для локального запуска можно создать сертификат для `localhost`.

```sh
mkdir -p .local-tls
openssl req -x509 -newkey rsa:2048 -nodes -days 30 \
  -keyout .local-tls/localhost.key -out .local-tls/localhost.crt \
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
```

Укажите в `.env` пути к сертификату и ключу, затем запустите API.

```dotenv
HTTPS_CERT_PATH=.local-tls/localhost.crt
HTTPS_KEY_PATH=.local-tls/localhost.key
PUBLIC_BASE_URL=https://localhost:3000
```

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
  https://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"learner+demo@example.com","password":"пример123"}'
```

Для подтверждения входа через Mailpit выставьте `LOGIN_EMAIL_CONFIRMATION_ENABLED=true` и выберите `otp` или `magic_link` в `LOGIN_EMAIL_CONFIRMATION_METHOD`. Настройки подтверждения регистрации и входа независимы. Доступ защищённых обработчиков проверяет `AccessGuard`, который передаёт обработчику `request.userId`. Лимиты входа и refresh действуют в пределах процесса.
