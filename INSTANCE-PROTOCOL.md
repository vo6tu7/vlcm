# Instance — Phase 4, steps 2 and 3

Frames use the existing app.cjs send function:
`totalLength:u16 | packetId:i32 | payload`, all numbers big-endian.
Strings are `UTF8-byte-length:u16 | UTF8 bytes`.

## Supported requests

| Packet | Exact payload | Behaviour |
| --- | --- | --- |
| 650 List | npcId:i32 | Return S670 with five instance definitions and remaining visits |
| 651 Enter | npcId:i32, mapId:i32, mode:u8, difficulty:u8 | Validate NPC proximity, level, visits and team; enter solo or ask teammates |
| 652 Reply | invitationId:i32, answer:u8 | Accept=1, reject=2; only an invited socket may answer an unexpired server invitation |
| 654 Portal | x:i16, y:i16 | Ask confirmation for a published nearby source portal |
| 655 Confirm | x:i16, y:i16 | Execute only the matching unexpired portal prompt |
| 657 Revive | mode:u8 | 1: revive in place using one rose (1201–1206); 2: leave to the recorded origin and revive |

653 Reward, 656 Leave and 658 MazeExp deliberately return false, including for
unknown payload layouts. Their TODOs must be resolved before enabling them.
Completion remains a trusted server API, never a client assertion of boss victory.

The current local rules retain the existing core's visit limits and rewards.
Only normal mode 1 and difficulty 0 are enabled; other modes fail explicitly.
NPC 1656 must exist nearby in the current scene. Teams have up to seven members;
Tàng Kinh Các permits solo entry only and forbids in-place revival.
World travel 2041 cannot enter managed instance scenes or escape an active run.
Ordinary portals 10051 cannot bypass instance entry checks; inside a run they
use the validated instance portal confirmation flow.

## Client response layouts

Verified against main.js parsers CU/EU/SU/LU:

- S670: npcId:i32, count:u8, rows. A row is id:i32, mapId:i32, name:str,
  tag:str, tagColor:u32, levelMin:u16, levelMax:u16, team:u8, rewardGrade:u8,
  entered:u16, max:u16, lenh:u8, flags:u8, openTime:str, description:str,
  rewardCount:u8, rewards[{id:i32,count:i32,name:str}]. No optional difficulty
  extension is emitted; the client defaults to Sơ/0/100%.
- S671: invitationId:i32, name:str, levelMin:u16, rewardGrade:u8, seconds:u8,
  leader:i32, head:u8, guild:str, max:u16, count:u8,
  members[{id:i32,name:str,level:u16,party:u8,status:u8}].
- S672: roleId:i32, status:u8. S673: invitationId:i32, seconds:u8.
- S674: message:str.
- S675: id:i32; id=0 clears the HUD. Otherwise name:str, elapsedMs:i32,
  lifeMs:i32, flags:u8, round:u16, rounds:u16, killed:i32, total:i32, goal:str,
  hint:str.
- S678: sceneId:i32, count:u8, portals[{id:i32,x:i16,y:i16,name:str,flags:u8}].
- S679: x:i16, y:i16, message:str. S680: seconds:u8, free:u8.
- S681: state:u8.

## Lifecycle and transactions

`enter()` charges a visit only after synchronous transfer returns true. Every run
records `returnTo:{scene,x,y}`. Transfers back validate the exact saved position;
they do not use a fixed town or a new NPC spawn point.

`complete()` uses inventory.transaction: grant the item, calculate progression
on a detached draft, and publish EXP/copper/level/free points with the inventory.
Failure restores these fields and keeps the same active run for retry. Successful
claiming removes the run; a temporary return-transfer failure retains a separate
instanceReturn marker, so a retry cannot award the reward twice.

Disconnect clears active/pending-return state and restores origin coordinates
without awarding items or refunding visits. Login recovers persisted stale runs
before scene entry. The local default time limit is 30 minutes (injectable in
tests); expired runs return to origin and cannot complete. Invitations and portal
confirmations expire after 30 seconds.

The world still uses existing shared scenes. This phase does not introduce
isolated team rooms, a boss/objective engine or any marriage changes.
