# Phase 6 — Voice privacy, upload limits and logout revocation

Completed on 2026-12-01 (Asia/Saigon).

## Behavior

Voice whispers store a stable recipientId when upload starts. Packet 2322 only streams private audio to that recipient. Other roles, including the sender under the requested recipient-only policy, receive packet 2344 with reason 1 and no audio packets. Unknown whisper targets are rejected before allocating an upload, and private records without a recipient ID cannot be downloaded. Public world/team recordings remain downloadable.

Uploads are stored in a separate nonce Map for each WebSocket. A role reference also binds chunks to the original uploader. A bitmap tracks unique received bytes, so duplicate, overlapping or out-of-order chunks cannot acknowledge an incomplete recording.

The existing 256 KiB per-file limit remains. Each connection has a 5 MiB budget for completed audio plus reserved pending audio, checked before allocating buffers. Timeout, invalid chunks and replacement release pending reservations; completed audio stays charged even after cache eviction. A rolling 60-second window permits at most ten accepted upload starts per connection, including replacements. Disconnect cancels that socket's timers and buffers; shutdown clears pending uploads and cached voices. Timers are unref'ed.

Both memory and Redis session stores now expose delete(token). Redis deletes the hashed token key. HTTP authentication takes the Bearer header first, with legacy body-token support when there is no header. Logout/forget delete exactly the authenticated token, immediately disable matching sockets and close them with code 1008, then return {ok:true}. Other tokens remain independent.

WebSocket authentication binds its token before awaiting the store so logout can close an in-flight login. Login rechecks revoked/closed state after the asynchronous store calls. Subsequent packets recheck the session store and socket state before gameplay side effects. Revoked tokens fail HTTP role/list with 401 and fail WebSocket reconnect.

## TDD and validation

Production fixes were made in order: Voice, then Logout. The requested repro tests were written and run before either production fix.

| Check | Before fix | After fix |
|---|---:|---:|
| New Voice security tests | 2 PASS / 12 FAIL | 14 PASS |
| New Logout security tests, including nested cases | 0 PASS / 9 FAIL | 9 PASS |
| Voice security plus existing Voice tests | — | 18 PASS |
| Logout security plus foundation tests | — | 12 PASS |
| Voice with actual application server and three WebSockets | — | 1 PASS |
| Final npm test | — | **745 PASS / 0 FAIL / 0 skipped / 0 cancelled** |

The final suite exited 0 in approximately 22.7 seconds. All server tests use ephemeral ports and temporary state files; the new network tests do not use production player state.

Voice checks cover private recipient permissions and rename stability, public playback, identical nonces across sockets and role IDs, duplicate/overlap/out-of-order coverage, oversized upload rejection, rate limits, quota reservation/release, eviction accounting and disconnect cleanup. The application network test verifies the privacy and chunk behavior through the production packet dispatcher.

Logout checks cover memory deletion, Redis hashed DEL/idempotence, /api and /lapi routes, logout and forget, header precedence, body fallback, 401 after revocation, socket closure, denied reconnect, unaffected other sessions and deterministic logout races during both session get and expiresAt. Redis adapter checks use a fake Redis client; no live Redis server is available in this environment.

## Evidence

- [Voice before fix](voice-red.log)
- [Voice after fix](voice-green.log)
- [Voice application network test](voice-network-green.log)
- [Logout before fix](logout-red.log)
- [Logout after fix](logout-green.log)
- [Final full suite](npm-test.log)
- [Original production sources](before/)

## Files

Production: server/src/gameplay/voice.cjs, server/src/session/sessions.cjs, server/src/cache/redis-sessions.cjs, server/src/app.cjs.

Tests: server/tests/voice-security.test.cjs, server/tests/voice-network-security.test.cjs, server/tests/logout-security.test.cjs. The existing voice-chat.test.cjs assertions now inspect the socket-owned upload Map.
