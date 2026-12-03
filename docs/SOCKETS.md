# Socket.IO contract

All client events use a Socket.IO acknowledgment. Command errors return `ok: false`, `code` and `message`. Answer failures also include `accepted: false`.

| Event | Sender | Payload and behavior |
| --- | --- | --- |
| `host:connect` | Host | `{pin}` with JWT in handshake `auth.token`. Owner-only acknowledgment with `snapshot`. |
| `player:connect` | Player | `{pin,playerToken}`. Acknowledgment with role-safe `snapshot`. |
| `host:start`, `host:skip`, `host:next`, `host:end` | Host | `{revision}`. Only legal phase transitions are accepted. |
| `host:lock` | Host | `{revision,locked}` in lobby. |
| `host:kick`, `host:rename` | Host | `{revision,playerId}`, plus `nickname` for rename. The kicked player receives `player:kicked`. |
| `answer:submit` | Player | `{questionIndex,optionIds}` or `{questionIndex,text}`. First valid accepted answer wins. |
| `latency:probe` | Server | Socket acknowledgment used to sample round-trip time. |
| `lobby:players` | Server to host | Players, lock state and pending join count, throttled to 500 ms. |
| `answer:count` | Server to host | Count and question index, throttled to 250 ms. |
| `question:show` | Server | Phase metadata, question, option IDs and text, timing. Only host payloads include the answer key. |
| `question:reveal` | Server | Correct IDs or accepted text, response distribution and aggregate counts. |
| `player:result` | Server to one player | Correct, points, streak, rank, cumulative score and question index. |
| `leaderboard` | Server | Top five, including score, rank and rank delta. |
| `game:podium`, `game:ended` | Server | Top three and completion reason. |
| `player:final` | Server to one player | Personal rank and score. |
| `game:paused`, `game:resumed` | Server | Pause state, server time and rebased deadline. |
| `game:report-ready` | Server to host | Game ID and the success of final persistence. |

The connect acknowledgment is the snapshot delivery. It includes phase, revision, time, current question and role-specific state. Each host command must carry the latest revision. A client can request a new snapshot by reconnecting. An old `questionIndex` cannot submit an answer for a new question.
