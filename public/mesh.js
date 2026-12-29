(() => {
  const esc = (s) =>
    String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let capabilities = [];
  let devices = [];
  let grants = [];
  let lastAclText = "";
  let toastTimer = null;

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3400);
  }

  function setStatus(id, msg, isErr = false) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("is-err", isErr);
  }

  async function apiJson(path, opts = {}) {
    const method = String(opts.method || "GET").toUpperCase();
    const headers = { ...(opts.headers || {}) };
    if (method !== "GET" && method !== "HEAD" && !headers["X-OpenAW-CSRF"] && !headers["x-openaw-csrf"]) {
      headers["X-OpenAW-CSRF"] = "1";
    }
    if (opts.body && !headers["content-type"] && !headers["Content-Type"]) headers["content-type"] = "application/json";
    const res = await fetch(path, { credentials: "same-origin", ...opts, headers });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  // ── Mode B: Recipient Share Acceptance Page (/mesh/join/:token) ──
  const joinToken = document.body?.dataset?.meshJoinToken;
  if (joinToken) {
    const acceptBtn = document.getElementById("btn-accept-mesh-share");
    const box = document.getElementById("join-connect-box");
    if (acceptBtn) {
      acceptBtn.addEventListener("click", async () => {
        acceptBtn.disabled = true;
        setStatus("join-status", "Accepting scoped mesh grant…");
        const { ok, data } = await apiJson(`/api/mesh/shares/${encodeURIComponent(joinToken)}/accept`, {
          method: "POST",
          body: JSON.stringify({})
        });
        if (!ok) {
          setStatus("join-status", data?.error?.message || "Could not accept share link", true);
          acceptBtn.disabled = false;
          return;
        }
        setStatus("join-status", "Grant accepted. Connect commands unlocked below.");
        const guides = (data.connect_guides || [])
          .map((g) => `<div style="margin-bottom:10px"><div class="mini-head">${esc(g.title)}</div><pre class="code-box">${esc(g.command)}</pre></div>`)
          .join("");
        const devRows = (data.devices || [])
          .map((d) => `<div class="meta-pill">${esc(d.display_name || d.hostname)} · <code>${esc(d.mesh_ip || d.hostname)}</code></div>`)
          .join("");
        box.innerHTML = `
          <h2 class="section-label">1. Join AitherMesh (${esc(data.acl_tag)})</h2>
          <pre class="code-box">${esc(data.client_join_command)}</pre>
          <h2 class="section-label">2. Unlocked Devices</h2>
          <div class="cap-list">${devRows}</div>
          ${guides ? `<h2 class="section-label">3. Seamless Connect Commands</h2>${guides}` : ""}
        `;
        box.hidden = false;
      });
    }
    return;
  }

  // ── Mode A: Owner Mesh RBAC Console (/mesh) ──
  function renderCapChecks() {
    const el = document.getElementById("grant-cap-checks");
    if (!el) return;
    el.innerHTML = capabilities
      .map(
        (c) => `
      <label class="check-item">
        <input type="checkbox" name="capabilities" value="${esc(c.id)}" ${c.default_on ? "checked" : ""} />
        <span>
          <span class="check-title">${esc(c.label)}</span>
          <span class="check-sub">ports: ${esc((c.ports || []).join(", "))} · ${esc(c.summary)}</span>
        </span>
      </label>`
      )
      .join("");
  }

  function renderDevices() {
    const listEl = document.getElementById("devices-list");
    const checksEl = document.getElementById("grant-device-checks");
    if (!listEl || !checksEl) return;

    if (!devices.length) {
      listEl.innerHTML = `<p class="muted">No enrolled devices yet. Add your desktop &amp; laptop above.</p>`;
      checksEl.innerHTML = `<p class="muted">Add at least one device on the left to build a grant.</p>`;
      return;
    }

    listEl.innerHTML = devices
      .map(
        (d) => `
      <div class="device-row">
        <div class="device-row-main">
          <div class="device-name">${esc(d.display_name || d.hostname)} <span class="badge">${esc(d.device_class)}</span></div>
          <div class="device-meta">${esc(d.hostname)} · ${esc(d.mesh_ip || "pending IP")} · ${esc(d.mesh_server)}</div>
          ${d.hardware_summary ? `<div class="device-hw">${esc(d.hardware_summary)}</div>` : ""}
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-del-device="${esc(d.id)}">Remove</button>
      </div>`
      )
      .join("");

    checksEl.innerHTML = devices
      .map(
        (d) => `
      <label class="check-item">
        <input type="checkbox" name="device_ids" value="${esc(d.id)}" checked />
        <span>
          <span class="check-title">${esc(d.display_name || d.hostname)}</span>
          <span class="check-sub">${esc(d.hostname)} · ${esc(d.mesh_ip || "pending")} · ${esc(d.device_class)}</span>
        </span>
      </label>`
      )
      .join("");

    listEl.querySelectorAll("[data-del-device]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-device");
        const { ok, data } = await apiJson(`/api/mesh/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!ok) {
          showToast(data?.error?.message || "Failed to remove device");
          return;
        }
        showToast("Device archived");
        await refreshAll();
      });
    });
  }

  function openAclDrawer(grant, acl) {
    const drawer = document.getElementById("acl-drawer");
    const sub = document.getElementById("acl-drawer-sub");
    const jsonOut = document.getElementById("acl-json-out");
    const cmdsOut = document.getElementById("acl-cmds-out");
    if (!drawer || !jsonOut || !cmdsOut) return;

    lastAclText = JSON.stringify(acl.policy, null, 2);
    sub.textContent = `${grant.label} (${acl.acl_tag}) · ${acl.granted_devices.length} granted · ${acl.excluded_device_count} other owned device(s) explicitly denied`;
    jsonOut.textContent = lastAclText;

    const lines = [
      "# 1. Tag granted nodes on Headscale",
      ...(acl.apply_commands?.tag_nodes || []),
      "",
      "# 2. Mint scoped preauth key (expires 24h)",
      acl.apply_commands?.mint_preauth_key || "",
      "",
      "# 3. Client join command",
      acl.apply_commands?.client_join || "",
      "",
      "# 4. Seamless client connect commands",
      ...(acl.connect_guides || []).map((g) => `# ${g.title}\n${g.command}`)
    ];
    cmdsOut.textContent = lines.join("\n");
    drawer.hidden = false;
    drawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderGrants() {
    const el = document.getElementById("grants-list");
    if (!el) return;
    if (!grants.length) {
      el.innerHTML = `<p class="muted">No RBAC grants created yet. Select devices + capabilities above to create one.</p>`;
      return;
    }

    el.innerHTML = grants
      .map((g) => {
        const devNames = (g.devices || []).map((d) => `${d.hostname}${d.mesh_ip ? ` (${d.mesh_ip})` : ""}`).join(", ");
        const isRevoked = g.status !== "active";
        return `
      <article class="grant-card" data-grant-card="${esc(g.id)}">
        <div class="grant-head">
          <div>
            <div class="grant-title">${esc(g.label)}</div>
            <div class="device-meta">${esc(g.acl_tag)} · grantee: ${esc(g.grantee_login || "anyone with link")} · role: ${esc(g.role)}</div>
          </div>
          <span class="badge${isRevoked ? " is-revoked" : ""}">${esc(g.status)}</span>
        </div>
        <div class="device-hw"><strong>Devices:</strong> ${esc(devNames || "none")}</div>
        <div class="grant-pills">
          ${(g.capabilities || []).map((c) => `<span class="meta-pill">${esc(c)}</span>`).join("")}
          <span class="meta-pill">ports: ${esc((g.allowed_ports || []).join(", "))}</span>
        </div>
        <div class="grant-actions">
          <button type="button" class="btn btn-sec btn-sm" data-acl-grant="${esc(g.id)}">Preview Headscale ACL</button>
          ${
            !isRevoked
              ? `<button type="button" class="btn btn-primary btn-sm" data-share-grant="${esc(g.id)}">Mint 1-Click Share Link</button>
                 <button type="button" class="btn btn-danger btn-sm" data-revoke-grant="${esc(g.id)}">Revoke</button>`
              : ""
          }
        </div>
        <div class="share-output" data-share-out="${esc(g.id)}" hidden></div>
      </article>`;
      })
      .join("");

    el.querySelectorAll("[data-acl-grant]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-acl-grant");
        const { ok, data } = await apiJson(`/api/mesh/grants/${encodeURIComponent(id)}/acl`);
        if (!ok) {
          showToast(data?.error?.message || "Failed to compile ACL");
          return;
        }
        openAclDrawer(data.grant, data.acl);
      });
    });

    el.querySelectorAll("[data-share-grant]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-share-grant");
        const { ok, data } = await apiJson("/api/mesh/shares", {
          method: "POST",
          body: JSON.stringify({ grant_id: id, max_uses: 3, expires_in_hours: 72 })
        });
        if (!ok) {
          showToast(data?.error?.message || "Failed to mint share link");
          return;
        }
        const out = el.querySelector(`[data-share-out="${id}"]`);
        if (out) {
          out.innerHTML = `<strong>Share link (shown once):</strong> <a href="${esc(data.share_url)}" target="_blank" rel="noopener noreferrer">${esc(data.share_url)}</a>`;
          out.hidden = false;
        }
        if (navigator.clipboard && data.share_url) {
          navigator.clipboard.writeText(data.share_url).catch(() => {});
          showToast("Share link minted & copied to clipboard");
        } else {
          showToast("Share link minted");
        }
        await loadConfig();
      });
    });

    el.querySelectorAll("[data-revoke-grant]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-revoke-grant");
        const { ok, data } = await apiJson(`/api/mesh/grants/${encodeURIComponent(id)}/revoke`, { method: "POST", body: "{}" });
        if (!ok) {
          showToast(data?.error?.message || "Failed to revoke grant");
          return;
        }
        showToast("Grant & all share links revoked");
        await refreshAll();
      });
    });
  }

  async function loadConfig() {
    const { ok, data } = await apiJson("/api/mesh/config");
    if (!ok) return false;
    capabilities = data.capabilities || [];
    renderCapChecks();
    document.getElementById("st-bridge").textContent = data.headscale_bridge_mode || "policy_compiler";
    const banner = document.getElementById("auth-banner");
    const authBtn = document.getElementById("nav-auth-btn");
    if (data.authenticated && data.summary) {
      if (banner) banner.hidden = true;
      if (authBtn) {
        authBtn.textContent = `@${data.summary.login}`;
        authBtn.href = "/";
      }
      document.getElementById("st-devices").textContent = String(data.summary.devices || 0);
      document.getElementById("st-grants").textContent = String(data.summary.active_grants || 0);
      document.getElementById("st-shares").textContent = String(data.summary.active_shares || 0);
      return true;
    }
    if (banner) banner.hidden = false;
    return false;
  }

  async function refreshAll() {
    const signedIn = await loadConfig();
    if (!signedIn) return;
    const [devRes, grtRes] = await Promise.all([apiJson("/api/mesh/devices"), apiJson("/api/mesh/grants")]);
    if (devRes.ok) devices = devRes.data.devices || [];
    if (grtRes.ok) grants = grtRes.data.grants || [];
    renderDevices();
    renderGrants();
  }

  document.getElementById("btn-prefill-example")?.addEventListener("click", () => {
    const form = document.getElementById("device-form");
    if (!form) return;
    form.hostname.value = "garg-desktop";
    form.display_name.value = "Jason Framework Desktop";
    form.mesh_ip.value = "100.64.0.10";
    form.device_class.value = "desktop";
    form.hardware_summary.value = "Ryzen AI Max+ PRO 495 · Radeon 8065S 96 GB Vulkan · 184 GiB RAM";
    showToast("Prefilled Framework Desktop example — click Save Mesh Device");
  });

  document.getElementById("device-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    const payload = {
      hostname: String(fd.get("hostname") || ""),
      display_name: String(fd.get("display_name") || ""),
      mesh_ip: String(fd.get("mesh_ip") || ""),
      device_class: String(fd.get("device_class") || "desktop"),
      hardware_summary: String(fd.get("hardware_summary") || ""),
      headscale_node_id: String(fd.get("headscale_node_id") || ""),
      mesh_server: String(fd.get("mesh_server") || "https://hs.aitherium.com")
    };
    setStatus("device-status", "Saving…");
    const { ok, data } = await apiJson("/api/mesh/devices", { method: "POST", body: JSON.stringify(payload) });
    if (!ok) {
      setStatus("device-status", data?.error?.message || "Sign in first to save devices", true);
      return;
    }
    setStatus("device-status", `Saved ${data.device.hostname}`);
    ev.currentTarget.reset();
    ev.currentTarget.mesh_server.value = "https://hs.aitherium.com";
    await refreshAll();
  });

  document.getElementById("grant-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const fd = new FormData(form);
    const deviceIds = fd.getAll("device_ids").map(String);
    const caps = fd.getAll("capabilities").map(String);
    const payload = {
      label: String(fd.get("label") || ""),
      grantee_login: String(fd.get("grantee_login") || ""),
      acl_tag: String(fd.get("acl_tag") || ""),
      role: String(fd.get("role") || "user"),
      expires_in_hours: fd.get("expires_in_hours") ? Number(fd.get("expires_in_hours")) : undefined,
      device_ids: deviceIds,
      capabilities: caps
    };
    setStatus("grant-status", "Compiling fail-closed ACL…");
    const { ok, data } = await apiJson("/api/mesh/grants", { method: "POST", body: JSON.stringify(payload) });
    if (!ok) {
      setStatus("grant-status", data?.error?.message || "Failed to create grant", true);
      return;
    }
    setStatus("grant-status", `Created ${data.grant.acl_tag}`);
    openAclDrawer(data.grant, data.acl);
    await refreshAll();
  });

  document.getElementById("btn-refresh-mesh")?.addEventListener("click", refreshAll);
  document.getElementById("btn-close-acl")?.addEventListener("click", () => {
    const d = document.getElementById("acl-drawer");
    if (d) d.hidden = true;
  });
  document.getElementById("btn-copy-acl")?.addEventListener("click", () => {
    if (!lastAclText) return;
    navigator.clipboard?.writeText(lastAclText).then(() => showToast("ACL JSON copied"));
  });

  refreshAll();
})();
