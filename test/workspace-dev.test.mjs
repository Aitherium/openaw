// node --test cloudflare/openaw-app/test/workspace-dev.test.mjs
// End-to-end real-SQLite D1 tests for:
// 1. Aionyn OIDC ?next= preservation + GET /invite/:token landing card & signed-in auto-accept
// 2. Space GitHub Repo Import (POST /api/projects/:slug/github/import) & Create Repo fail-closed + live flow
// 3. Scoped Dev Workspaces (tunnel.aitherium.com + *.a30.run) & teardown
// 4. PR Preview Containers (awrun/AitherComet/AitherFlow) + signed GitHub pull_request webhook auto-preview
// 5. Private-Space ACL isolation (404 for non-members) + MCP & OpenAPI registration
import assert from 'node:assert/strict'
import { createHash, createHmac, generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { startSelfHostServer } from '../src/selfhost-server.mjs'

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

test('Dogfooding flow: Aionyn ?next= invite landing, auto-accept, GitHub import/create, Dev Workspaces & PR Previews', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'openaw-dev-test-'))
  const ownerPat = 'oaw_pat_dev_owner_token_1111111'
  const guestPat = 'oaw_pat_dev_guest_token_2222222'
  const outsiderPat = 'oaw_pat_dev_outsider_3333333'
  const webhookSecret = 'whsec_test_openaw_dev_preview_999'
  let srv = null

  try {
    srv = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      orgName: 'openAW Dev Test',
      privateInstance: false,
      extraEnv: {
        GITHUB_WEBHOOK_SECRET: webhookSecret,
      },
    })

    // Seed owner, guest (revenge-3), outsider, and private Space
    await srv.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_owner', 'waizns', 'Waizns')`).run()
    await srv.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_guest', 'revenge3', 'Revenge 3')`).run()
    await srv.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_out', 'outsider', 'Outsider')`).run()
    for (const [id, uid, tok] of [
      ['t_owner', 'u_owner', ownerPat],
      ['t_guest', 'u_guest', guestPat],
      ['t_out', 'u_out', outsiderPat],
    ]) {
      await srv.db.prepare(
        `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?, ?, ?, ?, 'read write', '2030-01-01T00:00:00.000Z')`
      ).bind(id, uid, id, sha256(tok)).run()
    }
    await srv.db.prepare(
      `INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('p_ux', 'openaw-ux', 'openAW UX & Platform', 'private', 'invite')`
    ).run()
    await srv.db.prepare(`INSERT INTO memberships (project_id, user_id, role) VALUES ('p_ux', 'u_owner', 'owner')`).run()
    await srv.db.prepare(
      `INSERT INTO channels (id, project_id, key, name, type, topic) VALUES ('ch_ux_gh', 'p_ux', 'github', 'github', 'feed', 'GitHub & Previews')`
    ).run()

    // 1. Mint Aionyn invite link -> returns /invite/<token>
    const invRes = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/invites`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'contributor', max_uses: 5, expires_in_days: 14 }),
    })
    assert.equal(invRes.status, 201)
    const invData = await invRes.json()
    assert.ok(invData.token)
    assert.ok(invData.invite_url.includes(`/invite/${invData.token}`))

    // 2. Signed-out visitor hitting /invite/:token sees clean Obsidian Aionyn sign-up card
    const anonInv = await fetch(`${srv.baseUrl}/invite/${invData.token}`, { redirect: 'manual' })
    assert.equal(anonInv.status, 200)
    const invHtml = await anonInv.text()
    assert.ok(invHtml.includes('openAW UX &amp; Platform'))
    assert.ok(invHtml.includes(`/auth/aitherium/start?screen_hint=signup&amp;next=%2Finvite%2F${invData.token}`))
    assert.ok(!invHtml.includes('<script'), 'Invite landing page must be strict-CSP zero-script')

    // 3. Aionyn OIDC start preserves ?next=/invite/<token> inside state cookie (4th b64url segment)
    const oidcRes = await fetch(
      `${srv.baseUrl}/auth/aitherium/start?screen_hint=signup&next=${encodeURIComponent(`/invite/${invData.token}`)}`,
      { redirect: 'manual' }
    )
    assert.equal(oidcRes.status, 303)
    const loc = oidcRes.headers.get('location') || ''
    assert.ok(loc.includes('screen_hint=signup'))
    const setCookieHdr = oidcRes.headers.get('set-cookie') || ''
    const stateVal = (setCookieHdr.match(/oaw_oauth=([^;]+)/) || [])[1] || ''
    assert.equal(stateVal.split('.').length, 4, 'State cookie must preserve encoded next destination')

    // 4. Signed-in guest hitting /invite/:token lands on explicit "Join?" confirmation (/#invite=<token>), then accepts via POST /api/invites/:token/accept
    const joinRes = await fetch(`${srv.baseUrl}/invite/${invData.token}`, {
      headers: { authorization: `Bearer ${guestPat}` },
      redirect: 'manual',
    })
    assert.equal(joinRes.status, 303)
    assert.equal(joinRes.headers.get('location'), `/#invite=${invData.token}`)

    const acceptRes = await fetch(`${srv.baseUrl}/api/invites/${invData.token}/accept`, {
      method: 'POST',
      headers: { authorization: `Bearer ${guestPat}`, 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(acceptRes.status, 200)
    const acceptJson = await acceptRes.json()
    assert.equal(acceptJson.ok, true)
    assert.equal(acceptJson.role, 'contributor')

    // Verify guest is now a contributor in the private Space while outsider still gets 404!
    const outOv = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/dev/overview`, {
      headers: { authorization: `Bearer ${outsiderPat}` },
    })
    assert.equal(outOv.status, 404, 'Outsider must get 404 on private Space dev overview')

    const guestOv = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/dev/overview`, {
      headers: { authorization: `Bearer ${guestPat}` },
    })
    assert.equal(guestOv.status, 200)
    assert.equal((await guestOv.json()).project.role, 'contributor')

    // 5. Owner imports an existing GitHub repo into the Space
    const impRes = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/github/import`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        repo: 'https://github.com/Aitherium/openaw-ux-demo.git',
        deploy_lane: 'awrun',
        auto_preview: true,
        set_primary: true,
        skip_remote_check: true,
      }),
    })
    assert.equal(impRes.status, 201)
    const imp = await impRes.json()
    assert.equal(imp.repo.repo_full_name, 'aitherium/openaw-ux-demo')
    assert.equal(imp.repo.is_primary, true)
    assert.ok(imp.aitherflow_preview_yaml.includes('preview_zone: a30.run'))

    // 6. Create GitHub Repo fails closed (412) cleanly when no GitHub token is bound
    const createNoTok = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/github/create-repo`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'openaw-brand-kit', private: true }),
    })
    assert.equal(createNoTok.status, 412)
    assert.equal((await createNoTok.json()).error.code, 'github_token_required')

    // 7. Invited contributor (revenge-3) provisions a scoped Dev Workspace (tunnel.aitherium.com + *.a30.run)
    const wsRes = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/dev/workspaces`, {
      method: 'POST',
      headers: { authorization: `Bearer ${guestPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        workspace_slug: 'ux-revenge3',
        branch: 'feat/ux-top-fold',
        runtime_lane: 'tunnel+awrun',
      }),
    })
    assert.equal(wsRes.status, 201)
    const ws = await wsRes.json()
    assert.equal(ws.workspace.workspace_slug, 'ux-revenge3')
    assert.ok(ws.workspace.preview_url.endsWith('/api/projects/openaw-ux/dev/workspaces/ux-revenge3/preview'))
    assert.ok(ws.workspace.tunnel_url.includes('openaw-ux'))
    assert.ok(ws.cli.tunnel_workspace.includes('ux-revenge3'))

    // 8. Contributor triggers PR #17 Preview Container (pr-17-openaw-ux.a30.run)
    const prRes = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/dev/previews`, {
      method: 'POST',
      headers: { authorization: `Bearer ${guestPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        pr_number: 17,
        pr_title: 'Redesign /enterprise top fold',
        branch: 'feat/ux-top-fold',
        deploy_lane: 'aithercomet',
      }),
    })
    assert.equal(prRes.status, 201)
    const pr = await prRes.json()
    assert.equal(pr.preview.preview_url, 'https://pr-17-openaw-ux.a30.run')
    assert.equal(pr.preview.container_image, 'ghcr.io/aitherium/openaw-ux-demo:pr-17')
    assert.equal(pr.preview.deploy_lane, 'aithercomet')

    // 9. Signed GitHub pull_request webhook auto-creates & auto-tears down PR #29 preview!
    const sendWebhook = async (delivery, action, state) => {
      const payload = JSON.stringify({
        action,
        repository: { full_name: 'Aitherium/openaw-ux-demo' },
        pull_request: {
          number: 29,
          title: 'Add Aionyn workspace onboarding',
          html_url: 'https://github.com/Aitherium/openaw-ux-demo/pull/29',
          body: 'Auto-preview test',
          state,
          merged: false,
          head: { ref: 'feat/aionyn-onboard', sha: 'abc123456789' },
          base: { ref: 'main' },
          user: { login: 'revenge3', id: 4242 },
          labels: [{ name: 'preview' }],
        },
      })
      const sig = 'sha256=' + createHmac('sha256', webhookSecret).update(payload).digest('hex')
      return fetch(`${srv.baseUrl}/webhooks/github`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-github-delivery': delivery,
          'x-hub-signature-256': sig,
        },
        body: payload,
      })
    }

    const whOpen = await sendWebhook('deliv-pr29-open', 'opened', 'open')
    assert.equal(whOpen.status, 200)
    const whOpenData = await whOpen.json()
    assert.equal(whOpenData.preview.preview_url, 'https://pr-29-openaw-ux.a30.run')
    assert.equal(whOpenData.preview.status, 'building')

    const whClose = await sendWebhook('deliv-pr29-close', 'closed', 'closed')
    assert.equal(whClose.status, 200)
    assert.equal((await whClose.json()).preview.status, 'torn_down')

    // 10. Teardown dev workspace & verify MCP + OpenAPI expose all 7 dev_* tools
    const delWs = await fetch(`${srv.baseUrl}/api/projects/openaw-ux/dev/workspaces/${ws.workspace.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${guestPat}` },
    })
    assert.equal(delWs.status, 200)

    const mcp = await (await fetch(`${srv.baseUrl}/.well-known/mcp.json`)).json()
    const toolNames = new Set((mcp.tools || []).map((t) => t.name))
    for (const expected of [
      'dev_overview',
      'dev_import_github_repo',
      'dev_create_github_repo',
      'dev_provision_workspace',
      'dev_teardown_workspace',
      'dev_deploy_pr_preview',
      'dev_teardown_pr_preview',
    ]) {
      assert.ok(toolNames.has(expected), `Missing MCP tool: ${expected}`)
    }

    const oapi = await (await fetch(`${srv.baseUrl}/api/openapi.json`)).json()
    assert.ok(oapi.paths['/api/projects/{slug}/github/import'])
    assert.ok(oapi.paths['/api/projects/{slug}/github/create-repo'])
    assert.ok(oapi.paths['/api/projects/{slug}/dev/repos'])
    assert.ok(oapi.paths['/api/projects/{slug}/dev/issues'])
    assert.ok(oapi.paths['/api/projects/{slug}/dev/issues/{number}/to-task'])
    assert.ok(oapi.paths['/api/projects/{slug}/members/provision'])
    assert.ok(oapi.paths['/api/projects/{slug}/dev/workspaces'])
    assert.ok(oapi.paths['/api/projects/{slug}/dev/previews'])
  } finally {
    if (srv) await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('Round 3: GitHub App private repo browsing, primary-repo auto-hydration, Issues->Tasks dedup, and direct collaborator provisioning', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'openaw-dev-r3-'))
  const ownerPat = 'oaw_pat_r3_owner_token_111111111'
  const contribPat = 'oaw_pat_r3_contrib_token_2222222'
  const outsiderPat = 'oaw_pat_r3_outsider_tok_33333333'
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const privatePem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()

  const origFetch = globalThis.fetch
  const ghCalls = []
  let srv = null

  try {
    srv = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      orgName: 'openAW R3 Test',
      privateInstance: false,
      extraEnv: {
        GITHUB_APP_ID: '123456',
        GITHUB_APP_PRIVATE_KEY: privatePem,
      },
    })

    // Seed owner, contributor, outsider, and private Space with repo_full_name set (and empty project_repos!)
    await srv.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_r3_owner', 'waizns', 'Waizns')`).run()
    await srv.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_r3_contrib', 'devuser', 'Dev User')`).run()
    await srv.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_r3_out', 'outsider', 'Outsider')`).run()
    for (const [id, uid, tok] of [
      ['t_r3_owner', 'u_r3_owner', ownerPat],
      ['t_r3_contrib', 'u_r3_contrib', contribPat],
      ['t_r3_out', 'u_r3_out', outsiderPat],
    ]) {
      await srv.db.prepare(
        `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?, ?, ?, ?, 'read write', '2030-01-01T00:00:00.000Z')`
      ).bind(id, uid, id, sha256(tok)).run()
    }
    await srv.db.prepare(
      `INSERT INTO projects (id, slug, name, visibility, join_policy, repo_full_name)
       VALUES ('p_eusyra', 'eusyra-studio', 'Eusyra Studio', 'private', 'invite', 'aitherium/eusyra-backend')`
    ).run()
    await srv.db.prepare(`INSERT INTO memberships (project_id, user_id, role) VALUES ('p_eusyra', 'u_r3_owner', 'owner')`).run()
    await srv.db.prepare(`INSERT INTO memberships (project_id, user_id, role) VALUES ('p_eusyra', 'u_r3_contrib', 'contributor')`).run()
    await srv.db.prepare(
      `INSERT INTO channels (id, project_id, key, name, type, topic) VALUES ('ch_eusyra_gen', 'p_eusyra', 'general', 'general', 'text', 'General')`
    ).run()

    // Bind GitHub App installation ID 152226155 to Space
    const bindRes = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/github/token`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({ github_installation_id: 152226155 }),
    })
    assert.equal(bindRes.status, 200)
    const bindData = await bindRes.json()
    assert.equal(bindData.integration.github_installation_id, '152226155')

    // Stub GitHub API calls while passing local server calls through to origFetch
    globalThis.fetch = async (input, init) => {
      const u = typeof input === 'string' ? input : input.url
      if (!u.startsWith('https://api.github.com/')) {
        return origFetch(input, init)
      }
      const hdrs = init && init.headers ? new Headers(init.headers) : new Headers()
      const auth = hdrs.get('authorization') || ''
      ghCalls.push({ url: u, method: (init && init.method) || 'GET', auth })

      if (u === 'https://api.github.com/app/installations/152226155/access_tokens') {
        assert.match(auth, /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, 'must send RS256 GitHub App JWT')
        return new Response(JSON.stringify({ token: 'ghs_test_installation_token_999' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (u.startsWith('https://api.github.com/installation/repositories')) {
        assert.equal(auth, 'Bearer ghs_test_installation_token_999')
        return new Response(JSON.stringify({
          total_count: 2,
          repositories: [
            {
              full_name: 'Aitherium/eusyra-backend',
              owner: { login: 'Aitherium' },
              private: true,
              default_branch: 'main',
              language: 'Python',
              description: 'Private Eusyra & Iris Studio backend',
              html_url: 'https://github.com/Aitherium/eusyra-backend',
              open_issues_count: 4,
              updated_at: '2026-12-31T14:00:00Z',
            },
            {
              full_name: 'Aitherium/openaw-public',
              owner: { login: 'Aitherium' },
              private: false,
              default_branch: 'main',
              language: 'JavaScript',
              description: 'Public repo',
              html_url: 'https://github.com/Aitherium/openaw-public',
              open_issues_count: 1,
              updated_at: '2026-12-30T14:00:00Z',
            },
          ],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.startsWith('https://api.github.com/orgs/Aitherium/repos')) {
        // Non-owner public-only request must NOT carry installation token
        assert.equal(auth, '')
        return new Response(JSON.stringify([
          {
            full_name: 'Aitherium/openaw-public',
            private: false,
            default_branch: 'main',
            language: 'JavaScript',
            description: 'Public repo',
            html_url: 'https://github.com/Aitherium/openaw-public',
            open_issues_count: 1,
            updated_at: '2026-12-30T14:00:00Z',
          },
          {
            full_name: 'Aitherium/leaked-private',
            private: true,
            default_branch: 'main',
            language: 'Python',
            description: 'Should be filtered out',
            html_url: 'https://github.com/Aitherium/leaked-private',
            open_issues_count: 0,
            updated_at: '2026-12-30T14:00:00Z',
          },
        ]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.startsWith('https://api.github.com/repos/aitherium/eusyra-backend/issues?')) {
        assert.equal(auth, 'Bearer ghs_test_installation_token_999')
        return new Response(JSON.stringify([
          {
            number: 42,
            title: 'Add FLUX.1-dev FP8 preset to Model Hub',
            body: 'Allow VIP testers to select FLUX.1-dev on RTX 5090.',
            state: 'open',
            html_url: 'https://github.com/Aitherium/eusyra-backend/issues/42',
            user: { login: 'aditazzz', id: 98121436, avatar_url: 'https://avatars.githubusercontent.com/u/98121436?v=4' },
            labels: [{ name: 'p1' }, { name: 'models' }],
            comments: 2,
            created_at: '2026-12-31T12:00:00Z',
            updated_at: '2026-12-31T13:30:00Z',
          },
          {
            number: 43,
            title: 'Wire studio_models.py',
            body: 'PR body',
            state: 'open',
            html_url: 'https://github.com/Aitherium/eusyra-backend/pull/43',
            pull_request: { url: 'https://api.github.com/repos/aitherium/eusyra-backend/pulls/43' },
            user: { login: 'waizns', id: 1 },
            labels: [{ name: 'pr' }],
            comments: 1,
            created_at: '2026-12-31T13:00:00Z',
            updated_at: '2026-12-31T13:45:00Z',
          },
        ]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u === 'https://api.github.com/repos/aitherium/eusyra-backend/issues/42') {
        assert.equal(auth, 'Bearer ghs_test_installation_token_999')
        return new Response(JSON.stringify({
          number: 42,
          title: 'Add FLUX.1-dev FP8 preset to Model Hub',
          body: 'Allow VIP testers to select FLUX.1-dev on RTX 5090.',
          state: 'open',
          html_url: 'https://github.com/Aitherium/eusyra-backend/issues/42',
          labels: [{ name: 'p1' }, { name: 'models' }],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u === 'https://api.github.com/repos/aitherium/eusyra-backend/issues' && init && init.method === 'POST') {
        assert.equal(auth, 'Bearer ghs_test_installation_token_999')
        return new Response(JSON.stringify({
          number: 44,
          html_url: 'https://github.com/Aitherium/eusyra-backend/issues/44',
        }), { status: 201, headers: { 'content-type': 'application/json' } })
      }
      if (u.startsWith('https://api.github.com/repos/aitherium/eusyra-backend/releases')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404, headers: { 'content-type': 'application/json' } })
    }

    // 1. Primary repo auto-hydration: projects.repo_full_name -> Repos 1 (never Repos 0!)
    const ovRes = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/dev/overview`, {
      headers: { authorization: `Bearer ${ownerPat}` },
    })
    assert.equal(ovRes.status, 200)
    const ov = await ovRes.json()
    assert.equal(ov.repos.length, 1, 'auto-hydrates projects.repo_full_name into project_repos')
    assert.equal(ov.repos[0].repo_full_name, 'aitherium/eusyra-backend')
    assert.equal(ov.repos[0].is_primary, true)
    assert.equal(ov.integrations.has_github_app, true)
    assert.equal(ov.integrations.github_installation_id, '152226155')

    const reposRes = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/dev/repos`, {
      headers: { authorization: `Bearer ${ownerPat}` },
    })
    assert.equal(reposRes.status, 200)
    const reposData = await reposRes.json()
    assert.equal(reposData.primary_repo, 'aitherium/eusyra-backend')
    assert.equal(reposData.repos.length, 1)

    // 2. Browse GitHub Repos: Owner sees PRIVATE repo via GitHub App installation token
    const ownerBrowse = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/github/available-repos?owner=Aitherium`, {
      headers: { authorization: `Bearer ${ownerPat}` },
    })
    assert.equal(ownerBrowse.status, 200)
    const ownerBrowseData = await ownerBrowse.json()
    assert.equal(ownerBrowseData.source, 'github_app_installation')
    assert.equal(ownerBrowseData.can_view_private, true)
    assert.equal(ownerBrowseData.has_github_app, true)
    const privRepo = ownerBrowseData.repos.find((r) => r.full_name === 'aitherium/eusyra-backend')
    assert.ok(privRepo, 'owner sees private Aitherium/eusyra-backend repo')
    assert.equal(privRepo.private, true)
    assert.equal(privRepo.language, 'Python')
    assert.equal(privRepo.open_issues_count, 4)

    // Fail-closed: non-owner contributor CANNOT browse private repos via App token
    const contribBrowse = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/github/available-repos?owner=Aitherium`, {
      headers: { authorization: `Bearer ${contribPat}` },
    })
    assert.equal(contribBrowse.status, 200)
    const contribBrowseData = await contribBrowse.json()
    assert.equal(contribBrowseData.can_view_private, false)
    assert.ok(contribBrowseData.repos.every((r) => r.private === false), 'non-owner only sees public repos')
    assert.ok(!contribBrowseData.repos.some((r) => r.full_name.includes('private')))

    // Outsider gets 404 on private Space
    const outBrowse = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/github/available-repos?owner=Aitherium`, {
      headers: { authorization: `Bearer ${outsiderPat}` },
    })
    assert.equal(outBrowse.status, 404)

    // 3. GitHub App token wired into syncProjectGithubRepo, POST /github/issues, GET /dev/issues & deduplicated /to-task
    const syncRes = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/github/sync`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}` },
    })
    assert.equal(syncRes.status, 200)
    const syncData = await syncRes.json()
    assert.equal(syncData.authenticated_sync, true)
    assert.equal(syncData.auth_source, 'github_app_installation')
    assert.equal(syncData.imported, 2)

    const createGhIssue = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/github/issues`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Test App-authenticated issue', body: 'Works on private repo' }),
    })
    assert.equal(createGhIssue.status, 201)
    const createdIssueData = await createGhIssue.json()
    assert.equal(createdIssueData.pushed_to_github, true)

    const listIssuesRes = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/dev/issues?state=open`, {
      headers: { authorization: `Bearer ${contribPat}` },
    })
    assert.equal(listIssuesRes.status, 200)
    const listIssuesData = await listIssuesRes.json()
    assert.equal(listIssuesData.auth_source, 'github_app_installation')
    assert.equal(listIssuesData.issues.length, 2)
    assert.equal(listIssuesData.issues.find((i) => i.number === 42).linked_task_id, null)

    // Convert Issue #42 -> Workspace Task (with share_to_chat)
    const toTask1 = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/dev/issues/42/to-task`, {
      method: 'POST',
      headers: { authorization: `Bearer ${contribPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({ share_to_chat: true }),
    })
    assert.equal(toTask1.status, 201)
    const task1Data = await toTask1.json()
    assert.equal(task1Data.created, true)
    assert.equal(task1Data.deduplicated, false)
    assert.equal(task1Data.shared_to_chat, true)
    assert.equal(task1Data.task.priority, 'p1')
    assert.equal(task1Data.task.github_issue_url, 'https://github.com/Aitherium/eusyra-backend/issues/42')

    // Second click deduplicates cleanly (returns 200 with identical task ID)
    const toTask2 = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/dev/issues/42/to-task`, {
      method: 'POST',
      headers: { authorization: `Bearer ${contribPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(toTask2.status, 200)
    const task2Data = await toTask2.json()
    assert.equal(task2Data.created, false)
    assert.equal(task2Data.deduplicated, true)
    assert.equal(task2Data.task.id, task1Data.task.id)

    // Issues list now reports linked_task_id for #42
    const listIssuesAfter = await (await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/dev/issues?state=open`, {
      headers: { authorization: `Bearer ${contribPat}` },
    })).json()
    assert.equal(listIssuesAfter.issues.find((i) => i.number === 42).linked_task_id, task1Data.task.id)

    // 4. Direct Collaborator Provisioning & GitHub Account Unification
    const deniedProv = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/members/provision`, {
      method: 'POST',
      headers: { authorization: `Bearer ${contribPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({ login: 'aditazzz', github_id: 98121436, role: 'contributor' }),
    })
    assert.equal(deniedProv.status, 403, 'non-owner cannot provision collaborators')

    const badSpaceProv = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/members/provision`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({ login: 'aditazzz', github_id: 98121436, aither_space_handle: 'bad space!/' }),
    })
    assert.equal(badSpaceProv.status, 400, 'malformed aither_space_handle rejected with 400')

    const prov1 = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/members/provision`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        login: 'aditazzz',
        github_id: 98121436,
        email: 'adita0123@gmail.com',
        name: 'Adita Zeqollari',
        role: 'contributor',
        aither_space_handle: '@Aditazzz',
      }),
    })
    assert.equal(prov1.status, 201)
    const p1 = await prov1.json()
    assert.equal(p1.created_user, true)
    assert.equal(p1.member.login, 'aditazzz')
    assert.equal(p1.member.github_login, 'aditazzz')
    assert.equal(p1.member.github_id, 98121436)
    assert.equal(p1.member.role, 'contributor')
    assert.equal(p1.member.aither_space_handle, 'aditazzz')
    assert.equal(p1.member.aither_space_url, 'https://aitherium.com/spaces/view/?h=aditazzz')

    // Idempotent second call upgrades role maintainer -> lead without duplicate users or wiping aither_space_handle
    const prov2 = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/members/provision`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ownerPat}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        login: 'aditazzz',
        github_id: 98121436,
        role: 'maintainer',
      }),
    })
    assert.equal(prov2.status, 201)
    const p2 = await prov2.json()
    assert.equal(p2.created_user, false)
    assert.equal(p2.member.user_id, p1.member.user_id)
    assert.equal(p2.member.role, 'lead')
    assert.equal(p2.member.aither_space_handle, 'aditazzz')
    assert.equal(p2.member.aither_space_url, 'https://aitherium.com/spaces/view/?h=aditazzz')

    // Verify user_github_links maps github_id 98121436 -> exact provisioned user_id (zero duplicate on GitHub OAuth)
    const ghLinkRow = await srv.db.prepare(`SELECT user_id, github_login FROM user_github_links WHERE github_id = 98121436`).first()
    assert.equal(ghLinkRow.user_id, p1.member.user_id)
    assert.equal(ghLinkRow.github_login, 'aditazzz')

    // Verify member_profiles persisted aither_space_handle
    const mpRow = await srv.db.prepare(`SELECT aither_space_handle FROM member_profiles WHERE user_id = ?`).bind(p1.member.user_id).first()
    assert.equal(mpRow.aither_space_handle, 'aditazzz')

    // Verify GET /members immediately exposes aditazzz with github_login, github_id, aither_space_handle & aither_space_url
    const membersRes = await origFetch(`${srv.baseUrl}/api/projects/eusyra-studio/members`, {
      headers: { authorization: `Bearer ${ownerPat}` },
    })
    assert.equal(membersRes.status, 200)
    const membersData = await membersRes.json()
    const adita = membersData.members.find((m) => m.login === 'aditazzz')
    assert.ok(adita, 'aditazzz is immediately a member of eusyra-studio')
    assert.equal(adita.github_login, 'aditazzz')
    assert.equal(adita.github_id, 98121436)
    assert.equal(adita.role, 'lead')
    assert.equal(adita.aither_space_handle, 'aditazzz')
    assert.equal(adita.aither_space_url, 'https://aitherium.com/spaces/view/?h=aditazzz')
  } finally {
    globalThis.fetch = origFetch
    if (srv) await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
