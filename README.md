# PolyU Room Booking

A full-stack room-booking application for COMP3421. Students can search teaching and study rooms, check availability, and manage reservations. Administrators can manage rooms and reservations.

*The project is already deployed on Vercel and will remain available during the grading period.

**Version updated:** 2026-12-19 16:10:40 (UTC+8), before commit and push.

## Prerequisites

- Node.js 22.x (the version is specified by `package.json`)
- npm

## Install

From the project directory, install the locked dependencies:

```powershell
npm ci
```

For optional local configuration, copy the example environment file:

```powershell
Copy-Item .env.example .env
```

Edit `.env` as needed. It is ignored by Git; do not commit credentials or secrets.

## Environment variables

All settings are optional for local SQLite development unless indicated otherwise.

| Variable | Purpose | Default / notes |
|---|---|---|
| `PORT` | HTTP port | `3000` |
| `DB_PATH` | SQLite database file | `./database/app.db`; resolved relative to the project working directory |
| `SUPABASE_URL` | Supabase project URL | When set with a server-side key, selects the Supabase Data API |
| `SUPABASE_SECRET_KEY` | Server-side Supabase secret key | Required with `SUPABASE_URL`; `SUPABASE_SERVICE_ROLE_KEY` is also accepted |
| `DATABASE_URL` | PostgreSQL connection string | Used if Supabase URL/key are not configured; Supabase configuration takes precedence |
| `INITIAL_ADMIN_PASSWORD` | Password for the seeded administrator | Local default: `admin123`; required in production |
| `INITIAL_STUDENT_PASSWORD` | Password shared by seeded student accounts | Local default: `student123`; required in production |
| `SMTP_HOST` | SMTP server hostname | Unset disables email delivery |
| `SMTP_PORT` | SMTP server port | `587` |
| `SMTP_SECURE` | Use implicit TLS | `true` or `false`; defaults to `true` on port `465`, otherwise `false` |
| `SMTP_USER` | SMTP username | Optional, but must be set together with `SMTP_PASSWORD` |
| `SMTP_PASSWORD` | SMTP password | Optional, but must be set together with `SMTP_USER` |
| `SMTP_FROM` | Sender address for booking emails | Defaults to `SMTP_USER`; required if SMTP is configured without a username |
| `NODE_ENV` | Runtime environment | Set to `production` when deploying; production requires PostgreSQL/Supabase and both initial password variables |

Keep Supabase and SMTP credentials server-side. Never place secret keys in browser code or expose them through a `NEXT_PUBLIC_` variable. The database module also accepts `NEXT_PUBLIC_SUPABASE_URL` as a URL fallback, but use `SUPABASE_URL` for server configuration.

## Database setup

### Local development (SQLite)

SQLite is the default when no PostgreSQL or Supabase connection is configured. The server creates the database file and tables automatically. The default file is `database/app.db`; set `DB_PATH` to use another location.

The server seeds the sample rooms and demo accounts when the database has no users. To seed manually:

```powershell
npm run seed
```

Seeding does not replace existing users or reservations; it adds missing sample rooms and creates demo users and bookings only when the users table is empty.

### PostgreSQL

Set `DATABASE_URL` to a PostgreSQL connection string. The application creates the schema on startup using [`database/schema.postgres.sql`](database/schema.postgres.sql), then adds seed data to an empty database.

### Supabase

Set `SUPABASE_URL` and a server-side `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`). Before starting the application, run the complete [`database/schema.postgres.sql`](database/schema.postgres.sql) script in the Supabase SQL Editor. The Supabase Data API path checks the schema but does not create it. The application seeds an empty database on startup.

The SQL and seed files are [`database/schema.sql`](database/schema.sql), [`database/schema.postgres.sql`](database/schema.postgres.sql), and [`database/seed.sql`](database/seed.sql). `database/seed.sql` contains rooms; use `npm run seed` to create password hashes and demo users.

## Run

Start the application:

```powershell
npm start
```

Open [http://localhost:3000](http://localhost:3000). If you changed `PORT`, use that port instead. For auto-restart during development:

```powershell
npm run dev
```

Stop the server with `Ctrl+C`.

## Test accounts

Run the automated API and availability tests:

```powershell
npm test
```

The tests start isolated local servers and SQLite databases, and cover authentication, room availability, reservations and booking conflicts, email configuration, database behavior, and PostgreSQL placeholder translation.

These are local development defaults, created only when the database has no users:

| Role | Email | Password |
|---|---|---|
| Student | `student@connect.polyu.hk` | `student123` |
| Student | `alex.chan@polyu.edu.hk` | `student123` |
| Administrator | `admin@polyu.edu.hk` | `admin123` |

Production seeding requires `INITIAL_ADMIN_PASSWORD` and `INITIAL_STUDENT_PASSWORD`; set strong, unique values in the deployment environment. The initial passwords only apply when users are first seeded.

## Deployment

**Live deployment URL:** The project is deployed on Vercel; its URL has not been added to this README.

The application supports a persistent PostgreSQL database for deployment. For Supabase, run the PostgreSQL schema as described above and configure `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`), `INITIAL_ADMIN_PASSWORD`, `INITIAL_STUDENT_PASSWORD`, and `NODE_ENV=production` in the hosting provider's server-side environment settings. Alternatively, configure `DATABASE_URL` for a direct PostgreSQL connection. Do not use SQLite for production; the application rejects SQLite when `NODE_ENV=production`.

For Vercel, import the repository as an Express application and configure the production environment variables above. Run the PostgreSQL schema manually if using Supabase. The `build` script copies `client/` into `public/`; this is also run automatically after dependency installation. The server serves `client/` locally and `public/` when running in a Vercel environment.

## Features

- Student registration and sign-in
- Room search by room details, equipment, capacity, and date/time
- Availability checks and reservation creation, editing, and cancellation
- Server-side checks for booking hours, capacity, and overlapping reservations
- Administrator tools for managing rooms and reservations, and viewing users
- Seven-day database-backed login sessions
- Optional SMTP booking confirmation emails
- Responsive interface for desktop and mobile

## Known limitations

- Room availability is simulated; the app is not connected to PolyU's official timetable or room-booking system. Room inventory and AV details are based on the public [PolyU Learning Spaces directory](https://www.polyu.edu.hk/learningspaces/index.php) and may not reflect current information.
- Registration validates email format but does not verify control of the address or require a PolyU address.
- Booking emails are sent only when SMTP is configured. Reservations can still be created without email delivery.
- Demo users, passwords, rooms, and sample bookings are for development/demo use. Production seed passwords must be configured securely.
- SQLite is for local development only; production requires PostgreSQL through Supabase or `DATABASE_URL`.

## Project structure

```text
client/       Browser interface and static assets
public/       Generated static assets used in Vercel environments
server/       Express API, database adapters, email, and availability logic
database/     SQLite/PostgreSQL schemas and room seed data
scripts/      Build helper for preparing public/
tests/        Automated API and availability tests
```
