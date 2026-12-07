// src/local/crypto-secrets.js — CSPRNG secret bootstrap (0o600) + AES-256-GCM encryption
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SECRET_KEYS = [
  "SESSION_SECRET",
  "TOKEN_ENCRYPTION_KEY",
  "AITHER_SIDECAR_INTERNAL_SECRET",
  "AWNEST_VERIFY_SECRET"
];

function generateSecret() {
  return crypto.randomBytes(32).toString("base64url");
}

function deriveAesKey(masterSecret) {
  if (!masterSecret || typeof masterSecret !== "string" || masterSecret.length < 16) {
    throw new Error("Encryption secret must be at least 16 characters");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(masterSecret, "utf8"),
      Buffer.from("openaw-local-secrets-v1", "utf8"),
      Buffer.from("aes-256-gcm", "utf8"),
      32
    )
  );
}

export function loadOrCreateLocalSecrets(dataDir, envOverrides = process.env) {
  const resolvedDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(resolvedDir, 0o700);
  } catch {
  }

  const secretsPath = path.join(resolvedDir, ".secrets.json");
  let stored = {};
  let dirty = false;

  if (fs.existsSync(secretsPath)) {
    try {
      const raw = fs.readFileSync(secretsPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        stored = parsed;
      }
    } catch {
      throw new Error(`Failed to parse ${secretsPath}`);
    }
  } else {
    dirty = true;
  }

  const resolved = {};
  for (const key of SECRET_KEYS) {
    const existing = typeof stored[key] === "string" && stored[key].length >= 16 ? stored[key] : null;
    if (existing) {
      resolved[key] = existing;
    } else {
      const generated = generateSecret();
      stored[key] = generated;
      resolved[key] = generated;
      dirty = true;
    }
    const envVal = envOverrides && typeof envOverrides[key] === "string" ? envOverrides[key].trim() : "";
    if (envVal.length >= 16) {
      resolved[key] = envVal;
    }
  }

  if (dirty) {
    const tmpPath = path.join(resolvedDir, `.secrets.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
    fs.writeFileSync(tmpPath, JSON.stringify(stored, null, 2) + "\n", { mode: 0o600 });
    fs.chmodSync(tmpPath, 0o600);
    fs.renameSync(tmpPath, secretsPath);
  }
  try {
    fs.chmodSync(secretsPath, 0o600);
  } catch {
  }

  return { secretsPath, secrets: resolved };
}

export function encryptSecret(plaintext, masterSecret) {
  if (typeof plaintext !== "string" || !plaintext) {
    throw new Error("Plaintext must be a non-empty string");
  }
  const key = deriveAesKey(masterSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(encoded, masterSecret) {
  if (typeof encoded !== "string" || !encoded.startsWith("v1:")) {
    throw new Error("Unsupported encrypted secret format");
  }
  const body = encoded.slice(3);
  const parts = body.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted secret");
  }
  const iv = Buffer.from(parts[0], "base64url");
  const tag = Buffer.from(parts[1], "base64url");
  const ciphertext = Buffer.from(parts[2], "base64url");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Invalid encrypted secret parameters");
  }
  const key = deriveAesKey(masterSecret);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}
