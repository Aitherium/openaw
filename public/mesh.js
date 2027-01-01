(() => {
  const esc = (s) =>
    String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let capabilities = [];
  let planes = [];
  let nextSuggestedCidr = "100.65.0.0/16";
  let trusts = [];
  let defaultTrustPorts = ["22", "5900", "8199", "9443", "9449", "47984-48010"];
  let devices = [];
  let grants = [];
  let lastAclText = "";
  let activeBundleTrustId = "";
  let lastTrustBundle = null;
  let toastTimer = null;

  function makeEl(tag, opts = {}, children = []) {
    const node = document.createElement(tag);
    if (opts.className) node.className = opts.className;
    if (opts.text !== undefined) node.textContent = String(opts.text);
    if (opts.type) node.type = opts.type;
    if (opts.value !== undefined) node.value = String(opts.value);
    if (opts.attrs) {
      for (const [k, v] of Object.entries(opts.attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    for (const child of children) {
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  function isValidHttpsUrl(raw) {
    try {
      const u = new URL(String(raw || "").trim());
      return u.protocol === "https:";
    } catch {
      return false;
    }
  }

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
        const shareUrl = window.location.href;
        const adkJoinCmd = `adk join ${shareUrl}`;
        const guides = (data.connect_guides || [])
          .map((g) => `<div style="margin-bottom:10px"><div class="mini-head">${esc(g.title)}</div><pre class="code-box">${esc(g.command)}</pre></div>`)
          .join("");
        const devRows = (data.devices || [])
          .map((d) => `<div class="meta-pill">${esc(d.display_name || d.hostname)} · <code>${esc(d.mesh_ip || d.hostname)}</code></div>`)
          .join("");
        box.innerHTML = `
          <h2 class="section-label">1. 1-Command Onboarding (Recommended)</h2>
          <pre class="code-box">${esc(adkJoinCmd)}</pre>
          <h2 class="section-label">2. Raw Fallback (${esc(data.acl_tag)})</h2>
          <pre class="code-box">${esc(data.client_join_command)}</pre>
          <h2 class="section-label">3. Unlocked Devices</h2>
          <div class="cap-list">${devRows}</div>
          ${guides ? `<h2 class="section-label">4. Seamless Connect Commands</h2>${guides}` : ""}
        `;
        box.hidden = false;
      });
    }
    return;
  }

  // ── Mode C: Two-Sided Trust Invite Acceptance Page (/mesh/trust/:token) ──
  const trustToken = document.body?.dataset?.meshTrustToken;
  if (trustToken) {
    const trustForm = document.getElementById("trust-accept-form");
    const acceptBtn = document.getElementById("btn-accept-mesh-trust");
    const resultBox = document.getElementById("trust-accept-result");
    const handleTrustAccept = async (ev) => {
      if (ev) ev.preventDefault();
      if (acceptBtn) acceptBtn.disabled = true;
      setStatus("trust-accept-status", "Accepting sovereign mesh trust invite…");
      const slugInput = document.getElementById("trust-peer-plane-slug");
      const mintInput = document.getElementById("trust-mint-join-key");
      const payload = {
        peer_plane_slug: slugInput ? String(slugInput.value || "").trim() || undefined : undefined,
        mint_join_key: Boolean(mintInput && mintInput.checked)
      };
      const { ok, data } = await apiJson(`/api/mesh/trusts/invites/${encodeURIComponent(trustToken)}/accept`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      if (!ok) {
        setStatus("trust-accept-status", data?.error?.message || "Could not accept trust invite", true);
        if (acceptBtn) acceptBtn.disabled = false;
        return;
      }
      setStatus("trust-accept-status", "Trust established! Either side can engage the kill-switch anytime.");
      if (resultBox) {
        const tr = data.trust || {};
        const peerPlane = data.peer_plane || {};
        const joinBundle = data.join_bundle || {};
        const reconcile = data.policy_reconcile || {};
        const adkCmd = `adk join ${window.location.href}`;
        const frag = document.createDocumentFragment();
        frag.appendChild(makeEl("h2", { className: "section-label", text: "1. 1-Command CLI Onboarding (Recommended)" }));
        frag.appendChild(makeEl("pre", { className: "code-box", text: adkCmd }));
        if (joinBundle.awtunnel_join_command) {
          frag.appendChild(makeEl("h2", { className: "section-label", text: "2. Raw WireGuard / awtunnel Fallback" }));
          frag.appendChild(makeEl("pre", { className: "code-box", text: joinBundle.awtunnel_join_command }));
        }
        frag.appendChild(makeEl("h2", { className: "section-label", text: "3. Bilateral Trust Details" }));
        const pills = makeEl("div", { className: "cap-list" }, [
          makeEl("span", { className: "meta-pill", text: `trust: ${tr.id || ""}` }),
          makeEl("span", { className: "meta-pill", text: tr.direction === "mutual" ? "Mutual" : "One-Way" }),
          peerPlane.cidr ? makeEl("span", { className: "meta-pill", text: `peer CIDR: ${peerPlane.cidr}` }) : null,
          joinBundle.acl_tag ? makeEl("span", { className: "meta-pill", text: joinBundle.acl_tag }) : null,
          reconcile.blocked_reason
            ? makeEl("span", { className: "meta-pill", text: `policy: ${reconcile.blocked_reason}` })
            : makeEl("span", { className: "meta-pill", text: reconcile.applied ? "policy applied" : "policy dry-run ready" })
        ]);
        frag.appendChild(pills);
        resultBox.replaceChildren(frag);
        resultBox.hidden = false;
      }
    };
    if (trustForm) {
      trustForm.addEventListener("submit", handleTrustAccept);
    } else if (acceptBtn) {
      acceptBtn.addEventListener("click", handleTrustAccept);
    }
    document.querySelectorAll("[data-copy-cmd]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cmd = btn.getAttribute("data-copy-cmd") || "";
        if (cmd && navigator.clipboard) {
          navigator.clipboard.writeText(cmd).then(() => showToast("Command copied to clipboard"), () => {});
        }
      });
    });
    return;
  }

  // ── Mode A: Owner Mesh RBAC Console (/mesh) ──
  function renderPlanes() {
    const listEl = document.getElementById("planes-list");
    const nextEl = document.getElementById("plane-next-cidr");
    const cidrInput = document.getElementById("plane-cidr");
    if (nextEl) nextEl.textContent = nextSuggestedCidr || "none";
    if (cidrInput) {
      cidrInput.placeholder = nextSuggestedCidr ? `auto (next: ${nextSuggestedCidr})` : "auto";
    }
    renderTrustPlaneSelects();
    if (!listEl) return;

    if (!planes.length) {
      listEl.replaceChildren(
        makeEl("p", {
          className: "muted",
          text: "No mesh control planes registered yet. Register your first plane above or bootstrap Headscale on the right."
        })
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const p of planes) {
      const editBtn = makeEl("button", {
        type: "button",
        className: "btn btn-sec btn-sm",
        text: "Edit",
        attrs: { "data-edit-plane": p.id }
      });
      editBtn.addEventListener("click", () => {
        const form = document.getElementById("plane-form");
        if (!form) return;
        form.elements.name.value = p.name || "";
        form.elements.role.value = p.role || "sovereign";
        form.elements.server_url.value = p.server_url || "";
        form.elements.dns_domain.value = p.dns_domain || "";
        form.elements.cidr.value = p.cidr || "";
        setStatus("plane-status", `Editing ${p.name} — submit to save updates`);
        form.elements.server_url.focus();
      });

      const delBtn = makeEl("button", {
        type: "button",
        className: "btn btn-danger btn-sm",
        text: "Archive",
        attrs: { "data-delete-plane": p.id }
      });
      delBtn.addEventListener("click", async () => {
        delBtn.disabled = true;
        const { ok, data } = await apiJson(`/api/mesh/planes/${encodeURIComponent(p.id)}`, { method: "DELETE" });
        if (!ok) {
          delBtn.disabled = false;
          showToast(data?.error?.message || "Failed to archive control plane");
          return;
        }
        showToast("Control plane archived (linked trusts fail-closed kill-switched)");
        await refreshAll();
      });

      const row = makeEl("div", { className: "plane-row", attrs: { "data-plane-row": p.id } }, [
        makeEl("div", { className: "plane-row-main" }, [
          makeEl("div", { className: "plane-title-line" }, [
            makeEl("span", { className: "device-name", text: p.name }),
            makeEl("span", { className: "badge is-role", text: p.role || "sovereign" }),
            makeEl("span", { className: "badge", text: p.status || "active" })
          ]),
          makeEl("div", {
            className: "device-meta",
            text: `${p.id} · ${p.cidr} · ${p.dns_domain}`
          }),
          makeEl("div", { className: "device-hw", text: p.server_url })
        ]),
        makeEl("div", { className: "plane-actions" }, [editBtn, delBtn])
      ]);
      frag.appendChild(row);
    }
    listEl.replaceChildren(frag);
  }

  function renderTrustPlaneSelects() {
    const srcSel = document.getElementById("trust-source-plane");
    const dstSel = document.getElementById("trust-target-plane");
    if (!srcSel || !dstSel) return;

    const prevSrc = srcSel.value;
    const prevDst = dstSel.value;

    const fillSelect = (sel, emptyText) => {
      const frag = document.createDocumentFragment();
      if (!planes.length) {
        frag.appendChild(makeEl("option", { value: "", text: emptyText }));
      } else {
        frag.appendChild(makeEl("option", { value: "", text: "Select a control plane…" }));
        for (const p of planes) {
          frag.appendChild(
            makeEl("option", {
              value: p.id,
              text: `${p.name} (${p.cidr} · ${p.dns_domain})`
            })
          );
        }
      }
      sel.replaceChildren(frag);
    };

    fillSelect(srcSel, "Register at least two planes above…");
    fillSelect(dstSel, "Register at least two planes above…");

    const ids = new Set(planes.map((p) => p.id));
    if (prevSrc && ids.has(prevSrc)) {
      srcSel.value = prevSrc;
    } else if (planes.length >= 1) {
      srcSel.value = planes[0].id;
    }
    if (prevDst && ids.has(prevDst)) {
      dstSel.value = prevDst;
    } else if (planes.length >= 2) {
      dstSel.value = planes[1].id;
    }
  }

  function openTrustBundleDrawer(trust, bundle, scroll = true) {
    const drawer = document.getElementById("trust-bundle-drawer");
    const sub = document.getElementById("trust-bundle-sub");
    const nftOut = document.getElementById("trust-nft-out");
    const dnsOut = document.getElementById("trust-dns-out");
    if (!drawer || !nftOut || !dnsOut || !bundle) return;

    activeBundleTrustId = trust?.id || bundle.trust_id || "";
    lastTrustBundle = bundle;

    const isKilled = Boolean(bundle.killswitch_active || trust?.killswitch_active);
    const srcCidr = bundle.source_plane?.cidr || bundle.cidr_check?.source_cidr || "";
    const dstCidr = bundle.target_plane?.cidr || bundle.cidr_check?.target_cidr || "";
    const stateLabel = isKilled ? "KILLED (ALL CROSS-PLANE TRAFFIC DROPPED)" : "ACTIVE (ONE-WAY FORWARD ONLY)";
    if (sub) {
      sub.textContent = `${trust?.label || bundle.label || activeBundleTrustId} (${activeBundleTrustId}) · ${srcCidr} → ${dstCidr} · ${stateLabel}`;
    }

    nftOut.textContent = String(bundle.nftables || "");
    const dnsLines = [
      String(bundle.split_dns?.snippet || ""),
      "",
      "# Customer / Operator Kill-Switch Commands",
      `# Engage kill-switch (drop all cross-plane traffic):`,
      bundle.killswitch?.scoped_command_off || bundle.killswitch?.command_off || "awnix-mesh-trust off",
      `# Restore one-way trust:`,
      bundle.killswitch?.command_on || "awnix-mesh-trust on",
      `# Check live status:`,
      bundle.killswitch?.command_status || "awnix-mesh-trust status"
    ];
    dnsOut.textContent = dnsLines.join("\n");
    drawer.hidden = false;
    if (scroll) drawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderA2aTrustSelect() {
    const sel = document.getElementById("a2a-trust-select");
    const manual = document.getElementById("a2a-trust-manual");
    if (!sel) return;

    const prevVal = sel.value;
    const frag = document.createDocumentFragment();
    frag.appendChild(makeEl("option", { value: "", text: "None (No trust kill-switch binding)" }));

    const activeTrusts = trusts.filter((t) => !t.killswitch_active && t.status === "active");
    const inactiveTrusts = trusts.filter((t) => t.killswitch_active || t.status !== "active");

    for (const t of activeTrusts) {
      frag.appendChild(
        makeEl("option", {
          value: t.id,
          text: `${t.label} (${t.id} · ACTIVE)`
        })
      );
    }

    if (inactiveTrusts.length) {
      const grp = makeEl("optgroup", { attrs: { label: "Inactive / Killed Trusts" } });
      for (const t of inactiveTrusts) {
        const tag = t.killswitch_active ? "KILLED" : String(t.status || "inactive").toUpperCase();
        grp.appendChild(
          makeEl("option", {
            value: t.id,
            text: `${t.label} (${t.id} · ${tag})`
          })
        );
      }
      frag.appendChild(grp);
    }

    frag.appendChild(makeEl("option", { value: "__manual__", text: "Manual Trust ID override…" }));
    sel.replaceChildren(frag);

    const validValues = new Set(["", "__manual__", ...trusts.map((t) => t.id)]);
    sel.value = validValues.has(prevVal) ? prevVal : "";
    if (manual) {
      manual.hidden = sel.value !== "__manual__";
      if (manual.hidden) manual.value = "";
    }
  }

  function renderTrusts() {
    const el = document.getElementById("trusts-list");
    renderA2aTrustSelect();
    if (!el) return;

    if (!trusts.length) {
      el.replaceChildren(
        makeEl("p", {
          className: "muted",
          text: "No one-way trusts configured yet. Register two non-overlapping planes above and create a trust."
        })
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const t of trusts) {
      const isKilled = Boolean(t.killswitch_active);
      const isExpired = !isKilled && t.status === "expired";
      const stateKey = isKilled ? "killed" : isExpired ? "expired" : "active";
      const stateText = isKilled ? "KILLED" : isExpired ? "EXPIRED" : "ACTIVE";
      const badgeClass = isKilled ? "badge is-killed" : isExpired ? "badge is-revoked" : "badge is-active";

      const srcLabel = t.source_plane ? `${t.source_plane.name} (${t.source_plane.cidr})` : t.source_plane_id;
      const dstLabel = t.target_plane ? `${t.target_plane.name} (${t.target_plane.cidr})` : t.target_plane_id;

      const isMutual = t.direction === "mutual";
      const myRole = t.my_role === "peer" ? "Peer" : "Owner";
      const peerHandle = t.my_role === "peer" ? (t.owner_login || "") : (t.peer_login || "");
      const myKilled = typeof t.my_killswitch === "boolean" ? t.my_killswitch : isKilled;
      const peerKilled = Boolean(t.peer_side_killswitch);
      const pillsWrap = makeEl("div", { className: "grant-pills" }, [
        makeEl("span", { className: "meta-pill", text: myRole }),
        makeEl("span", { className: "meta-pill", text: isMutual ? "Mutual" : "One-Way" }),
        peerHandle ? makeEl("span", { className: "meta-pill", text: `@${peerHandle}` }) : null,
        Array.isArray(t.scopes) && t.scopes.length
          ? makeEl("span", { className: "meta-pill", text: `scopes: ${t.scopes.join(", ")}` })
          : null,
        makeEl("span", { className: "meta-pill", text: `ports: ${(t.allowed_ports || []).join(", ") || "none"}` }),
        peerKilled
          ? makeEl("span", { className: "meta-pill", text: `cut by @${peerHandle || "peer"} (only they can restore)` })
          : null,
        myKilled
          ? makeEl("span", { className: "meta-pill", text: "your kill-switch is ON" })
          : null,
        isKilled && !peerKilled && !myKilled && t.killswitched_by
          ? makeEl("span", { className: "meta-pill", text: `tripped by @${t.killswitched_by}` })
          : null
      ]);
      if (t.expires_at) {
        pillsWrap.appendChild(makeEl("span", { className: "meta-pill", text: `expires: ${t.expires_at}` }));
      }

      const ksBtn = makeEl("button", {
        type: "button",
        className: myKilled ? "btn btn-sm btn-killswitch-release" : "btn btn-sm btn-killswitch-engage",
        text: myKilled
          ? (peerKilled ? "Release My Switch (Peer Still Cut)" : "Release My Kill-Switch")
          : (peerKilled ? "Engage My Kill-Switch Too" : "Engage Kill-Switch"),
        attrs: {
          "data-killswitch-trust": t.id,
          "data-killswitch-active": myKilled ? "1" : "0"
        }
      });
      ksBtn.addEventListener("click", async () => {
        ksBtn.disabled = true;
        const { ok, data } = await apiJson(`/api/mesh/trusts/${encodeURIComponent(t.id)}/killswitch`, {
          method: "POST",
          body: JSON.stringify({ active: !myKilled })
        });
        if (!ok) {
          ksBtn.disabled = false;
          showToast(data?.error?.message || "Failed to toggle kill-switch");
          await refreshAll();
          return;
        }
        const nowKilled = Boolean(data.killswitch_active);
        showToast(
          nowKilled
            ? "Kill-switch ENGAGED — cross-plane traffic blocked"
            : "Kill-switch RELEASED — mesh trust restored"
        );
        const drawer = document.getElementById("trust-bundle-drawer");
        if (drawer && !drawer.hidden && activeBundleTrustId === t.id && data.bundle) {
          openTrustBundleDrawer(data.trust || t, data.bundle, false);
        }
        await refreshAll();
      });

      const bundleBtn = makeEl("button", {
        type: "button",
        className: "btn btn-sec btn-sm",
        text: "View Bundle",
        attrs: { "data-bundle-trust": t.id }
      });
      bundleBtn.addEventListener("click", async () => {
        const { ok, data } = await apiJson(`/api/mesh/trusts/${encodeURIComponent(t.id)}/bundle`);
        if (!ok) {
          showToast(data?.error?.message || "Failed to compile trust bundle");
          return;
        }
        openTrustBundleDrawer(data.trust, data.bundle, true);
      });

      const delBtn = makeEl("button", {
        type: "button",
        className: "btn btn-ghost btn-sm",
        text: "Delete",
        attrs: { "data-delete-trust": t.id }
      });
      delBtn.addEventListener("click", async () => {
        delBtn.disabled = true;
        const { ok, data } = await apiJson(`/api/mesh/trusts/${encodeURIComponent(t.id)}`, { method: "DELETE" });
        if (!ok) {
          delBtn.disabled = false;
          showToast(data?.error?.message || "Failed to delete trust");
          return;
        }
        if (activeBundleTrustId === t.id) {
          const drawer = document.getElementById("trust-bundle-drawer");
          if (drawer) drawer.hidden = true;
          activeBundleTrustId = "";
          lastTrustBundle = null;
        }
        showToast("Trust deleted");
        await refreshAll();
      });

      const card = makeEl(
        "article",
        {
          className: isKilled ? "trust-card is-killed" : "trust-card",
          attrs: {
            "data-trust-card": t.id,
            "data-trust-state": stateKey
          }
        },
        [
          makeEl("div", { className: "grant-head" }, [
            makeEl("div", {}, [
              makeEl("div", { className: "grant-title", text: t.label }),
              makeEl("div", { className: "device-meta", text: t.id })
            ]),
            makeEl("span", { className: badgeClass, text: stateText, attrs: { "data-trust-badge": stateKey } })
          ]),
          makeEl("div", { className: "trust-route", text: `${srcLabel} → ${dstLabel}` }),
          pillsWrap,
          makeEl("div", { className: "grant-actions" }, [ksBtn, bundleBtn, delBtn])
        ]
      );
      frag.appendChild(card);
    }
    el.replaceChildren(frag);
  }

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
        const out = Array.from(el.querySelectorAll("[data-share-out]")).find(
          (node) => node.getAttribute("data-share-out") === id
        );
        if (out) {
          const adkCmd = `adk join ${data.share_url}`;
          out.innerHTML = `<div><strong>1-Command CLI:</strong> <code>${esc(adkCmd)}</code></div><div><strong>Share link (shown once):</strong> <a href="${esc(data.share_url)}" target="_blank" rel="noopener noreferrer">${esc(data.share_url)}</a></div>`;
          out.hidden = false;
        }
        if (navigator.clipboard && data.share_url) {
          navigator.clipboard.writeText(`adk join ${data.share_url}`).catch(() => {});
          showToast("Copied 1-command adk join to clipboard");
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
    if (Array.isArray(data.default_trust_ports) && data.default_trust_ports.length) {
      defaultTrustPorts = data.default_trust_ports;
    }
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
      const stPlanes = document.getElementById("st-planes");
      const stTrusts = document.getElementById("st-trusts");
      if (stPlanes) stPlanes.textContent = String(data.summary.planes || 0);
      if (stTrusts) stTrusts.textContent = String(data.summary.trusts || 0);
      document.getElementById("st-devices").textContent = String(data.summary.devices || 0);
      document.getElementById("st-grants").textContent = String(data.summary.active_grants || 0);
      document.getElementById("st-shares").textContent = String(data.summary.active_shares || 0);
      return true;
    }
    if (banner) banner.hidden = false;
    return false;
  }

  let a2aAgents = [];

  function renderA2aAgents() {
    const el = document.getElementById("a2a-agents-list");
    if (!el) return;
    if (!a2aAgents.length) {
      el.innerHTML = `<p class="muted">No A2A Agent Cards registered yet.</p>`;
      return;
    }
    el.innerHTML = a2aAgents
      .map((a) => {
        const skills = (a.skills || []).map((s) => `<span class="cap-chip">${esc(s.name || s.id)}</span>`).join("");
        const peers = (a.allowed_logins || []).length ? ` · peers: ${esc(a.allowed_logins.join(", "))}` : "";
        return `<article class="grant-card">
          <div class="grant-head">
            <div>
              <strong>${esc(a.name)}</strong>
              <div class="mono-muted">@${esc(a.owner_login)}/${esc(a.slug)} · ${esc(a.visibility)}${a.trust_id ? ` · ${esc(a.trust_id)}` : ""}${peers}</div>
            </div>
            <span class="badge">${esc(a.status)}</span>
          </div>
          ${a.description ? `<p class="panel-sub" style="margin:6px 0">${esc(a.description)}</p>` : ""}
          <div class="cap-list" style="margin:8px 0">${skills || `<span class="cap-chip">general</span>`}</div>
          <div class="grant-actions">
            <a class="btn btn-sec btn-sm" href="${esc(a.card_url)}" target="_blank" rel="noopener">Agent Card JSON</a>
            <button type="button" class="btn btn-ghost btn-sm" data-copy-card="${esc(a.card_url)}">Copy Card URL</button>
            <button type="button" class="btn btn-ghost btn-sm" data-archive-a2a="${esc(a.id)}">Archive</button>
          </div>
        </article>`;
      })
      .join("");
    el.querySelectorAll("[data-copy-card]").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigator.clipboard?.writeText(btn.getAttribute("data-copy-card") || "").then(() => showToast("Agent Card URL copied"));
      });
    });
    el.querySelectorAll("[data-archive-a2a]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-archive-a2a");
        const { ok } = await apiJson(`/api/mesh/a2a/agents/${encodeURIComponent(id)}`, { method: "DELETE" });
        if (ok) {
          showToast("A2A Agent Card archived");
          await refreshAll();
        }
      });
    });
  }

  async function refreshAll() {
    const signedIn = await loadConfig();
    if (!signedIn) return;
    const [planesRes, trustsRes, devRes, grtRes, a2aRes] = await Promise.all([
      apiJson("/api/mesh/planes"),
      apiJson("/api/mesh/trusts"),
      apiJson("/api/mesh/devices"),
      apiJson("/api/mesh/grants"),
      apiJson("/api/mesh/a2a/agents")
    ]);
    if (planesRes.ok) {
      planes = planesRes.data.planes || [];
      if (planesRes.data.next_suggested_cidr) {
        nextSuggestedCidr = planesRes.data.next_suggested_cidr;
      }
    }
    if (trustsRes.ok) trusts = trustsRes.data.trusts || [];
    if (devRes.ok) devices = devRes.data.devices || [];
    if (grtRes.ok) grants = grtRes.data.grants || [];
    if (a2aRes.ok) a2aAgents = a2aRes.data.agents || [];
    renderPlanes();
    renderTrusts();
    renderDevices();
    renderGrants();
    renderA2aAgents();
  }

  document.querySelectorAll("[data-copy-cmd]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cmd = btn.getAttribute("data-copy-cmd") || "";
      if (!cmd) return;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(cmd).then(
          () => showToast("Command copied to clipboard"),
          () => showToast("Clipboard unavailable — copy from code block")
        );
      } else {
        showToast("Clipboard unavailable — copy from code block");
      }
    });
  });

  document.getElementById("btn-plane-use-suggested")?.addEventListener("click", () => {
    const cidrInput = document.getElementById("plane-cidr");
    if (!cidrInput || !nextSuggestedCidr) return;
    cidrInput.value = nextSuggestedCidr;
    showToast(`Filled suggested CIDR ${nextSuggestedCidr}`);
  });

  document.getElementById("plane-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const fd = new FormData(form);
    const serverUrl = String(fd.get("server_url") || "").trim();
    if (!isValidHttpsUrl(serverUrl)) {
      setStatus("plane-status", "Server URL must be a valid https:// URL", true);
      return;
    }
    const payload = {
      name: String(fd.get("name") || "").trim(),
      role: String(fd.get("role") || "sovereign").trim(),
      server_url: serverUrl,
      dns_domain: String(fd.get("dns_domain") || "").trim(),
      cidr: String(fd.get("cidr") || "").trim() || "auto"
    };
    setStatus("plane-status", "Registering control plane…");
    const { ok, data } = await apiJson("/api/mesh/planes", { method: "POST", body: JSON.stringify(payload) });
    if (!ok) {
      setStatus("plane-status", data?.error?.message || "Failed to register control plane", true);
      return;
    }
    const verb = data.updated ? "Updated" : "Registered";
    setStatus("plane-status", `${verb} ${data.plane.name} (${data.plane.cidr})`);
    showToast(`${verb} plane ${data.plane.name}`);
    form.reset();
    await refreshAll();
  });

  document.querySelectorAll("[data-port-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const portsInput = document.getElementById("trust-allowed-ports");
      const preset = btn.getAttribute("data-port-preset") || "";
      if (!portsInput || !preset) return;
      portsInput.value = preset;
      showToast(`Applied port scope: ${preset}`);
    });
  });

  document.getElementById("trust-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const fd = new FormData(form);
    const sourcePlaneId = String(fd.get("source_plane_id") || "").trim();
    const targetPlaneId = String(fd.get("target_plane_id") || "").trim();
    if (!sourcePlaneId || !targetPlaneId) {
      setStatus("trust-status", "Select both source and target control planes", true);
      return;
    }
    if (sourcePlaneId === targetPlaneId) {
      setStatus("trust-status", "Source and target planes must be distinct", true);
      return;
    }
    const allowedPorts = String(fd.get("allowed_ports") || "")
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!allowedPorts.length) {
      setStatus("trust-status", "Provide at least one allowed port or range", true);
      return;
    }
    const expRaw = String(fd.get("expires_in_hours") || "").trim();
    const payload = {
      source_plane_id: sourcePlaneId,
      target_plane_id: targetPlaneId,
      direction: "one_way",
      label: String(fd.get("label") || "").trim() || undefined,
      allowed_ports: allowedPorts,
      expires_in_hours: expRaw ? Number(expRaw) : undefined
    };
    setStatus("trust-status", "Compiling fail-closed trust bundle…");
    const { ok, data } = await apiJson("/api/mesh/trusts", { method: "POST", body: JSON.stringify(payload) });
    if (!ok) {
      setStatus("trust-status", data?.error?.message || "Failed to create trust", true);
      return;
    }
    setStatus("trust-status", `Created ${data.trust.id} (${data.trust.label})`);
    showToast(`Trust ${data.trust.id} active`);
    form.elements.label.value = "";
    form.elements.expires_in_hours.value = "";
    form.elements.allowed_ports.value = defaultTrustPorts.join(", ");
    if (data.bundle) openTrustBundleDrawer(data.trust, data.bundle, true);
    await refreshAll();
  });

  document.getElementById("btn-refresh-planes")?.addEventListener("click", refreshAll);
  document.getElementById("btn-refresh-trusts")?.addEventListener("click", refreshAll);
  document.getElementById("btn-close-trust-bundle")?.addEventListener("click", () => {
    const d = document.getElementById("trust-bundle-drawer");
    if (d) d.hidden = true;
    activeBundleTrustId = "";
  });
  document.getElementById("btn-copy-trust-nft")?.addEventListener("click", () => {
    if (!lastTrustBundle?.nftables) return;
    navigator.clipboard?.writeText(lastTrustBundle.nftables).then(() => showToast("nftables rules copied"));
  });
  document.getElementById("btn-copy-trust-dns")?.addEventListener("click", () => {
    if (!lastTrustBundle?.split_dns?.snippet) return;
    navigator.clipboard?.writeText(lastTrustBundle.split_dns.snippet).then(() => showToast("Split-DNS config copied"));
  });
  document.getElementById("btn-copy-trust-json")?.addEventListener("click", () => {
    if (!lastTrustBundle) return;
    navigator.clipboard
      ?.writeText(JSON.stringify(lastTrustBundle, null, 2))
      .then(() => showToast("Trust bundle JSON copied"));
  });

  document.getElementById("a2a-trust-select")?.addEventListener("change", (ev) => {
    const manual = document.getElementById("a2a-trust-manual");
    if (!manual) return;
    const isManual = ev.currentTarget.value === "__manual__";
    manual.hidden = !isManual;
    if (isManual) {
      manual.focus();
    } else {
      manual.value = "";
    }
  });

  document.getElementById("a2a-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const fd = new FormData(form);
    const skillsRaw = String(fd.get("skills") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ id: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-"), name }));
    const allowedLogins = String(fd.get("allowed_logins") || "")
      .split(",")
      .map((s) => s.trim().replace(/^@/, ""))
      .filter(Boolean);
    const selectedTrust = String(fd.get("trust_id") || "").trim();
    const resolvedTrustId =
      selectedTrust === "__manual__" ? String(fd.get("trust_id_manual") || "").trim() : selectedTrust;
    const payload = {
      slug: String(fd.get("slug") || ""),
      name: String(fd.get("name") || ""),
      description: String(fd.get("description") || ""),
      visibility: String(fd.get("visibility") || "trust"),
      trust_id: resolvedTrustId,
      endpoint_url: String(fd.get("endpoint_url") || "").trim(),
      allowed_logins: allowedLogins,
      skills: skillsRaw
    };
    setStatus("a2a-status", "Advertising Agent Card…");
    const { ok, data } = await apiJson("/api/mesh/a2a/agents", { method: "POST", body: JSON.stringify(payload) });
    if (!ok) {
      setStatus("a2a-status", data?.error?.message || "Failed to save A2A Agent Card", true);
      return;
    }
    setStatus("a2a-status", `Published ${data.agent.card_url}`);
    form.reset();
    const manual = document.getElementById("a2a-trust-manual");
    if (manual) manual.hidden = true;
    await refreshAll();
  });

  document.getElementById("btn-prefill-example")?.addEventListener("click", () => {
    const form = document.getElementById("device-form");
    if (!form) return;
    form.hostname.value = "studio-workstation";
    form.display_name.value = "Primary Workstation";
    form.mesh_ip.value = "100.64.0.10";
    form.device_class.value = "desktop";
    form.hardware_summary.value = "8-core CPU · 24 GB GPU · 64 GiB RAM";
    showToast("Prefilled example device — click Save Mesh Device");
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
