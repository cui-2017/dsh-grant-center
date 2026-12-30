import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { makeCenter } from '../lib/center.mjs'
import { makeStore } from '../lib/store.mjs'

const first = path.resolve('synthetic-first.txt')
const second = path.resolve('synthetic-second.txt')

function fixture(t) {
  const sessions = ['A','B'].map(id=>({id,binding:`binding-${id}`,label:id,workspace:'synthetic'}))
  const plans = [], effects = [], changed = new Set()
  const center = makeCenter({
    clock:()=>123_456,
    sessions:{find:id=>sessions.find(s=>s.id===id),binding:id=>sessions.find(s=>s.id===id)?.binding,list:()=>sessions},
    store:makeStore(':memory:'),
    ops:{programs:async()=>[],
      async prepare(req) {
        plans.push(req)
        return {...req,stamp:changed.has(req.target)?'changed':'initial',lockKey:req.target,effects:'Synthetic file action'}
      },
      async execute(plan,{beforeEffect}) {
        await beforeEffect();effects.push(plan.target);return {status:'ok'}
      },
    },
  })
  t.after(center.dispose)
  const view = (owner='A', tab='current') => center.view(owner,tab)
  const propose = async (input,tab='current') => {
    const r=await center.command({op:'propose',tab,sessionId:'A',subjects:['A'],scope:'session',action:'read',
      reason:'Synthetic batch explanation',minutes:5,uses:2,shared:false,...input})
    return (await view('A',tab)).proposals.find(p=>p.id===r.id)??r
  }
  const accept = (p,tab='current',overrides) => center.command({op:'accept',tab,sessionId:'A',id:p.id,
    revision:p.revision,selected:p.rows.map(row=>row.id),minutes:p.minutes,uses:p.uses,...overrides})
  const use = (id,operationId,content) => center.use('A',{id,operationId,content},undefined,()=>{})
  return {center,plans,effects,changed,view,propose,accept,use}
}

test('manual text targets expand to a bounded whole batch across the selected subjects',async t=>{
  const f=fixture(t)
  const targets=Array.from({length:6},(_,index)=>path.resolve(`synthetic-${index}.txt`))
  const proposal=await f.propose({subjects:['A','B'],targets},'all')
  assert.deepEqual(proposal.rows.map(({subject,target})=>[subject,target]),
    ['A','B'].flatMap(subject=>targets.map(target=>[subject,target])))
  assert.deepEqual((await f.view()).proposals,[])
  await assert.rejects(f.accept(proposal,'current',{selected:[proposal.rows[0].id]}))
  const accepted=await f.accept(proposal,'all',{selected:[proposal.rows[0].id,proposal.rows.at(-1).id]})
  assert.equal(accepted.skipped,10)
  assert.deepEqual(f.effects,[])
  const grants=(await f.view('A','all')).grants
  assert.deepEqual(grants.map(({group,created})=>({group,created})),[
    {group:proposal.id,created:123_456},{group:proposal.id,created:123_456},
  ])
  assert(grants.every(row=>!Object.hasOwn(row,'groupReason')))
  assert(grants.every(row=>!Object.hasOwn(row,'crossSessionShared')))
  assert(!Object.hasOwn((await f.view('B')).grants[0],'groupReason'))
})

test('invalid target forms and excessive products reject before any operation preview',async t=>{
  const f=fixture(t)
  const malformed = [
    {}, {target:first,targets:[second]}, {target:undefined,targets:[first]}, {target:null}, {target:42},
    {targets:[]}, {targets:first}, {targets:[first,first]}, {targets:[first,undefined]},
    {targets:Array(2)}, {targets:['relative.txt']}, {targets:[first,' '+second]},
    {subjects:['A','A'],targets:[first]}, {subjects:Array(2),targets:[first]},
    {action:'program',targets:[first]}, {action:'program',scope:'task',subjects:['T'],targets:[first,second]},
    {targets:[first,second],subjects:['A','B','C','D','E','F','G']},
  ]
  for (const body of malformed) await assert.rejects(f.propose(body,'all'))
  await assert.rejects(f.propose({subjects:['A','B'],targets:[first,second]}))
  assert.deepEqual(f.plans,[])
  const legacy=await f.propose({target:first})
  assert.equal(legacy.rows.length,1)
  assert.equal(legacy.rows[0].target,first)
})

test('accepted local batches expose their reason only to the initiating session view',async t=>{
  const f=fixture(t)
  const reasons='Owner-only batch summary'
  const local=await f.propose({targets:[first,second],shared:true,uses:1,reason:reasons})
  await f.accept(local)
  const a=(await f.view()).grants
  assert.equal(a.length,2)
  assert(a.every(g=>g.groupReason===reasons&&g.group===local.id&&g.remaining===1))
  assert(a.every(g=>!Object.hasOwn(g,'crossSessionShared')))
  assert.doesNotMatch(JSON.stringify(f.center.forModel('A',{request:true})),/Owner-only batch summary/)
  assert((await f.view('B','all')).grants.every(g=>!Object.hasOwn(g,'groupReason')))
  await f.use(a[0].id,'synthetic-001')
  await assert.rejects(f.use(a[1].id,'synthetic-002'))
  assert.deepEqual(f.effects,[first])
})

test('only granted rows that share a pool across sessions get the panel indicator',async t=>{
  const f=fixture(t)
  const full=await f.propose({subjects:['A','B'],target:first,shared:true},'all')
  await f.accept(full,'all')
  for (const session of ['A','B']) {
    const grants=(await f.view(session)).grants
    assert.deepEqual(grants.map(g=>({subject:g.subject,crossSessionShared:g.crossSessionShared})),[
      {subject:session,crossSessionShared:true},
    ])
    const model=f.center.forModel(session,{request:true}).grants
    assert(model.every(g=>!Object.hasOwn(g,'crossSessionShared')))
  }
  await f.use((await f.view()).grants[0].id,'synthetic-005')
  assert.equal((await f.view('B')).grants[0].remaining,1)

  const mixed=await f.propose({subjects:['A','B'],target:second,shared:true},'all')
  await f.accept(mixed,'all',{selected:[mixed.rows[0].id]})
  const narrowed=(await f.view()).grants.find(g=>g.group===mixed.id)
  assert.equal(narrowed.shared,true)
  assert(!Object.hasOwn(narrowed,'crossSessionShared'))
  assert.deepEqual((await f.view('B')).grants.map(g=>g.group),[full.id])
})

test('partial registration preserves independent use limits and hides the reason of a cross-session batch even with covered rows',async t=>{
  const f=fixture(t)
  const existing=await f.propose({subjects:['B'],target:first},'all')
  await f.accept(existing,'all')
  const mixed=await f.propose({subjects:['A','B'],target:first,reason:'Private mixed batch',shared:true},'all')
  assert.deepEqual(mixed.rows.map(row=>row.subject),['A'])
  assert.deepEqual((await f.view()).proposals,[])
  await assert.rejects(f.propose({target:first,reason:'Private mixed batch',shared:true}),/重叠范围/)
  await assert.rejects(f.accept(mixed,'current'))
  await f.accept(mixed,'all')
  assert(!Object.hasOwn((await f.view()).grants[0],'groupReason'))
  assert(!Object.hasOwn((await f.view()).grants[0],'crossSessionShared'))

  const third=path.resolve('synthetic-third.txt')
  const batch=await f.propose({action:'create',targets:[first,second,third],uses:3})
  f.changed.add(second)
  const result=await f.accept(batch,'current',{uses:1})
  assert.equal(result.status,'partial')
  assert.deepEqual(result.invalid,[batch.rows[1].id])
  const created=(await f.view()).grants.filter(g=>g.group===batch.id)
  assert.deepEqual(created.map(g=>g.target),[first,third])
  assert.deepEqual(created.map(g=>g.remaining),[1,1])
  await f.use(created[0].id,'synthetic-003','Synthetic text')
  assert.equal((await f.view()).grants.find(g=>g.id===created[1].id).remaining,1)
  await f.use(created[1].id,'synthetic-004','Synthetic text')
  assert.deepEqual(f.effects,[first,third])
})
