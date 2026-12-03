# Trade protocol — Phase 3.2

Numbers are big-endian. A frame is `totalLength:u16 | packetId:i32 | body`,
including the 6-byte header in totalLength. Strings are `byteLength:u16 | UTF-8`.
Responses use app.cjs's existing `send(ws, packetId, callback)`.

## C870

Body: `action:u8 | actionFields | version:u8(1) | tradeId:str | offerRevision:u32 | lockToken:str`.
The versioned tail is mandatory. Request uses empty tradeId/token and revision 0;
other actions echo the latest response metadata for that participant. Legacy
clients without metadata are refused. Ship the updated local client with server.

| Action | Action fields | Meaning |
| --- | --- | --- |
| 1 Request | targetRoleId:i32 | Invite a nearby online role |
| 2 Answer | accept:u8, inviterRoleId:i32 | 0 rejects; 1 accepts |
| 3 Cancel | none | Cancel before committing |
| 4 AddItem | slot:i16, count:i16 | 0 means the whole source stack, as in the bundled client; a positive count selects part of it |
| 5 RemoveItem | slot:i16, sameSlot:i16 | Remove one reserved source slot |
| 6 Money | currency:u8, amount:f64 | 1 = copper; nonzero gold (2) is unsupported |
| 7/8 Mount | mountId:i32 | Rejected; no asset changes |
| 9 Lock | none | Lock the current offer revision |
| 10 Confirm | none | Confirm the revision both participants locked |

The source stack stays in its owner's inventory until commit. Add/Remove/Money
increment offerRevision, clear confirmations/locks and rotate participant tokens.
Only the current sockets may operate the session. A locked participant must
cancel to edit. A failed swap clears locks and returns to negotiation with a new
revision; stale reservations must be removed and added again.

## S871–877

Keep the original client payload below, then append the C870 versioned tail plus
`state:u8`: inviting=1, negotiating=2, locked=3, accepted=4, committing=5,
completed=6, cancelled=7. Each recipient receives its own lockToken.

| Packet | Original payload |
| --- | --- |
| 871 Invite | inviterRoleId:i32, name:str |
| 872 Open | peerRoleId:i32, name:str, level:u16 |
| 873 Items | ownerRoleId:i32, lines:u8, ItemInstance[lines], coupleCount:u16(0) |
| 874 Money | ownerRoleId:i32, copper:f64, gold:i32(0) |
| 875 Mount | ownerRoleId:i32, horseId:i32(-1), mountId:i32(0) |
| 876 Lock | ownerRoleId:i32, locked:u8 |
| 877 Result | ok:u8; on success: receivedCopper:f64, gold:i32(0), mount:str(''), lines:u8, [itemId:i32,count:i32]; on failure: message:str |

ItemInstance uses inventory.writeItem(). Ordinary invalid commands emit 112 and
leave the offer untouched. A 877 failure with state 2 keeps the client panel
open; state 7 closes it. Success lists gross received assets, not final balances.

## Lifecycle and persistence

The module factory returns `handle(ws, 870, body)` for gameplay routing,
`handle(ws, body)` for direct complete bodies, and
`handleAction(ws, action, payloadWithVersionedTail)` for a payload after action.
Disconnect cancels reservations without granting refunds. Invites expire at
60 seconds; sessions at 120 idle seconds or 5 minutes total. Commit cannot be
cancelled independently. Reconnect is refused while that role has a pending trade.

app.cjs supplies a durable checkpoint barrier before swap and after publishing
matching role.tradeReceipts entries with both final asset states. Storage failure
after swap keeps the session committing and retries persistence only. Success
and asset unlock happen after the barrier. Other mutating player packets are
blocked during negotiation/commit; automatic ticks pause and kill rewards queue
until release. The checkpoint's existing platform durability limits still apply.

Client layouts were verified against chunk-XH24KRKJ.js (TradeBook), main.js (C870
sender), and chunk-LTSCT4IL.js (ItemInstance/couple-tail parser).
