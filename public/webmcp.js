/*
 * WebMCP (https://webmachinelearning.github.io/webmcp/): expose safe, public
 * openAW and OpenCopilot actions to an AI agent running in the browser.
 *
 * Registers only when the browser exposes navigator.modelContext or
 * document.modelContext, or when the Aither Android WebView dispatches
 * 'modelcontextready'. On browsers without WebMCP this script is a no-op.
 *
 * Security & privacy invariants:
 * - Every fetch uses credentials: 'omit' (never sends session cookies or auth).
 * - Never reads or returns API tokens, cookies, localStorage secrets, or private data.
 * - openaw_navigate strictly enforces same-origin http(s) URLs only.
 */
(function () {
  function surface() {
    var mc =
      (typeof navigator !== 'undefined' && navigator.modelContext) ||
      (typeof document !== 'undefined' && document.modelContext);
    return mc && typeof mc.registerTool === 'function' ? mc : null;
  }

  var started = false;
  function boot() {
    if (started) return;
    var mc = surface();
    if (!mc) return;
    started = true;
    start(mc);
  }

  boot();
  if (!started && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('modelcontextready', boot, { once: true });
  }

  function start(mc) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var registered = [];

    function text(t) {
      return { content: [{ type: 'text', text: String(t) }] };
    }

    function asJson(obj) {
      return text(JSON.stringify(obj));
    }

    function failed(e) {
      return {
        content: [{ type: 'text', text: 'Error: ' + (e && e.message ? e.message : String(e)) }],
        isError: true,
      };
    }

    function guarded(fn) {
      return function (input) {
        try {
          return Promise.resolve(fn(input || {})).catch(failed);
        } catch (e) {
          return Promise.resolve(failed(e));
        }
      };
    }

    function currentOrigin() {
      if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') {
        return location.origin;
      }
      return 'https://www.openaw.org';
    }

    function currentHostname() {
      return String((typeof location !== 'undefined' && location.hostname) || 'www.openaw.org').toLowerCase();
    }

    function isCopilotSite() {
      var h = currentHostname();
      return h === 'opencopilot.dev' || h === 'www.opencopilot.dev';
    }

    function sameOriginUrl(pathInput) {
      var raw = String(pathInput || '/').trim();
      if (!raw) raw = '/';
      if (/^\/\//.test(raw)) throw new Error('protocol-relative URLs are not allowed');
      var origin = currentOrigin();
      var u = new URL(raw, origin);
      if (u.origin !== origin || (u.protocol !== 'https:' && u.protocol !== 'http:')) {
        throw new Error('only same-origin paths on ' + origin + ' are allowed');
      }
      return u;
    }

    function publicJson(path) {
      var u = sameOriginUrl(path);
      return fetch(u.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'omit',
      }).then(function (r) {
        return r
          .json()
          .catch(function () {
            return null;
          })
          .then(function (data) {
            if (!r.ok) {
              var msg = (data && data.error && (data.error.message || data.error)) || 'HTTP ' + r.status;
              throw new Error(String(msg));
            }
            return data;
          });
      });
    }

    function clampInt(val, min, max, fallback) {
      var n = typeof val === 'number' ? Math.floor(val) : parseInt(String(val || ''), 10);
      if (!isFinite(n)) return fallback;
      if (n < min) return min;
      if (n > max) return max;
      return n;
    }

    function publicProjectsOnly(data) {
      var list = (data && Array.isArray(data.projects) ? data.projects : []) || [];
      return list.filter(function (p) {
        return p && p.visibility !== 'private';
      });
    }

    var tools = [
      {
        name: 'openaw_overview',
        description:
          'Get a public overview of openAW (Open Access World) or OpenCopilot, including public Spaces/projects count, featured Spaces, key public routes, and MCP endpoint discovery links.',
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        execute: guarded(function () {
          var origin = currentOrigin();
          var copilot = isCopilotSite();
          return Promise.all([
            publicJson('/api/projects').catch(function () {
              return null;
            }),
            publicJson('/.well-known/mcp.json').catch(function () {
              return null;
            }),
          ]).then(function (results) {
            var projects = publicProjectsOnly(results[0]);
            var mcp = results[1];
            return asJson({
              site: copilot ? 'OpenCopilot' : 'openAW',
              origin: origin,
              title: copilot
                ? 'OpenCopilot × Aither Fusion — Open-Weight Coding Stack'
                : 'openAW — Open Access World',
              description: copilot
                ? 'Local-first open-weight coding router, multi-agent Aither Fusion harness, SARIF guard, and MCP tools.'
                : 'Open Access World: open web search, Deep Research, installable apps, AitherOne, GrantDesk, and open-source community Spaces.',
              public_projects_count: projects.length,
              featured_projects: projects.slice(0, 10).map(function (p) {
                return {
                  slug: p.slug,
                  name: p.name,
                  description: String(p.description || '').slice(0, 220),
                  url: origin + '/s/' + encodeURIComponent(p.slug),
                };
              }),
              pages: copilot
                ? ['/', '/guard', 'https://www.openaw.org/', 'https://www.openaw.org/copilot']
                : ['/', '/copilot', '/one', '/grants', '/blogs', '/gigs', '/discord', '/partners', '/core', '/start'],
              mcp_endpoint: (mcp && mcp.endpoint) || origin + '/mcp',
              mcp_tools_count: mcp && Array.isArray(mcp.tools) ? mcp.tools.length : null,
              oauth_protected_resource: origin + '/.well-known/oauth-protected-resource',
              oauth_authorization_server: origin + '/.well-known/oauth-authorization-server',
            });
          });
        }),
      },
      {
        name: 'openaw_search_projects',
        description:
          'Search public openAW projects and community Spaces by keyword, name, slug, or description. Returns up to 50 public projects.',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Optional search words to match across slug, name, description, and repo (omit to list public projects).',
            },
            limit: {
              type: 'integer',
              description: 'Maximum results to return (1-50, default 20).',
            },
          },
          additionalProperties: false,
        },
        execute: guarded(function (input) {
          var origin = currentOrigin();
          var q = String((input && input.query) || '').trim();
          var words = q
            .toLowerCase()
            .split(/\s+/)
            .filter(Boolean);
          var limit = clampInt(input && input.limit, 1, 50, 20);
          return publicJson('/api/projects').then(function (data) {
            var projects = publicProjectsOnly(data);
            var matched = words.length
              ? projects.filter(function (p) {
                  var hay = [p.slug, p.name, p.description, p.repo, p.group_kind]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                  return words.every(function (w) {
                    return hay.indexOf(w) !== -1;
                  });
                })
              : projects;
            return asJson({
              query: q,
              total_matched: matched.length,
              projects: matched.slice(0, limit).map(function (p) {
                return {
                  slug: p.slug,
                  name: p.name,
                  description: String(p.description || '').slice(0, 280),
                  repo: p.repo || null,
                  group_kind: p.group_kind || 'community',
                  url: origin + '/s/' + encodeURIComponent(p.slug),
                };
              }),
            });
          });
        }),
      },
      {
        name: 'openaw_list_channels',
        description:
          'List the public channels (chat, updates, roadmap, RFCs, repo feeds) of a public openAW project/Space.',
        inputSchema: {
          type: 'object',
          properties: {
            project: {
              type: 'string',
              description: 'Public project slug, e.g. "openaw", "aitherium", or "occupysaas" (defaults to "openaw").',
            },
          },
          additionalProperties: false,
        },
        execute: guarded(function (input) {
          var origin = currentOrigin();
          var slug = String((input && input.project) || 'openaw')
            .trim()
            .toLowerCase();
          if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(slug)) {
            throw new Error('invalid project slug (use letters, digits, hyphens, or underscores)');
          }
          return publicJson('/api/projects/' + encodeURIComponent(slug)).then(function (data) {
            var proj = (data && data.project) || {};
            if (proj.visibility === 'private') {
              throw new Error('project is not public');
            }
            var channels = (data && Array.isArray(data.channels) ? data.channels : []) || [];
            return asJson({
              project: {
                slug: proj.slug || slug,
                name: proj.name || slug,
                description: String(proj.description || '').slice(0, 280),
                url: origin + '/s/' + encodeURIComponent(proj.slug || slug),
              },
              channels: channels.map(function (c) {
                return {
                  key: c.key,
                  name: c.name,
                  type: c.type,
                  topic: c.topic || '',
                };
              }),
            });
          });
        }),
      },
      {
        name: 'openaw_navigate',
        description:
          'Navigate the current browser tab to a safe same-origin path on this site (e.g. "/", "/copilot", "/one", "/grants", "/discord", "/partners", "/s/openaw").',
        inputSchema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'Same-origin path, query, or hash, e.g. "/copilot" or "/s/openaw".',
            },
          },
          required: ['path'],
          additionalProperties: false,
        },
        execute: guarded(function (input) {
          var u = sameOriginUrl(input && input.path);
          if (typeof location !== 'undefined' && typeof location.assign === 'function') {
            location.assign(u.toString());
          }
          return asJson({
            navigated: true,
            url: u.pathname + u.search + u.hash,
          });
        }),
      },
      {
        name: 'openaw_mcp_connect_info',
        description:
          'Return public MCP Streamable HTTP connection details, RFC 9728 / RFC 8414 OAuth discovery URLs, and a copy-paste client configuration snippet for Claude, ChatGPT, Cursor, or CLI agents. Never returns secrets or tokens.',
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        execute: guarded(function () {
          var origin = currentOrigin();
          var copilot = isCopilotSite();
          var serverKey = copilot ? 'opencopilot' : 'openaw';
          return Promise.all([
            publicJson('/.well-known/oauth-protected-resource').catch(function () {
              return null;
            }),
            publicJson('/.well-known/mcp.json').catch(function () {
              return null;
            }),
          ]).then(function (results) {
            var prm = results[0];
            var mcp = results[1];
            var endpoint = (mcp && mcp.endpoint) || origin + '/mcp';
            return asJson({
              host: origin,
              server_name: (prm && prm.resource_name) || (copilot ? 'OpenCopilot' : 'openAW'),
              transport: 'streamable-http',
              mcp_endpoint: endpoint,
              mcp_discovery: origin + '/.well-known/mcp.json',
              oauth_protected_resource: origin + '/.well-known/oauth-protected-resource',
              oauth_authorization_server: origin + '/.well-known/oauth-authorization-server',
              authorization_servers:
                (prm && Array.isArray(prm.authorization_servers) && prm.authorization_servers) || [
                  'https://idp.aitherium.com/identity',
                ],
              scopes_supported:
                (prm && Array.isArray(prm.scopes_supported) && prm.scopes_supported) || [
                  'openid',
                  'profile',
                  'email',
                  'roles',
                  'offline_access',
                  'agent:read',
                  'agent:write',
                  'tools:execute',
                ],
              authentication:
                'Sign in via OAuth (AitherIdentity auto-discovered from WWW-Authenticate) or create an openAW API token in Settings -> API tokens and send Authorization: Bearer <token>.',
              tool_count: mcp && Array.isArray(mcp.tools) ? mcp.tools.length : null,
              mcp_json_snippet: {
                mcpServers: (function () {
                  var m = {};
                  m[serverKey] = {
                    type: 'http',
                    url: endpoint,
                  };
                  return m;
                })(),
              },
            });
          });
        }),
      },
      {
        name: 'openaw_task_engineering_quickstart',
        description:
          'Return the structured Task Engineering (2027) 6-step stack onboarding plan (BYOK zero-GPU byok-starter preset, Secure MCP deploy, openaw.org + aitherium.com OIDC workspaces, Android v1.9.50, awcopilot Chrome extension, awdk/awsh/opencopilot.dev harness, and 3 Mode-of-Operation packs). Never returns secrets or tokens.',
        inputSchema: {
          type: 'object',
          properties: {
            mode: {
              type: 'string',
              enum: ['business-desk', 'iris-studio', 'engineering-team'],
              description: 'Optional Task Engineering operating mode to highlight.',
            },
          },
          additionalProperties: false,
        },
        execute: guarded(function (input) {
          var origin = currentOrigin();
          var requestedMode = String((input && input.mode) || '')
            .trim()
            .toLowerCase();
          var fallback = {
            version: '2027-01',
            category: 'Task Engineering (2027)',
            formula:
              'Task Engineering = Agent Harness (Tools, Memory, Security, Approvals, Workflows) + Model (BYOK Frontier or Sovereign Local)',
            default_zero_gpu_preset: 'byok-starter',
            quickstart_cli:
              'pip install awdk openaw-copilot && adk quickstart --cloud && adk byok status && awsh mode use engineering-team',
            mcp_endpoints: {
              openaw: 'https://www.openaw.org/mcp',
              opencopilot: 'https://opencopilot.dev/mcp',
              aitheros: 'https://mcp.aitherium.com/mcp',
              iris_studio: 'https://iris.a30.run/mcp',
            },
            mode_packs: [
              {
                id: 'mode-business-desk',
                mode: 'business-desk',
                name: 'Business Desk',
                command: 'adk pack enable mode-business-desk && awsh mode use business-desk',
                url: 'https://aitherium.com/business/',
              },
              {
                id: 'mode-iris-eusyra-studio',
                mode: 'iris-studio',
                name: 'Iris × Eusyra Studio',
                command: 'adk pack enable mode-iris-eusyra-studio && awsh mode use iris-studio',
                url: 'https://iris.a30.run/',
              },
              {
                id: 'mode-engineering-team',
                mode: 'engineering-team',
                name: 'Full Engineering Team',
                command: 'adk pack enable mode-engineering-team && awsh mode use engineering-team',
                url: 'https://opencopilot.dev/',
              },
            ],
            steps: [
              {
                step: 1,
                id: 'te-1',
                title: 'BYOK Frontier Key + Secure Self-Deployed MCP',
                command:
                  'pip install awdk openaw-copilot && adk quickstart --cloud && adk byok status && adk mcp deploy --dry-run --json',
                url: 'https://opencopilot.dev/#task-engineering',
              },
              {
                step: 2,
                id: 'te-2',
                title: 'Unified OIDC Workspaces (openaw.org + aitherium.com)',
                command: 'adk login',
                url: 'https://www.openaw.org/auth/aitherium/start',
                secondary_url: 'https://app.aitherium.com/',
              },
              {
                step: 3,
                id: 'te-3',
                title: 'Mobile Android (v1.9.50) & Wear OS',
                command: 'https://a30.run/android',
                url: 'https://a30.run/android',
              },
              {
                step: 4,
                id: 'te-4',
                title: 'awcopilot Chrome Extension',
                command: 'adk harness pair',
                url: 'https://chromewebstore.google.com/detail/awcopilot/peeojgjhjficedkncdejbfnacooodbak',
              },
              {
                step: 5,
                id: 'te-5',
                title: 'awdk + awsh + opencopilot.dev Local Harness',
                command: 'curl -fsSL https://a30.sh/opencopilot | sh && awsh mode list',
                url: 'https://opencopilot.dev/',
              },
              {
                step: 6,
                id: 'te-6',
                title: 'Activate a Mode-of-Operation Pack',
                command: 'adk pack enable mode-engineering-team && awsh mode use engineering-team',
                url: 'https://www.openaw.org/start#task-engineering-stack',
              },
            ],
          };
          return publicJson('/api/onboarding/task-engineering')
            .catch(function () {
              return fallback;
            })
            .then(function (data) {
              var payload = data && Array.isArray(data.steps) ? data : fallback;
              var packs = Array.isArray(payload.mode_packs) ? payload.mode_packs : fallback.mode_packs;
              var selectedPack = requestedMode
                ? packs.find(function (p) {
                    return p && (p.mode === requestedMode || p.id === requestedMode);
                  }) || null
                : null;
              return asJson({
                host: origin,
                category: payload.category || fallback.category,
                formula: payload.formula || fallback.formula,
                default_zero_gpu_preset: payload.default_zero_gpu_preset || 'byok-starter',
                quickstart_cli: payload.quickstart_cli || fallback.quickstart_cli,
                selected_mode: selectedPack,
                mode_packs: packs,
                steps: payload.steps,
                mcp_endpoints: payload.mcp_endpoints || fallback.mcp_endpoints,
                mcp_json_snippet: {
                  mcpServers: {
                    opencopilot: { type: 'http', url: 'https://opencopilot.dev/mcp' },
                    aitheros: { type: 'http', url: 'https://mcp.aitherium.com/mcp' },
                    iris_studio: { type: 'http', url: 'https://iris.a30.run/mcp' },
                    openaw: { type: 'http', url: 'https://www.openaw.org/mcp' },
                  },
                },
              });
            });
        }),
      },
    ];

    tools.forEach(function (tool) {
      try {
        mc.registerTool(tool, controller ? { signal: controller.signal } : undefined);
        registered.push(tool.name);
      } catch (e) {
        /* one tool failing to register must not prevent the remaining tools */
      }
    });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener(
        'pagehide',
        function () {
          if (controller) controller.abort();
          if (typeof mc.unregisterTool === 'function') {
            registered.forEach(function (name) {
              try {
                mc.unregisterTool(name);
              } catch (e) {
                /* already unregistered */
              }
            });
          }
        },
        { once: true }
      );
    }
  }
})();
