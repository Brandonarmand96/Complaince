# Environment variables

Copy workspace examples to `.env` beside each application. Never commit real values. Process variables override files.

| Variable | Workspace | Purpose | Default/example |
| --- | --- | --- | --- |
| `NODE_ENV` | API, worker | Runtime behavior and secure-cookie mode | `development` |
| `PORT` | API | Loopback HTTP port | `4000` |
| `WEB_ORIGIN` | API | Sole credentialed browser origin | `http://127.0.0.1:5173` |
| `DATABASE_URL` | API, worker | PostgreSQL wire URL; retain TLS parameters | Required; `postgresql://user:password@host/db?sslmode=require` |
| `REDIS_URL` | API, worker | Redis protocol URL used by BullMQ | Required; `rediss://default:password@host:6379/0` |
| `QUEUE_PREFIX` | API, worker | Isolates BullMQ keys; values must match | `complyos` |
| `ACCESS_JWT_SECRET` | API | Access-token signing and local secret-encryption root | Required, at least 32 random characters |
| `ACCESS_JWT_ISSUER` | API | Required JWT issuer | `complyos-api` |
| `ACCESS_JWT_AUDIENCE` | API | Required JWT audience | `complyos-web` |
| `ACCESS_JWT_TTL_SECONDS` | API | Short access-token lifetime | `900` |
| `REFRESH_TOKEN_TTL_SECONDS` | API | Refresh-family lifetime | `2592000` |
| `SESSION_INACTIVITY_SECONDS` | API | Idle-session cutoff | `1800` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | API, worker | Mail server and sender | `127.0.0.1`, `1025`, local sender |
| `SMTP_SECURE` | API, worker | `false`, `starttls` (587) or `true` (465) | `false` |
| `SMTP_USER`, `SMTP_PASSWORD` | API, worker | Mail server sign-in | Empty |
| `FILE_ENCRYPTION_SECRET` | API, worker | Encrypts uploaded files. Changing it makes existing files unreadable | Required, at least 32 random characters |
| `FILE_STORAGE_ROOT`, `FILE_MAX_BYTES` | API, worker | Private file directory and largest upload | `.data/uploads`, `10485760` |
| `CLAMAV_HOST`, `CLAMAV_PORT` | API, worker | Virus scanner. Files stay locked until it has checked them | `127.0.0.1`, `3310` |
| `API_HOST`, `API_PUBLIC_HOSTS`, `TRUST_PROXY` | API | Only when the API runs behind a public address | `127.0.0.1`, empty, `false` |
| `PASSWORD_BREACH_CHECK` | API | `hibp` or `off` | `off` |
| `VITE_API_URL` | Web | Public loopback API base only | `http://127.0.0.1:4000` |
| `TEST_DATABASE_URL`, `TEST_REDIS_URL` | Integration tests | Disposable, guarded test resources | No default |
| `PLAYWRIGHT_CHANNEL` | Browser tests | Browser selection | Edge on Windows; `chromium` optional |

Provider credentials are entered through the write-only integration form and encrypted in PostgreSQL. They do not belong in the web environment.
