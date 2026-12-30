import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDesktopAdmission } from '../lib/transport.mjs'

const host = '127.0.0.1:39091'
const cookie = `dsh-desktop-session=${'a'.repeat(43)}`
const owner = () => ({ principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal })

function fixture() {
  const peer = owner()
  const headers = { host, cookie }
  const socket = { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: 39091, destroyed: false }
  const req = { headers, socket, rawHeaders: ['Host', host, 'Cookie', cookie], method: 'POST' }
  const assertions = { calls: 0, native: true, check: ({ headers }) => headers.cookie === cookie ? { peer } : { rejection: 401 } }
  const authenticate = req => {
    assertions.calls++
    assert.deepEqual(Object.keys(req), ['headers'])
    assert(Object.keys(req.headers).every(name => name === 'cookie'))
    return assertions.check(req)
  }
  const admit = makeDesktopAdmission({
    webServer: { getOrigin: () => `http://${host}` }, 'connection:authentication': { authenticate },
  }, () => assertions.native)
  return { peer, req, admit, assertions }
}

test('Desktop authentication uses a sole credential and requires the original live owner peer', () => {
  const { peer, req, admit, assertions } = fixture()
  assert.equal(admit(req, peer), true)
  assert.equal(assertions.calls, 2)
  assert.equal(admit(req, owner()), false)
  assert.equal(admit(req, { ...peer, interactions: 'none' }), false)
  assert.equal(admit(req, { ...peer, signal: AbortSignal.abort() }), false)
  assert.equal(admit(req, { ...peer, principal: { kind: 'guest' } }), false)
  assertions.check = () => ({ peer })
  assert.equal(admit(req, peer), false)
  assertions.check = () => { throw new Error('synthetic verifier unavailable') }
  assert.equal(admit(req, peer), false)
})

test('Desktop fallback rejects mixed proof, proxy headers, ambiguous raw input and nonlocal carriers', () => {
  const { peer, req, admit, assertions } = fixture()
  for (const name of ['origin', 'sec-fetch-site', 'authorization', 'proxy-authorization', 'forwarded', 'x-forwarded-proto', 'via', 'x-api-key']) {
    assert.equal(admit({ ...req, headers: { ...req.headers, [name]: 'synthetic' } }, peer), false, name)
    assert.equal(admit({ ...req, rawHeaders: [...req.rawHeaders, name, 'synthetic'] }, peer), false, `raw ${name}`)
  }
  for (const rawHeaders of [[], [...req.rawHeaders, 'Host', host], [...req.rawHeaders, 'Cookie', cookie],
    ['Host', host, 'Cookie', `${cookie}x`]]) {
    assert.equal(admit({ ...req, rawHeaders }, peer), false)
  }
  for (const value of [`${cookie}; ${cookie}`, `${cookie}; another=a`, 'other_cookie=fixture', `${cookie},${cookie}`]) {
    assert.equal(admit({ ...req, headers: { ...req.headers, cookie: value }, rawHeaders: ['Host', host, 'Cookie', value] }, peer), false)
  }
  for (const changes of [{ remoteAddress: '192.0.2.1' }, { localAddress: '192.0.2.1' }, { localPort: 39092 }, { destroyed: true }]) {
    assert.equal(admit({ ...req, socket: { ...req.socket, ...changes } }, peer), false)
  }
  assert.equal(admit({ ...req, headers: { ...req.headers, host: 'localhost:39091' } }, peer), false)
  assert.equal(admit({ ...req, method: 'GET' }, peer), false)
  assertions.native = false
  assert.equal(admit(req, peer), false)
  assert.equal(assertions.calls, 0)
  assertions.native = true
  const unrelated = `dsh-desktop-session=${'b'.repeat(43)}`
  assert.equal(admit({ ...req, headers: { ...req.headers, cookie: unrelated }, rawHeaders: ['Host', host, 'Cookie', unrelated] }, peer), false)
  assert.equal(assertions.calls, 1)
})
