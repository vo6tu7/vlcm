// Voice Chat System (Packets 2320, 2321, 2322, 2340, 2341, 2342, 2343, 2344)
// Coordinates client audio recording, upload chunks, broadcast, and streaming download.

module.exports = function createVoice({ send, clients, roles, scenes, getTeamPeers, getGuildPeers }) {
  let nextVoiceId = 1;
  const voices = new Map(); // voiceId -> voiceRecord
  const inFlightUploads = new Map(); // nonce -> inFlightUpload
  const maxVoices = 500;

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
    if (p + targetLen + 6 > b.length) return;
    const target = b.toString('utf8', p, p + targetLen); p += targetLen;
    const durMs = b.readUInt16BE(p); p += 2;
    const size = b.readUInt32BE(p); p += 4;

    // Validate size and channel (0=world, 1=current, 2=whisper, 3=team, 4=guild)
    if (size <= 0 || size > 256 * 1024 || channel > 4) {
      // Packet 2341 status: 3 = badData
      send(ws, 2341, w => w.u32(nonce).u8(3).u32(0));
      return;
    }

    const prev = inFlightUploads.get(nonce);
    if (prev?.timer) clearTimeout(prev.timer);

    const upload = {
      nonce,
      senderId: ws.role.id,
      senderName: ws.role.name,
      senderScene: ws.role.scene,
      channel,
      target,
      durMs,
      size,
      buffer: Buffer.alloc(size),
      receivedBytes: 0,
      timer: setTimeout(() => {
        inFlightUploads.delete(nonce);
      }, 30000)
    };
    inFlightUploads.set(nonce, upload);
  }

  function handleUploadChunk(ws, b) {
    // Packet 2321: C.VoiceUploadChunk (0x911)
    // Layout: u32(nonce), u32(offset), [chunk bytes]
    if (b.length < 8) return;
    const nonce = b.readUInt32BE(0);
    const offset = b.readUInt32BE(4);
    const chunk = b.subarray(8);

    const upload = inFlightUploads.get(nonce);
    if (!upload || upload.senderId !== ws.role?.id) return;

    if (offset + chunk.length > upload.size) {
      clearTimeout(upload.timer);
      inFlightUploads.delete(nonce);
      // Status 3 = badData
      send(ws, 2341, w => w.u32(nonce).u8(3).u32(0));
      return;
    }

    chunk.copy(upload.buffer, offset);
    upload.receivedBytes += chunk.length;

    if (upload.receivedBytes >= upload.size) {
      clearTimeout(upload.timer);
      inFlightUploads.delete(nonce);

      const voiceId = nextVoiceId++;
      if (nextVoiceId > 0x7ffffffe) nextVoiceId = 1;

      const voiceRecord = {
        id: voiceId,
        senderId: upload.senderId,
        senderName: upload.senderName,
        senderScene: upload.senderScene,
        channel: upload.channel,
        target: upload.target,
        durMs: upload.durMs,
        size: upload.size,
        data: upload.buffer,
        createdAt: Date.now()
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
      const targetPeer = [...clients].find(p => p.ready && p.role?.name === target);
      if (targetPeer?.role) {
        toRoleId = targetPeer.role.id;
        toRoleName = targetPeer.role.name;
        recipients.add(targetPeer);
      } else {
        const targetRole = roles?.()?.find(r => r.name === target);
        if (targetRole) {
          toRoleId = targetRole.id;
          toRoleName = targetRole.name;
        } else {
          toRoleName = target || "";
        }
      }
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
    if (b.length < 4) return;
    const voiceId = b.readUInt32BE(0);
    const voice = voices.get(voiceId);
    if (!voice) {
      // Packet 2344: S.VoiceError (reason: 1 = expired)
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
    if (!ws.role) return false;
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
    voices,
    inFlightUploads
  };
};
