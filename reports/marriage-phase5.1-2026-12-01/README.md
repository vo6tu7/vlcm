# Phase 5.1 — Basic marriage packets

Completed on 2026-12-01 (Asia/Saigon).

## Implementation

- Recheck both participants are single and still nearby in the same scene at acceptance.
- Update both spouse records and couple skills synchronously with descriptor snapshots; restore both roles if publication or save throws. Send success only after commit.
- Bind invitations to both socket and role references, retain jadeId, reject mismatched replies, cancel on refusal/disconnect, and expire automatically after 60 seconds. Clear timers on replacement, completion and shutdown.
- Handle client packets 880, 885, 887, 889 and 895. Encode client-compatible 881, 886, 888, 890, 896 and 898 responses, including complete empty spouse state.
- Mode 0 divorce is immediate and free as explicitly requested for this phase. Mode 1 charges exactly 2,000,000 copper once, through inventory.transaction in production, inside the relation rollback wrapper. Insufficient funds and failed updates preserve balances and both relations. Offline spouses are also updated; couple skills and the 6003 buff are removed.
- Refresh marriage state on ready/reconnect and spouse disconnect, and refresh skill/money packets after marriage or divorce.
- Classify marriage query/mutation packets in the existing death/trade policy.
- Fix the combat-power response to serialize spouse.name; the prior object-to-string encoding error could close the socket after marriage.

Deferred as requested: 882/884/891/893/897 return false with TODOs; wedding feasts and missing wedding/feast data are outside this phase. Jade IDs are stored without checking ownership, consuming jade, generating jade rewards or inventing level/cost rules. No shared marital assets exist to divide.

## Verification sequence

1. Before production fixes: `node --test --test-reporter=spec server/tests/marriage-logic.test.cjs` — 14 tests, 2 PASS / 12 FAIL. See [logic-red.log](logic-red.log).
2. After Part 1, before writing the handler: core plus existing community tests — 18 PASS / 0 FAIL. See [logic-green.log](logic-green.log).
3. Additional core cases — 38 PASS, including forced-divorce transaction rollback, offline spouse, wrong jade, movement and replacement timers.
4. WebSocket tests written after the handler — 12 PASS. Three actual sockets use the production gameplay dispatcher and unchanged shipped client parsers extracted with Acorn/VM.
5. Real app network test — PASS. Uses a temporary state file and ephemeral port to verify production disconnect/ready hooks, reconnect, overlapping proposals, spouse information, forced divorce and the saved fee. See [network.log](network.log).
6. Combat-power regression — reproduced FAIL before fixing, then PASS. See [power-red.log](power-red.log) and [power-green.log](power-green.log).
7. Final `npm test` — **721 PASS / 0 FAIL / 0 skipped / 0 cancelled**, exit 0, about 16.8 seconds. See [npm-test.log](npm-test.log).

The final suite includes all marriage core, wire, real app and combat-power checks above. No production state file is used by the new network tests.

## Changed sources

- `server/src/gameplay/marriage.cjs`
- `server/src/gameplay/gameplay.cjs`
- `server/src/gameplay/alive.cjs`
- `server/src/gameplay/power.cjs`
- `server/src/app.cjs`

## Tests

- `server/tests/marriage-logic.test.cjs`
- `server/tests/marriage-wire.test.cjs`
- `server/tests/marriage-network.test.cjs`
- `server/tests/alive-policy.test.cjs`
- `server/tests/gift-and-power.test.cjs`
