# System Architecture — Krikbuzz Live

---

## 1. Complete System Architecture

```text
+-------------------------------------------------------------------+
|                   Mobile / Desktop Browser Client                 |
|  React 18 + Vite + Material UI + React Router + Axios + WS Client |
+---------------------------------+---------------------------------+
                                  |
            HTTPS REST (/api/*)   |   WebSocket (/ws?matchId&since)
                                  v
+-------------------------------------------------------------------+
|                   Node.js + Express + ws Server                   |
|                                                                   |
|  +------------------+  +------------------+  +-----------------+  |
|  | Auth & Role Guard|  | Scoring Engine & |  | WebSocket Hub   |  |
|  | JWT + bcrypt     |  | Demo Simulator   |  | Replay-to-Live  |  |
|  +------------------+  +--------+---------+  +--------+--------+  |
|                                 |                     ^           |
|  +------------------+           v                     |           |
|  | Prediction Engine|--->+------+------+              |           |
|  | & Atomic Scorer  |    |   SQLite    |--------------+           |
|  +------------------+    | (WAL Mode)  |                          |
|                          +------+------+                          |
|  +------------------+           |                                 |
|  | Fan Chat +       |           v                                 |
|  | Rate Limiter     |--->+------+------+                          |
|  +------------------+    | Gemini API  |                          |
|                          | (@google/   |                          |
|  +------------------+    |   genai)    |                          |
|  | Ask the Match &  |--->+-------------+                          |
|  | Async Commentary |                                             |
|  +------------------+                                             |
+-------------------------------------------------------------------+
```

### Core Data Flow Principles
1. **Write-Ahead Persistence Before Broadcast**: Every delivery is computed and persisted inside an atomic SQLite `BEGIN IMMEDIATE` transaction before the WebSocket hub fans out `{ type: "ball", seq }`.
2. **Non-Blocking AI**: AI commentary runs asynchronously via `setImmediate` after ball broadcast; AI timeouts never delay delivery.
3. **Server-Authoritative Everything**: Roles, sequence numbers, run calculations, prediction locks, leaderboard points, and match statistics are computed exclusively on the backend.

---

## 2. Database Schema

Defined in `backend/src/db/schema.sql` with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`:

1. **`users`**: `id` (PK), `email` (`UNIQUE COLLATE NOCASE`), `password_hash`, `name`, `role` (`CHECK (role IN ('fan', 'admin'))`), `created_at`, `updated_at`.
2. **`matches`**: `id` (PK, e.g. `'demo'`), teams, venue, `overs_limit`, `status`, `current_cycle`, `current_innings`, innings 1 & 2 runs/wickets/legal_balls, `target`, `result_text`, `striker`, `non_striker`, `current_bowler`, `last_seq`, `is_demo`, timestamps.
3. **`balls`**: `id` (PK), `match_id` (FK -> `matches.id`), `cycle`, `seq`, `innings`, `over_number`, `ball_in_over`, `over_display`, `batsman`, `non_striker`, `bowler`, `batsman_runs`, `extra_runs`, `total_runs`, `extra_type` (`wide`, `noball`, `bye`, `legbye`), `is_legal`, `is_four`, `is_six`, `is_wicket`, `wicket_type`, `dismissed_player`, `team_runs`, `team_wickets`, `team_overs`, `run_rate`, `event_label`, `ai_commentary`, `commentary_status`, `created_at`.
   - Constraint: `UNIQUE(match_id, seq)` guarantees gapless monotonic sequencing per match.
   - Indexes: `idx_balls_match_seq(match_id, seq)` for O(log N) replay queries and `idx_balls_match_cycle_innings_over` for over aggregation and Ask-the-Match stats.
4. **`predictions`**: `id` (PK), `user_id` (FK), `match_id` (FK), `cycle`, `innings`, `over_number`, `bucket` (`'0-5' | '6-10' | '11+'`), `points_awarded`, `actual_runs`, `actual_bucket`, `scored_at`, `created_at`.
   - Constraint: `UNIQUE(user_id, match_id, cycle, innings, over_number)` enforces one prediction per fan per over at the database layer.
5. **`chat_messages`**: `id` (PK), `match_id` (FK), `user_id` (FK), `user_name`, `user_role`, `text`, `moderation_status`, `created_at`.
   - Index: `idx_chat_match_id(match_id, id DESC)`.

---

## 3. Authentication and Authorization

- **Signup (`POST /api/auth/signup`)**: Hashes password with `bcrypt` (cost factor 10) and hardcodes `role = 'fan'`, ignoring any `role` field in the request body.
- **Login (`POST /api/auth/login`)**: Constant-behavior error (`401 Invalid email or password`) prevents account enumeration. Returns signed JWT containing `{ sub, email, role }`.
- **Verification Middleware (`authenticate`)**: Verifies JWT signature & expiration, then loads the live user record from SQLite (`SELECT id, email, name, role FROM users WHERE id = ?`) so role changes or deletions take effect immediately.
- **Role Enforcement (`requireRole('admin')`)**: Protects `POST /api/matches` and `POST /api/matches/:id/simulate`, returning `401` when unauthenticated and `403` for non-admin fans. `PATCH /api/auth/me` explicitly blocks `role` updates (`403`).

---

## 4. WebSocket Architecture

- Native `ws` server mounted at `/ws` sharing the Node HTTP server (`backend/src/ws/hub.js`).
- Connections are grouped into in-memory `rooms` (`Map<matchId, Set<ClientContext>>`) for O(room size) match-scoped broadcast.
- Validation on handshake rejects missing/unknown `matchId` or invalid/negative `since` with WebSocket close code `1008`.
- A 30-second `ping`/`pong` heartbeat detects and terminates half-open mobile connections cleanly.

---

## 5. Reconnection and Replay Mechanism

A naive `queryDB() -> subscribe()` sequence can drop or duplicate balls that commit during the query window. Krikbuzz Live prevents this with a **3-step state machine per socket**:

1. **Register in `replaying` state first**: Before querying SQLite, the client is added to `rooms.get(matchId)` with `state = 'replaying'`, `lastSentSeq = since`, and `pendingQueue = []`. Any live broadcast during replay is pushed to `pendingQueue`.
2. **Replay from SQLite**: Query `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`. Send each missed ball (`replayed: true`) and advance `lastSentSeq`.
3. **Drain & Transition to `live`**: Drain `pendingQueue` in arrival order, discarding any ball where `payload.seq <= client.lastSentSeq` (strict deduplication), then flip `client.state = 'live'` and send `{ type: 'sync', lastSeq, match }`.

On the frontend, `useMatchSocket.js` tracks `lastSeqRef` and reconnects with exponential backoff using `/ws?matchId=<id>&since=<lastSeq>`.

---

## 6. Prediction Scoring Algorithm

- **Buckets**: Index `0` = `"0-5"` (`runs <= 5`), Index `1` = `"6-10"` (`6 <= runs <= 10`), Index `2` = `"11+"` (`runs >= 11`).
- **Locking**: A prediction for `(innings, over)` is accepted only if `innings > current_innings` OR (`innings === current_innings && over > completedOvers && ballsInThatOver === 0`). The moment the 1st ball (even a wide/no-ball) of that over is persisted, predictions lock (`409 PREDICTION_LOCKED`).
- **Scoring**: Inside the same `BEGIN IMMEDIATE` transaction that commits the 6th legal ball of an over:
  - Sum `total_runs` across all deliveries in `(match_id, cycle, innings, over_number)` (including extras).
  - Map `actual_runs` to `actualIdx`.
  - Award points by bucket distance `diff = |predictedIdx - actualIdx|`:
    - `diff === 0` -> **10 points**
    - `diff === 1` -> **3 points**
    - `diff === 2` -> **0 points**
  - Broadcast `{ type: 'prediction_scored' }` so all clients refresh the leaderboard.

---

## 7. AI Hallucination Prevention

1. **AI Ball Commentary (`commentaryService.js`)**: Receives a minimal structured JSON payload of the single delivery (`over_ball`, `batsman`, `bowler`, `runs`, `extras`, `wicket`, `team_score`, `team_overs`) and a strict system prompt forbidding invented players, venues, or scores.
2. **Ask the Match (`matchStatsService.js` + `geminiService.js`)**:
   - The LLM **never** queries the database or computes arithmetic.
   - `computeAuthoritativeMatchStats(matchId)` calculates exact totals, batting/bowling tables, boundaries, extras, and last completed over runs deterministically in SQLite/Node.
   - Gemini receives ONLY that verified JSON + `temperature: 0` + strict refusal instructions for any question not answerable from the JSON (e.g., historical matches, weather, future outcomes).
   - If the Gemini API fails or times out, `buildGroundedFallbackAnswer()` answers core factual queries directly from `stats` and refuses out-of-scope questions.

---

## 8. Chat Moderation & Rate Limiting

- **Concurrent-Safe Rate Limit (`SlidingWindowRateLimiter`)**: Executes synchronously before any `await`: filters timestamps within the last `10,000 ms` for `user:<id>`, rejects with `429` if count `>= 5`, and pushes the new timestamp atomically in the same event-loop turn so concurrent bursts cannot slip through.
- **Two-Layer Moderation (`moderateChatMessage`)**:
  1. Instant deterministic regex policy filter for explicit slurs, profanity, and threats.
  2. Gemini AI structured JSON classifier (`{ allowed, reason }`) with a 4-second timeout for contextual abuse/harassment while permitting normal cricket banter.
  - Blocked messages return `HTTP 422` (`MODERATION_BLOCKED`), are never inserted into `chat_messages`, and are never broadcast over WebSocket.

---

## 9. What Breaks First at 100,000 Fans?

At 100,000 concurrent fans watching the same match on a single Node.js + SQLite instance:
1. **Single-Process Event Loop & Socket Fan-Out Saturation (First to Break)**: Serializing and calling `ws.send()` 100,000 times per ball inside one Node.js thread blocks the event loop for hundreds of milliseconds to seconds, breaching the `< 1s` delivery SLA, delaying HTTP API responses, and triggering TCP backpressure / OOM from per-socket send buffers.
2. **Connection Storms & Replay Thundering Herd**: When a mobile carrier drops or a server restarts, 100,000 clients reconnecting simultaneously to `/ws?since=...` overwhelm file descriptors (`ulimit`), TLS handshakes, and replay DB queries.
3. **SQLite Single-Writer & Disk I/O Contention**: While SQLite WAL handles concurrent reads well, thousands of simultaneous writes per second (predictions + chat + ball inserts) serialize behind the single writer lock, causing `SQLITE_BUSY` tail latency spikes.
4. **AI API Quota & Rate Limits**: Calling Gemini per chat message at high fan volume hits upstream RPM/TPM quotas quickly.

---

## 10. How Redis Pub/Sub Scales the WebSocket Hub Across Two (or N) Instances

To scale horizontally across 2+ stateless WebSocket/API instances behind a load balancer:

```text
                +---------------------------+
                |  Sticky / L7 Load Balancer|
                +-------------+-------------+
                              |
              +---------------+---------------+
              |                               |
              v                               v
   +----------+----------+         +----------+----------+
   |  Node Instance A    |         |  Node Instance B    |
   |  WS Room ("demo")   |         |  WS Room ("demo")   |
   +----------+----------+         +----------+----------+
              |                               ^
              | PUBLISH match:demo:events     | SUBSCRIBE match:*:events
              +-------------->+---------------+
                              |
                     +--------+--------+
                     |   Redis Pub/Sub |
                     +-----------------+
```

1. **Decouple Ingestion from Fan-Out**: Only the leader/simulator (or whichever instance commits a ball/chat/prediction event to a shared primary database like PostgreSQL) publishes the serialized event JSON to Redis channel `match:<matchId>:events`.
2. **Subscribe on Every WS Node**: Both Instance A and Instance B subscribe to `match:<matchId>:events` (or `PSUBSCRIBE match:*:events`) and broadcast received payloads to their local `rooms.get(matchId)` sockets.
3. **Pre-Serialized Payload Optimization**: Serialize the JSON string **once** before fanning out to local sockets to eliminate 50,000x redundant `JSON.stringify` CPU work per node.
4. **Safe Replay Across Instances**: Clients reconnecting to Instance B after disconnecting from Instance A pass `since=<lastSeq>`. Instance B queries the shared database (or a Redis Sorted Set / Stream `ZRANGEBYSCORE` / `XREAD` cache of recent balls) using the same `replaying -> drain pendingQueue -> live` state machine, ensuring zero missed or duplicate events across node boundaries.
5. **Distributed Rate Limiting**: Move the `5 msgs / 10s` sliding-window counter from process memory into Redis (`ZADD` + `ZREMRANGEBYSCORE` + `ZCARD` Lua script) so users cannot bypass limits by hitting different instances.
