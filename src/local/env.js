// src/local/env.js — Zero-cloud local Worker env & SELF_HOSTED_OFFLINE=1 outbound fetch guard
import path from "node:path";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
let activeGuard = null;

export function isLoopbackHost(hostname) {
  const h = String(hostname || "").trim().toLowerCase();
  return LOOPBACK_HOSTS.has(h);
}

export function installOfflineFetchGuard({ originalFetch = globalThis.fetch } = {}) {
  if (activeGuard) {
    return activeGuard;
  }
  const baseFetch = originalFetch;
  const guardedFetch = async function openawOfflineGuardedFetch(input, init) {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input && typeof input.url === "string"
            ? input.url
            : "";

    if (rawUrl) {
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch {
        throw new Error(`SELF_HOSTED_OFFLINE: blocked non-absolute fetch URL (${rawUrl})`);
      }
      if ((parsed.protocol === "http:" || parsed.protocol === "https:") && !isLoopbackHost(parsed.hostname)) {
        throw new Error(`SELF_HOSTED_OFFLINE: blocked outbound fetch to ${parsed.origin}`);
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error(`SELF_HOSTED_OFFLINE: blocked unsupported protocol ${parsed.protocol}`);
      }
    }
    return baseFetch.call(globalThis, input, init);
  };

  globalThis.fetch = guardedFetch;
  activeGuard = {
    originalFetch: baseFetch,
    guardedFetch,
    uninstall() {
      if (globalThis.fetch === guardedFetch) {
        globalThis.fetch = baseFetch;
      }
      activeGuard = null;
    }
  };
  return activeGuard;
}

export function uninstallOfflineFetchGuard() {
  if (activeGuard) {
    activeGuard.uninstall();
  }
}

export function buildLocalEnv({
  db,
  assets,
  rooms,
  limiters,
  secrets,
  dataDir,
  appOrigin,
  sidecarUrl,
  siteAdminLogins,
  mediaStore,
  processEnv = process.env
}) {
  const mediaDir = processEnv.MEDIA_DIR || path.join(dataDir, "media");
  const offline = processEnv.SELF_HOSTED_OFFLINE !== "0" ? "1" : "0";
  return {
    DB: db,
    ASSETS: assets,
    ROOMS: rooms,
    RL_WRITE: limiters.RL_WRITE,
    RL_AUTH: limiters.RL_AUTH,
    RL_MCP: limiters.RL_MCP,
    APP_ORIGIN: appOrigin,
    APP_VERSION: processEnv.APP_VERSION || "local-sovereign-1",
    NOINDEX: processEnv.NOINDEX || "1",
    SELF_HOSTED_OFFLINE: offline,
    MEDIA_DIR: mediaDir,
    MEDIA_STORE: mediaStore || null,
    SITE_ADMIN_LOGINS: String(siteAdminLogins ?? processEnv.SITE_ADMIN_LOGINS ?? ""),
    SESSION_SECRET: secrets.SESSION_SECRET,
    TOKEN_ENCRYPTION_KEY: secrets.TOKEN_ENCRYPTION_KEY,
    AITHER_SIDECAR_URL: sidecarUrl,
    AITHER_SIDECAR_INTERNAL_SECRET: secrets.AITHER_SIDECAR_INTERNAL_SECRET,
    AITHERIUM_OIDC_ISSUER: processEnv.AITHERIUM_OIDC_ISSUER || sidecarUrl,
    AITHERIUM_OIDC_CLIENT_ID: processEnv.AITHERIUM_OIDC_CLIENT_ID || "aionyn-openaw",
    AWNEST_VERIFY_SECRET: secrets.AWNEST_VERIFY_SECRET,
    AWNEST_VERIFY_PUBLIC_KEY: processEnv.AWNEST_VERIFY_PUBLIC_KEY || "",
    GITHUB_CLIENT_ID: processEnv.GITHUB_CLIENT_ID || "",
    GITHUB_CLIENT_SECRET: processEnv.GITHUB_CLIENT_SECRET || "",
    GITHUB_WEBHOOK_SECRET: processEnv.GITHUB_WEBHOOK_SECRET || "",
    GITHUB_PUBLIC_READ_TOKEN: processEnv.GITHUB_PUBLIC_READ_TOKEN || "",
    MIN_GITHUB_ACCOUNT_DAYS: processEnv.MIN_GITHUB_ACCOUNT_DAYS || "0",
    TURNSTILE_SITE_KEY: processEnv.TURNSTILE_SITE_KEY || "",
    TURNSTILE_SECRET: processEnv.TURNSTILE_SECRET || "",
    TURNSTILE_ACTION: processEnv.TURNSTILE_ACTION || "",
    API_ORIGIN: processEnv.API_ORIGIN || "",
    GATEWAY_ORIGIN: processEnv.GATEWAY_ORIGIN || "",
    WEIGHTS_ORIGIN: processEnv.WEIGHTS_ORIGIN || "",
    AWZEAL_RUNTIME: processEnv.AWZEAL_RUNTIME || "local-sovereign",
    AWZEAL_EDGE_URL: processEnv.AWZEAL_EDGE_URL || "",
    AWZEAL_EDGE_MODEL: processEnv.AWZEAL_EDGE_MODEL || "",
    AWZEAL_WORKER: processEnv.AWZEAL_WORKER || ""
  };
}
