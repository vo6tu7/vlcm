// Shared actor policy for incoming packets. Dead actors may only use the
// explicit whitelist; unclassified IDs are rejected until reviewed.
// Panel bookkeeping and chat transport are permitted while the actor is dead;
// gameplay mutations are not. Normal packet validation remains in each handler.
const READ_ONLY_PACKETS = new Set([
  1, 2, 4, 7, 9,                         // handshake, ready, chat, log, leave
  266, 269, 307, 370, 407,               // shop panel, item/task/stat/friend reads
  430, 431, 432, 433,                    // social.cjs: team queries
  450, 451, 452, 453, 472, 473, 474,     // guild queries and guild chat
  500, 501, 502, 503, 504, 505, 506, 507, // ranking reads / existing notices
  530, 533, 536, 539, 543,               // welfare panels, not reward claims
  570, 571, 574, 575, 576,               // achievement/title views
  650,                                 // instance list
  740, 840, 842, 843, 844, 950, 951,     // meridian/biguan, mall, activities
  880, 889,                            // marriage target/spouse queries
  1191, 1192, 1240, 1241,               // passive/head and gift views
  1340, 1341, 1663, 1762, 1800, 1803,   // mount previews, item definitions, guild reads
  1980, 2040, 2320, 2321, 2322,         // power, travel quote, voice chat
  2400, 2401,                           // mail list/read; 2402–2409 stay denied
  10002, 10003, 40301,                   // ping/pong/heartbeat
]);

// Mixed IDs allow exact query sub-actions; 657 allows only validated revive modes.
const DEAD_ALLOWED_PACKETS = new Set([...READ_ONLY_PACKETS, 657, 1345, 2520]);

const MUTATING_PACKETS = new Set([
  3, 6, 200, 201,                       // stop, attack, cast, skill slot
  260, 261, 262, 263, 264, 265, 267, 268, // inventory use/equip/drop/split/sort/expand/buy/sell
  300, 302, 303, 304, 305,               // tasks.cjs: NPC talk also completes objectives
  351, 352, 353, 354, 355, 357,         // mounts, capture and meditation
  371, 372, 392, 393, 394,               // points and friend mutations
  420, 421, 422, 423, 424, 425, 426, 427, 428, 429, // team mutations
  455, 456, 457, 458, 459, 460, 461, 462, 463, 464, 465, 466, 467, 471,
  531, 532, 534, 535, 537, 538, 541,     // welfare claims, sign-in and codes
  572, 573, 577, 578,                    // title choices and achievement claims
  651, 652, 654, 655, 657,              // instance entry, answer, portal, leave and revive
  741, 744, 819, 841, 870,               // meridian, biguan claim, jump, mall buy, trade
  885, 887, 895,                        // proposal, answer and divorce
  1120, 1121, 1122, 1200, 1201, 1242,   // auto settings/start, head, skill/gift claims
  1342, 1343, 1344, 1345, 1347,         // mount changes; 1345 also has a query action
  1760, 1761, 1763, 1764, 1765,         // mount equipment and consumables
  1801, 1804, 1806, 2041, 2080, 2520,   // guild, travel, mount cast/illusion change
  10051, 10061,                         // portal and walking
]);

function isAlive(role) {
  if (!role) return false;
  // Uninitialized characters use their normal initial HP in the gameplay
  // layer. Do not initialize, regenerate, or otherwise mutate state here.
  const hp = role.combat?.hp;
  return hp === undefined || hp > 0;
}

function canHandlePacket(role, id, body) {
  if (!role) return false;
  if (isAlive(role)) return true;
  if (!DEAD_ALLOWED_PACKETS.has(id)) return false;
  // mounts.cjs: query slot-expansion cost and query illusion skins. The
  // mutating sub-actions of these same IDs remain on the explicit blacklist.
  if (id === 1345) return Buffer.isBuffer(body) && body.length === 1 && body[0] === 0;
  if (id === 2520) return Buffer.isBuffer(body) && body.length === 5 && body[0] === 0;
  if (id === 657) return Buffer.isBuffer(body) && body.length === 1 && (body[0] === 1 || body[0] === 2);
  // 740 is a read-only open/query packet for meridian(system=1) and
  // biguan(system=4); existing handlers still validate its system and length.
  return true;
}

module.exports = { isAlive, canHandlePacket, DEAD_ALLOWED_PACKETS, READ_ONLY_PACKETS, MUTATING_PACKETS };
