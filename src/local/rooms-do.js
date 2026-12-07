// src/local/rooms-do.js — In-process ChannelRoom Durable Object shim + RFC 6455 WebSocket upgrade
import crypto from "node:crypto";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_SOCKETS_PER_ROOM = 2000;
const MAX_INBOUND_FRAME_BYTES = 64 * 1024;

function encodeWsFrame(opcode, payloadBuf) {
  const data = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf || ""), "utf8");
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

class LocalRoomSocket {
  constructor(socket, onClose, userId = "") {
    this.socket = socket;
    this.closed = false;
    this._onClose = onClose;
    this.userId = userId ? String(userId) : "";
  }

  send(text) {
    if (this.closed || this.socket.destroyed || !this.socket.writable) return;
    this.socket.write(encodeWsFrame(0x1, Buffer.from(String(text), "utf8")));
  }

  sendPong(payload) {
    if (this.closed || this.socket.destroyed || !this.socket.writable) return;
    this.socket.write(encodeWsFrame(0xA, payload || Buffer.alloc(0)));
  }

  close(code = 1000, reason = "") {
    if (this.closed) return;
    this.closed = true;
    try {
      if (!this.socket.destroyed && this.socket.writable) {
        const reasonBuf = Buffer.from(String(reason || "").slice(0, 120), "utf8");
        const body = Buffer.allocUnsafe(2 + reasonBuf.length);
        body.writeUInt16BE(code, 0);
        reasonBuf.copy(body, 2);
        this.socket.end(encodeWsFrame(0x8, body));
      }
    } catch {
      try {
        this.socket.destroy();
      } catch {
      }
    }
    this._onClose(this);
  }
}

export function createLocalRooms() {
  const rooms = new Map();

  function getOrCreateRoom(name) {
    const key = String(name);
    let room = rooms.get(key);
    if (!room) {
      room = {
        name: key,
        sockets: new Set()
      };
      rooms.set(key, room);
    }
    return room;
  }

  function attachWebSocket(room, nodeReq, socket, head, { userId = "" } = {}) {
    if (room.sockets.size >= MAX_SOCKETS_PER_ROOM) {
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\nroom full");
      socket.destroy();
      return;
    }

    const secKey = nodeReq && nodeReq.headers ? nodeReq.headers["sec-websocket-key"] : "";
    if (!secKey || typeof secKey !== "string") {
      socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\nMissing Sec-WebSocket-Key");
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash("sha1")
      .update(secKey.trim() + WS_GUID)
      .digest("base64");

    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${acceptKey}`,
        "",
        ""
      ].join("\r\n")
    );

    const client = new LocalRoomSocket(
      socket,
      (ws) => {
        room.sockets.delete(ws);
      },
      userId
    );
    room.sockets.add(client);

    let rxBuf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
    let fragChunks = [];
    let fragBytes = 0;
    let fragOpcode = null;

    const cleanup = () => {
      client.closed = true;
      fragChunks = [];
      fragBytes = 0;
      fragOpcode = null;
      room.sockets.delete(client);
    };
    socket.on("close", cleanup);
    socket.on("error", cleanup);

    const processBuffer = () => {
      while (rxBuf.length >= 2) {
        const b0 = rxBuf[0];
        const b1 = rxBuf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (!masked) {
          client.close(1002, "Client frames must be masked");
          return;
        }
        if (payloadLen === 126) {
          if (rxBuf.length < 4) return;
          payloadLen = rxBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (rxBuf.length < 10) return;
          const bigLen = rxBuf.readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_INBOUND_FRAME_BYTES)) {
            client.close(1009, "Frame too large");
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        if (payloadLen > MAX_INBOUND_FRAME_BYTES) {
          client.close(1009, "Frame too large");
          return;
        }

        const totalFrameBytes = offset + 4 + payloadLen;
        if (rxBuf.length < totalFrameBytes) return;

        const maskKey = rxBuf.subarray(offset, offset + 4);
        const maskedPayload = rxBuf.subarray(offset + 4, totalFrameBytes);
        const payload = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = maskedPayload[i] ^ maskKey[i % 4];
        }
        rxBuf = rxBuf.subarray(totalFrameBytes);

        if (opcode === 0x8) {
          const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
          client.close(code, "closing");
          return;
        }
        if (opcode === 0x9) {
          client.sendPong(payload);
          continue;
        }
        if (opcode === 0xA) {
          continue;
        }

        if (opcode === 0x1 || opcode === 0x2) {
          if (fin) {
            fragChunks = [];
            fragBytes = 0;
            fragOpcode = null;
            if (opcode === 0x1 && payload.toString("utf8") === "ping") {
              client.send("pong");
            }
          } else {
            fragOpcode = opcode;
            fragChunks = [payload];
            fragBytes = payload.length;
          }
        } else if (opcode === 0x0 && fragOpcode !== null) {
          fragBytes += payload.length;
          if (fragBytes > MAX_INBOUND_FRAME_BYTES) {
            fragChunks = [];
            fragBytes = 0;
            fragOpcode = null;
            client.close(1009, "Message too large");
            return;
          }
          fragChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragChunks);
            if (fragOpcode === 0x1 && full.toString("utf8") === "ping") {
              client.send("pong");
            }
            fragChunks = [];
            fragBytes = 0;
            fragOpcode = null;
          }
        }
      }
    };

    socket.on("data", (chunk) => {
      if (client.closed) return;
      rxBuf = rxBuf.length ? Buffer.concat([rxBuf, chunk]) : chunk;
      processBuffer();
    });

    if (rxBuf.length > 0) {
      processBuffer();
    }
  }

  return {
    idFromName(name) {
      const s = String(name);
      return { name: s, toString: () => s };
    },
    get(id) {
      const roomName = id && typeof id === "object" ? String(id.name || id.toString()) : String(id);
      const room = getOrCreateRoom(roomName);
      return {
        async fetch(input, init) {
          const req = input instanceof Request ? input : new Request(input, init);
          const url = new URL(req.url);
          if ((req.headers.get("upgrade") || "").toLowerCase() === "websocket") {
            if (room.sockets.size >= MAX_SOCKETS_PER_ROOM) {
              return new Response("room full", { status: 503 });
            }
            const userId = (req.headers.get("x-openaw-user-id") || "").trim();
            // Return plain descriptor to avoid Node 22 Undici `new Response(null, { status: 101 })` RangeError
            return {
              status: 101,
              headers: new Headers(),
              webSocket: {
                accept(nodeReq, socket, head) {
                  attachWebSocket(room, nodeReq, socket, head, { userId });
                }
              }
            };
          }
          if (url.pathname === "/broadcast" && req.method === "POST") {
            const msg = await req.text();
            for (const ws of room.sockets) {
              try {
                ws.send(msg);
              } catch {
              }
            }
            return new Response(null, { status: 204 });
          }
          if ((url.pathname === "/evict" || url.pathname === "/disconnect") && req.method === "POST") {
            let body = {};
            try {
              body = await req.json();
            } catch {
              body = {};
            }
            const evictAll = Boolean(body && body.all);
            const evictSet = new Set(Array.isArray(body && body.userIds) ? body.userIds.map((x) => String(x || "")) : []);
            const hasKeep = Array.isArray(body && body.keepUserIds);
            const keepSet = hasKeep ? new Set(body.keepUserIds.map((x) => String(x || "")).filter(Boolean)) : null;
            let closed = 0;
            for (const ws of [...room.sockets]) {
              const uid = ws.userId ? String(ws.userId) : "";
              let shouldClose = false;
              if (evictAll) {
                shouldClose = true;
              } else if (keepSet) {
                shouldClose = !uid || !keepSet.has(uid);
              } else if (evictSet.size > 0) {
                shouldClose = Boolean(uid && evictSet.has(uid));
              }
              if (shouldClose) {
                ws.close(4003, "access_revoked");
                closed++;
              }
            }
            return new Response(JSON.stringify({ ok: true, closed }), {
              status: 200,
              headers: { "content-type": "application/json" }
            });
          }
          return new Response("not found", { status: 404 });
        }
      };
    },
    _roomCount() {
      return rooms.size;
    },
    _socketCount(name) {
      const r = rooms.get(String(name));
      return r ? r.sockets.size : 0;
    },
    closeAll() {
      for (const room of rooms.values()) {
        for (const ws of [...room.sockets]) {
          ws.close(1001, "Server shutting down");
        }
      }
    }
  };
}
