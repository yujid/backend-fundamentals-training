# Backend fundamentals training

A NestJS application for registration, authentication, role-based access control and user profiles. It covers exercises 1.1.0, 1.1.1, 2.1.2, 2.1.3 and 2.1.4. Nest uses Fastify for HTTP and TypeORM for PostgreSQL.

## Run locally

Install Docker with Compose, Node.js 24 and OpenSSL. Run these commands from the repository root.

```sh
npm run env:init
docker compose up -d --build --wait
docker compose ps
curl --cacert .local-tls/localhost.crt https://localhost:3007/health
```

`env:init` creates a local TLS certificate and key in `.local-tls/` and generates separate secrets in `.env`. Run it again when upgrading from a version without SeaweedFS. It adds a missing `SEAWEEDFS_SECRET_KEY` and preserves existing values.

| Service | Local address |
| --- | --- |
| API | `https://localhost:3007` |
| OpenAPI | `https://localhost:3007/openapi.json` |
| PostgreSQL 18 | `127.0.0.1:5432` |
| Mailpit inbox | `http://localhost:8025` |
| Mailpit SMTP | `127.0.0.1:1025` |
| SeaweedFS S3 | `http://seaweedfs:8333` inside Compose |

Compose runs the database migrations on startup with `POSTGRES_MIGRATIONS_RUN=true`. Keep `POSTGRES_SYNCHRONIZE=false`.

**On a fresh database, expect `/health` to return 200 and `/health/ready` to return 503.** Registration and login are available. Protected routes need the initial access policy. Follow the steps below to set it up.

## Create the first administrator

1. Register a local test account. The examples assume the default settings with email confirmation disabled. Use a unique password for local testing.

```sh
API=https://localhost:3007
CA=.local-tls/localhost.crt
COOKIES=.local-tls/cookies.txt

curl --cacert "$CA" "$API/auth/register" \
  -H 'Content-Type: application/json' \
  -d '{"email":"learner@example.com","password":"LocalDemo123"}'
```

2. Copy the returned `id` into `.env`. If you already have an active user, you can use that user's UUID. With email confirmation enabled, activate the account first.

```dotenv
RBAC_BOOTSTRAP_ADMIN_USER_ID=<UUID of the active user>
```

3. Recreate the API container and check readiness.

```sh
docker compose up -d --wait api
curl --cacert "$CA" "$API/health/ready"
```

The expected response is `200` with `{"status":"ok"}`. Bootstrap runs once on an empty policy. It grants the selected user the `admin` role and gives other existing accounts without roles the `user` role, except for pending accounts. Future accounts receive `user` when they become active. You can now remove the bootstrap variable. Restarts preserve role assignments, including empty ones.

4. Log in and use the cookie jar to check the assigned permissions. Keep the shell variables from step 1 and replace the example UUID.

```sh
USER_ID='<UUID from registration>'

curl --cacert "$CA" -c "$COOKIES" -w '%{http_code}\n' \
  "$API/auth/login" -H 'Content-Type: application/json' \
  -d '{"email":"learner@example.com","password":"LocalDemo123"}'

curl --cacert "$CA" -b "$COOKIES" "$API/admin/rbac/roles"
curl --cacert "$CA" -b "$COOKIES" "$API/users/$USER_ID"
```

Login returns `204` and sets two HttpOnly cookies. Keep the cookie jar private.

## Registration and authentication

| Request | Input | Success |
| --- | --- | --- |
| `POST /auth/register` | `email`, `password` | `201` active account or `202` confirmation required |
| `POST /auth/register/confirm` | `attemptId` and `code`, or `token` | `200` active account |
| `POST /auth/register/resend` | `email` | `202` renewed challenge |
| `POST /auth/login` | `email`, `password` | `204` session cookies or `202` confirmation required |
| `POST /auth/login/confirm` | `attemptId` and `code`, or `token` | `204` session cookies |
| `POST /auth/login/resend` | `attemptId` | `202` renewed challenge |
| `POST /auth/refresh` | `refresh_token` cookie | `204` new cookie pair |
| `POST /auth/logout` | Empty body | `204` clears cookies |

Registration trims and lowercases email addresses. Passwords must contain 8–128 characters, including a letter and a digit. Spaces are preserved. Duplicate registration of an active or pending account returns `409`.

### Email confirmation

Set the registration and login options independently in `.env`. Each method accepts `otp` or `magic_link`.

```dotenv
REGISTRATION_EMAIL_CONFIRMATION_ENABLED=true
REGISTRATION_EMAIL_CONFIRMATION_METHOD=otp
LOGIN_EMAIL_CONFIRMATION_ENABLED=true
LOGIN_EMAIL_CONFIRMATION_METHOD=magic_link
```

Run `docker compose up -d --wait api` after changing the settings. Open [Mailpit](http://localhost:8025) to read messages locally. A magic link opens a confirmation page under `PUBLIC_BASE_URL`. The secret travels in the URL fragment. The page submits it after the user confirms.

Codes and links expire after 10 minutes. A resend becomes available after 60 seconds and replaces the previous secret. If registration email delivery fails, the API returns `503` and retains the pending account for a resend. Registration and registration resends each allow 10 requests per IP per minute by default. Change `REGISTRATION_RATE_LIMIT` to adjust the registration limit. Rate limits apply per API process.

## Authorization

Each route declares one access rule of type `public`, `permission` or `receipt`. Fastify runs the checks before parsing the request body.

- `@Access({ type: 'public' })` marks a public operation.
- `@UserAction('read', { foreign: 'read_any' })` creates a `permission` rule. It requires `users@read` and checks `users@read_any` when the route's `userId` differs from the authenticated ID. Both checks precede the target lookup.
- `@RbacAction('manage', { entity: 'role' })` requires `rbac@manage`. The entity identifies the resource in the audit log.
- `@Access({ type: 'receipt', receipt: 'Deletion-Receipt', permission: 'users', action: 'delete' })` delegates receipt validation to the handler when the header is present. Without the header, the regular permission check applies.

The server checks the JWT, the current user status and the current RBAC policy. Missing or invalid sessions return `401`, insufficient permissions return `403`, and unavailable policy data or invalid route declarations return `503`. Role changes take effect on the next request without issuing a new JWT.

### Browser clients

When a reverse proxy terminates TLS, configure its trusted address or subnet in `TRUST_PROXY` and set `PUBLIC_BASE_URL` to the public HTTPS origin. For a separate frontend, set `CORS_ORIGIN` to its exact origin. Send cookies with `credentials: 'include'` and include `X-CSRF-Protection: 1` on cross-origin requests that change state.

Share one `createProtectedFetch(apiOrigin, ui)` instance from [client/protected-fetch.ts](client/protected-fetch.ts) across protected requests. Concurrent `401 invalid_session` responses share one refresh. After a successful refresh, each request retries once. The UI callbacks handle expired sessions and temporary outages. A `403` never triggers a refresh.

## Manage roles and permissions

All routes below require `rbac@manage`. The initial `admin` role has this permission and all actions under `users`. The initial `user` role grants `users@read`, `users@update` and `users@delete`.

| Resource | List and create | Replace and delete |
| --- | --- | --- |
| Roles | `GET`, `POST /admin/rbac/roles` | `PUT`, `DELETE /admin/rbac/roles/{roleId}` |
| Permissions | `GET`, `POST /admin/rbac/permissions` | `PUT`, `DELETE /admin/rbac/permissions/{permissionId}` |
| Grants | `GET`, `POST /admin/rbac/grants` | `PUT`, `DELETE /admin/rbac/grants/{grantId}` |

Use `GET /admin/rbac/users/{userId}/roles` to inspect assignments. A `PUT` to the same URL replaces the complete `roleIds` array. An empty array removes all roles. The server rolls back changes that would leave no active RBAC administrator and returns `409`.

In a grant, omitting `actions` or passing `[]` grants all current and future actions of that permission. The response includes `allActions: true`. Supply an explicit list to limit the grant.

## User profiles and photos

`GET /users/{userId}` returns exactly `id`, `email`, `displayName`, `photoUrl`, `status`, `createdAt` and `updatedAt`. Accounts created before the profile migration initially use the migration timestamp for both dates.

`GET /users/{userId}/photo` checks the same permissions again and streams WebP. The two routes share a per-user limit of 120 requests per minute for the caller's own data and 60 for all other users combined.

A missing photo or a target in the `deleting` or `deleted` state yields `photoUrl: null` and a photo request returns `404`. A stored key with a missing object returns `503`. The profile API currently supports reads only.

Compose creates the private `profile-photos` bucket in SeaweedFS. The API reads objects through the S3 SDK. The storage port stays inside the Compose network. Check bucket access from the API container with the following command.

```sh
docker compose exec -T api node -e '
const { S3Client, HeadBucketCommand } = require("@aws-sdk/client-s3");
const client = new S3Client({ forcePathStyle: true });
client.send(new HeadBucketCommand({ Bucket: process.env.PHOTO_S3_BUCKET }))
  .then(() => console.log("Bucket reachable"))
  .finally(() => client.destroy());
'
```

Set `PUBLIC_API_BASE_URL` to the HTTPS base URL for photo links. It defaults to the HTTPS `PUBLIC_BASE_URL` or the local HTTPS address. For production, set `PHOTO_S3_BUCKET` and `AWS_REGION`, provide credentials through the AWS SDK credential chain and configure `AWS_ENDPOINT_URL_S3` for a custom S3 endpoint. The bundled Compose settings target local development.

## Development

```sh
docker compose logs -f api
docker compose up -d --build --wait  # Rebuild after source changes
docker compose down                  # Keep the named volumes
```

PostgreSQL and SeaweedFS persist data in `postgres_data` and `seaweed_data`. Running `docker compose down -v` deletes both volumes.

To run Nest with live reload on the host, stop the API container and keep PostgreSQL and Mailpit in Docker. Without `PHOTO_S3_BUCKET`, a single development instance reads local files from `.local-photos/`. Use the full Compose stack to test SeaweedFS.

```sh
docker compose stop api
docker compose up -d --wait postgres mailpit
npm ci
npm run start:dev
```

Stop the host process before starting the API container again. For manual database work, use `npm run migration:show`, `npm run migration:generate`, `npm run migration:run` and `npm run migration:revert`. Reverting the last migration can delete data.

### Project layout

- `src/modules/auth` groups three Nest modules under one entry point.
  - `registration/` creates accounts, confirms email addresses and assigns the initial role on activation.
  - `authentication/` handles login, email challenges, session cookies, JWT validation, refresh and logout.
  - `authorization/` checks route access using the authenticated user and the current RBAC policy.
  - `shared/` holds the DTOs, confirmation helpers and audit context used by more than one auth feature.
- `src/modules/rbac` manages roles, permissions, grants, user assignments and the cached policy. Its policy service initializes the first administrator.
- `src/modules/users` owns account queries, profile responses and photo access.
- `src/core` contains application setup, configuration, HTTP infrastructure, database connectivity, health checks, audit logging, SMTP, storage and throttling.
- `src/database` contains the TypeORM CLI data source and migrations. Entity definitions live in their owning modules.
- `client/` contains the browser fetch helper and its tests. The server build excludes this directory.

### Checks

```sh
npm ci
docker compose up -d --wait postgres
npm run lint
npm run build
npm test -- --runInBand
npm run test:e2e
npm run test:cov
```

Integration tests use a fresh database per test and drop it afterwards. The PostgreSQL account must be able to create databases. Defaults match local Compose. To override them, export `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER` and `POSTGRES_PASSWORD` in the shell. Jest ignores the local `.env`. Tests capture mail in memory and isolate storage calls. The combined suite enforces at least 80% line coverage.
