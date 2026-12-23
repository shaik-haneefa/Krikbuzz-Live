# Krikbuzz Live — Real-Time Cricket Match Centre with AI

Krikbuzz Live is a production-quality, mobile-first full-stack cricket match centre built for sub-second live score delivery, lossless WebSocket reconnect replay, live over predictions and leaderboards, AI-moderated fan chat, and grounded Google Gemini AI match intelligence.

---

## Core Capabilities

- **Live Scoreboard & Ball-by-Ball Feed**: Accurate cricket scoring engine handling legal deliveries, wides, no-balls, byes, leg-byes, wickets, over completion, innings transitions, and run rates.
- **Always-Live Demo Simulator (`matchId = "demo"`)**: Singleton continuous ball generator producing a persisted delivery every 2.5 seconds with monotonically increasing sequence numbers across restarts and match cycles.
- **Sub-Second WebSocket Hub (`/ws?matchId=<id>&since=<seq>`)**: Fans out persisted balls to all connected clients, with a safe replay-to-live handoff so reconnecting fans receive every missed ball in ascending `seq` order with zero duplicates or gaps.
- **Over Predictions & Live Leaderboard**: Predict `"0-5"`, `"6-10"`, or `"11+"` runs before an over starts; server-side locking on over start, atomic `10 / 3 / 0` point scoring on over completion, and SQLite uniqueness constraints.
- **AI-Moderated Fan Chat**: Real-time chat over WebSocket with concurrent-safe `5 messages / 10 seconds` per-user rate limiting and Gemini moderation returning HTTP `422` for abusive content.
- **Gemini AI Integration (`@google/genai`)**:
  - Asynchronous non-blocking ball-by-ball commentary generation with deterministic fallback.
  - Grounded **Ask the Match** (`POST /api/matches/:id/ask`) powered by authoritative SQLite-computed statistics and strict anti-hallucination refusal rules.
- **Role-Based Security**: JWT Bearer authentication, `bcrypt` password hashing, server-enforced `fan` and `admin` roles, Helmet headers, parameterized SQLite queries, and strict CORS.

---

## Tech Stack

- **Frontend**: React 18, Vite, Material UI (MUI v6), React Router v6, Axios, Modern CSS
- **Backend**: Node.js (`>=22.13.0`), Express.js, native `ws` WebSocket server
- **Database**: SQLite (`node:sqlite` in WAL mode with foreign keys, unique constraints, indexes, and `BEGIN IMMEDIATE` transactions)
- **AI**: Google Gemini API (`@google/genai`)
- **Testing**: Jest, Supertest, WebSocket (`ws`) integration tests, React Testing Library

---

## Documentation Index

- [SETUP.md](SETUP.md) — Local environment setup, database migrations, and running dev servers
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md) — Complete REST & WebSocket API contract
- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture, replay handoff, AI grounding, 100k-fan bottleneck analysis, and Redis Pub/Sub scaling
- [TESTING.md](TESTING.md) — Automated test suites and verification instructions
- [DEPLOYMENT.md](DEPLOYMENT.md) — Render production deployment with persistent SQLite disk
- [WALKTHROUGH_GUIDE.md](WALKTHROUGH_GUIDE.md) — Structured 20-minute technical walkthrough script
