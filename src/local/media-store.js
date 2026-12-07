// src/local/media-store.js — Local filesystem media blob storage with canonical path containment
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SAFE_STORAGE_KEY_RE = /^[a-f0-9]{2}\/[A-Za-z0-9_-]{4,120}\.[a-z0-9]{2,8}$/;

export function createLocalMediaStore(mediaDir) {
  fs.mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
  const rootReal = fs.realpathSync(mediaDir);

  function assertInsideRoot(p) {
    if (p !== rootReal && !p.startsWith(rootReal + path.sep)) {
      throw new Error("Path escapes media store root");
    }
  }

  function safeResolveKey(storageKey) {
    if (typeof storageKey !== "string" || !storageKey) {
      throw new Error("Invalid media storage key");
    }
    if (storageKey.includes("\0") || storageKey.includes("\\") || storageKey.includes("..") || storageKey.startsWith("/")) {
      throw new Error("Unsafe media storage key");
    }
    if (!SAFE_STORAGE_KEY_RE.test(storageKey)) {
      throw new Error("Malformed media storage key");
    }
    const resolved = path.resolve(rootReal, storageKey);
    if (!resolved.startsWith(rootReal + path.sep)) {
      throw new Error("Media storage key escaped root");
    }
    const parent = path.dirname(resolved);
    if (fs.existsSync(parent)) {
      assertInsideRoot(fs.realpathSync(parent));
    }
    if (fs.existsSync(resolved)) {
      assertInsideRoot(fs.realpathSync(resolved));
    }
    return resolved;
  }

  return {
    root: rootReal,

    async stat(storageKey) {
      const dest = safeResolveKey(storageKey);
      let st;
      try {
        st = fs.statSync(dest);
      } catch (err) {
        if (err && err.code === "ENOENT") return null;
        throw err;
      }
      if (!st.isFile()) return null;
      assertInsideRoot(fs.realpathSync(dest));
      return { size: st.size };
    },

    async put(storageKey, data) {
      const dest = safeResolveKey(storageKey);
      const bytes =
        data instanceof Uint8Array
          ? data
          : data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : Buffer.from(data);
      const parent = path.dirname(dest);
      fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
      assertInsideRoot(fs.realpathSync(parent));

      const tmp = `${dest}.tmp.${crypto.randomBytes(6).toString("hex")}`;
      try {
        fs.writeFileSync(tmp, bytes, { mode: 0o600 });
        fs.renameSync(tmp, dest);
      } catch (err) {
        try {
          fs.unlinkSync(tmp);
        } catch {
        }
        throw err;
      }
      return { key: storageKey, size_bytes: bytes.byteLength };
    },

    async get(storageKey, { start, end } = {}) {
      const dest = safeResolveKey(storageKey);
      let st;
      try {
        st = fs.statSync(dest);
      } catch (err) {
        if (err && err.code === "ENOENT") return null;
        throw err;
      }
      if (!st.isFile()) return null;
      assertInsideRoot(fs.realpathSync(dest));
      const size = st.size;

      if (start !== undefined && end !== undefined) {
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= size) {
          throw new Error("Invalid byte range");
        }
        const len = end - start + 1;
        const buf = Buffer.allocUnsafe(len);
        const fd = fs.openSync(dest, "r");
        try {
          let offset = 0;
          while (offset < len) {
            const read = fs.readSync(fd, buf, offset, len - offset, start + offset);
            if (read <= 0) break;
            offset += read;
          }
          return {
            size,
            bytes: new Uint8Array(buf.buffer, buf.byteOffset, offset)
          };
        } finally {
          fs.closeSync(fd);
        }
      }

      const buf = fs.readFileSync(dest);
      return {
        size,
        bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
      };
    },

    async delete(storageKey) {
      const dest = safeResolveKey(storageKey);
      try {
        fs.unlinkSync(dest);
      } catch (err) {
        if (!err || err.code !== "ENOENT") throw err;
      }
      return true;
    }
  };
}
