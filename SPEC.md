# Relay Quiz Arena

Relay implements the PS04 live quiz workflow with React, Express, MongoDB and Socket.IO. A single Node process owns the live clocks and room state. MongoDB holds users, quizzes, quiz snapshots, players and AI jobs.

- Hosts administer their own quizzes, games and reports. An administrator manages accounts and public quiz visibility. Players authenticate to a room using an anonymous token.
- API requests use /api/v1. JSON responses wrap successes in {success,data} and errors in {success,error}. Reports can also be downloaded as CSV.
- Game phases are LOBBY → QUESTION → REVEAL → LEADERBOARD → QUESTION, with the final REVEAL followed by PODIUM and ENDED. Socket commands carry the phase revision to make retries safe.
- The server owns release and deadline times. It accepts the first valid response per question and rejects responses past the deadline plus 500 ms. Scores use elapsed server time minus half measured RTT. Polls preserve streaks and award zero points.
- Player payloads exclude answer keys until reveal. Personal results use a private socket room. Live counts are throttled and MongoDB writes are batched by phase.
- An absent host pauses live play for up to 60 seconds. Reconnect restores a role-specific snapshot. A disconnected server cannot restore in-memory live clocks.
- AI creates editable drafts from a topic or a text PDF. Drafts must pass the same validator used for saved quiz questions.
