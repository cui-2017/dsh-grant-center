import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import { makeCenter } from '../lib/center.mjs'
import { makeStore } from '../lib/store.mjs'
import { makeEndpoint, route } from '../lib/web.mjs'

const origin = 'http://127.0.0.1:39092'
const syntheticProgram = { id: 'demo', label: 'Synthetic program', effects: 'Synthetic effect' }
const syntheticTask = { id: 'T', label: 'Synthetic task', target: 'A', status: 'active' }
const people = ['A', 'B'].map(id => ({ id, label: id, binding: `binding-${id}`, workspace: 'synthetic' }))
const sessions = { find: id => people.find(person => person.id === id), list: () => people,
  binding: id => people.find(person => person.id === id)?.binding }

function requester(center) {
  const endpoint = makeEndpoint({ origin, center, sessions })
  const peer = { principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal }
  return async (tab, body = { op: 'view' }, sessionId = 'A') => {
    const req = Readable.from([JSON.stringify({ tab, sessionId, ...body })])
    req.headers = { origin, host: new URL(origin).host, 'sec-fetch-site': 'same-origin',
      'x-grant-center': '1', 'content-type': 'application/json' }
    req.method = 'POST'
    req.url = route
    let result
    const res = { writeHead(status) { this.status = status }, end(raw) { result = JSON.parse(raw) } }
    await endpoint(req, res, peer)
    return { status: res.status, ...result }
  }
}

function fixture(t) {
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
  return requester(center)
}

const propose = (token, subjects, target, scope = 'session') => ({ op: 'propose', token, scope, subjects, target,
  action: scope === 'task' ? 'program' : 'read', reason: 'Synthetic view', minutes: 5, uses: 2, shared: false })
const accept = (token, p, selected = p.rows.map(row => row.id)) => ({ op: 'accept', token,
  id: p.id, revision: p.revision, selected, minutes: 5, uses: 2 })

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
