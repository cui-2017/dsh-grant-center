import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

test('Desktop plugin releases and restores its registrations as a required service changes', {
  skip: process.env.DSH_GRANT_TEST_OFFICIAL !== '1' || !process.versions.electron
    ? 'Requires DSH_GRANT_TEST_OFFICIAL=1 and the installed Electron in Node mode'
    : false,
  timeout: 5000,
}, async t => {
  const fromInstall = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const installed = name => import(pathToFileURL(fromInstall.resolve(name)).href)
  const [{ Context }, connectionPlugin, { inject, mount }, { hostEvidenceProjection }, { route }] = await Promise.all([
    installed('@deepseek-ai/cordis'),
    installed('@deepseek-ai/dsh-client-connection'),
    import('../index.mjs'),
    import('../lib/host.mjs'),
    import('../lib/web.mjs'),
  ])

  const ctx = new Context()
  const origin = new URL('http://127.0.0.1:39091')
  const workspace = process.cwd()
  const id = 'synthetic-session'
  const agent = { id, session: { id, header: { id } } }
  const tools = new Map()
  const routes = new Map()
  const services = {
    agents: { get: key => key === id ? agent : undefined, turnBoundaryOf: () => ({}) },
    workingDirectory: { get: () => workspace, host: () => undefined },
    workspaceRegistry: { archivedSessionIds: [], resolveBySession: () => undefined },
    sandboxPolicy: { resolve: () => ({ sessionId: id, mode: 'workspace-write', workspaceRoot: workspace }) },
    approval: { overrideOf: () => 'ask' },
    agentPresets: { presetForSession: () => 'ordinary' },
    schedule: { catalog: async () => [] },
    storageDomain: {},
    tools: { register: def => register(tools, def.name, def) },
    webServer: { getOrigin: () => origin.origin, register: def => register(routes, def.path, def) },
  }
  function register(registry, key, definition) {
    assert.equal(registry.has(key), false)
    registry.set(key, definition)
    return () => registry.delete(key)
  }
  for (const [name, service] of Object.entries(services)) ctx.provide(name, service)

  t.after(() => ctx.fiber.dispose())
  await ctx.plugin(connectionPlugin, {})
  let authenticationCalls = 0
  await ctx.inject(['connection:authentication'], scoped => {
    scoped['connection:authentication'].register({ authenticate() { authenticationCalls++ } })
  })
  const nativeRoute = routes.get('/api')
  assert.ok(nativeRoute)

  // Use the production injection declaration with a mount that never opens the Desktop receipt path.
  const grant = ctx.plugin({
    inject,
    apply(pluginCtx) {
      pluginCtx.effect(() => mount(pluginCtx, {
        file: ':memory:',
        hostEvidence: { stateOf: () => hostEvidenceProjection.init() },
        operations: {},
      }))
    },
  })
  const provideProjection = scoped => { scoped.provide('sessionProjections', {}) }
  async function assertReady() {
    await grant
    const tool = tools.get('grant_status')
    assert.ok(tool, 'Grant Center mounts without execHostPolicy')
    const execution = { agent, signal: new AbortController().signal, toolStep: {} }
    assert.equal(JSON.parse(await tool.execute({}, execution)).status, 'ready')
    assert.equal(routes.get(route)?.auth, 'required')
    await passNativeRequest(1)
  }

  async function assertInactive() {
    await grant
    assert.equal(tools.size, 0)
    assert.equal(routes.has(route), false)
    await passNativeRequest(0)
  }

  async function passNativeRequest(expectedAuthenticationCalls) {
    assert.equal(routes.get('/api'), nativeRoute)
    const request = {
      method: 'POST', url: '/api/session/prompt',
      headers: { origin: origin.origin, host: origin.host, 'sec-fetch-site': 'same-origin' },
    }
    const before = authenticationCalls
    let nativeCalls = 0
    const nativeResult = Symbol('native prompt result')
    assert.equal(await ctx.waterfall('connection/request', request, {}, async () => {
      nativeCalls++
      return nativeResult
    }), nativeResult)
    assert.equal(nativeCalls, 1)
    assert.equal(authenticationCalls - before, expectedAuthenticationCalls)
  }

  await assertInactive()
  const projection = await ctx.plugin(provideProjection)
  await assertReady()
  await projection.dispose()
  await assertInactive()
  await ctx.plugin(provideProjection)
  await assertReady()
  await grant.dispose()
  await assertInactive()
})
