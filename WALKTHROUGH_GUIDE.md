# 20-Minute Technical Walkthrough Guide — Krikbuzz Live

Use this script to present and demonstrate Krikbuzz Live end-to-end.

---

## 1. Problem & Architecture Overview (3 min)
- Open the Landing Page (`/`) and `ARCHITECTURE.md`.
- Explain the core engineering constraint: **sub-second live delivery + lossless reconnect replay + server-authoritative game state**.
- Walk through the single-server architecture (`Express + ws + SQLite WAL + Gemini @google/genai`).

## 2. Live Match Centre & Real-Time WebSocket Hub (4 min)
- Navigate to `/matches/demo`.
- Show the high-contrast Scoreboard (innings, score/wickets, overs, run rate, striker/non-striker, bowler, recent balls, `WS Live` badge).
- Open DevTools -> Network -> WS to show `/ws?matchId=demo&since=<seq>` receiving `{ type: "ball", seq }` every ~2.5s.
- **Live Replay Demo**: Throttle or toggle offline in DevTools for ~10 seconds, then restore network. Show `useMatchSocket` reconnecting with `?since=<lastSeq>` and replaying every missed ball in exact ascending `seq` order with zero duplicates.

## 3. Cricket Scoring Engine & Singleton Simulator (3 min)
- Show `backend/src/services/scoringEngine.js` and `simulator.js`:
  - Wides and no-balls add runs without incrementing `legal_balls`.
  - Byes and leg-byes increment `legal_balls`.
  - `BEGIN IMMEDIATE` SQLite transaction commits the ball and `last_seq` **before** emitting to WebSocket.
  - Singleton registry on `globalThis` guarantees only one interval runs per match across restarts/imports, and `cycle` lets `demo` loop forever without resetting `seq`.

## 4. Predictions, Locking & Live Leaderboard (3 min)
- Sign up as a fan (`/signup`), showing default `fan` role assignment.
- Select `"0-5"`, `"6-10"`, or `"11+"` in PredictionsPanel for the next open over.
- Explain over-start locking (`409 PREDICTION_LOCKED` once any ball in that over is bowled) and DB `UNIQUE(user_id, match_id, cycle, innings, over_number)` constraint.
- Wait for over completion (or trigger via `/admin`) and show atomic `10 / 3 / 0` scoring and live leaderboard update.

## 5. Fan Chat, Concurrent Rate Limit & AI Moderation (2 min)
- Send a positive cheer message in Fan Chat -> persisted and broadcast via WS.
- Send an abusive message -> blocked with HTTP `422` (`MODERATION_BLOCKED`), never saved or broadcast.
- Explain `SlidingWindowRateLimiter` synchronous slot reservation (`5 msgs / 10s`) preventing concurrent request races.

## 6. Grounded Gemini AI Features (3 min)
- Point out AI commentary appearing asynchronously on balls in `BallFeed` without blocking ball delivery.
- Use **Ask the Match**: click `"Who is the top scorer?"` and `"How many runs were scored in the last over?"` — show exact figures matching SQLite.
- Ask `"Who won the 2011 World Cup?"` — show explicit refusal because it is outside stored match data.

## 7. Security, Testing & Scaling to 100k Fans (2 min)
- Show `admin` role protection on `/admin` and `POST /api/matches/:id/simulate`.
- Highlight Jest backend (8 suites) + frontend test results.
- Summarize scaling bottlenecks at 100,000 fans (single-thread `ws.send` loop, reconnect storms, SQLite writer lock) and the Redis Pub/Sub multi-node hub design.
