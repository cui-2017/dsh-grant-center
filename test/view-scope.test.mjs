import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import path from 'node:path'
import { makeCenter } from '../lib/center.mjs'
import { makeStore } from '../lib/store.mjs'
import { makeEndpoint, route } from '../lib/web.mjs'

const origin = 'http://127.0.0.1:39092'
const syntheticProgram = { id: 'demo', label: 'Synthetic program', effects: 'Synthetic effect' }
const syntheticTask = { id: 'T', label: 'Synthetic task', target: 'A', status: 'active' }
const people = ['A', 'B'].map(id => ({ id, label: id, binding: `binding-${id}`, workspace: 'synthetic' }))
const sessions = { find: id => people.find(person => person.id === id), list: () => people,
  binding: id => people.find(person => person.id === id)?.binding }

function requester(center, options) {
  const endpoint = makeEndpoint({ origin, center, sessions, ...options })
  const peer = { principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal }
  return async (tab, body = { op: 'view' }, sessionId = 'A', requestOptions = {}) => {
    const req = Readable.from([JSON.stringify({ tab, sessionId, ...body })])
    req.headers = requestOptions.forwardedHeaders ?? { origin, host: new URL(origin).host, 'sec-fetch-site': 'same-origin',
      'x-dsh-grant-center': '1', 'content-type': 'application/json', ...requestOptions.headers }
    for (const name of requestOptions.omit ?? []) delete req.headers[name]
    req.rawHeaders = [...Object.entries(req.headers).flat(), ...(requestOptions.extraRawHeaders ?? [])]
    req.method = requestOptions.method ?? 'POST'
    req.url = requestOptions.url ?? route
    req.syntheticDesktop = requestOptions.desktop
    let result
    const res = { writeHead(status) { this.status = status }, end(raw) { result = JSON.parse(raw) } }
    await endpoint(req, res, requestOptions.peer ?? peer)
    return { status: res.status, ...result }
  }
}

function fixture(t, options) {
  const center = makeCenter({ sessions, store: makeStore(':memory:'), ops: {
    programs: async () => [syntheticProgram],
    prepare: async request => ({ ...request, stamp: 'synthetic', lockKey: request.target, effects: 'Synthetic scope' }),
    execute: async () => assert.fail('review cannot execute'),
  } })
  const watched = new Set()
  center.attach({ list: async () => [syntheticTask],
    prepare: async id => ({ ...syntheticTask, id, stamp: 'synthetic-task' }), watch: async p => watched.add(p.id),
    isWatched: id => watched.has(id), unwatch: id => watched.delete(id), dispose() {} })
  t.after(center.dispose)
  return Object.assign(requester(center, options), { center })
}

const propose = (token, subjects, target, scope = 'session') => ({ op: 'propose', token, scope, subjects, target,
  action: scope === 'task' ? 'program' : 'read', reason: 'Synthetic view', minutes: 5, uses: 2, shared: false })
const accept = (token, p, selected = p.rows.map(row => row.id)) => ({ op: 'accept', token,
  id: p.id, revision: p.revision, selected, minutes: 5, uses: 2 })
const displayed = (token, { id, revision }) => ({ op: 'displayed', token, id, revision })

test('desktop admission applies only if both original browser headers are absent', async t => {
  const omit = ['origin', 'sec-fetch-site']
  const owner = { principal: {kind:'owner'}, interactions: 'answer', signal: new AbortController().signal }
  const request = fixture(t, { admitDesktop: (req, peer) => {
    assert(!('origin' in req.headers) && !('sec-fetch-site' in req.headers))
    assert.equal(peer, owner)
    return req.syntheticDesktop
  } })
  const view = options => request('current', undefined, 'A', options)
  const native = { omit, peer: owner, desktop: true }
  const admitted = await view(native)
  assert.equal(admitted.ok, true)
  assert.equal((await view()).ok, true)
  for (const options of [
    { omit: ['origin'] }, { omit: ['sec-fetch-site'] }, { omit: [], headers: { origin: '' } },
    { omit: ['sec-fetch-site'], headers: { origin: 'https://example.invalid' } },
    { omit: ['origin'], headers: { 'sec-fetch-site': '' } },
    { desktop: false }, { desktop: 'true' }, { desktop: Promise.resolve(true) },
    { peer: { ...owner, interactions: 'none' } }, { peer: { ...owner, principal: { kind: 'guest' } } },
    { headers: { host: 'example.invalid' } }, { headers: { 'x-dsh-grant-center': '' } },
    { omit: [...omit, 'x-dsh-grant-center'] }, { headers: { 'x-dsh-grant-center': '1, 1' } },
    { extraRawHeaders: ['X-DSH-Grant-Center', '1'] },
    { headers: { 'content-type': 'application/jsonp' } }, { method: 'GET' }, { url: route + '/other' },
  ]) assert.equal((await view({ ...native, ...options })).status, 400)
  assert.equal((await fixture(t)('current', undefined, 'A', native)).status, 400)
  const proposed = await request('current',propose(admitted.view.token,['A'],'native.txt'),'A',native)
  const card = proposed.view.proposals[0]
  assert.equal(card.interactive,false)
  assert.equal((await request('current',displayed(proposed.view.token,card),'A',native)).status,400)
  const approved = await request('current',accept(proposed.view.token,card),'A',native)
  assert.equal(approved.receipt.status,'accepted')
})

test('Mobile gateway header projection preserves view and display for an answering owner', async t => {
  const request = fixture(t, { admitDesktop: () => assert.fail('Forwarded browser used Desktop admission') })
  const owner = { principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal }
  const pending = await request.center.preview('A', [{ scope: 'session', subject: 'A', target: 'plain.txt', action: 'read' }],
    { reason: 'Synthetic proposal', minutes: 5, uses: 2, shared: false }, undefined, 'synthetic-turn')

  function throughGateway(browserHeaders) {
    // Model the public wire fields this request uses after Mobile admission.
    const forwardedHeaders = { origin, host: new URL(origin).host, 'sec-fetch-site': 'same-origin',
      'content-type': 'application/json' }
    if (Object.hasOwn(browserHeaders, 'x-dsh-grant-center')) {
      forwardedHeaders['x-dsh-grant-center'] = browserHeaders['x-dsh-grant-center']
    }
    return forwardedHeaders
  }

  const legacy = throughGateway({ 'x-grant-center': '1' })
  assert.equal(Object.hasOwn(legacy, 'x-grant-center'), false)
  assert.equal((await request('current', undefined, 'A', { forwardedHeaders: legacy, peer: owner })).status, 400)

  const forwardedHeaders = throughGateway({ 'x-dsh-grant-center': '1' })
  const view = peer => request('current', undefined, 'A', { forwardedHeaders, peer })
  for (const peer of [
    { ...owner, principal: { kind: 'guest' } }, { ...owner, interactions: 'none' }, { ...owner, signal: AbortSignal.abort() },
  ]) assert.equal((await view(peer)).status, 400)

  const initial = await view(owner)
  assert.equal(initial.status, 200)
  const card = initial.view.proposals.find(item => item.id === pending.id)
  assert.equal(card.interactive, true)
  const body = displayed(initial.view.token, card)
  const report = peer => request('current', body, 'A', { forwardedHeaders, peer })
  assert.equal((await report({ ...owner })).status, 400)
  assert.equal(request.center.decision('A', pending.id, true).display, 'unconfirmed')
  assert.deepEqual(await report(owner), { status: 200, ok: true })
  const decision = request.center.decision('A', pending.id, true)
  assert.equal(decision.display, 'visible')
  assert.deepEqual(decision.displayedOn, ['web'])
  assert.equal(decision.status, 'pending')
  assert.deepEqual((await view(owner)).view.grants, [])
})

test('display confirmation needs the live current ticket and records no decision or grant', async t => {
  let now = Date.now()
  const request = fixture(t, { clock: () => now })
  const { center } = request
  const config = { reason: 'Synthetic proposal', minutes:5, uses:2, shared:false }
  const row = { scope:'session', subject:'A', target:'plain.txt', action:'read' }
  const before = await request('current')
  const pending = await center.preview('A', [row], config, undefined, 'synthetic-turn')
  const initial = await request('current')
  const card = initial.view.proposals[0]
  const body = displayed(initial.view.token, card)
  assert.equal(card.interactive,true)
  assert.equal(initial.view.viewRef,pending.viewRef)
  assert.equal(pending.display,'unconfirmed')
  assert.equal(center.decision('A',pending.id,true).display,'unconfirmed')
  const all = (await request('all')).view
  const switchedPeer = { principal:{kind:'owner'},interactions:'answer',signal:new AbortController().signal }
  assert.equal((await request('current',body,'A',{headers:{origin:'https://example.invalid'}})).status,400)
  assert.equal((await request('current',body,'A',{peer:switchedPeer})).status,400)
  assert.equal((await request('current',body,'B')).status,400)
  assert.equal((await request('all',displayed(all.token,card))).status,400)
  assert.equal((await request('current',displayed(before.view.token,card))).status,400)
  assert.equal((await request('current',{...body,revision:card.revision-1})).status,400)
  assert.equal((await request('current',{...body,id:'fabricated-id'})).status,400)
  assert.equal((await request('current',{...body,selected:card.rows.map(row=>row.id)})).status,400)
  assert.equal(center.decision('A',pending.id,true).display,'unconfirmed')

  const expired = (await request('current')).view.token
  now += 120_000
  assert.equal((await request('current',displayed(expired,card))).status,400)
  const live = (await request('current')).view
  for (let attempt=0; attempt<2; attempt++) {
    assert.deepEqual(await request('current',displayed(live.token,card)),{status:200,ok:true})
  }
  const confirmed = (await request('current')).view
  assert.equal(confirmed.revision,initial.view.revision)
  assert.deepEqual(confirmed.grants,[])
  assert.deepEqual(confirmed.recent,[])
  assert.equal(center.decision('A',pending.id,true).display,'visible')
  await assert.rejects(center.use('A',{id:card.id,operationId:'synthetic-0001'}))
  assert.equal((await request('current',accept(live.token,card))).receipt.status,'accepted')
  assert.equal(center.decision('A',pending.id,true).status,'accepted')
  assert.equal((await request('current',displayed(confirmed.token,card))).status,400)
})

test('a tab ticket can decide only complete proposals visible in its session and scope', async t => {
  const request = fixture(t)
  const view = async (tab, owner) => (await request(tab, { op: 'view' }, owner)).view
  const newProposal = async (tab, subjects, target, scope) => {
    const result = await request(tab, propose((await view(tab)).token, subjects, target, scope))
    assert.equal(result.receipt.status, 'pending')
    return result.view.proposals.find(p => p.rows[0].target === target)
  }
  const own = await newProposal('current', ['A'], 'own.txt')
  const cross = await newProposal('all', ['B'], 'cross.txt')
  const mixed = await newProposal('all', ['A', 'B'], 'mixed.txt')
  const task = await newProposal('tasks', ['T'], 'demo', 'task')
  const [current, all, tasks] = await Promise.all(['current','all','tasks'].map(tab => view(tab)))
  assert.deepEqual(current.proposals.map(p => p.id), [own.id])
  assert.deepEqual(all.proposals.map(p => p.id), [own.id,cross.id,mixed.id])
  assert.deepEqual(tasks.proposals.map(p => p.id), [task.id])
  assert.deepEqual([current.waiting,all.waiting,tasks.waiting], [1,3,1])
  assert.equal((await view('current','B')).waiting,0)
  for (const [tab, ticket, card, selected] of [
    ['current',current,cross], ['current',current,mixed,[mixed.rows[0].id]], ['current',current,task],
    ['all',all,task], ['tasks',tasks,own],
  ]) {
    const result = await request(tab, accept(ticket.token,card,selected))
    assert.equal(result.status,400)
    assert.equal(result.uncertain,false)
  }
  const b = await view('all','B')
  assert.equal((await request('all',accept(b.token,cross),'B')).ok,false)
  const acceptedCross = await request('all',accept(all.token,cross))
  assert.equal(acceptedCross.receipt.status,'accepted')
  const narrowed = await request('all',accept(acceptedCross.view.token,mixed,[mixed.rows[0].id]))
  assert.equal(narrowed.receipt.status,'accepted')
  assert.equal((await request('current',accept(current.token,own))).receipt.status,'accepted')
  assert.equal((await request('tasks',accept(tasks.token,task))).receipt.status,'accepted')
  assert(!JSON.stringify((await view('current')).recent).includes(cross.id))
})

test('manual text batch forwards multi-target scope and rejects ambiguous or non-text batches', async t => {
  const request=fixture(t)
  const {token}= (await request('all')).view
  const first=path.resolve('first-synthetic.txt'),second=path.resolve('second-synthetic.txt')
  const single=propose(token,['A','B'],first)
  const {target,...rest}=single
  const batch={...rest,targets:[first,second]}
  for(const invalid of [{...batch,target},{...batch,action:'program'},{...batch,targets:[]},{...batch,targets:['relative.txt']},
    {...batch,targets:[first,first]},{...batch,targets:Array.from({length:7},(_,index)=>path.resolve(`synthetic-${index}.txt`))}]) {
    const response=await request('all',invalid)
    assert.equal(response.status,400)
    assert.equal(response.uncertain,false)
    // Requests reaching the center consume the view ticket even when validation rejects.
    batch.token=(await request('all')).view.token
  }
  const result=await request('all',batch)
  assert.equal(result.receipt.status,'pending')
  assert.deepEqual(result.view.proposals[0].rows.map(({subject,target})=>[subject,target]),[
    ['A',first],['A',second],['B',first],['B',second],
  ])
})

test('missing or mismatched mutation receipts produce an uncertain error instead of a new view', async () => {
  const p = { id: 'proposal', revision: 1, rows: [{ id: 'row' }] }
  const view = { sessions: people, tasks: [], grants: [], proposals: [p], programs: [syntheticProgram] }
  let commandResult
  const request = requester({ view: async () => view, command: async () => commandResult })
  for (const response of [undefined, { status: 'accepted', detail: 'mismatch' }, { status: 'pending' }]) {
    commandResult = response
    const start = await request('current')
    const result = await request('current',propose(start.view.token,['A'],'plain.txt'))
    assert.equal(result.ok,false);assert.equal(result.uncertain,true);assert.equal(result.view,undefined)
  }
  for (const response of [undefined, { status: 'pending', covered: [] }, { status: 'partial', detail: '  ' }]) {
    commandResult = response
    const start = await request('current')
    const result = await request('current',accept(start.view.token,p))
    assert.equal(result.ok,false);assert.equal(result.uncertain,true);assert.equal(result.view,undefined)
  }
  commandResult = undefined
  const start = await request('current')
  const dismiss = await request('current',{op:'dismiss',token:start.view.token,id:p.id,revision:p.revision})
  assert.equal(dismiss.ok,true);assert.equal(Object.hasOwn(dismiss,'receipt'),false)
})
