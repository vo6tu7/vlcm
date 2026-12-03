const { test } = require('node:test');
const assert = require('node:assert/strict');
const createVoice = require('../src/gameplay/voice.cjs');
const { Writer } = require('../src/network/codec.cjs');

// Recordings live in memory. Without a TTL they would sit there until 500 newer
// ones pushed them out, holding up to 128 MB of audio nobody can replay.
function setup() {
  const sent = [];
  const a = { ready: true, role: { id: 180001, name: 'Speaker', scene: 20001 } };
  const clients = new Set([a]);
  const voice = createVoice({
    clients, roles: () => [a.role], getTeamPeers: () => [a], getGuildPeers: () => [a],
    send(ws, id, build) { const w = new Writer(); build(w); sent.push({ ws, id, body: w.bytes() }); },
  });
  const packet = (id, build) => { const w = new Writer(); build(w); return w.bytes(); };
  const upload = (nonce, data) => {
    voice.handle(a, 2320, packet(2320, w => w.u32(nonce).u8(0).str('').u16(1000).u32(data.length)));
    voice.handle(a, 2321, packet(2321, w => w.u32(nonce).u32(0).raw(data)));
    const ack = sent.filter(p => p.id === 2341).at(-1);
    assert.ok(ack, 'upload acknowledged');
    return ack.body.readUInt32BE(5);
  };
  return { voice, a, sent, upload };
}

test('voice recordings carry an expiry and are swept after it', () => {
  const s = setup();
  const id = s.upload(1, Buffer.from('abcdefgh'));
  const record = s.voice.voices.get(id);
  assert.ok(record);
  assert.ok(record.expiresAt > Date.now(), 'a fresh recording has a future expiry');
  assert.equal(s.voice.voices.size, 1);

  // Nothing is removed before the expiry.
  s.voice.sweep();
  assert.equal(s.voice.voices.size, 1);

  record.expiresAt = Date.now() - 1;
  s.voice.sweep();
  assert.equal(s.voice.voices.size, 0, 'expired recordings are released');

  // A newer recording is untouched by the sweep.
  const fresh = s.upload(2, Buffer.from('12345678'));
  s.voice.sweep();
  assert.equal(s.voice.voices.has(fresh), true);
  s.voice.close();
});

test('a closed voice module stops its sweeper', () => {
  const s = setup();
  s.upload(1, Buffer.from('abcdefgh'));
  s.voice.close();
  assert.equal(s.voice.voices.size, 0, 'close releases the buffered audio');
});
