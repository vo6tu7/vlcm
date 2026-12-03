'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const createVoice = require('../src/gameplay/voice.cjs');
const { Writer } = require('../src/network/codec.cjs');

const FILE_LIMIT = 256 * 1024;
const SESSION_LIMIT = 5 * 1024 * 1024;
function setup(t, { clock = false } = {}) {
  if (clock) t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1700000000000 });
  const a = { ready: true, role: { id: 1001, name: 'Sender', scene: 20001 } };
  const b = { ready: true, role: { id: 1002, name: 'Recipient', scene: 20001 } };
  const c = { ready: true, role: { id: 1003, name: 'Outsider', scene: 20002 } };
  const clients = new Set([a, b, c]), packets = [];
  const voice = createVoice({ clients, roles: () => [...clients].map(ws => ws.role),
    getTeamPeers: () => [a, b], getGuildPeers: () => [a, b],
    send(ws, id, build) {
      const w = new Writer(); build(w); packets.push({ ws, id, body: w.bytes() });
    },
  });
  t.after(() => {
    voice.close?.();
    // Old production has no close hook and a flat map; the fixed version uses
    // socket-owned maps. Clean both shapes so RED repro does not wait 30 sec.
    const cleanup = value => {
      if (value instanceof Map) { for (const child of value.values()) cleanup(child); }
      else if (value?.timer) clearTimeout(value.timer);
    };
    cleanup(voice.inFlightUploads);
  });
  function request(ws, id, build) {
    const w = new Writer(); build(w); const start = packets.length;
    assert.equal(voice.handle(ws, id, w.bytes()), true);
    return packets.slice(start);
  }
  const init = (ws, nonce, { channel = 0, target = '', size = 8, durMs = 1000 } = {}) =>
    request(ws, 2320, w => w.u32(nonce).u8(channel).str(target).u16(durMs).u32(size));
  const chunk = (ws, nonce, offset, data) =>
    request(ws, 2321, w => w.u32(nonce).u32(offset).raw(data));
  const download = (ws, id) => request(ws, 2322, w => w.u32(id));
  const ack = events => events.findLast(p => p.id === 2341);
  const accepted = events => !events.some(p => p.id === 2341 && p.body[4] !== 0);
  function complete(ws, nonce, data = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]), options = {}) {
    assert.equal(accepted(init(ws, nonce, { ...options, size: data.length })), true, 'upload init accepted');
    const events = chunk(ws, nonce, 0, data), result = ack(events);
    assert.ok(result, 'upload completes with acknowledgement'); assert.equal(result.body[4], 0);
    return result.body.readUInt32BE(5);
  }
  const rejected = events => {
    const result = ack(events); assert.ok(result, 'rejected init returns 2341');
    assert.notEqual(result.body[4], 0); assert.equal(result.body.readUInt32BE(5), 0);
  };
  return { a, b, c, clients, voice, packets, init, chunk, download, ack, accepted, complete, rejected,
    tick: ms => t.mock.timers.tick(ms),
  };
}
function downloaded(events) {
  const chunks = events.filter(p => p.id === 2343);
  chunks.sort((a, b) => a.body.readUInt32BE(8) - b.body.readUInt32BE(8));
  return Buffer.concat(chunks.map(p => p.body.subarray(12)));
}
function denied(events, voiceId) {
  assert.equal(events.some(p => p.id === 2343), false, 'denied download cannot contain audio bytes');
  const error = events.find(p => p.id === 2344); assert.ok(error, 'denied download returns VoiceError');
  assert.equal(error.body.readUInt32BE(0), voiceId); assert.equal(error.body[4], 1);
}
function fillCompleted(s, ws, count, firstNonce = 1) {
  const audio = Buffer.alloc(FILE_LIMIT, 0x42);
  for (let i = 0; i < count; i++) {
    if (i && i % 10 === 0) s.tick(60001);
    s.complete(ws, firstNonce + i, audio);
  }
}

test('voice security: whisper stores recipient ID and only that recipient can download', t => {
  const s = setup(t), audio = Buffer.from('private voice');
  const id = s.complete(s.a, 1, audio, { channel: 2, target: s.b.role.name });
  assert.equal(s.voice.voices.get(id).recipientId, s.b.role.id);
  denied(s.download(s.c, id), id);
  denied(s.download(s.a, id), id, 'strict recipient-only policy also denies the sender');
  assert.deepEqual(downloaded(s.download(s.b, id)), audio);
});

test('voice security: world recordings stay public, team recordings do not', t => {
  const s = setup(t), audio = Buffer.from('public voice');
  // World: every ready client received the message, so every client may fetch it.
  const worldId = s.complete(s.a, 1, audio, { channel: 0 });
  assert.deepEqual(downloaded(s.download(s.c, worldId)), audio);
  assert.deepEqual(downloaded(s.download(s.a, worldId)), audio);
  // Team: only the peers that actually received the broadcast keep access.
  const teamId = s.complete(s.a, 2, audio, { channel: 3 });
  assert.deepEqual(downloaded(s.download(s.b, teamId)), audio);
  denied(s.download(s.c, teamId), teamId);
});

test('voice security: whisper permission stays tied to recipient ID after rename', t => {
  const s = setup(t), id = s.complete(s.a, 1, Buffer.from('secret'), { channel: 2, target: s.b.role.name });
  s.b.role.name = 'Renamed'; s.c.role.name = 'Recipient';
  assert.deepEqual(downloaded(s.download(s.b, id)), Buffer.from('secret'));
  denied(s.download(s.c, id), id);
});

test('voice security: two sockets can upload the same nonce independently', t => {
  const s = setup(t), first = Buffer.from('abcdefgh'), second = Buffer.from('12345678');
  s.init(s.a, 123); s.init(s.b, 123);
  const a = s.ack(s.chunk(s.a, 123, 0, first));
  assert.ok(a, 'second socket init must not replace the first socket upload'); assert.equal(a.body[4], 0);
  const b = s.ack(s.chunk(s.b, 123, 0, second)); assert.ok(b); assert.equal(b.body[4], 0);
  assert.notEqual(a.body.readUInt32BE(5), b.body.readUInt32BE(5));
  assert.deepEqual(downloaded(s.download(s.c, a.body.readUInt32BE(5))), first);
  assert.deepEqual(downloaded(s.download(s.c, b.body.readUInt32BE(5))), second);
});

test('voice security: nonce ownership uses the socket even when role IDs match', t => {
  const s = setup(t), replacement = { ready: true, role: { ...s.a.role } };
  s.clients.add(replacement); s.init(s.a, 123); s.init(replacement, 123);
  const first = s.ack(s.chunk(s.a, 123, 0, Buffer.from('abcdefgh')));
  assert.ok(first); assert.equal(first.body[4], 0);
  const second = s.ack(s.chunk(replacement, 123, 0, Buffer.from('12345678')));
  assert.ok(second, 'same-role second socket must retain its own upload'); assert.equal(second.body[4], 0);
  assert.notEqual(first.body.readUInt32BE(5), second.body.readUInt32BE(5));
});

test('voice security: duplicate chunks count unique bytes and cannot finish a partial upload', t => {
  const s = setup(t); s.init(s.a, 1);
  s.chunk(s.a, 1, 0, Buffer.from('abcd'));
  assert.equal(s.ack(s.chunk(s.a, 1, 0, Buffer.from('abcd'))), undefined, 'duplicate 4 bytes leave the other half incomplete');
  const result = s.ack(s.chunk(s.a, 1, 4, Buffer.from('efgh'))); assert.ok(result); assert.equal(result.body[4], 0);
  assert.deepEqual(downloaded(s.download(s.c, result.body.readUInt32BE(5))), Buffer.from('abcdefgh'));
});

test('voice security: overlapping and out-of-order chunks complete only after every byte arrives', t => {
  const s = setup(t); s.init(s.a, 1);
  s.chunk(s.a, 1, 4, Buffer.from('efgh'));
  assert.equal(s.ack(s.chunk(s.a, 1, 2, Buffer.from('cdef'))), undefined, 'overlap cannot compensate for missing bytes 0..1');
  const result = s.ack(s.chunk(s.a, 1, 0, Buffer.from('ab'))); assert.ok(result); assert.equal(result.body[4], 0);
  assert.deepEqual(downloaded(s.download(s.c, result.body.readUInt32BE(5))), Buffer.from('abcdefgh'));
});

test('voice security: preserves 256 KiB file limit and rejects oversized files before allocation', t => {
  const s = setup(t), alloc = Buffer.alloc, largeAllocations = [];
  t.mock.method(Buffer, 'alloc', (size, ...args) => {
    if (size > FILE_LIMIT) largeAllocations.push(size);
    return alloc(size, ...args);
  });
  assert.equal(s.accepted(s.init(s.a, 1, { size: FILE_LIMIT })), true);
  s.rejected(s.init(s.a, 2, { size: FILE_LIMIT + 1 }));
  s.rejected(s.init(s.a, 3, { size: 500 * 1024 + 1 }));
  assert.deepEqual(largeAllocations, []);
  const result = s.ack(s.chunk(s.a, 1, 0, alloc(FILE_LIMIT, 0x33)));
  assert.ok(result); assert.equal(result.body[4], 0);
});

test('voice security: ten accepted init requests per minute then reset after sixty seconds', t => {
  const s = setup(t, { clock: true });
  for (let nonce = 1; nonce <= 10; nonce++) assert.equal(s.accepted(s.init(s.a, nonce)), true);
  s.rejected(s.init(s.a, 11));
  assert.equal(s.accepted(s.init(s.b, 11)), true, 'another socket has an independent request limit');
  s.tick(60001);
  assert.equal(s.accepted(s.init(s.a, 12)), true);
  const result = s.ack(s.chunk(s.a, 12, 0, Buffer.from('abcdefgh'))); assert.ok(result); assert.equal(result.body[4], 0);
});

test('voice security: completed plus pending upload bytes cannot exceed five MiB per socket', t => {
  const s = setup(t, { clock: true }); fillCompleted(s, s.a, 19); s.tick(60001);
  assert.equal(19 * FILE_LIMIT, SESSION_LIMIT - FILE_LIMIT);
  assert.equal(s.accepted(s.init(s.a, 100, { size: FILE_LIMIT })), true, 'last available slot reserves the remaining bytes');
  const alloc = Buffer.alloc; let fileAllocations = 0;
  t.mock.method(Buffer, 'alloc', (size, ...args) => {
    if (size === FILE_LIMIT) fileAllocations++;
    return alloc(size, ...args);
  });
  s.rejected(s.init(s.a, 101, { size: FILE_LIMIT }));
  assert.equal(fileAllocations, 0, 'quota rejection happens before allocating an audio buffer');
  assert.equal(s.accepted(s.init(s.b, 101, { size: FILE_LIMIT })), true, 'quota is independent for another socket');
});

test('voice security: completed bytes remain charged after a minute and cannot be reused', t => {
  const s = setup(t, { clock: true }); fillCompleted(s, s.a, 20); s.tick(60001);
  s.rejected(s.init(s.a, 100, { size: 1 }));
  assert.equal(s.accepted(s.init(s.b, 100, { size: FILE_LIMIT })), true);
});

test('voice security: timeout releases pending reservation without releasing completed bytes', t => {
  const s = setup(t, { clock: true }); fillCompleted(s, s.a, 19); s.tick(60001);
  assert.equal(s.accepted(s.init(s.a, 100, { size: FILE_LIMIT })), true);
  s.tick(30001);
  assert.equal(s.accepted(s.init(s.a, 101, { size: FILE_LIMIT })), true, 'expired pending upload frees the remaining slot');
  s.rejected(s.init(s.a, 102, { size: 1 }));
});

test('voice security: disconnect clears only that socket uploads and prevents stale chunk completion', t => {
  const s = setup(t); s.init(s.a, 123); s.init(s.b, 123);
  assert.equal(typeof s.voice.onDisconnect, 'function', 'voice exposes disconnect cleanup');
  s.voice.onDisconnect(s.a); s.clients.delete(s.a);
  assert.equal(s.ack(s.chunk(s.a, 123, 0, Buffer.from('abcdefgh'))), undefined);
  const b = s.ack(s.chunk(s.b, 123, 0, Buffer.from('12345678')));
  assert.ok(b, 'disconnect does not clear another socket with the same nonce'); assert.equal(b.body[4], 0);
});

test('voice security: cache eviction cannot refund completed session quota', t => {
  const s = setup(t, { clock: true }); fillCompleted(s, s.a, 20); s.tick(60001);
  for (let index = 0; index < 501; index++) {
    if (index && index % 10 === 0) s.tick(60001);
    s.complete(s.b, 1000 + index, Buffer.from([index & 255]));
  }
  assert.ok(s.voice.voices.size <= 500);
  s.rejected(s.init(s.a, 5000, { size: 1 }));
});
