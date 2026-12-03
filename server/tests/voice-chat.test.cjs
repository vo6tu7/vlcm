const test = require("node:test");
const assert = require("node:assert/strict");
const { Writer, validate } = require("../src/network/codec.cjs");
const createVoice = require("../src/gameplay/voice.cjs");

test("Voice Chat System: Packet 2340 (VoiceConfig) sent on login", () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    sent.push({ id, buf: w.bytes() });
  };
  const voice = createVoice({ send, clients: new Set(), roles: () => [] });
  const ws = { role: { id: 1001, name: "Hero", blacklist: [2002] } };

  voice.login(ws);

  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, 2340);
  const buf = sent[0].buf;
  // u8(enabled) = 1, u16(maxMs) = 15000, u16(minMs) = 500, u8(blockedCount) = 1, u32(2002)
  assert.equal(buf.readUInt8(0), 1);
  assert.equal(buf.readUInt16BE(1), 15000);
  assert.equal(buf.readUInt16BE(3), 500);
  assert.equal(buf.readUInt8(5), 1);
  assert.equal(buf.readUInt32BE(6), 2002);
});

test("Voice Chat System: Upload workflow (2320 Init -> 2321 Chunk -> 2341 Ack & 2342 Broadcast)", () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    sent.push({ ws, id, buf: w.bytes() });
  };

  const senderWs = { ready: true, role: { id: 1001, name: "Hero", scene: 20001 } };
  const peerWs = { ready: true, role: { id: 1002, name: "Friend", scene: 20001 } };
  const otherSceneWs = { ready: true, role: { id: 1003, name: "Stranger", scene: 20002 } };
  const clients = new Set([senderWs, peerWs, otherSceneWs]);

  const voice = createVoice({ send, clients, roles: () => [senderWs.role, peerWs.role, otherSceneWs.role] });

  // 1. Prepare audio data: compressed payload matching header 0x56 0x41 0x01 0x10
  const fakeAudio = Buffer.alloc(200);
  fakeAudio.set([0x56, 0x41, 0x01, 0x10], 0);

  // 2. Client sends Packet 2320 (UploadInit): nonce, channel=1 (scene), target="", durMs=2500, size=200
  const initWriter = new Writer();
  const nonce = 998877;
  initWriter.u32(nonce).u8(1).str("").u16(2500).u32(fakeAudio.length);
  const initBytes = initWriter.bytes();

  const handledInit = voice.handle(senderWs, 2320, initBytes);
  assert.equal(handledInit, true);
  assert.equal(voice.inFlightUploads.get(senderWs)?.has(nonce), true);

  // 3. Client sends Packet 2321 (UploadChunk): nonce, offset=0, raw chunk
  const chunkWriter = new Writer();
  chunkWriter.u32(nonce).u32(0).raw(fakeAudio);
  const chunkBytes = chunkWriter.bytes();

  const handledChunk = voice.handle(senderWs, 2321, chunkBytes);
  assert.equal(handledChunk, true);
  assert.equal(voice.inFlightUploads.has(senderWs), false); // completed & cleaned up

  // 4. Verify Ack (Packet 2341) sent to sender
  const ack = sent.find(s => s.id === 2341);
  assert.ok(ack, "Ack packet 2341 must be sent");
  assert.equal(ack.ws, senderWs);
  assert.equal(ack.buf.readUInt32BE(0), nonce);
  assert.equal(ack.buf.readUInt8(4), 0); // status 0 = success
  const voiceId = ack.buf.readUInt32BE(5);
  assert.ok(voiceId > 0, "Voice ID must be positive");

  // 5. Verify Broadcast (Packet 2342) sent to sender and same-scene peer, but NOT other scene peer
  const broadcasts = sent.filter(s => s.id === 2342);
  assert.equal(broadcasts.length, 2, "Broadcast must reach sender and same-scene peer");
  const recipients = broadcasts.map(b => b.ws);
  assert.ok(recipients.includes(senderWs), "Sender must receive 2342 for UI chat bubble");
  assert.ok(recipients.includes(peerWs), "Same-scene peer must receive 2342");
  assert.ok(!recipients.includes(otherSceneWs), "Different-scene peer must NOT receive channel 1 broadcast");

  // Check 2342 wire structure:
  // u32(voiceId), u8(channel), u8(flags), u32(from), str(fromName), u32(to), str(toName), u16(durMs), u32(size)
  const bBuf = broadcasts[0].buf;
  let p = 0;
  assert.equal(bBuf.readUInt32BE(p), voiceId); p += 4;
  assert.equal(bBuf.readUInt8(p), 1); p += 1; // channel
  assert.equal(bBuf.readUInt8(p), 0); p += 1; // flags
  assert.equal(bBuf.readUInt32BE(p), senderWs.role.id); p += 4; // from
  const nameLen = bBuf.readUInt16BE(p); p += 2;
  assert.equal(bBuf.toString("utf8", p, p + nameLen), "Hero"); p += nameLen;
  assert.equal(bBuf.readUInt32BE(p), 0); p += 4; // to
  const toNameLen = bBuf.readUInt16BE(p); p += 2;
  assert.equal(bBuf.toString("utf8", p, p + toNameLen), ""); p += toNameLen;
  assert.equal(bBuf.readUInt16BE(p), 2500); p += 2; // durMs
  assert.equal(bBuf.readUInt32BE(p), fakeAudio.length); p += 4; // size
});

test("Voice Chat System: Download workflow (2322 Req -> 2343 Stream Chunk)", () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    sent.push({ ws, id, buf: w.bytes() });
  };

  const peerWs = { ready: true, role: { id: 1002, name: "Friend", scene: 20001 } };
  const voice = createVoice({ send, clients: new Set([peerWs]), roles: () => [] });

  // Seed a voice record
  const sampleAudio = Buffer.alloc(100);
  for (let i = 0; i < 100; i++) sampleAudio[i] = (i * 7) & 0xff;
  voice.voices.set(1234, {
    id: 1234,
    senderId: 1001,
    senderName: "Hero",
    channel: 0,
    durMs: 1200,
    size: 100,
    data: sampleAudio,
    audience: new Set([1002])
  });

  // Client requests audio: Packet 2322 (u32(voiceId))
  const reqWriter = new Writer();
  reqWriter.u32(1234);
  const handled = voice.handle(peerWs, 2322, reqWriter.bytes());
  assert.equal(handled, true);

  // Server should send Packet 2343 (VoiceDownloadChunk):
  // Layout: u32(voiceId), u32(totalSize), u32(offset), raw(chunk)
  const dl = sent.find(s => s.id === 2343);
  assert.ok(dl, "Must send packet 2343");
  const dBuf = dl.buf;
  assert.equal(dBuf.readUInt32BE(0), 1234);
  assert.equal(dBuf.readUInt32BE(4), 100);
  assert.equal(dBuf.readUInt32BE(8), 0);
  const downloadedAudio = dBuf.subarray(12);
  assert.deepEqual(downloadedAudio, sampleAudio);

  // Request non-existent voice ID -> Packet 2344 (reason 1 = expired)
  sent.length = 0;
  const missingReqWriter = new Writer();
  missingReqWriter.u32(99999);
  voice.handle(peerWs, 2322, missingReqWriter.bytes());

  const err = sent.find(s => s.id === 2344);
  assert.ok(err, "Must send packet 2344 on missing voice");
  assert.equal(err.buf.readUInt32BE(0), 99999);
  assert.equal(err.buf.readUInt8(4), 1);
});

test("Voice Chat System: Codec packet validations for 2320, 2321, 2322", () => {
  // Packet 2320
  const valid2320 = new Writer().u32(1).u8(0).str("test").u16(1000).u32(50).bytes();
  assert.doesNotThrow(() => validate(2320, valid2320));
  assert.throws(() => validate(2320, valid2320.subarray(0, valid2320.length - 2)), /voice upload init length/);

  // Packet 2321
  const valid2321 = new Writer().u32(1).u32(0).raw(Buffer.alloc(10)).bytes();
  assert.doesNotThrow(() => validate(2321, valid2321));
  assert.throws(() => validate(2321, Buffer.alloc(6)), /voice upload chunk length/);

  // Packet 2322
  const valid2322 = new Writer().u32(1234).bytes();
  assert.doesNotThrow(() => validate(2322, valid2322));
  assert.throws(() => validate(2322, Buffer.alloc(3)), /voice download req length/);
});
