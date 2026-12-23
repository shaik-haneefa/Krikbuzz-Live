# Testing Guide — Krikbuzz Live

---

## Automated Test Suites

### Backend (Jest + Supertest + `ws`)
Located in `backend/tests/`:

| File | Coverage |
|---|---|
| `health.test.js` | `GET /api/health`, seeded `demo` match verification, 404 handling |
| `auth.test.js` | Signup (default `fan` role, ignoring `role: "admin"`), bcrypt password hashing, duplicate email `409`, login validation, JWT protection, profile `PATCH` role-immutability, admin-only match creation |
| `liveFeed.test.js` | Legal balls, wides, no-balls, byes, leg-byes, wickets, overs, run rate, innings transition, demo endless loop without `seq` reset, singleton simulator guard, admin `POST /simulate` |
| `websocket.test.js` | Multiple connected clients, `<1s` broadcast latency, disconnect + missed-ball replay in ascending `seq` order, zero duplicates, invalid `matchId`/`since` rejection (`1008`) |
| `predictions.test.js` | Bucket validation, duplicate prediction prevention, over-start locking (including wide deliveries), exact `10 / 3 / 0` scoring on over completion, leaderboard ranking |
| `chat.test.js` | Realtime chat persistence & WS broadcast, policy + Gemini AI moderation returning `422` without persisting/broadcasting, concurrent 5 msgs / 10s rate limit |
| `ai.test.js` | Non-blocking async commentary persistence & WS broadcast, AI failure fallback, grounded Ask the Match stats, unknown-question refusal, AI outage fallback |
| `security.test.js` | Helmet security headers, SQL injection resilience, zero secret/stack leakage in error responses |

### Frontend (Jest + React Testing Library)
Located in `frontend/src/__tests__/App.test.jsx`:

- Form validation & API login/signup integration
- Loading, error, and live scoreboard states in `MatchCentrePage`
- Responsive mobile tabbed navigation vs desktop layout
- `Scoreboard` & `PredictionsPanel` bucket rendering

---

## Running Tests

Run backend suite:
```bash
npm --prefix backend test
```

Run frontend suite:
```bash
npm --prefix frontend test
```

Run both + production build check:
```bash
npm test && npm run build
```
