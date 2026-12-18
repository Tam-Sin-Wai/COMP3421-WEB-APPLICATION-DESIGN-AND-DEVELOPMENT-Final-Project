# PolyU Room Booking

A responsive full-stack room booking application for COMP3421.

## Prerequisites

- Node.js 22.x
- npm 9 or newer

## Install and run

```powershell
npm install
npm run seed
npm start
```

Open `http://localhost:3000`.

To stop the server, press `Ctrl+C`.

## Environment

Copy `.env.example` to `.env` when custom local settings are needed:

- `PORT`: server port (default `3000`)
- `DB_PATH`: SQLite database path (default `./database/app.db`)
- `SUPABASE_URL` and `SUPABASE_SECRET_KEY`: use Supabase's HTTPS Data API instead of SQLite; keep the secret key server-side
- `DATABASE_URL`: optional direct PostgreSQL connection URI (used only when Supabase URL/key are not configured)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`: optional SMTP settings for booking confirmation emails; port defaults to `587`, and TLS is enabled automatically for port `465`
- `INITIAL_ADMIN_PASSWORD`: initial seeded administrator password
- `INITIAL_STUDENT_PASSWORD`: initial seeded student password

Do not commit `.env`.

## Local test accounts (development only)

| Role | Email | Password |
|---|---|---|
| Student | `student@connect.polyu.hk` | `student123` |
| Student | `alex.chan@polyu.edu.hk` | `student123` |
| Administrator | `admin@polyu.edu.hk` | `admin123` |

## Features

- Student and administrator sign-in
- Account registration with email-format validation; inbox ownership is not verified
- Search rooms by name, equipment, capacity and date/time availability
- Date and time availability
- Create and cancel reservations
- Server-side conflict checks
- Persistent database records (SQLite locally; Supabase Data API or PostgreSQL in production)
- Database-backed login sessions that work across serverless instances and expire after seven days
- Administrator room create, edit and disable flows, plus permanent booking deletion
- Administrator booking list searchable by room, username or email
- Responsive desktop and mobile interface
- Booking confirmations are emailed to the account address when SMTP is configured; delivery status is recorded in the mail log

## Database

The SQLite and direct PostgreSQL schemas are created automatically when the server starts. Supabase Data API connections require the SQL schema and booking RPC functions to be installed once in the Supabase SQL Editor; `npm run seed` inserts test accounts and rooms if the users table is empty.

SQL schema and seed references are provided in:

- `database/schema.sql`
- `database/schema.postgres.sql`
- `database/seed.sql`

Local development uses SQLite by default. Configure `SUPABASE_URL` and `SUPABASE_SECRET_KEY` to use the Supabase Data API, or set `DATABASE_URL` for a direct PostgreSQL connection. Never expose a Supabase secret/service-role key to browser code or commit it to Git.

The seed inventory includes representative teaching rooms from [PolyU's Learning Spaces AV/IT directory](https://www.polyu.edu.hk/learningspaces/index.php). Room codes, capacities, classroom types and listed AV equipment are based on that directory. The app's availability and booking schedule are simulated and are not connected to PolyU's official timetable or booking system.

## Tests

```powershell
npm test
```

The automated tests start an isolated server and SQLite database, then verify login, room retrieval and double-booking rejection. Direct PostgreSQL uses the same API queries with `?` placeholders translated to numbered parameters.

## Project structure

```text
client/       Responsive HTML, CSS and JavaScript
public/       Generated static assets for Vercel (created by npm run build)
server/       Express API and SQLite/PostgreSQL/Supabase adapters
database/     SQLite and PostgreSQL schemas and seed data
tests/        Automated API tests
```

## Deploy to Vercel with Supabase

Vercel Hobby is a free plan for personal, non-commercial projects. This project uses Vercel for the Express app and static site, with Supabase PostgreSQL for persistent data. See [Vercel's Hobby plan](https://vercel.com/docs/plans/hobby) and [Express deployment guide](https://vercel.com/docs/frameworks/backend/express). Check the providers' current plan limits before relying on the deployment. If a signup or upgrade flow asks for payment details, stop there; do not enter card information.

1. Create a Supabase project on its free plan and wait for the database to be ready.
2. In Supabase, open **SQL Editor**, run the complete `database/schema.postgres.sql` script, then verify it succeeds. This creates the tables and the atomic booking functions used by the app.
3. In Vercel, import this GitHub repository and choose the **Express** framework preset. Do not override the Build Command or Output Directory; the `postinstall` script prepares the static assets.
4. Add these environment variables to the Vercel project for Production:
   - `SUPABASE_URL`: the Supabase Project URL (Settings → API)
   - `SUPABASE_SECRET_KEY`: a server-only secret API key (Settings → API Keys). `SUPABASE_SERVICE_ROLE_KEY` is also accepted as an alternative name.
   - `INITIAL_ADMIN_PASSWORD`: a strong, unique initial administrator password
   - `INITIAL_STUDENT_PASSWORD`: a strong, unique initial student password
   - `NODE_ENV`: `production`
   The publishable/anon key is not sufficient for this server-side database connection. Do not use a `NEXT_PUBLIC_` prefix for the secret.
5. Redeploy. The app checks the Supabase tables on the first API request and seeds demo records if `users` is empty. Vercel serves the files generated in `public/`; login sessions are stored in Supabase, so they work across serverless instances.
6. Add the deployed public URL here after deployment.

Never put database credentials, SMTP credentials or production passwords in GitHub or this repository. Set the SMTP variables in the deployment environment to send booking confirmation emails. Without SMTP configuration, bookings still succeed and the app reports that the email was not sent. Vercel Hobby is intended for personal, non-commercial use; a course project should stay within that plan's terms.

For local development, the demo passwords in the table above remain the defaults. Production seed passwords come from the environment variables and are only applied when the database is first created.
