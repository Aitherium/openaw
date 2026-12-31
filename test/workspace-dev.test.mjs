// node --test cloudflare/openaw-app/test/workspace-dev.test.mjs
// End-to-end real-SQLite D1 tests for:
// 1. Aionyn OIDC ?next= preservation + GET /invite/:token landing card & signed-in auto-accept
// 2. Space GitHub Repo Import (POST /api/projects/:slug/github/import) & Create Repo fail-closed + live flow
// 3. Scoped Dev Workspaces (tunnel.aitherium.com + *.a30.run) & teardown
// 4. PR Preview Containers (awrun/AitherComet/AitherFlow) + signed GitHub pull_request webhook auto-preview
// 5. Private-Space ACL isolation (404 for non-members) + MCP & OpenAPI registration
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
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

    // 4. Signed-in guest hitting /invite/:token auto-accepts invite and redirects straight to Space Dev tab!
    const joinRes = await fetch(`${srv.baseUrl}/invite/${invData.token}`, {
      headers: { authorization: `Bearer ${guestPat}` },
      redirect: 'manual',
    })
    assert.equal(joinRes.status, 303)
    assert.equal(joinRes.headers.get('location'), '/#p=openaw-ux&c=dev&welcome=1')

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
    assert.ok(oapi.paths['/api/projects/{slug}/dev/workspaces'])
    assert.ok(oapi.paths['/api/projects/{slug}/dev/previews'])
  } finally {
    if (srv) await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
