# Deployment Guide — Render

Krikbuzz Live is configured for production deployment on **Render** via [`render.yaml`](render.yaml).

---

## Architecture on Render

1. **`krikbuzz-live-api` (Render Web Service — Node)**
   - Runs Express REST API, WebSocket hub (`/ws`), SQLite persistent DB, and the continuous `demo` ball simulator.
   - **Persistent Disk**: Mounted at `/var/data` (`DB_PATH=/var/data/krikbuzz.db`) so users, balls, predictions, and chat survive restarts and deploys without resetting `seq`.
   - **Health Check**: `/api/health`.
2. **`krikbuzz-live-web` (Render Static Site — Vite React)**
   - Built via `npm install && npm run build` (`dist/`).
   - Configured with SPA rewrite rule (`/* -> /index.html`).
   - Connects to the backend via `VITE_API_URL` and `VITE_WS_URL`.

*(Alternatively, `backend/src/app.js` also supports serving `frontend/dist` directly if `SERVE_FRONTEND=true` in a single-service deployment.)*

---

## Environment Variables (Production)

### Backend (`krikbuzz-live-api`)
- `NODE_ENV=production`
- `PORT=4000` (or Render-injected `PORT`)
- `DB_PATH=/var/data/krikbuzz.db`
- `JWT_SECRET` *(generate a 32+ char secret in Render dashboard)*
- `CORS_ORIGIN=https://<your-frontend-service>.onrender.com`
- `GEMINI_API_KEY` *(your Google Gemini API key)*
- `GEMINI_MODEL=gemini-3.5-flash-lite`
- `ENABLE_DEMO_SIMULATOR=true`
- `SIMULATOR_INTERVAL_MS=2500`
- `ADMIN_SEED_EMAIL=admin@krikbuzz.live`
- `ADMIN_SEED_PASSWORD` *(set strong admin password in Render dashboard)*

### Frontend (`krikbuzz-live-web`)
- `VITE_API_URL=https://<your-backend-service>.onrender.com`
- `VITE_WS_URL=wss://<your-backend-service>.onrender.com`

---

## Deploy Steps

1. Push the repository to GitHub/GitLab.
2. In Render Dashboard, click **New -> Blueprint** and select the repo (`render.yaml`).
3. Fill in the secret values (`JWT_SECRET`, `GEMINI_API_KEY`, `ADMIN_SEED_PASSWORD`) and update `CORS_ORIGIN`, `VITE_API_URL`, and `VITE_WS_URL` to your assigned Render URLs.
4. Verify live deployment:
   - `GET https://<backend-url>/api/health` returns `{"status":"ok"}`.
   - Open `https://<frontend-url>/matches/demo` and verify live balls arrive every ~2.5s via WebSocket (`wss://`).
