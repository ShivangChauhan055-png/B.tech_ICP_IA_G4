# Relay Quiz Arena

Relay is the PS04 live quiz arena for B.Tech ICP IA Group 4. A host builds a quiz, shares a PIN and QR code, and runs a game from a projector while players answer on their phones.

## Local demo

Requires Node.js 22 LTS or later. The disposable MongoDB process downloads an official MongoDB binary on its first run. Demo data disappears when it stops.

```sh
npm ci
npm run build
node server/scripts/local-demo.js
```

Open http://localhost:4000 and create a host account. To join from phones on the same Wi-Fi, open the host app through the computer’s LAN address (for example, http://192.168.1.10:4000). Relay encodes the address used by the projector in its QR code. The local firewall must allow port 4000.

## Persistent development setup

1. Start a MongoDB service or create a MongoDB Atlas database. Copy `server/.env.example` to `server/.env` and set `MONGODB_URI` and a random `JWT_SECRET` of at least 32 characters.
2. Set `AI_API_KEY`, `AI_MODEL` and, optionally, `AI_BASE_URL` for the OpenAI-compatible Chat Completions provider. Configure `CLOUDINARY_URL` for file uploads. Direct image URLs work without Cloudinary.
3. Run `npm ci` and `npm run dev`. Open http://localhost:5173. Set `CLIENT_ORIGIN` to include the frontend origin if running from a different host or port.
4. For sample accounts and data, set separate `SEED_HOST_PASSWORD` and `SEED_ADMIN_PASSWORD` values in `server/.env`, then run `npm run seed`. Sign in as `host1@relay.example`, `host2@relay.example` or `admin@relay.example` with the password set for that role. The seed inserts fresh accounts and preserves existing passwords. Keep actual credentials out of source control.

## Architecture

- **React and Vite** serve the eleven assignment routes. Host and player routes share the Socket.IO protocol while each receives role-specific data.
- **Express and Mongoose** provide authenticated quiz CRUD, AI drafts, report and CSV endpoints, public library, and moderation. MongoDB holds immutable played quiz snapshots and batched results.
- **Socket.IO** fans phase updates out through rooms. Room state lives in one Node instance. The first server-received valid answer is final. Scoring adjusts for measured latency and host pause time, with a 500 ms deadline grace period.
- **Reconnects** use a player token, hashed at rest, or the host JWT. An absent host pauses the question for up to 60 seconds. A server restart finalizes interrupted games with persisted results up to the last successful write.

## Feature status

| Area | Implemented |
| --- | --- |
| Host | Account, manual editor, validation, autosave, reorder, image fields, launch and controls |
| Questions | Multiple choice, multiple correct, true/false, typed answers and polls |
| Live room | PIN, QR, 300-player cap, lobby lock, rename and kick, pause/resume, early reveal, leaderboard and podium |
| AI review | Topic and text-based PDF generation, schema validation, edit/delete/import drafts |
| Reports | Accuracy and participation, hardest questions, final ranking, CSV |
| Library and admin | Search, preview and copy approved quizzes, moderate users and quizzes, view live metrics |

Team roster from the brief: Amit Raj, Shivang Chauhan, Shubham Dwivedi and Akarshit Kaushik. This implementation was prepared with Codex. The roster describes the assigned group. See Git history for actual authorship.

## Verification

```sh
npm run build
npm test
npm run load
```

The integration tests use real MongoDB and Socket.IO and a fixture AI endpoint. The local 300-client run joined in **639 ms**, accepted and persisted **300 answers**, measured **11 ms** p95 answer acknowledgment, and recorded **0 errors**. See [load output](docs/load-results.json), [load screenshot](docs/load-test.jpg) and [socket contract](docs/SOCKETS.md). Running `npm run load` with `LOAD_BASE_URL` targeting an authorized test deployment creates a fixture host and game on that deployment.

## Deploy and submit

The included [Render blueprint](render.yaml) builds the React frontend and serves it from the same Node web service as Express and Socket.IO. Connect the repository to Render, enter the database and provider settings through its dashboard, and use one instance for the in-memory game registry. Both the frontend and API then share the service origin, with health at `/api/v1/health`. See [Render WebSockets](https://render.com/docs/websocket) and [blueprint configuration](https://render.com/docs/blueprint-spec).

The deployment URL, live provider verification, physical-phone demo and recorded walk-through require the group’s deployment and devices. Follow the [demo checklist](docs/DEMO.md). Import the [Postman collection](docs/PS04.postman_collection.json) to exercise REST.
