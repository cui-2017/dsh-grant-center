import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDesktopAdmission, requestTransport } from '../lib/transport.mjs'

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

test('remote protocol fences require canonical origin, matching raw headers and verified transport', () => {
  const expected=new URL(`http://${host}`),peer=owner()
  const remote='grant-fixture.internal',origin=`http://${remote}`
  const authorized={admitWeb:(_req,actual)=>actual===peer,admitDesktop:()=>assert.fail('origin must not use Desktop admission')}
  const request=(headers,rawHeaders=Object.entries(headers).flat())=>({method:'POST',headers,rawHeaders})
  assert.deepEqual(requestTransport(request({host:remote,origin}),peer,expected,authorized),{channel:'web',origin,remote:true})
  assert.equal(requestTransport(request({host:remote,origin:`https://${remote}`}),peer,expected,authorized),null)
  for(const headers of [
    {host:remote,origin:`${origin}/`},{host:remote,origin:`${origin}:80`},{host:remote,origin:'null'},
    {host:remote,origin:`http://abc@${remote}`},{host:'other.internal',origin},
    {host:remote,origin,'sec-fetch-site':'same-site'}, {host:remote,origin,'sec-fetch-mode':'navigate'},
    {host:remote,origin,'sec-fetch-dest':'iframe'}, {host:'127.0.0.2',origin:'http://127.0.0.2'},
  ]) assert.equal(requestTransport(request(headers),peer,expected,authorized),null)
  const raw=['Host',remote,'Origin',origin]
  assert.equal(requestTransport(request({host:remote,origin},[...raw,'Host',remote]),peer,expected,authorized),null)
  assert.equal(requestTransport(request({host:remote,origin},[...raw,'Origin',origin]),peer,expected,authorized),null)
  assert.equal(requestTransport(request({host:remote,origin,'sec-fetch-site':'same-origin'},raw),peer,expected,authorized),null)
  assert.equal(requestTransport(request({host:remote,origin}),owner(),expected,authorized),null)
})
