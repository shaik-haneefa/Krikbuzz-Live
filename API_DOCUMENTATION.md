# API Documentation — Krikbuzz Live

Base URL (local): `http://localhost:4000`

All authenticated endpoints require the header:
```http
Authorization: Bearer <jwt_token>
```

---

## 1. Health Check

### `GET /api/health`
Verifies server and SQLite connectivity.

- **Response `200`**:
```json
{ "status": "ok" }
```

---

## 2. Authentication & Profile

### `POST /api/auth/signup`
Registers a new user. Always assigns `role: "fan"` server-side (any client-supplied `role` is ignored).

- **Request**:
```json
{
  "email": "fan@example.com",
  "password": "SecurePass123",
  "name": "Cricket Fan"
}
```
- **Response `201`**:
```json
{
  "token": "eyJhbGciOi...",
  "user": {
    "id": 1,
    "email": "fan@example.com",
    "name": "Cricket Fan",
    "role": "fan",
    "created_at": "2026-12-23 10:00:00"
  }
}
```
- **Errors**: `400` validation error, `409` duplicate email.

### `POST /api/auth/login`
- **Request**:
```json
{
  "email": "fan@example.com",
  "password": "SecurePass123"
}
```
- **Response `200`**: `{ "token": "...", "user": { ... } }`
- **Errors**: `400` missing fields, `401` invalid credentials.

### `GET /api/auth/me` *(Authenticated)*
Returns current authenticated user profile from SQLite.

### `PATCH /api/auth/me` *(Authenticated)*
Updates `name`. Rejects any `role` modification attempt with `403`.

---

## 3. Matches & Live Feed

### `GET /api/matches`
Returns all matches ordered with `demo` first.
- **Response `200`**: `{ "matches": [ ... ] }`

### `GET /api/matches/:id`
Returns current match scoreboard snapshot (innings 1 & 2 scores, overs, run rate, striker, non-striker, bowler, target, status).
- **Response `200`**: `{ "match": { ... } }`
- **Errors**: `404` match not found.

### `POST /api/matches` *(Admin Only)*
Creates a new match (`401` unauthenticated, `403` non-admin).

### `GET /api/matches/:id/balls?since=<seq>`
Returns balls for `:id` with `seq > since` in ascending `seq` order.
- **Query**: `since` (non-negative integer, default `0`)
- **Response `200`**: `{ "balls": [ ... ] }`

### `POST /api/matches/:id/simulate` *(Admin Only)*
Controls or steps the ball simulator (`401` unauthenticated, `403` non-admin).
- **Request**:
  - `{ "action": "step" }` (or `{ "action": "step", "delivery": { "batsman_runs": 4 } }`)
  - `{ "action": "start", "intervalMs": 2500 }`
  - `{ "action": "stop" }`
  - `{ "action": "reset_cycle" }`
- **Response `200`**: `{ "status": "...", "running": true, "ball": { ... }, "match": { ... } }`

---

## 4. Predictions & Leaderboard

### `POST /api/matches/:id/predictions` *(Authenticated)*
Submits a run-bucket prediction for an over that has not yet started.
- **Request**:
```json
{
  "innings": 1,
  "over": 1,
  "bucket": "6-10"
}
```
- **Allowed `bucket` values**: `"0-5"`, `"6-10"`, `"11+"`
- **Response `201`**: `{ "prediction": { ... } }`
- **Errors**:
  - `400` invalid bucket/innings/over
  - `409 PREDICTION_LOCKED` if over has started or completed
  - `409 DUPLICATE_PREDICTION` if user already predicted this over

### `GET /api/matches/:id/predictions/me` *(Authenticated)*
Returns the authenticated user's predictions for the match's active cycle.

### `GET /api/matches/:id/leaderboard`
Returns ranked prediction scores for the match.
- **Response `200`**:
```json
{
  "matchId": "demo",
  "leaderboard": [
    {
      "rank": 1,
      "user_id": 2,
      "name": "Cricket Fan",
      "total_points": 20,
      "predictions_count": 3,
      "scored_count": 2,
      "exact_hits": 2
    }
  ]
}
```

---

## 5. Fan Chat

### `GET /api/matches/:id/chat?limit=50`
Returns recent approved chat messages in chronological order.

### `POST /api/matches/:id/chat` *(Authenticated, Rate Limited: 5 msgs / 10s / user)*
- **Request**: `{ "text": "What a great shot!" }`
- **Response `201`**: `{ "message": { ... } }`
- **Errors**:
  - `400` empty or >500 chars
  - `422 MODERATION_BLOCKED` if flagged as abusive/inappropriate (never saved or broadcast)
  - `429 RATE_LIMITED` if user exceeds 5 messages in 10 seconds

---

## 6. Ask the Match & Stats

### `POST /api/matches/:id/ask`
Answers a natural-language question strictly from SQLite-computed statistics for the match.
- **Request**:
```json
{
  "question": "Who is the top scorer?"
}
```
- **Response `200`**:
```json
{
  "answer": "The top scorer is Aarav Sharma with 34 runs off 19 balls."
}
```

### `GET /api/matches/:id/stats`
Returns the authoritative computed match statistics JSON used to ground Ask the Match.

---

## 7. WebSocket Protocol

### `WS /ws?matchId=<id>&since=<seq>`

- **Ball Event** (`type: "ball"`):
```json
{
  "type": "ball",
  "seq": 42,
  "matchId": "demo",
  "replayed": false,
  "ball": { "id": 42, "seq": 42, "over_display": "6.6", "total_runs": 4, "..." : "..." },
  "match": { "id": "demo", "score": 58, "wickets": 2, "overs": "7.0", "..." : "..." }
}
```
- **Async Commentary Update** (`type: "commentary"`):
```json
{
  "type": "commentary",
  "matchId": "demo",
  "seq": 42,
  "ballId": 42,
  "commentary": "6.6: Crashing drive through cover by Aarav Sharma for four!",
  "status": "completed"
}
```
- **Chat Message** (`type: "chat"`): `{ "type": "chat", "matchId": "demo", "message": { ... } }`
- **Prediction Scored** (`type: "prediction_scored"`): `{ "type": "prediction_scored", "matchId": "demo", "innings": 1, "over": 7, "actual_runs": 9, "actual_bucket": "6-10" }`
- **Sync Complete** (`type: "sync"`): Sent after replay-to-live handoff finishes with latest `match` snapshot and `lastSeq`.
