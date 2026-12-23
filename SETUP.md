# Local Setup Guide — Krikbuzz Live

## Prerequisites

- **Node.js**: `>= 22.13.0` (verified on `v26.14.0`, uses built-in `node:sqlite`)
- **npm**: `>= 10`
- **Google Gemini API Key** (optional for local offline fallback; required for live Gemini AI commentary, moderation, and Ask the Match)

---

## 1. Install Dependencies

From the project root:

```bash
npm --prefix backend install
npm --prefix frontend install
```

*(On Windows PowerShell if `npm.ps1` is restricted by ExecutionPolicy, use `npm.cmd` instead of `npm`.)*

---

## 2. Configure Environment Variables

Create `.env` in the repository root (or inside `backend/.env` when running from `backend/`):

```env
NODE_ENV=development
PORT=4000
HOST=0.0.0.0
DB_PATH=./data/krikbuzz.db
JWT_SECRET=replace-with-a-strong-random-secret-at-least-32-chars
JWT_EXPIRES_IN=7d
CORS_ORIGIN=http://localhost:5173
GEMINI_API_KEY=your-gemini-api-key-here
GEMINI_MODEL=gemini-3.5-flash-lite
SIMULATOR_INTERVAL_MS=2500
ENABLE_DEMO_SIMULATOR=true
ADMIN_SEED_EMAIL=admin@krikbuzz.live
ADMIN_SEED_PASSWORD=ChangeMeAdmin123!
```

Frontend optional `.env` (`frontend/.env`):

```env
VITE_API_URL=
VITE_WS_URL=
```

Leave `VITE_API_URL` and `VITE_WS_URL` empty in local development so Vite's dev proxy forwards `/api` and `/ws` directly to `http://localhost:4000`.

---

## 3. Initialize & Seed the Database

```bash
npm --prefix backend run migrate
npm --prefix backend run seed
```

This creates `backend/data/krikbuzz.db` in WAL mode, builds all 5 normalized tables (`users`, `matches`, `balls`, `predictions`, `chat_messages`), seeds the always-live `demo` match, and creates the seeded admin account if `ADMIN_SEED_PASSWORD` is configured.

---

## 4. Run Backend & Frontend

Terminal 1 (Backend + WebSocket Hub + Demo Simulator):

```bash
npm --prefix backend run dev
```

Terminal 2 (Frontend Vite Dev Server):

```bash
npm --prefix frontend run dev
```

Open `http://localhost:5173` in your browser (or `http://localhost:5173/matches/demo` for the live match centre).

---

## 5. Run All Tests

```bash
npm --prefix backend test
npm --prefix frontend test
```
