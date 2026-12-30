import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { makeCenter } from '../lib/center.mjs'
import { makeStore } from '../lib/store.mjs'

const guard=()=>{}
const scope=(subject,target,action='read')=>({scope:'session',subject,action,target})
function fixture(t, file=':memory:') {
  const f={now:10_000_000,mono:10,stamps:{},runs:0}
  const registry=new Map(['A','B','C'].map(id=>[id,{id,binding:'binding-'+id,label:'room '+id,workspace:'lab'}]))
  const ops={
    programs:async()=>[],
    async prepare(req){return {...req,effects:req.action,stamp:'v'+(f.stamps[req.target]??1),lockKey:req.target}},
    async execute(plan,{beforeEffect,signal}) {
      if(f.hang&&(!f.block||f.block===plan.target))await f.hang.promise
      await beforeEffect();assert.equal(signal.aborted,false); f.runs++
      if(f.crash)throw Error('test')
      return {status:f.result??'ok',text:'test only'}
    }
  }
  const sessions={find:id=>registry.get(id),list:()=>[...registry.values()],binding:id=>registry.get(id)?.binding}
  const store=makeStore(file)
  const service=makeCenter({ops,store,sessions,clock:()=>f.now,monotonic:()=>f.mono})
  const schedule={list:async()=>[],prepare:async id=>({id,stamp:'bound',label:'title',target:'session'}),
    watch:p=>{f.watched=p.id},unwatch:()=>{f.watched=undefined},isWatched:id=>id===f.watched,dispose(){}}
  service.attach(schedule)
  t.after(()=>service.dispose())
  async function propose(rows,config={},turn) {
    const r=await service.preview('A',rows,{minutes:5,uses:2,shared:false,reason:'synthetic',...config},guard,turn)
    const view = await service.view('A',rows[0].scope==='task'?'tasks':'all')
    return view.proposals.find(x=>x.id===r.id)??r
  }
  function manage(g,op,other={}){return service.command({op,id:g.id,revision:g.revision,sessionId:'A',...other})}
  function accept(p,other={}){return manage(p,'accept',{selected:p.rows.map(r=>r.id),minutes:p.minutes,uses:p.uses,...other})}
  function use(id,operationId='operation-01',owner='A'){return service.use(owner,{id,operationId},undefined,guard)}
  const get=(owner='A')=>service.current(owner).grants
  return Object.assign(f,{service,store,registry,propose,manage,accept,use,get})
}

test('no authority while pending; narrow to one row, no execution on acceptance',async t=>{
  const f=fixture(t),p=await f.propose([scope('A','alpha'),scope('B','beta')]);assert.deepEqual(f.get(),[])
  await assert.rejects(f.accept(p,{uses:3}));await assert.rejects(f.accept(p,{selected:['other']}))
  const result=await f.accept(p,{selected:[p.rows[0].id],minutes:1,uses:1})
  assert.equal(result.skipped,1);assert.equal(f.runs,0);assert.equal(f.get('B').length,0)
  await assert.rejects(f.accept(p));const [g]=f.get();await assert.rejects(f.use(g.id,'operation-01','B'))
  assert.equal((await f.use(g.id)).text,'test only');assert.equal(f.get()[0].status,'spent')
})
test('an expired rule leaves unrelated pending rows and receipts intact',async t=>{
  const f=fixture(t);await f.accept(await f.propose([scope('A','a')],{minutes:1}))
  const b=await f.propose([scope('A','b')]);f.now+=61000;f.mono+=61000;f.service.sweep()
  assert.equal(f.get()[0].status,'expired');assert.equal(f.service.decision('A',b.id).status,'pending')
  await f.accept(b);const c=await f.propose([scope('A','c')]);await f.manage(f.get()[1],'revoke');await f.accept(c)
  assert.equal(f.get().at(-1).target,'c');assert.equal(f.get().at(-1).status,'active')
})
test('independent drift skips one item only; shared drift closes the whole group',async t=>{
  const f=fixture(t);const p=await f.propose([scope('A','a'),scope('B','b')],{},'turn1');f.stamps.b=2
  const r=await f.accept(p);assert.deepEqual(r.invalid,[p.rows[1].id]);assert.equal(f.get('B').length,0)
  assert.equal(r.status,'partial');assert.match(r.reviewDetail,/未登记 · room B · b/)
  const uiReceipt=(await f.service.view('A','all')).recent.find(receipt=>receipt.id===p.id)
  assert.equal(uiReceipt.kind,'proposal');assert.match(uiReceipt.detail,/未登记 · room B · b/)
  const modelDecision=f.service.decision('A',p.id,true)
  assert.equal(modelDecision.status,'partial');assert.equal(Object.hasOwn(modelDecision,'reviewDetail'),false)
  assert.doesNotMatch(modelDecision.detail,/room B/)
  assert.equal(f.runs,0);assert.deepEqual(f.service.forModel('A',{request:true}).recent,[])
  const other=await f.propose([scope('A','c'),scope('C','d')],{shared:true});f.stamps.c=3
  await assert.rejects(f.accept(other));assert.equal(f.get('C').length,0)
})
test('shared budget serializes concurrent consumers across sessions',async t=>{
  const f=fixture(t);await f.accept(await f.propose([scope('A','a'),scope('B','b')],{shared:true,uses:1}))
  const settled=await Promise.allSettled([f.use(f.get()[0].id),f.use(f.get('B')[0].id,'operation-02','B')])
  assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.runs,1);assert.equal(f.get('B')[0].remaining,0)
})
test('pause and resume do not grant additional time, and old revisions cannot revoke',async t=>{
  const f=fixture(t);await f.accept(await f.propose([scope('A','a')]));const [g]=f.get();await f.manage(g,'pause')
  await assert.rejects(f.use(g.id));await assert.rejects(f.manage(g,'revoke'));await f.manage(f.get()[0],'resume')
  assert.equal(g.expires,f.get()[0].expires);f.registry.get('A').binding='different';assert.equal(f.get()[0].status,'invalid')
})
test('revocation between admission and first effect cancels the action',async t=>{
  const f=fixture(t);await f.accept(await f.propose([scope('A','a')]));const [g]=f.get()
  f.hang=Promise.withResolvers();const job=f.use(g.id);await new Promise(resolve=>setImmediate(resolve))
  await f.manage(g,'revoke');f.hang.resolve();assert.equal((await job).status,'cancelled');assert.equal(f.runs,0)
})
test('success cannot replay; an uncertain effect holds the resource against new IDs',async t=>{
  const f=fixture(t);await f.accept(await f.propose([scope('A','a')],{uses:5}));const [g]=f.get();await f.use(g.id)
  await assert.rejects(f.use(g.id));f.crash=true;assert.equal((await f.use(g.id,'operation-02')).status,'unknown')
  assert.equal(f.get()[0].status,'invalid');await f.accept(await f.propose([scope('A','a')]))
  await assert.rejects(f.use(f.get()[1].id,'operation-03'));assert.equal(f.runs,2)
})
test('dismiss and timeout invalidate old cards; a denied request cannot be proposed again in the same turn',async t=>{
  const f=fixture(t),row=scope('A','a');const p=await f.propose([row],{},'turn1')
  const wait=f.service.wait('A',p.id,undefined,2000);await f.manage(p,'dismiss');assert.equal((await wait).status,'dismissed')
  await assert.rejects(f.propose([row],{},'turn1'));await assert.rejects(f.accept(p))
  const p2=await f.propose([row],{},'new');f.now+=600001;await assert.rejects(f.accept(p2));assert.equal(f.get().length,0)
})
test('review of covered work does not create redundant cards',async t=>{
  const f=fixture(t),row=scope('A','a');const p=await f.propose([row]);assert.equal((await f.propose([row])).id,p.id)
  await f.accept(p);assert.equal((await f.propose([row])).status,'covered');assert.equal(f.service.current('A').proposals.length,0)
})
test('manual and model preflight cannot reuse an overlapping proposal across sources',async t=>{
  const f=fixture(t),manualRow=scope('A','manual-sample'),modelRow=scope('A','model-sample')
  const manual=await f.propose([manualRow],{reason:'owner-only sample'})
  await assert.rejects(f.propose([manualRow],{reason:'owner-only sample'},'turn1'),error=>{
    assert.match(error.message,/重叠申请/);assert.doesNotMatch(error.message,/owner-only|manual-sample/);return true
  })
  assert.throws(()=>f.service.decision('A',manual.id,true))
  assert.deepEqual(f.service.forModel('A',{request:true}).proposals,[])
  const interactive=await f.propose([modelRow],{},'turn1')
  assert.equal((await f.propose([modelRow],{},'turn1')).id,interactive.id)
  await assert.rejects(f.propose([modelRow]),/重叠申请/)
  assert.deepEqual(f.service.forModel('A',{request:true}).proposals.map(x=>x.id),[interactive.id])
})

test('the presentation reference is scoped to the center and initiating session',async t=>{
  const f=fixture(t), a=await f.service.view('A'), b=await f.service.view('B')
  assert.match(a.viewRef,/^[0-9a-f]{8}$/)
  assert.notEqual(a.viewRef,b.viewRef)
  assert.notEqual(a.viewRef,(await fixture(t).service.view('A')).viewRef)
  assert.equal((await f.service.view('A','tasks')).viewRef,a.viewRef)

  const manual=await f.propose([scope('A','manual')])
  const mixed=await f.propose([scope('A','mixed'),scope('B','mixed')],{},'turn1')
  const local=await f.propose([scope('A','local')],{},'turn1')
  assert.equal(manual.interactive,false)
  assert.equal(local.interactive,true)
  for (const item of [manual,mixed]) assert.throws(()=>f.service.displayed('A',item.id,item.revision))
  f.registry.get('A').binding='changed'
  assert.throws(()=>f.service.displayed('A',local.id,local.revision))
  f.registry.get('A').binding='binding-A'
  const waiting=f.service.decision('A',local.id,true)
  assert.equal(waiting.viewRef,a.viewRef);assert.equal(waiting.display,'unconfirmed')
  assert.deepEqual(waiting.displayedOn,[])
  assert.throws(()=>f.service.displayed('A',local.id,local.revision,'renderer'))
  f.service.displayed('A',local.id,local.revision,'web')
  f.service.displayed('A',local.id,local.revision,'web')
  const webOnly={...waiting,display:'visible',displayedOn:['web']}
  assert.deepEqual(f.service.decision('A',local.id,true),webOnly)
  const model=f.service.forModel('A',{request:true}).proposals
  assert.deepEqual(model.map(({id,viewRef,display,displayedOn})=>({id,viewRef,display,displayedOn})),[
    {id:local.id,viewRef:a.viewRef,display:'visible',displayedOn:['web']},
  ])
  assert.equal(f.service.forModel('A',{}).proposals,undefined)
  assert.deepEqual(f.service.forModel('B',{request:true}).proposals,[])
  f.service.displayed('A',local.id,local.revision)
  f.service.displayed('A',local.id,local.revision,'desktop')
  const both={...waiting,display:'visible',displayedOn:['desktop','web']}
  assert.deepEqual(f.service.decision('A',local.id,true),both)
  const retry=await f.service.preview('A',[scope('A','local')],{minutes:5,uses:2,shared:false,reason:'synthetic'},guard,'turn1')
  assert.deepEqual(retry,{...both,covered:[]})
  assert.equal(f.get().length,0)
  f.mono+=10*60_000
  assert.throws(()=>f.service.displayed('A',local.id,local.revision))
  const expired=f.service.decision('A',local.id,true)
  assert.equal(expired.status,'expired');assert.equal(expired.display,'visible');assert.deepEqual(expired.displayedOn,both.displayedOn)
  assert.equal(f.runs,0)
})

test('recent follows proposal targets and execution scope, including a task delivered to the current session',async t=>{
  const f=fixture(t)
  const own=await f.propose([scope('A','own')])
  const cross=await f.propose([scope('B','cross')])
  const mixed=await f.propose([scope('A','mixed'),scope('B','mixed')])
  const automation=await f.propose([{scope:'task',subject:'sample',action:'program',target:'job'}])
  const view=tab=>f.service.view('A',tab)
  assert.deepEqual((await view('current')).proposals.map(p=>p.id),[own.id])
  assert.deepEqual((await view('all')).proposals.map(p=>p.id),[own.id,cross.id,mixed.id])
  assert.deepEqual((await view('tasks')).proposals.map(p=>p.id),[automation.id])
  await assert.rejects(f.accept(mixed,{tab:'current',selected:[mixed.rows[0].id]}))
  await assert.rejects(f.accept(automation,{tab:'all'}))
  await f.manage(cross,'revise',{tab:'all',feedback:'cross-only feedback'})
  await f.manage(mixed,'dismiss',{tab:'all'})
  await f.accept(own,{tab:'current'})
  await f.accept(automation,{tab:'tasks'})
  const sessionRun=await f.use(f.get()[0].id)
  const taskRun=await f.service.onDue({id:'sample',slot:'slot1',sessionId:'A',stamp:'bound',messageId:'m1',recheck:guard})
  const [current,all,tasks]=await Promise.all(['current','all','tasks'].map(view))
  assert(current.recent.some(r=>r.id===sessionRun.id))
  assert(current.recent.some(r=>r.id===own.id))
  assert(current.recent.every(r=>r.scope==='session'&&r.current))
  assert(!current.recent.some(r=>[cross.id,mixed.id,automation.id,taskRun.id].includes(r.id)))
  assert(all.recent.some(r=>r.id===cross.id));assert(all.recent.some(r=>r.id===mixed.id))
  assert(!all.recent.some(r=>r.id===taskRun.id))
  assert(tasks.recent.some(r=>r.id===taskRun.id));assert(tasks.recent.some(r=>r.id===automation.id))
  assert(tasks.recent.every(r=>r.scope==='task'))
})
test('reopening the center keeps session and task receipts in their original views',async t=>{
  const dir=mkdtempSync(path.join(realpathSync.native(tmpdir()),'dsh-grant-scope-'))
  const file=path.join(dir,'ledger','synthetic.sqlite')
  const instances=[]
  t.after(()=>{
    for (const f of instances) f.service.dispose()
    rmSync(dir,{recursive:true,force:true})
  })
  const open=()=>{const f=fixture(t,file);instances.push(f);return f}
  const first=open()
  await first.service.view('A','tasks')
  assert.equal(existsSync(path.dirname(file)),false)
  const proposal=await first.propose([scope('A','own')])
  const own=await first.accept(proposal,{tab:'current'})
  const automation=await first.propose([{scope:'task',subject:'sample',action:'program',target:'job'}])
  await first.accept(automation,{tab:'tasks'})
  const manual=await first.use(own.grants[0])
  const timed=await first.service.onDue({id:'sample',slot:'slot1',sessionId:'A',stamp:'bound',messageId:'private-message-id',recheck:guard})
  first.service.dispose()

  const reopened=open()
  const view=tab=>reopened.service.view('A',tab)
  const [current,all,tasks]=await Promise.all(['current','all','tasks'].map(view))
  assert.deepEqual(current.recent.map(r=>r.id),[manual.id])
  assert.deepEqual(all.recent.map(r=>r.id),[manual.id])
  assert.deepEqual(tasks.recent.map(r=>r.id),[timed.id])
  assert.deepEqual((await reopened.service.view('B','current')).recent,[])
  assert.doesNotMatch(JSON.stringify(tasks.recent),/private-message-id|test only/)
  assert.deepEqual(current.grants,[]);assert.deepEqual(tasks.grants,[])
})
test('task consumption is independent from manual grants and never keyed on message ID',async t=>{
  const f=fixture(t),p=await f.propose([{scope:'task',subject:'task-1',action:'program',target:'job'}],{uses:10});await f.accept(p)
  assert.equal(f.watched,'task-1');assert.deepEqual(f.get(),[]);const [g]=(await f.service.view('A','tasks')).grants
  await assert.rejects(f.use(g.id));let checks=0
  const e={id:'task-1',slot:'slot1',sessionId:'B',stamp:'bound',messageId:'m1',recheck(){checks++}}
  await f.service.onDue(e);assert.equal(checks,2);assert.equal(f.runs,1)
  await f.service.onDue({...e,messageId:'m2'});assert.equal(f.runs,1)
  await f.service.onDue({...e,slot:'slot2'});assert.equal(f.runs,2)
  f.service.onInvalidate('task-1');await f.service.onDue({...e,slot:'slot3'});assert.equal(f.runs,2)
})
test('clock rollback fails closed, never approving an old preview',async t=>{
  const f=fixture(t);const p=await f.propose([scope('A','a')]);f.now-=3000;await assert.rejects(f.accept(p));f.now+=3000
  assert.equal(f.get().length,0);await assert.rejects(f.accept(p))
})
test('shared pool does not expire while another reservation can be released',async t=>{
  const f=fixture(t);await f.accept(await f.propose([scope('A','a'),scope('B','b')],{shared:true,uses:2}))
  const [a]=f.get('A'),[b]=f.get('B');f.block='b';f.hang=Promise.withResolvers()
  const pending=f.use(b.id,'operation-01','B');await new Promise(resolve=>setImmediate(resolve))
  assert.equal((await f.use(a.id)).status,'ok');await f.manage(b,'revoke');f.hang.resolve()
  assert.equal((await pending).status,'cancelled');assert.equal(f.get()[0].remaining,1)
  assert.equal((await f.use(a.id,'operation-02')).status,'ok');assert.equal(f.get()[0].status,'spent')
})
test('slots during a pause are never run on resume and a natural final delivery closes the grant',async t=>{
  const f=fixture(t);await f.accept(await f.propose([{scope:'task',subject:'sample',action:'program',target:'job'}],{uses:5}))
  const view=async()=>(await f.service.view('A','tasks')).grants[0]
  f.now+=30000;await f.manage(await view(),'pause');f.now+=40000;await f.manage(await view(),'resume')
  const old={id:'sample',slot:new Date(f.now-10000).toISOString(),sessionId:'A',messageId:'demo',stamp:'bound',recheck:guard}
  await f.service.onDue(old);assert.equal(f.runs,0);assert.equal((await view()).remaining,5)
  f.now+=60000;await f.service.onDue({...old,slot:new Date(f.now-1000).toISOString(),messageId:'demo2',terminal:true})
  assert.equal(f.runs,1);assert.equal((await view()).status,'expired');assert.equal(f.watched,undefined)
  assert.equal(f.service.forModel('A',{delivery:'demo2'}).recent.length,1)
  assert.equal(f.service.forModel('B',{delivery:'demo2'}).recent.length,0)
  assert.equal(f.service.forModel('A',{delivery:'none'}).recent.length,0)
})
