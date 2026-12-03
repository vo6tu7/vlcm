// Voice Chat System (Packets 2320, 2321, 2322, 2340, 2341, 2342, 2343, 2344)
// Coordinates client audio recording, upload chunks, broadcast, and streaming download.

const MAX_FILE_BYTES = 256 * 1024;
const MAX_SESSION_BYTES = 5 * 1024 * 1024;
const MAX_FILES_PER_MINUTE = 10;
const UPLOAD_TIMEOUT_MS = 30000;
const VOICE_TTL_MS = 10 * 60 * 1000;

module.exports = function createVoice({ send, clients, roles, scenes, getTeamPeers, getGuildPeers }) {
  let nextVoiceId = 1;
  const voices = new Map(); // voiceId -> voiceRecord
  const inFlightUploads = new Map(); // WebSocket -> Map(nonce -> upload)
  const connections = new WeakMap();
  const disconnected = new WeakSet();
  const maxVoices = 500;
  let closed = false;

  function state(ws) {
    if (!connections.has(ws)) connections.set(ws, { completedBytes: 0, reservedBytes: 0, starts: [] });
    return connections.get(ws);
  }
  function badUpload(ws, nonce) {
    send(ws, 2341, w => w.u32(nonce).u8(3).u32(0));
  }
  function removeUpload(ws, nonce, expected) {
    const uploads = inFlightUploads.get(ws), upload = uploads?.get(nonce);
    if (!upload || (expected && expected !== upload)) return;
    clearTimeout(upload.timer);
    uploads.delete(nonce);
    if (!uploads.size) inFlightUploads.delete(ws);
    const budget = connections.get(ws);
    if (budget) budget.reservedBytes -= upload.size;
    return upload;
  }
  function onDisconnect(ws) {
    disconnected.add(ws);
    const uploads = inFlightUploads.get(ws);
    if (uploads) for (const nonce of uploads.keys()) removeUpload(ws, nonce);
    connections.delete(ws);
  }
  function close() {
    closed = true;
    clearInterval(sweeper);
    for (const ws of inFlightUploads.keys()) onDisconnect(ws);
    voices.clear();
  }

  // Recordings are kept in memory only. Without a TTL a busy server would hold
  // 500 × 256 KB forever; after ten minutes nobody can replay them anyway.
  function sweep() {
    const now = Date.now();
    for (const [id, voice] of voices) if ((voice.expiresAt || 0) <= now) voices.delete(id);
  }
  const sweeper = setInterval(sweep, 60000);
  sweeper.unref?.();

  function login(ws) {
    if (!ws.role) return;
    // Packet 2340: S.VoiceConfig (0x924)
    // Layout: u8(enabled), u16(maxMs), u16(minMs), u8(blockedCount), [u32(blockedId)...]
    const blocked = Array.isArray(ws.role.blacklist) ? ws.role.blacklist : [];
    send(ws, 2340, w => {
      w.u8(1)               // enabled: true
       .u16(15000)          // maxMs: 15,000 ms (15s)
       .u16(500)            // minMs: 500 ms (0.5s)
       .u8(blocked.length); // blockedCount
      for (const id of blocked) {
        w.u32(id);
      }
    });
  }

  function handleUploadInit(ws, b) {
    // Packet 2320: C.VoiceUploadInit (0x910)
    // Layout: u32(nonce), u8(channel), str(target), u16(durMs), u32(size)
    if (b.length < 13) return;
    let p = 0;
    const nonce = b.readUInt32BE(p); p += 4;
    const channel = b.readUInt8(p); p += 1;
    const targetLen = b.readUInt16BE(p); p += 2;
    if (p + targetLen + 6 !== b.length) return;
    const target = b.toString('utf8', p, p + targetLen); p += targetLen;
    const durMs = b.readUInt16BE(p); p += 2;
    const size = b.readUInt32BE(p); p += 4;

    // Validate size and channel (0=world, 1=current, 2=whisper, 3=team, 4=guild)
    if (size <= 0 || size > MAX_FILE_BYTES || channel > 4) {
      // Packet 2341 status: 3 = badData
      badUpload(ws, nonce);
      return;
    }

    // Resolve the recipient once: a later name change must not transfer access.
    const recipient = channel === 2 ? ([...clients].find(peer => peer.ready && peer.role?.name === target)?.role
      || roles?.()?.find(role => role.name === target)) : null;
    if (channel === 2 && !recipient?.id) { badUpload(ws, nonce); return; }

    const budget = state(ws), now = Date.now();
    budget.starts = budget.starts.filter(at => at > now - 60000);
    const prev = inFlightUploads.get(ws)?.get(nonce);
    if (budget.starts.length >= MAX_FILES_PER_MINUTE
      || budget.completedBytes + budget.reservedBytes - (prev?.size || 0) + size > MAX_SESSION_BYTES) {
      badUpload(ws, nonce); return;
    }

    const upload = {
      nonce,
      senderRole: ws.role,
      senderId: ws.role.id,
      senderName: ws.role.name,
      senderScene: ws.role.scene,
      channel,
      target,
      recipientId: recipient?.id,
      recipientName: recipient?.name,
      durMs,
      size,
      buffer: Buffer.alloc(size),
      // One bit per byte tracks coverage, including duplicate/overlapping chunks.
      received: new Uint8Array(Math.ceil(size / 8)),
      receivedBytes: 0,
      timer: null,
    };
    if (prev) removeUpload(ws, nonce, prev);
    if (!inFlightUploads.has(ws)) inFlightUploads.set(ws, new Map());
    inFlightUploads.get(ws).set(nonce, upload);
    budget.reservedBytes += size;
    budget.starts.push(now);
    upload.timer = setTimeout(() => removeUpload(ws, nonce, upload), UPLOAD_TIMEOUT_MS);
    upload.timer.unref?.();
  }

  function handleUploadChunk(ws, b) {
    // Packet 2321: C.VoiceUploadChunk (0x911)
    // Layout: u32(nonce), u32(offset), [chunk bytes]
    if (b.length < 8) return;
    const nonce = b.readUInt32BE(0);
    const offset = b.readUInt32BE(4);
    const chunk = b.subarray(8);

    const upload = inFlightUploads.get(ws)?.get(nonce);
    if (!upload || upload.senderRole !== ws.role || upload.senderId !== ws.role?.id) return;

    if (offset + chunk.length > upload.size) {
      removeUpload(ws, nonce, upload);
      // Status 3 = badData
      badUpload(ws, nonce);
      return;
    }

    chunk.copy(upload.buffer, offset);
    for (let i = offset; i < offset + chunk.length; i++) {
      const index = i >>> 3, bit = 1 << (i & 7);
      if (!(upload.received[index] & bit)) {
        upload.received[index] |= bit;
        upload.receivedBytes++;
      }
    }

    if (upload.receivedBytes === upload.size) {
      removeUpload(ws, nonce, upload);
      state(ws).completedBytes += upload.size;

      const voiceId = nextVoiceId++;
      if (nextVoiceId > 0x7ffffffe) nextVoiceId = 1;

      const voiceRecord = {
        id: voiceId,
        senderId: upload.senderId,
        senderName: upload.senderName,
        senderScene: upload.senderScene,
        channel: upload.channel,
        target: upload.target,
        recipientId: upload.recipientId,
        recipientName: upload.recipientName,
        durMs: upload.durMs,
        size: upload.size,
        data: upload.buffer,
        createdAt: Date.now(),
        expiresAt: Date.now() + VOICE_TTL_MS,
      };

      voices.set(voiceId, voiceRecord);
      if (voices.size > maxVoices) {
        const oldestKey = voices.keys().next().value;
        voices.delete(oldestKey);
      }

      // 1. Send Ack (packet 2341: S.VoiceUploadAck) to sender: status = 0 (success), voiceId
      send(ws, 2341, w => {
        w.u32(nonce)
         .u8(0)
         .u32(voiceId);
      });

      // 2. Broadcast Voice Message (packet 2342: S.VoiceMessage)
      broadcastVoiceMessage(ws, voiceRecord);
    }
  }

  function broadcastVoiceMessage(ws, voiceRecord) {
    const { id: voiceId, channel, target, durMs, size } = voiceRecord;
    let toRoleId = 0;
    let toRoleName = "";

    const recipients = new Set();
    // Always include sender so client chat creates the voice message bubble
    recipients.add(ws);

    if (channel === 0) {
      // World channel: all ready clients
      for (const peer of clients) {
        if (peer.ready) recipients.add(peer);
      }
    } else if (channel === 1) {
      // Near / Current scene channel
      for (const peer of clients) {
        if (peer.ready && peer.role?.scene === ws.role.scene) {
          recipients.add(peer);
        }
      }
    } else if (channel === 2) {
      // Whisper
      toRoleId = voiceRecord.recipientId;
      toRoleName = voiceRecord.recipientName;
      const targetPeer = [...clients].find(p => p.ready && p.role?.id === toRoleId);
      if (targetPeer) recipients.add(targetPeer);
    } else if (channel === 3) {
      // Team
      if (getTeamPeers) {
        for (const peer of getTeamPeers(ws)) recipients.add(peer);
      }
    } else if (channel === 4) {
      // Guild
      if (getGuildPeers) {
        for (const peer of getGuildPeers(ws)) recipients.add(peer);
      }
    }

    // Who may fetch these bytes later. Whisper keeps the original rule: only the
    // named recipient, not even the sender. Other channels keep the audience that
    // actually received the message, so guessing a sequential id gets nothing.
    const audience = new Set();
    if (channel === 2) {
      if (voiceRecord.recipientId) audience.add(voiceRecord.recipientId);
    } else {
      for (const peer of recipients) if (peer.role?.id) audience.add(peer.role.id);
    }
    voiceRecord.audience = audience;

    for (const peer of recipients) {
      send(peer, 2342, w => {
        w.u32(voiceId)
         .u8(channel)
         .u8(0) // flags: 0 (bit 0x1 is mute auto-play)
         .u32(ws.role.id)
         .str(ws.role.name)
         .u32(toRoleId)
         .str(toRoleName)
         .u16(durMs)
         .u32(size);
      });
    }
  }

  function handleDownloadReq(ws, b) {
    // Packet 2322: C.VoiceDownloadReq (0x912)
    // Layout: u32(voiceId)
    if (b.length !== 4) return;
    const voiceId = b.readUInt32BE(0);
    const voice = voices.get(voiceId);
    if (!voice || !voice.audience?.has(ws.role.id)) {
      // Keep the client layout: reason 1 denies access without disclosing existence.
      send(ws, 2344, w => {
        w.u32(voiceId)
         .u8(1);
      });
      return;
    }

    // Packet 2343: S.VoiceDownloadChunk (0x927)
    // Layout: u32(voiceId), u32(totalSize), u32(offset), [chunk bytes]
    const CHUNK_SIZE = 16384;
    const totalSize = voice.data.length;
    for (let offset = 0; offset < totalSize; offset += CHUNK_SIZE) {
      const slice = voice.data.subarray(offset, Math.min(offset + CHUNK_SIZE, totalSize));
      send(ws, 2343, w => {
        w.u32(voiceId)
         .u32(totalSize)
         .u32(offset)
         .raw(slice);
      });
    }
  }

  function handle(ws, id, b) {
    if (!ws?.role || ![2320, 2321, 2322].includes(id)) return false;
    if (closed || disconnected.has(ws) || !Buffer.isBuffer(b)) return true;
    if (id === 2320) {
      handleUploadInit(ws, b);
      return true;
    }
    if (id === 2321) {
      handleUploadChunk(ws, b);
      return true;
    }
    if (id === 2322) {
      handleDownloadReq(ws, b);
      return true;
    }
    return false;
  }

  return {
    login,
    handle,
    onDisconnect,
    close,
    sweep,
    voices,
    inFlightUploads
  };
};
