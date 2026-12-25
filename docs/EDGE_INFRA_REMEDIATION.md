# External Edge & Cloudflare Infrastructure Remediation Runbook

This runbook documents the **11 out-of-repository live Cloudflare / edge infrastructure defects** verified via read-only probes on `2026-12-25T18:20Z` across Aitherium's public onboarding and provisioning surfaces (`www.openaw.org`, `get.aitherium.com`, `a30.sh`, `a30.run`, `aitherium.com`, `artifact.aitherium.com`, `goodbyewindows.sh`, `gateway.aitherium.com`, and `shadowbroker.aitherium.com`).

These services are deployed from Cloudflare dashboards, R2 buckets, Cloudflare Zero Trust Tunnels, and private edge repositories outside `Aitherium/openaw`. Each item below includes severity, exact live probe evidence, root cause, a concrete patch or Cloudflare rule change, and executable post-fix verification commands with pass criteria.

---

## Summary Table

| # | Bug ID | Surface | Severity | Defect Summary |
|---|---|---|---|---|
| 1 | `OAW-04` | `www.openaw.org` ↔ `Aitherium/openaw` | P0 Critical | Production Worker is 17 days ahead of public AGPL-3.0 repo (`3048d7b`, Dec 8); live site has `/pro`, `/business`, `#task-engineering-stack`, stale `v1.9.16`, `mode-*`, and malformed `&gt` release link |
| 2 | `OAW-01` | `www.openaw.org/start.js` | P0 Critical | Live `start.js` queries bare `.track-panel` and hides `#task-engineering-stack` (no `data-track`) on load |
| 3 | `OAW-02` | `get.aitherium.com/{start,awdk,awsh,awnix}.sh`, `awnix.ps1` | P0 Critical | Returns `307 /login?returnUrl=...`, piping 88 KB of Next.js HTML into `sh` / PowerShell `iex` |
| 4 | — | `a30.sh/awnix` & `a30.run/awnix` | P0 Critical | Attempts `pip install awnix` (404 on PyPI; `Aitherium/awnix` is a `bootc` Linux OS repo with no `pyproject.toml`) |
| 5 | `AWSH-01`, `AWSH-08` | `a30.sh/{awsh,opencopilot}` & `a30.run/{awsh,opencopilot}` | P0 Critical | Binds persistent systemd harness daemon to `0.0.0.0:8362` (with `loginctl enable-linger`) and passes non-canonical `opencopilot.dev` pack slug |
| 6 | — | `a30.sh/awdk` | P1 High | Installs via `pip --user` without adding `~/.local/bin` to `PATH`, mislabels BUSL-1.1 as "open-source", and prints unrelated `goodbyewindows.sh` docs URL |
| 7 | — | `aitherium.com/playbooks/aither-bootstrap.sh` | P1 High | Fails on PEP 668 externally-managed Linux Python (Ubuntu 24.04 / Debian 12+ / Fedora 38+) due to bare `pip install --user awdk` |
| 8 | `H-04`, `H-05` | `artifact.aitherium.com/awnix-x86_64.iso` | P0 Critical | Serves 33-day-old `2026.11.22` ISO (`3472410624` B) instead of `2026.12.25` (`3545395200` B), guaranteeing SHA-256 mismatch, and sends `Cache-Control: public, max-age=31536000, immutable` on a mutable filename |
| 9 | `C-05` | `goodbyewindows.sh` | P0 Critical | Serves cached HTML (`cf-cache-status: HIT`, no `Vary: User-Agent`) to Windows PowerShell 5.1 and PowerShell 7 UAs, crashing `irm https://goodbyewindows.sh \| iex` |
| 10 | `AWSH-02` | `gateway.aitherium.com` | P0 Critical | Returns `HTTP/2 530` Cloudflare Tunnel Error `1033` (disconnected `cloudflared` tunnel) |
| 11 | `OAW-07` | `shadowbroker.aitherium.com` | P1 High | Returns `HTTP/2 503 Scheduled maintenance` (`x-aither-fallback: 1`, `x-aither-maintenance: 1`) |
| 12 | `OCP-LIVE-01..10` | `opencopilot.dev`, `a30.sh/opencopilot`, `a30.run/opencopilot`, PyPI/GitHub Releases | P0 Critical | Live `opencopilot.dev` & installers bind `0.0.0.0:8362`, emit `opencopilot.dev` dot slug, omit `--with-executables-from` & `awsh-tui`, serve `Apache-2.0`/hardware IDs/404 schema & health/llms endpoints, fall back `hybrid-deepseek` to `sovereign`, and lag `openaw-copilot` v0.4.2 / `awcopilot` v5.2.3 releases |

---

## 1. Live `www.openaw.org` Source Drift vs `Aitherium/openaw` (AGPL-3.0 §13 / `OAW-04`)

- **Severity:** P0 Critical (AGPL-3.0 §13 Corresponding Source compliance + stale onboarding code for self-hosters)
- **Affected Surface:** `https://www.openaw.org` ↔ `https://github.com/Aitherium/openaw` (`main`)
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - `Aitherium/openaw` `main` HEAD is `3048d7b` (`2026-12-08T23:17:37Z` — *"sync: openaw-app from 1c5392c0e6a0"*), **17 days behind** live production.
  - Repo `public/` contains 16 HTML files (`blogs.html`, `copilot.html`, `core.html`, `deck.html`, `discord.html`, `gigs.html`, `grants.html`, `guard.html`, `index.html`, `nixmas.html`, `one.html`, `partners.html`, `privacy.html`, `start.html`, `terms.html`) and is **missing `pro.html` and `business.html`**; `public/start.html` lacks `#task-engineering-stack`.
  - Live `https://www.openaw.org` currently serves:
    - `GET https://www.openaw.org/pro` → `HTTP/2 200`
    - `GET https://www.openaw.org/business` → `HTTP/2 200`
    - `GET https://www.openaw.org/start` → `HTTP/2 200` (includes `#task-engineering-stack` on line 64, plus `mode-*` pack commands not present in `3048d7b`)
    - Live homepage/downloads still display stale `Android (v1.9.16)` while latest `Aitherium/awdk` release is `aither-android-v1.9.39` (2026-12-25), and live `/p/aitherium` rendered a malformed `&gt` release link (missing trailing `;`, absent in `3048d7b` repo source).
    - `GET https://www.openaw.org/api/health` → `HTTP/2 404`
    - `GET https://www.openaw.org/llms.txt` → `HTTP/2 404`
- **Root Cause:** Production Cloudflare Worker deploys from the private monorepo (`cloudflare/openaw-app`) stopped mirroring back to public AGPL-3.0 repository `Aitherium/openaw` after `2026-12-08`.
- **Concrete Remediation:**
  1. Re-run the `openaw-app` → `Aitherium/openaw` mirror sync to publish the exact live production source (`/pro`, `/business`, updated `/start`, Worker routes), fix the live `/p/aitherium` malformed `&gt` entity (`&gt` → `&gt;`), update stale `v1.9.16` Android links to `https://github.com/Aitherium/awdk/releases/latest`, and verify any `mode-*` commands on live `/start` use canonical hyphenated slugs (`mode-business-desk`, `mode-engineering-team`, `mode-iris-eusyra-studio`) with `adk pack install` before `adk pack enable`.
  2. Merge and deploy `fix/onboarding-provisioning` (this branch) to `www.openaw.org` so live production serves `/api/health`, `/llms.txt`, hardened `aitheriumStart`, and fixed `/start.js`.
  3. Add a mandatory post-deploy CI step (or deploy directly from `Aitherium/openaw`) that pushes the exact deployed tree and exposes the deployed commit SHA (`git_sha` in `/api/config` or `X-OpenAW-Commit` header).
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  gh api 'repos/Aitherium/openaw/commits?per_page=1' --jq '.[0] | "\(.sha[0:7]) \(.commit.author.date)"'
  gh api repos/Aitherium/openaw/contents/public --jq '.[].name' | grep -E '^(pro|business)\.html$'
  curl -fsS https://www.openaw.org/api/health
  curl -fsS -o /dev/null -w "%{http_code}\n" https://www.openaw.org/llms.txt
  ! curl -fsSL https://www.openaw.org/p/aitherium | grep -Eq '&gt([^;a-zA-Z0-9#]|$)'
  ! curl -fsSL https://www.openaw.org/ | grep -q 'v1\.9\.16'
  ```
  **Pass:** `pro.html` and `business.html` are synced to `Aitherium/openaw/public/`, live `start.js` matches repo `public/start.js` with zero diff, `/api/health` returns `200` JSON (`"ok":true`), `/llms.txt` returns `200` `text/plain`, zero malformed `&gt` entities exist on `/p/aitherium`, and stale `v1.9.16` is gone.

---

## 2. Live `https://www.openaw.org/start.js` Hides `#task-engineering-stack` (`OAW-01`)

- **Severity:** P0 Critical (Flagship 6-step Task Engineering onboarding checklist is hidden immediately on page load)
- **Affected Surface:** `https://www.openaw.org/start` & `https://www.openaw.org/start.js`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - Live `https://www.openaw.org/start` line `44` links `<a href="#task-engineering-stack">Task Engineering</a>` and line `64` declares:
    ```html
    <section class="track-panel" id="task-engineering-stack" aria-labelledby="te-stack-title" style="margin-bottom:28px">
    ```
    Notice that this section intentionally has **no `data-track` attribute** (`panel.dataset.track === undefined`).
  - Live `https://www.openaw.org/start.js` line `8` selects `document.querySelectorAll('.track-panel')`, lines `66–68` run `panel.hidden = panel.dataset.track !== id`, and line `136` invokes `selectTrack(initialTrackFromUrl(), { pushHash: false })` on load.
  - Because `undefined !== 'zero-code'` evaluates to `true`, `#task-engineering-stack` is hidden immediately on load and stays hidden across every track switch.
- **Root Cause:** Unscoped selector `.track-panel` captures non-track sections that reuse `.track-panel` styling.
- **Concrete Patch (Unified Diff for live `public/start.js`):**
  ```diff
  --- a/public/start.js
  +++ b/public/start.js
  @@ -5,7 +5,7 @@ const TRACK_IDS = ['zero-code', 'smb', 'partner', 'builder', 'cto']
   const STORAGE_KEY = 'openaw_start_progress_v1'
   
  -const tabs = Array.from(document.querySelectorAll('.track-tab'))
  -const panels = Array.from(document.querySelectorAll('.track-panel'))
  +const tabs = Array.from(document.querySelectorAll('.track-tab[data-track]'))
  +const panels = Array.from(document.querySelectorAll('.track-panel[data-track]'))
   const toastEl = document.getElementById('toast')
   let toastTimer = null
  @@ -63,6 +63,7 @@ function selectTrack(trackId, { pushHash = true } = {}) {
     }
     for (const panel of panels) {
  +    if (!panel.dataset || !panel.dataset.track) continue
       panel.hidden = panel.dataset.track !== id
     }
  ```
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  curl -fsSL https://www.openaw.org/start.js | grep -n "querySelectorAll('.track-panel\[data-track\]')"
  ! curl -fsSL https://www.openaw.org/start.js | grep -q "querySelectorAll('.track-panel')"
  ```
  **Pass:** Exit `0` for both checks; in a browser on `https://www.openaw.org/start#task-engineering-stack`, `document.getElementById('task-engineering-stack').hidden === false` on load and after clicking every track tab.

---

## 3. `https://get.aitherium.com/{start.sh,awnix.ps1,awdk.sh,awsh.sh,awnix.sh}` 307 Login Wall (`OAW-02`)

- **Severity:** P0 Critical (Pipes 88 KB Next.js HTML login page into `sh` / PowerShell `iex`)
- **Affected Surface:** Cloudflare / Next.js app behind `https://get.aitherium.com`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - `HEAD https://get.aitherium.com/start.sh` → `HTTP/2 307`, `location: /login?returnUrl=%2Fstart.sh`
  - `HEAD https://get.aitherium.com/awnix.ps1` → `HTTP/2 307`, `location: /login?returnUrl=%2Fawnix.ps1`
  - `HEAD https://get.aitherium.com/awdk.sh` → `HTTP/2 307`, `location: /login?returnUrl=%2Fawdk.sh`
  - `HEAD https://get.aitherium.com/awsh.sh` → `HTTP/2 307`, `location: /login?returnUrl=%2Fawsh.sh`
  - `HEAD https://get.aitherium.com/awnix.sh` → `HTTP/2 307`, `location: /login?returnUrl=%2Fawnix.sh`
  - Following redirect (`curl -sSL https://get.aitherium.com/start.sh`) returns `HTTP/2 200`, `content-type: text/html; charset=utf-8` (88 KB Next.js login HTML).
  - By contrast, `HEAD https://get.aitherium.com/install.sh` returns `HTTP/2 308`, `location: https://aitherium.com/install.sh`.
- **Root Cause:** Next.js authentication middleware on `get.aitherium.com` intercepts all non-allowlisted paths with `307 /login?returnUrl=...`. Only `/install.sh` has a Cloudflare Single Redirect (`308`).
- **Concrete Remediation (Cloudflare Single Redirect Rules — Recommended):**
  Configure Cloudflare Single Redirects (`308 Permanent Redirect`) on zone `get.aitherium.com` matching `/install.sh`:
  - `https://get.aitherium.com/start.sh` → `308` → `https://a30.sh/awsh` (or `https://aitherium.com/install.sh`)
  - `https://get.aitherium.com/awsh.sh` → `308` → `https://a30.sh/awsh`
  - `https://get.aitherium.com/awdk.sh` → `308` → `https://a30.sh/awdk`
  - `https://get.aitherium.com/awnix.sh` → `308` → `https://raw.githubusercontent.com/Aitherium/awnix/main/install.sh`
  - `https://get.aitherium.com/awnix.ps1` → `308` → `https://a30.run/goodbye`
  *(Alternative: in Next.js `middleware.ts`, exempt `/^\/(start|awdk|awsh|awnix|install)\.(sh|ps1)$/` from auth middleware and serve static scripts with `Content-Type: text/plain; charset=utf-8`.)*
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  for f in start.sh awnix.ps1 awdk.sh awsh.sh awnix.sh; do
    hdr=$(curl -sSL -o /dev/null -w "code=%{http_code} type=%{content_type} final=%{url_effective}" "https://get.aitherium.com/${f}")
    echo "$f -> $hdr"
    echo "$hdr" | grep -q 'code=200'
    ! echo "$hdr" | grep -qiE 'text/html|/login'
  done
  ```
  **Pass:** Every script resolves to final `HTTP 200`, `content_type` is `text/plain` or `application/x-sh` (never `text/html`), `url_effective` does not contain `/login`, and `.sh` bodies begin with `#!/`.

---

## 4. `https://a30.sh/awnix` & `https://a30.run/awnix` Broken `pip install awnix`

- **Severity:** P0 Critical (100% installation failure on Linux, macOS, and Windows)
- **Affected Surface:** Cloudflare Worker serving `a30.sh/awnix`, `a30.sh/tool/awnix`, `a30.run/awnix`, and `a30.run/tool/awnix`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - `https://a30.sh/awnix` (`HTTP/2 200`): line `32` executes `_pip_install "$PY" 'awnix' || _pip_install "$PY" 'git+https://github.com/Aitherium/awnix.git'`.
  - `https://a30.run/awnix` (default UA): line `14` prints `pip install awnix`.
  - `https://a30.run/awnix` (PowerShell UA `WindowsPowerShell/5.1.22621.1`): lines `25` and `28` run `pip install --user --upgrade awnix` and `git+https://github.com/Aitherium/awnix.git`.
  - `GET https://pypi.org/pypi/awnix/json` returns **`HTTP 404`**; `Aitherium/awnix` is a `bootc` Linux OS image repository with zero `pyproject.toml` or `setup.py`.
- **Root Cause:** `awnix` was auto-generated in the `a30.sh` / `a30.run` catalog as a generic PyPI `tool` instead of an OS/WSL2 launcher.
- **Concrete Remediation (`a30.sh` / `a30.run` Worker handler for `/awnix` & `/tool/awnix`):**
  1. Replace the `a30.sh/awnix` response with a safe POSIX `sh` launcher that prints verified OS/WSL2 options (never running `pip` and never flashing a disk without explicit user `--disk` confirmation):
     ```sh
     #!/usr/bin/env sh
     set -eu
     cat <<'EOF'
     [a30.sh/awnix] awnix is an immutable bootc Linux OS (not a pip package).

     Choose your installation target:
       1. Bare-metal / USB ISO (x86_64):
          https://github.com/Aitherium/awnix/releases/latest
       2. Bare-metal disk flasher (Linux, inspect & pass --disk explicitly):
          curl -fsSL https://raw.githubusercontent.com/Aitherium/awnix/main/install.sh -o awnix-install.sh
          bash awnix-install.sh --help
       3. Existing bootc Linux host:
          sudo bootc switch ghcr.io/aitherium/awnix:latest
       4. Windows WSL2 (no reboot):
          irm https://a30.run/goodbye | iex

     Docs & Source: https://github.com/Aitherium/awnix
     EOF
     ```
  2. Update `a30.run/awnix` (PowerShell UA) to delegate cleanly to `https://a30.run/goodbye` (Windows Goodbye WSL2 installer) and remove `pip install awnix` from the default-UA text card.
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  ! curl -fsSL https://a30.sh/awnix | grep -qi 'pip'
  ! curl -fsSL https://a30.run/awnix | grep -qi 'pip'
  ! curl -fsSL -A "Mozilla/5.0 (Windows NT; Windows NT 10.0; en-US) WindowsPowerShell/5.1.22621.1" https://a30.run/awnix | grep -qi 'pip'
  curl -fsSL https://a30.sh/awnix | sh
  ```
  **Pass:** Zero `pip` references across all three endpoints; `curl -fsSL https://a30.sh/awnix | sh` exits `0` and displays valid ISO / `bootc` / WSL2 instructions.

---

## 5. `https://a30.sh/awsh` & `https://a30.sh/opencopilot` (and `a30.run/{awsh,opencopilot}`) `0.0.0.0:8362` Exposure & `opencopilot.dev` Slug (`AWSH-01`, `AWSH-08`)

- **Severity:** P0 Critical (Exposes local agent harness daemon on all network interfaces `0.0.0.0:8362` persistently via `loginctl enable-linger`) + P1 High (Pack slug mismatch `opencopilot.dev` vs canonical `opencopilot-dev`)
- **Affected Surface:** Cloudflare Worker serving `a30.sh/awsh`, `a30.sh/opencopilot`, `a30.run/awsh`, and `a30.run/opencopilot`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - `a30.sh/awsh` and `a30.sh/opencopilot` share identical body lines:
    - Line `161`: `adk pack enable opencopilot.dev >/dev/null 2>&1 || true` (non-canonical dot slug; canonical `Aitherium/awpack/packs/` slug is `opencopilot-dev`)
    - Line `173`: `ExecStart="$HOME/.local/bin/adk" harness serve --host 0.0.0.0 --port 8362` (binds every LAN/Wi-Fi interface, contradicting `a30.run/awsh` line `58` which binds `127.0.0.1:8363`)
    - Line `180`: `loginctl enable-linger ...` (persists the exposed `0.0.0.0:8362` socket across logout/reboot)
  - `a30.run/awsh` and `a30.run/opencopilot` (PowerShell UA) line `48`: `try { & adk pack enable opencopilot.dev *>$null } catch {}`.
- **Root Cause:** Shared installer template hardcoded `--host 0.0.0.0` and the legacy dot-separated pack slug `opencopilot.dev`.
- **Concrete Patch (Unified Diff):**
  ```diff
  --- a/a30.sh/awsh
  +++ b/a30.sh/awsh
  @@ -158,7 +158,7 @@ AITHERCFG
   
   # 3. Enable opencopilot-dev pack (best-effort, non-fatal)
   if [ "$_AITHER_ISOLATED" -eq 0 ] && command -v adk >/dev/null 2>&1 && [ "${AITHER_NO_EXEC:-0}" != "1" ]; then
  -  adk pack enable opencopilot.dev >/dev/null 2>&1 || true
  +  adk pack enable opencopilot-dev >/dev/null 2>&1 || true
   fi
   
   # 4. Install & start persistent systemd user daemon (:8362) when systemd is running
  @@ -170,7 +170,7 @@ Description=Aither Local Harness Daemon
   After=network.target
   
   [Service]
  -ExecStart="$HOME/.local/bin/adk" harness serve --host 0.0.0.0 --port 8362
  +ExecStart="$HOME/.local/bin/adk" harness serve --host ${AITHER_HARNESS_HOST:-127.0.0.1} --port 8362
   Restart=always
   RestartSec=3
  ```
  And in `a30.run/{awsh,opencopilot}` (PowerShell UA):
  ```diff
  --- a/a30.run/awsh.ps1
  +++ b/a30.run/awsh.ps1
  @@ -45,7 +45,7 @@ if (-not $wheelInstalled) {
   }
   
  -# 3. Enable opencopilot.dev pack (best-effort, non-fatal)
  -try { & adk pack enable opencopilot.dev *>$null } catch {}
  +# 3. Enable opencopilot-dev pack (best-effort, non-fatal)
  +try { & adk pack enable opencopilot-dev *>$null } catch {}
  ```
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  for u in https://a30.sh/awsh https://a30.sh/opencopilot; do
    ! curl -fsSL "$u" | grep -q -- '--host 0\.0\.0\.0'
    curl -fsSL "$u" | grep -q -- '127\.0\.0\.1.*--port 8362'
    curl -fsSL "$u" | grep -q 'adk pack enable opencopilot-dev'
  done
  for u in https://a30.run/awsh https://a30.run/opencopilot; do
    curl -fsSL -A "Mozilla/5.0 (Windows NT; Windows NT 10.0; en-US) WindowsPowerShell/5.1.22621.1" "$u" | grep -q 'adk pack enable opencopilot-dev'
  done
  ```
  **Pass:** Zero `--host 0.0.0.0` occurrences; loopback default `127.0.0.1` (`${AITHER_HARNESS_HOST:-127.0.0.1}`) and canonical `opencopilot-dev` present in all four endpoints.

---

## 6. `https://a30.sh/awdk` Missing `~/.local/bin` PATH Export, License Label & Docs URL

- **Severity:** P1 High (`adk: command not found` on fresh systems + misleading license claim + wrong docs link)
- **Affected Surface:** Cloudflare Worker serving `https://a30.sh/awdk`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - Line `3`: `# Bootstrap the open-source adk CLI...` (`Aitherium/awdk` is licensed `BUSL-1.1`, not OSI open-source).
  - Lines `33–39`: runs `_pip_install "$PY" awdk` without persisting `$HOME/.local/bin` (or Python userbase `bin`) into shell rc files or printing a `PATH` reminder if `adk` is absent from `$PATH`.
  - Line `39`: prints `Docs: https://goodbyewindows.sh/?skip=1#prospector` (unrelated Windows debloat page).
- **Root Cause:** Template lacked `a30.sh/awsh`'s PATH persistence block and retained a copy-pasted Prospector campaign URL.
- **Concrete Patch (Unified Diff for `a30.sh/awdk`):**
  ```diff
  --- a/a30.sh/awdk
  +++ b/a30.sh/awdk
  @@ -1,6 +1,6 @@
   #!/usr/bin/env sh
   # AWDK (Aither Agent Development Kit)
  -# Bootstrap the open-source adk CLI, hardware-aware local model setup (CPU or GPU), agent skills, Decision Cards, and awstorage.
  +# Bootstrap the BUSL-1.1 adk CLI, hardware-aware local model setup (CPU or GPU), agent skills, Decision Cards, and awstorage.
   # Catalog: https://index.aitherium.com/catalog/#launcher:awdk
   set -eu
  @@ -31,9 +31,20 @@ fi
   printf 'Installing / upgrading awdk via %s...\n' "$PY"
   _pip_install "$PY" awdk
  +USER_BIN="$("$PY" -c 'import site, os; print(os.path.join(site.getuserbase(), "bin"))' 2>/dev/null || printf '%s' "$HOME/.local/bin")"
  +export PATH="$USER_BIN:$HOME/.local/bin:$PATH"
  +for rc in "$HOME/.profile" "$HOME/.bashrc" "$HOME/.zshrc"; do
  +  if [ -f "$rc" ] && ! grep -Fq "$USER_BIN" "$rc" 2>/dev/null; then
  +    printf '\nexport PATH="%s:$PATH"\n' "$USER_BIN" >> "$rc"
  +  fi
  +done
   "$PY" -m adk --version || true
   printf '\nReady. Next steps (run in your interactive terminal):\n'
  +if ! command -v adk >/dev/null 2>&1; then
  +  printf '  export PATH="%s:$PATH"   # or open a new terminal\n' "$USER_BIN"
  +fi
   printf '  adk onboard --quick    # hardware-aware local model setup (CPU or GPU)\n'
   printf '  adk bonsai-local       # serve a local model at $0, no Docker needed\n'
   printf '  adk start              # chat with your local agent\n'
  -printf 'Docs: https://goodbyewindows.sh/?skip=1#prospector\n'
  +printf 'Docs: https://github.com/Aitherium/awdk\n'
  ```
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  curl -fsSL https://a30.sh/awdk | grep -q 'export PATH='
  curl -fsSL https://a30.sh/awdk | grep -q 'BUSL-1.1'
  ! curl -fsSL https://a30.sh/awdk | grep -q 'goodbyewindows\.sh'
  curl -fsSL https://a30.sh/awdk | grep -q 'github\.com/Aitherium/awdk'
  ```
  **Pass:** Script exports/persists `$USER_BIN`/`$HOME/.local/bin`, accurately states `BUSL-1.1`, removes `goodbyewindows.sh`, and links to `https://github.com/Aitherium/awdk`.

---

## 7. `https://aitherium.com/playbooks/aither-bootstrap.sh` PEP 668 Failure on Modern Linux

- **Severity:** P1 High (Hard failure on Ubuntu 24.04, Debian 12+, Fedora 38+, and Arch Linux system Python)
- **Affected Surface:** `https://aitherium.com/playbooks/aither-bootstrap.sh`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - Lines `50–52`:
    ```bash
    python3 -m pip install --user --upgrade pip setuptools wheel >/dev/null 2>&1 || true
    python3 -m pip install --user awdk \
      || die "pip install awdk failed (retry: python3 -m pip install --user --upgrade pip)"
    ```
  - On PEP 668 externally-managed Python environments (`EXTERNALLY-MANAGED` marker present), `python3 -m pip install --user awdk` aborts with `error: externally-managed-environment`.
  - *(Secondary observation, line `31`)*: `curl -fsSL "$BONSAI_INSTALLER" | sh -s -- ...` should use `| bash -s --` for consistency with bash-based installers.
- **Root Cause:** Playbook invokes bare `pip install --user` without preferring `uv tool install` or falling back to `--break-system-packages`.
- **Concrete Patch (Unified Diff for `playbooks/aither-bootstrap.sh`):**
  ```diff
  --- a/playbooks/aither-bootstrap.sh
  +++ b/playbooks/aither-bootstrap.sh
  @@ -47,9 +47,16 @@ step "awdk (pip)"
   if ! command -v python3 >/dev/null 2>&1; then
     die "python3 not found — install Python 3.10+ first, then re-run"
   fi
  -python3 -m pip install --user --upgrade pip setuptools wheel >/dev/null 2>&1 || true
  -python3 -m pip install --user awdk \
  -  || die "pip install awdk failed (retry: python3 -m pip install --user --upgrade pip)"
  +if command -v uv >/dev/null 2>&1; then
  +  uv tool install --upgrade awdk \
  +    || die "uv tool install awdk failed"
  +else
  +  python3 -m pip install --user --upgrade awdk 2>/dev/null \
  +    || python3 -m pip install --user --upgrade --break-system-packages awdk \
  +    || die "pip install awdk failed (install uv via https://astral.sh/uv or retry with --break-system-packages)"
  +fi
  +export PATH="$HOME/.local/bin:$PATH"
   ok "awdk installed"
  ```
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  curl -fsSL https://aitherium.com/playbooks/aither-bootstrap.sh | grep -E 'uv tool install|--break-system-packages'
  curl -fsSL https://aitherium.com/playbooks/aither-bootstrap.sh | bash -n
  ```
  **Pass:** Script passes `bash -n`, handles PEP 668 via `uv tool install` and/or `--break-system-packages`, and exports `$HOME/.local/bin` on `PATH`.

---

## 8. `https://artifact.aitherium.com/awnix-x86_64.iso` Stale `2026.11.22` ISO, SHA-256 Mismatch & `immutable` Cache Header

- **Severity:** P0 Critical (Guaranteed SHA-256 checksum failure against latest `awnix-iso-2026.12.25` release + 1-year `immutable` cache poisoning on an unversioned URL)
- **Affected Surface:** Cloudflare R2 / CDN behind `https://artifact.aitherium.com/awnix-x86_64.iso`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - `HEAD https://artifact.aitherium.com/awnix-x86_64.iso`:
    - `HTTP/2 200`
    - `content-length: 3472410624` (matches 33-day-old `awnix-iso-2026.11.22`, SHA-256 `9c6c1a37feb196184cd2c8f18fe03a6f4caa3fe335609d35a70000c9c1f010a6`)
    - `cache-control: public, max-age=31536000, immutable` (1-year `immutable` header on an unversioned `"latest"` path!)
  - `https://github.com/Aitherium/awnix/releases/download/awnix-iso-2026.12.25/awnix-iso.json`:
    - `"tag": "awnix-iso-2026.12.25"`
    - `"size": 3545395200` (**72,984,576 bytes larger** than `artifact.aitherium.com`)
    - `"sha256": "b4103e39192e698de610d03e40e2bd9d152e4208895a4ba3096938839ebb8cb8"`
    - `"urls": { "single": "https://artifact.aitherium.com/awnix-x86_64.iso" }`
- **Root Cause:** (1) The `2026.12.25` ISO build published `awnix-iso.json` to GitHub Releases without uploading the assembled ISO to R2. (2) Serving `Cache-Control: public, max-age=31536000, immutable` on a mutable filename causes Cloudflare POPs and proxies to serve stale bytes indefinitely even after R2 is overwritten.
- **Concrete Remediation (R2 Upload + Versioned URLs + Cache-Control Fix):**
  1. Upload versioned ISO + `.sha256` sidecar to R2:
     - `awnix-x86_64-2026.12.25.iso` (size `3545395200`, SHA-256 `b4103e39192e698de610d03e40e2bd9d152e4208895a4ba3096938839ebb8cb8`) with `Cache-Control: public, max-age=31536000, immutable`.
     - Update `awnix-iso-2026.12.25/awnix-iso.json` `"urls.single"` to `https://artifact.aitherium.com/awnix-x86_64-2026.12.25.iso`.
  2. For the unversioned alias `https://artifact.aitherium.com/awnix-x86_64.iso`:
     - Serve a `302 Found` redirect to `https://artifact.aitherium.com/awnix-x86_64-2026.12.25.iso` with `Cache-Control: public, max-age=300, must-revalidate` (OR overwrite the R2 object with `Cache-Control: public, max-age=300, must-revalidate` — NEVER `immutable`), then purge Cloudflare edge cache for `https://artifact.aitherium.com/awnix-x86_64.iso`.
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  EXPECTED_LEN=$(curl -fsSL https://github.com/Aitherium/awnix/releases/download/awnix-iso-2026.12.25/awnix-iso.json | jq -r .size)
  ACTUAL_HDRS=$(curl -fsSLI https://artifact.aitherium.com/awnix-x86_64.iso)
  echo "$ACTUAL_HDRS" | grep -iE '^(HTTP/|content-length:|cache-control:|location:)'
  ACTUAL_LEN=$(echo "$ACTUAL_HDRS" | awk 'tolower($1)=="content-length:"{gsub(/\r/,"",$2); len=$2} END{print len}')
  test "$ACTUAL_LEN" = "$EXPECTED_LEN"
  ! curl -fsSI https://artifact.aitherium.com/awnix-x86_64.iso | grep -qi 'cache-control:.*immutable'
  ```
  **Pass:** Final `content-length` equals `3545395200` (and downloaded SHA-256 equals `b4103e39192e698de610d03e40e2bd9d152e4208895a4ba3096938839ebb8cb8`), and the unversioned alias does not emit `immutable`.

---

## 9. `https://goodbyewindows.sh` Returns HTML to PowerShell User-Agents (`C-05`)

- **Severity:** P0 Critical (`irm https://goodbyewindows.sh | iex` fails with PowerShell parse errors on Windows PowerShell 5.1 and PowerShell 7)
- **Affected Surface:** Cloudflare Pages / Worker behind `https://goodbyewindows.sh`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - Windows PowerShell 5.1 UA (`Mozilla/5.0 (Windows NT; Windows NT 10.0; en-US) WindowsPowerShell/5.1.22621.1`) and PowerShell 7 UA (`PowerShell/7.4.6`) both receive `HTTP/2 200`, `content-type: text/html`, `cf-cache-status: HIT`, NO `Vary: User-Agent`, body `<!doctype html><html lang="en">...<title>Windows Goodbye</title>`.
  - Direct script paths `https://goodbyewindows.sh/install.ps1` and `https://goodbyewindows.sh/WindowsGoodbye.ps1` both return `HTTP/2 404`.
  - Meanwhile `https://a30.run/goodbye` with PowerShell UA returns `HTTP/2 200`, `content-type: text/plain; charset=utf-8`, `cache-control: no-cache`, serving the real PowerShell bootstrapper.
- **Root Cause:** `goodbyewindows.sh` is served as a static edge-cached HTML page without UA-based script routing, `Vary: User-Agent`, or a cache bypass rule for PowerShell callers.
- **Concrete Remediation (Cloudflare Pages Function `functions/index.js` + Cache Rule):**
  1. Add UA routing on `goodbyewindows.sh/`:
     ```js
     export async function onRequestGet({ request, next }) {
       const ua = request.headers.get("user-agent") || "";
       if (/\b(WindowsPowerShell|PowerShell)\//i.test(ua)) {
         const resp = await fetch("https://a30.run/goodbye", {
           headers: { "user-agent": ua },
         });
         return new Response(resp.body, {
           status: resp.status,
           headers: {
             "content-type": "text/plain; charset=utf-8",
             "cache-control": "no-store",
             "vary": "User-Agent",
           },
         });
       }
       const res = await next();
       const headers = new Headers(res.headers);
       headers.append("vary", "User-Agent");
       return new Response(res.body, { status: res.status, headers });
     }
     ```
  2. Add a Cloudflare Cache Rule on `goodbyewindows.sh` to **Bypass Cache** when `http.user_agent contains "PowerShell"` (so browser HTML cache hits never leak to PowerShell callers).
  3. Also expose `/install.ps1` and `/WindowsGoodbye.ps1` directly as `text/plain; charset=utf-8`.
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  for ua in \
    "Mozilla/5.0 (Windows NT; Windows NT 10.0; en-US) WindowsPowerShell/5.1.22621.1" \
    "Mozilla/5.0 (Windows NT 10.0; Microsoft Windows 10.0.22621; en-US) PowerShell/7.4.6"; do
    curl -fsSI -A "$ua" https://goodbyewindows.sh | grep -qi 'content-type:.*text/plain'
    curl -fsSI -A "$ua" https://goodbyewindows.sh | grep -qi 'vary:.*user-agent'
    ! curl -fsSL -A "$ua" https://goodbyewindows.sh | head -n 1 | grep -qi '<!doctype html'
  done
  curl -fsSI -A "Mozilla/5.0" https://goodbyewindows.sh | grep -qi 'content-type:.*text/html'
  ```
  **Pass:** PowerShell 5.1 and 7 UAs receive `HTTP 200` `text/plain` PowerShell code (never HTML) with `Vary: User-Agent`, while browser UAs still receive the `text/html` landing page.

---

## 10. `https://gateway.aitherium.com` HTTP 530 Cloudflare Tunnel Error 1033 (`AWSH-02`)

- **Severity:** P0 Critical (Breaks legacy `awsh` `aither setup connect` default `AITHERIUM_GATEWAY_URL`)
- **Affected Surface:** Cloudflare Zero Trust Tunnel & DNS record for `gateway.aitherium.com`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - `HEAD https://gateway.aitherium.com`: `HTTP/2 530`, `content-type: text/html; charset=UTF-8`, `retry-after: 120`, `server: cloudflare`, `cf-ray: a6f9dc9a59533d6e-ORD`.
  - `GET https://gateway.aitherium.com`: `<title>Cloudflare Tunnel error | gateway.aitherium.com | Cloudflare</title>` with `errorCode: 1033` (Cloudflare Tunnel connector offline / unregistered).
- **Root Cause:** The DNS CNAME for `gateway.aitherium.com` points to a `*.cfargotunnel.com` tunnel whose `cloudflared` daemon is disconnected or retired.
- **Concrete Remediation (Cloudflare Zero Trust / DNS):**
  - **Option A (Restore gateway origin):** Reconnect `cloudflared` on the gateway host (confirming active connections via `cloudflared tunnel info <tunnel-id>`), OR repoint the `gateway.aitherium.com` DNS record to the active production gateway origin backing `api.aitherium.com` / `mcp.aitherium.com`.
  - **Option B (Clean deprecation redirect for older `awsh` clients):** Remove the dead `*.cfargotunnel.com` CNAME and configure a Cloudflare Single Redirect (`308 Permanent Redirect`, preserving path and HTTP method) to `https://api.aitherium.com/$1` (or `https://mcp.aitherium.com/$1`).
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  code=$(curl -sS -o /dev/null -w "%{http_code}" https://gateway.aitherium.com/health)
  echo "HTTP $code"
  test "$code" = "200" -o "$code" = "308" -o "$code" = "401"
  ! curl -sS https://gateway.aitherium.com | grep -q 'Cloudflare Tunnel error'
  ```
  **Pass:** Never returns `530` or Cloudflare Tunnel Error `1033`; returns `200` on `/health`, `308` to a live healthy gateway, or `401` JSON on auth-gated root.

---

## 11. `https://shadowbroker.aitherium.com` HTTP 503 Maintenance Fallback (`OAW-07`)

- **Severity:** P1 High (Directly linked from live `openaw.org` navigation & pages, plus `a30.sh/microsec`)
- **Affected Surface:** Cloudflare Worker / fallback route on `https://shadowbroker.aitherium.com`
- **Verified Live Probe Evidence (`2026-12-25T18:20Z`):**
  - `HEAD https://shadowbroker.aitherium.com/`: `HTTP/2 503`, `content-type: text/plain;charset=UTF-8`, `cache-control: no-store`, `retry-after: 120`, `x-aither-fallback: 1`, `x-aither-maintenance: 1`, `cf-ray: a6f9dc9fbdc11aeb-ORD`.
  - `GET https://shadowbroker.aitherium.com/`: `Scheduled maintenance` (21 bytes plain text).
- **Root Cause:** The edge fallback Worker for `shadowbroker.aitherium.com` is stuck serving its static `503` maintenance response (`x-aither-maintenance: 1`), either because maintenance mode was left enabled or the upstream ShadowBroker origin/tunnel is down.
- **Concrete Remediation:**
  1. **If ShadowBroker is meant to be live:** Restore the upstream ShadowBroker origin/tunnel, verify origin health, and clear the Cloudflare Worker `x-aither-maintenance` flag.
  2. **If ShadowBroker is intentionally offline / pre-GA:** Replace the raw `503 Scheduled maintenance` plain-text response with a `200` informational status page or `302 Found` redirect to `https://www.openaw.org/grants#osint` so visitors never hit a dead 503 wall. In `Aitherium/openaw`, all user-facing links now route to `/grants#osint` by default and can be pointed to an operator-hosted console via the `SHADOWBROKER_URL` env var once healthy.
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  HDRS=$(curl -sSI https://shadowbroker.aitherium.com/)
  echo "$HDRS" | grep -iE '^(HTTP/|x-aither-maintenance:|content-type:|location:)'
  code=$(curl -sS -o /dev/null -w "%{http_code}" https://shadowbroker.aitherium.com/)
  test "$code" = "200" -o "$code" = "302"
  ! echo "$HDRS" | grep -qi '^x-aither-maintenance: 1'
  ```
  **Pass:** Returns `HTTP 200` (live console or status page) or `302` redirect to live OSINT docs; `x-aither-maintenance: 1` is absent; never returns `503`.

---

## 12. `https://opencopilot.dev`, `https://a30.sh/opencopilot` & `https://a30.run/opencopilot` (`OCP-LIVE-01..10`)

- **Severity:** P0 Critical (Remote network exposure via `0.0.0.0:8362`, broken fresh-user onboarding commands, license/version drift, and missing discovery endpoints)
- **Affected Surfaces:**
  - `https://opencopilot.dev/` (`/` + `/guard` + `/api/copilot/manifest` + `/api/copilot/config` + `/spec/fusion-policy.schema.json` + `/llms.txt` + `/api/health` + `/robots.txt` + `/sitemap.xml` + `/mcp`)
  - `https://a30.sh/opencopilot` & `https://a30.run/opencopilot`
  - PyPI `openaw-copilot` & GitHub Releases (`Aitherium/opencopilot`, `Aitherium/awcopilot`)
- **Verified Live Defect Inventory (`OCP-LIVE-01` through `OCP-LIVE-10`):**
  1. **`OCP-LIVE-01` (`AWCOP-13`, P0 Critical):** `https://a30.sh/opencopilot` (lines 173, 180) writes a persistent `loginctl enable-linger` systemd unit binding `adk harness serve --host 0.0.0.0 --port 8362` (exposing the local harness daemon on all interfaces) and prints phantom `adk harness up`, `adk solve --fusion`, and `awsh guard|shield|...` commands (lines 229–235).
     - **Remediation:** Change the systemd `ExecStart` host to `--host "${AITHER_HARNESS_HOST:-127.0.0.1}"`, replace `adk harness up` → `adk harness ensure`, replace `adk solve --fusion` → `adk fusion run`, and replace `awsh guard|shield` with `opencopilot guard|shield`.
  2. **`OCP-LIVE-02` (P1 High):** `https://a30.sh/opencopilot` (line 161) and `https://a30.run/opencopilot` (PowerShell line 48, curl line 2) execute `adk pack enable opencopilot.dev` using the non-canonical dot slug without installing the pack first.
     - **Remediation:** Switch to `adk pack install opencopilot-dev && adk pack enable opencopilot-dev`.
  3. **`OCP-LIVE-03` (P1 High):** `https://a30.sh/opencopilot` (line 64) and `https://a30.run/opencopilot` (PowerShell line 23) fallback `uv tool install` omits `--with-executables-from openaw-copilot,awrouter`, silently dropping the `opencopilot` CLI executable on fallback paths.
     - **Remediation:** Add `--with-executables-from openaw-copilot,awrouter` to every fallback `uv tool install` invocation.
  4. **`OCP-LIVE-04` (P0 Critical):** Live `https://opencopilot.dev/` (`[pre 1]`) and `/api/copilot/config?preset=byok-starter` emit `awsh mode use engineering-team` without installing `awsh-tui`, and `adk pack enable mode-*` without `adk pack install`.
     - **Remediation:** Include `uv tool install awsh-tui` in the quickstart prerequisites and always emit `adk pack install <slug> && adk pack enable <slug>`.
  5. **`OCP-LIVE-05` (`AWCOP-14`, P0/P1):** Live `https://opencopilot.dev/`, `/guard`, and `/api/copilot/manifest` still serve `Apache-2.0` (repo root `LICENSE` is `MITNC-1.0`), stale versions (`0.4.0` / `4.6.2` / `4.2.8`), dot slug `opencopilot.dev`, owner hardware model IDs (`aitherzeal-35b-dgx`, `bonsai2.5-27b-5090`), and HTTP `404` on `/spec/fusion-policy.schema.json`.
     - **Remediation:** Deploy the updated `Aitherium/openaw` worker (`MITNC-1.0`, canonical `opencopilot-dev`, scrubbed generic hardware descriptions, `byok-starter` preset, `awcopilot` extension card) and publish `/spec/fusion-policy.schema.json` from `Aitherium/opencopilot`.
  6. **`OCP-LIVE-06` (P1 High):** Live `https://opencopilot.dev/api/copilot/config?preset=hybrid-deepseek` silently falls back to `sovereign` instead of honoring the requested preset.
     - **Remediation:** Register `hybrid-deepseek` (or explicitly return the matched preset / validation error) in the live `opencopilot.dev` Worker preset table.
  7. **`OCP-LIVE-07` (P1 High):** Live `https://opencopilot.dev/llms.txt` and `https://opencopilot.dev/api/health` return HTTP `404`.
     - **Remediation:** Route `/llms.txt` (200 `text/plain`) and `/api/health` (200 JSON `{"ok":true}`) on the `opencopilot.dev` hostname as well as `www.openaw.org`.
  8. **`OCP-LIVE-08` (P2 Medium):** Live `https://opencopilot.dev/robots.txt` and `https://opencopilot.dev/sitemap.xml` emit `https://www.openaw.org` URLs instead of canonical `https://opencopilot.dev` URLs.
     - **Remediation:** Derive the sitemap/robots origin dynamically from the request host (`https://opencopilot.dev` when served on `COPILOT_HOSTS`).
  9. **`OCP-LIVE-09` (P2 Medium):** Live `https://opencopilot.dev/mcp` enforces HTTP `401` auth-required (good), but the generated `.mcp.json` / `openaw_mcp` config snippet omits OAuth / bearer authentication setup instructions.
     - **Remediation:** Include bearer / AitherIdentity OAuth setup comments/headers alongside the `https://opencopilot.dev/mcp` endpoint in the generated client config docs.
  10. **`OCP-LIVE-10` (`AWCOP-16`, P2 Medium):** PyPI `openaw-copilot` (`0.4.1`) still lists `Apache-2.0` metadata and `v0.4.1` has no GitHub Release object; `Aitherium/awcopilot` needs a new tag release after onboarding fixes merge.
      - **Remediation:** Publish `openaw-copilot` `v0.4.2` to PyPI and GitHub Releases (reconciling `MITNC-1.0` and all CLI/schema fixes) and cut `Aitherium/awcopilot` `v5.2.3` once the remediation PRs merge.
- **Post-Fix Verification & Pass Criteria:**
  ```bash
  # 1. Verify a30.sh/opencopilot defaults to 127.0.0.1 and canonical pack commands
  curl -fsSL https://a30.sh/opencopilot | grep -Eq '127\.0\.0\.1|AITHER_HARNESS_HOST:-127\.0\.0\.1'
  ! curl -fsSL https://a30.sh/opencopilot | grep -q -- '--host 0\.0\.0\.0'
  ! curl -fsSL https://a30.sh/opencopilot | grep -q 'adk harness up'
  curl -fsSL https://a30.sh/opencopilot | grep -q 'adk pack install opencopilot-dev'

  # 2. Verify live opencopilot.dev manifest, license, presets, schema & discovery endpoints
  curl -fsSL https://opencopilot.dev/api/copilot/manifest | grep -q '"license":"MITNC-1.0"'
  ! curl -fsSL https://opencopilot.dev/api/copilot/manifest | grep -Eq 'bonsai2\.5-27b-5090|RTX 5090|DGX Spark'
  curl -fsSL -o /dev/null -w "%{http_code}\n" https://opencopilot.dev/api/health
  curl -fsSL -o /dev/null -w "%{http_code}\n" https://opencopilot.dev/llms.txt
  curl -fsSL -o /dev/null -w "%{http_code}\n" https://opencopilot.dev/spec/fusion-policy.schema.json
  ```
  **Pass:** Zero `--host 0.0.0.0` bindings or `adk harness up` / `adk solve --fusion` commands in `a30.sh/opencopilot` and `a30.run/opencopilot`; `opencopilot.dev` serves `MITNC-1.0`, zero owner hardware strings, `byok-starter` preset, and `200` on `/api/health`, `/llms.txt`, and `/spec/fusion-policy.schema.json`.

