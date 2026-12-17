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
server/       Express API and SQLite/PostgreSQL adapters
database/     SQLite and PostgreSQL schemas and seed data
tests/        Automated API tests
```

## Deploy to Render

The included `render.yaml` configures a **free** Render web service. Render's free filesystem is temporary, so the deployed app must use Supabase PostgreSQL rather than its local SQLite database. Free service instances can sleep when idle, and free database providers may have usage or inactivity limits.

1. Create a Supabase project on its free plan and wait for its database to become available.
2. In Supabase, open **Connect** and copy the **Session pooler** connection URI. Use the IPv4-compatible pooler URI and ensure it requires SSL. Do not put the database password in GitHub or this repository.
3. In Render, create a **Blueprint** from this GitHub repository. Render reads `render.yaml` and asks for `DATABASE_URL`, `INITIAL_ADMIN_PASSWORD`, and `INITIAL_STUDENT_PASSWORD`.
4. Enter the Supabase URI and strong, unique initial passwords in Render's environment prompt, then deploy. The server creates the schema and seed records on first start.
5. Add the final public URL here after deployment.

This app keeps login tokens in server memory, so users need to sign in again after a restart or redeploy. The current mail log records confirmations but does not send actual email. Supabase free projects and Render free services can pause or sleep under their respective free-tier policies; verify the current provider limits before relying on the demo.

For local development, the demo passwords in the table above remain the defaults. Production seed passwords come from the environment variables and are only applied when the database is first created.
