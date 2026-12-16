# odak. — Task Manager

[![tests](https://github.com/Ayberkvrk/odak-task-manager/actions/workflows/tests.yml/badge.svg)](https://github.com/Ayberkvrk/odak-task-manager/actions/workflows/tests.yml)

A full-stack to-do app with user accounts, categories, due dates and reminders. The interface is in Turkish.

**Stack:** Node.js · Express 5 · Supabase (auth and database) · Firestore (optional copy) · Zod validation · vanilla JavaScript + Tailwind (CDN) · PWA · Docker · Vercel (frontend) / Render (backend)

## Features

- Sign up, log in and log out with Supabase Auth (cookie or Bearer token)
- Tasks with status (pending / done / late), due date and reminder time
- Color-coded categories
- Real-time late task detection and sound alerts generated with the Web Audio API
- Installable as a PWA (manifest and service worker)
- Optional reminder e-mails through EmailJS (off by default, configured in `frontend/config.js`)
- Optional mirroring of tasks and categories to Firestore (see below)
- Input validation with Zod; every query is scoped to the signed-in user

## Project structure

```
backend/    Express API (index.js), tests (test/), Dockerfile
frontend/   static app (index.html, app.js, service worker, manifest)
docker-compose.yml   runs backend (4000) and frontend via Nginx (8080)
vercel.json          routes all traffic to frontend/
```

## Run locally

1. Create a free [Supabase](https://supabase.com) project with `todos` and `categories` tables and copy the project URL and publishable key.
2. Copy the environment template and fill it in:
   ```bash
   cp backend/.env.example backend/.env
   ```
3. Start everything:
   ```bash
   docker compose up --build
   ```
   Open http://localhost:8080. The API runs on http://localhost:4000.

Without Docker:

```bash
cd backend && npm ci && npm start     # API on :4000
# serve the frontend/ folder with any static server on :8080 or :3000
```

The frontend talks to `http://localhost:4000/api` when opened from `localhost`, and to the hosted API otherwise. Change `API_URL` at the top of `frontend/app.js` if you deploy your own backend.

## Tests

The API tests use Node's built-in test runner and a fake Supabase client, so they need no Supabase project, secrets or network:

```bash
cd backend && npm ci && npm test
```

They cover authentication (Bearer token and cookie), signup and task validation, and check that every query is scoped to the signed-in user. GitHub Actions runs them on every push (Node 22 and 24).

## Configuration

| Variable | Description |
|---|---|
| `SUPABASE_URL`, `SUPABASE_KEY` | your Supabase project and publishable key (required) |
| `CORS_ORIGINS` | comma-separated frontend origins allowed to call the API |
| `FIREBASE_SERVICE_ACCOUNT` | optional service account JSON (one line) to enable the Firestore copy |
| `PORT` | API port, default 4000 |

Secrets are read from environment variables only. `.env` and service account files are git-ignored.

## Why Firestore?

Supabase (PostgreSQL) is the source of truth. The Firestore copy is an experiment I added to learn how to keep a relational and a document database in sync: every create, update and delete is written to Supabase first and then mirrored to Firestore. If the Firestore write fails, the request still succeeds and the error is only logged, so Firestore can never block the app. It is off unless `FIREBASE_SERVICE_ACCOUNT` is set.

## Reminder e-mails (optional)

Fill in `publicKey`, `serviceId` and `templateId` in `frontend/config.js` with your own [EmailJS](https://www.emailjs.com) account to send an e-mail when a task is due. Restrict the allowed domains in the EmailJS dashboard so nobody else can use your quota. When the values are empty, the feature is disabled.

## Notes

- This was built as a learning project during my internship.

## License

MIT, see `LICENSE`.
