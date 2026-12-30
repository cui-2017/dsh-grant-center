import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync, realpathSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { makeStore } from '../lib/store.mjs'
import { digest } from '../lib/values.mjs'

function ledger(t) {
  const root=realpathSync.native(tmpdir())
  const dir=mkdtempSync(path.join(root,'dgc-proof-'))
  const file=path.join(dir,'ledger','synthetic.sqlite')
  const handles=[]
  t.after(()=>{
    for(const handle of handles)handle.close()
    assert.equal(path.dirname(realpathSync.native(dir)),root)
    assert.match(path.basename(dir),/^dgc-proof-[A-Za-z0-9]+$/)
    rmSync(dir,{recursive:true,force:true})
  })
  function open(ready=true) {
    const store=makeStore(file);handles.push(store)
    if (ready) store.ready()
    return store
  }
  return {file,open}
}

test('separate handles share one reservation, unresolved status survives reopening', t=>{
  const {file,open}=ledger(t)
  const first=open(),other=open()
  const attempt={scope:'session',owner:'fictional-owner',subject:'fictional-subject',op:['demo','001'],resource:'hidden-resource',id:'id1',time:20}
  assert(first.claim(attempt));assert(!other.claim({...attempt,id:'id2'}))
  assert(!other.claim({...attempt,id:'id3',op:['demo','002']}))
  first.started('id1');first.close();other.close()
  const after=open();assert.equal(after.recent({scope:'session',owner:attempt.owner}).rows[0].status,'started')
  assert(!after.claim({...attempt,id:'id4',op:['demo','002']}))
  assert.deepEqual(after.recent({scope:'session',owner:'other'}).rows,[])
  assert(!readFileSync(file).includes('hidden-resource'));assert(!readFileSync(file).includes('fictional-owner'))
})
test('completed work frees resources without reopening old occurrences',t=>{
  const s=makeStore(':memory:');t.after(s.close)
  const a={scope:'task',owner:'A',subject:'demo',op:['scheduled','demo','time-1'],resource:'asset',id:'r1',time:20}
  assert(s.claim(a));s.started('r1');s.finish('r1','ok')
  assert(!s.claim({...a,id:'r2'}));assert(s.claim({...a,id:'r3',op:['scheduled','demo','time-2']}))
  assert.throws(()=>s.finish('r3','ok'));s.cancelled('r3')
  assert.throws(()=>s.started('r3'))
})

test('browsing is read-only and upgrading a legacy ledger preserves replay and resource locks', t=>{
  const {file,open}=ledger(t)
  const scoped=(store,scope,owner)=>store.recent({scope,owner})
  const reader=open(false)
  assert.deepEqual(scoped(reader,'session','A'),{rows:[],hasLegacy:false})
  assert.equal(existsSync(path.dirname(file)),false)

  mkdirSync(path.dirname(file))
  const old=new DatabaseSync(file)
  old.exec(`CREATE TABLE gc_run(op TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL,subject TEXT NOT NULL,
    resource TEXT NOT NULL,owner TEXT NOT NULL,stamp INTEGER NOT NULL,status TEXT NOT NULL
    CHECK(status IN ('claimed','started','ok','failed','unknown','partial','cancelled'))) STRICT;
    CREATE UNIQUE INDEX gc_one_writer ON gc_run(resource) WHERE status IN ('claimed','started','unknown','partial');`)
  const op=['scheduled','old-task','old-slot']
  const resource='old-private-resource'
  old.prepare("INSERT INTO gc_run VALUES(?,?,?,?,?,?,'started')")
    .run(digest(op),'legacy-id',digest('old-task'),digest(resource),digest('A'),10)
  old.close()
  const before=readFileSync(file)
  assert.deepEqual(scoped(reader,'task'),{rows:[],hasLegacy:true})
  assert.deepEqual(scoped(reader,'session','A'),{rows:[],hasLegacy:true})
  assert.deepEqual(readFileSync(file),before)
  assert.equal(existsSync(file+'-journal'),false)

  const writer=open()
  const base={scope:'task',owner:'A',subject:'synthetic-task',op,resource:'new-resource',id:'new-task-run',time:20}
  assert.equal(writer.claim(base),false)
  assert.equal(writer.claim({...base,op:['another'],resource}),false)
  assert.equal(writer.claim({...base,op:['scheduled','synthetic-task','new-slot']}),true)
  writer.started(base.id);writer.finish(base.id,'ok')
  const session={...base,scope:'session',owner:'A',subject:'A',op:['manual','A','new-id'],id:'new-session-run',time:30}
  assert.equal(writer.claim(session),true)
  writer.started(session.id);writer.finish(session.id,'ok')
  const other={...session,owner:'B',subject:'B',op:['manual','B','other-id'],id:'other-session-run',time:40}
  assert.equal(writer.claim(other),true)
  writer.close()

  const reloaded=open(false)
  assert.deepEqual(scoped(reloaded,'session','A').rows.map(row=>row.id),[session.id])
  assert.deepEqual(scoped(reloaded,'session').rows.map(row=>row.id),[other.id,session.id])
  assert.deepEqual(scoped(reloaded,'task').rows.map(row=>row.id),[base.id])
  assert.equal(scoped(reloaded,'task').hasLegacy,true)
  assert.equal(readFileSync(file).includes('old-private-resource'),false)
})
