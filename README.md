# PolyU Room Booking

A responsive full-stack room booking application for COMP3421.

## Prerequisites

- Node.js 18 or newer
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
- `DATABASE_URL`: optional PostgreSQL connection URI; when set, PostgreSQL is used instead of local SQLite
- `INITIAL_ADMIN_PASSWORD`: initial seeded administrator password
- `INITIAL_STUDENT_PASSWORD`: initial seeded student password

Do not commit `.env`.

## Test accounts

| Role | Email | Password |
|---|---|---|
| Student | `student@connect.polyu.hk` | `student123` |
| Student | `alex.chan@polyu.edu.hk` | `student123` |
| Administrator | `admin@polyu.edu.hk` | `admin123` |

## Features

- Student and administrator sign-in
- Account registration
- Search rooms by name, building, equipment and capacity
- Date and time availability
- Create and cancel reservations
- Server-side conflict checks
- Persistent database records (SQLite locally; PostgreSQL when `DATABASE_URL` is set)
- Database-backed login sessions that work across serverless instances and expire after seven days
- Administrator room create, edit and disable flows
- Responsive desktop and mobile interface
- Booking confirmation records are added to the mail log; sending real email is not configured

## Database

The database schema is created automatically when the server starts. `npm run seed` inserts test accounts and rooms if the users table is empty.

SQL schema and seed references are provided in:

- `database/schema.sql`
- `database/schema.postgres.sql`
- `database/seed.sql`

Local development uses SQLite by default. Set `DATABASE_URL` to a PostgreSQL connection URI to use the PostgreSQL adapter. The Supabase database password belongs only in your local `.env` or hosting-provider secret settings.

## Tests

```powershell
npm test
```

The automated tests start an isolated server and SQLite database, then verify login, room retrieval and double-booking rejection. PostgreSQL uses the same API queries with `?` placeholders translated to numbered parameters.

## Project structure

```text
client/       Responsive HTML, CSS and JavaScript
public/       Generated static assets for Vercel (created by npm run build)
server/       Express API and SQLite/PostgreSQL adapters
database/     SQLite and PostgreSQL schemas and seed data
tests/        Automated API tests
```

## Deploy to Vercel with Supabase

Vercel Hobby is a free plan for personal, non-commercial projects. This project uses Vercel for the Express app and static site, with Supabase PostgreSQL for persistent data. See [Vercel's Hobby plan](https://vercel.com/docs/plans/hobby) and [Express deployment guide](https://vercel.com/docs/frameworks/backend/express). Check the providers' current plan limits before relying on the deployment. If a signup or upgrade flow asks for payment details, stop there; do not enter card information.

1. Create a Supabase project on its free plan and wait for the database to be ready.
2. In Supabase, open **Connect** and copy the **Session pooler** connection URI. Use the IPv4-compatible pooler URI and ensure it requires SSL.
3. In Vercel, import this GitHub repository and let Vercel detect Express (choose the **Express** framework preset if prompted). Set the build command to `npm run build`; leave the output directory unset.
4. Add these environment variables to the Vercel project for Production:
   - `DATABASE_URL`: the Supabase Session pooler URI
   - `INITIAL_ADMIN_PASSWORD`: a strong, unique initial administrator password
   - `INITIAL_STUDENT_PASSWORD`: a strong, unique initial student password
   - `NODE_ENV`: `production`
5. Deploy. The database schema and seed accounts are created on the first API request. Vercel serves the files generated in `public/`; login sessions are stored in Supabase, so they work across serverless instances.
6. Add the deployed public URL here after deployment.

Never put database credentials or production passwords in GitHub or this repository. Vercel Hobby is intended for personal, non-commercial use; a course project should stay within that plan's terms. The mail log records booking confirmations but does not send actual email.

For local development, the demo passwords in the table above remain the defaults. Production seed passwords come from the environment variables and are only applied when the database is first created.
