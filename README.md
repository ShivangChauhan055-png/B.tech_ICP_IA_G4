# Relay Quiz Arena

Relay Quiz Arena is a real-time multiplayer quiz app for classrooms. A host creates a quiz and runs it from a laptop, while players join from their phones using a game PIN or QR code.

## Demo Video

https://drive.google.com/file/d/1OaUB6v-_BdXnHm0rMO3TsfqCsin6ske3/view?usp=sharing

## How It Works

1. The host creates a quiz manually or generates draft questions from a topic or PDF.
2. The host launches a live game. Players join with a PIN or QR code and choose a nickname.
3. Players submit answers before the timer ends. The server calculates points based on correctness and response time.
4. After each round, the host reveals the answer and shows the leaderboard. The game ends with a podium and a performance report.

## Features

- Quiz builder with multiple-choice, true/false, typed-answer, and poll questions
- AI-generated question drafts with host review
- Separate projector and mobile player views
- Server-controlled timers, speed-based scoring, and streak bonuses
- Player reconnection with score recovery
- Host reports and CSV export

## Tech Stack

- **Frontend** — React, Vite
- **Backend** — Node.js, Express
- **Real-time gameplay** — Socket.IO
- **Database** — MongoDB
