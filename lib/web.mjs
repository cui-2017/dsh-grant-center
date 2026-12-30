import { check, digest, fresh, keys, Notice, publicError, text } from './values.mjs'
import { ownerPeer, requestTransport } from './transport.mjs'

export const route = '/dsh-grant-center/v1'
const requestMarker = 'x-dsh-grant-center'
const fields = Object.freeze({
  view: [], displayed:['id','revision'], propose:['scope','subjects','action','target','targets','reason','minutes','uses','shared'],
  accept:['id','revision','selected','minutes','uses'], revise:['id','revision','feedback'],
  dismiss:['id','revision'], pause:['id','revision'], resume:['id','revision'], revoke:['id','revision']
})

async function json(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const bytes=Buffer.from(chunk); size+=bytes.length
    check(size<=32*1024,'请求超长。');chunks.push(bytes)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new Notice('不能识别该请求。') }
}

function send(res,code,body) {
  if(res.destroyed||res.writableEnded)return
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private',
    'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'})
  res.end(JSON.stringify(body))
}

function commandReceipt(op, result) {
  if (op === 'propose') {
    if (result?.status === 'covered') return {status:'covered',detail:'所选范围已覆盖。没有重复登记或执行业务。'}
    if (result?.status === 'pending' && Array.isArray(result.covered)) {
      return {status:'pending',detail:`待本人确认。已有 ${result.covered.length} 项覆盖，没有执行业务。`}
    }
  } else if (op === 'accept') {
    const detail = result?.reviewDetail ?? result?.detail
    if (['accepted','partial'].includes(result?.status) && typeof detail === 'string' && detail.trim()) {
      return {status:result.status,detail}
    }
  } else if (result === undefined) {
    return undefined
  }
  throw new Error('Invalid command result')
}

function hasRequestMarker({headers,rawHeaders}) {
  if (headers[requestMarker] !== '1' || !Array.isArray(rawHeaders) || rawHeaders.length % 2 !== 0) return false
  let found = false
  for (let index = 0; index < rawHeaders.length; index += 2) {
    if (rawHeaders[index].toLowerCase() !== requestMarker) continue
    if (found || rawHeaders[index + 1] !== '1') return false
    found = true
  }
  return found
}

// Ephemeral tickets bind the approved transport and authenticated Peer to one view.
// The tool plane has neither a ticket issuer nor an authority-changing RPC.
export function makeEndpoint({origin,center,sessions,clock=Date.now,admitDesktop,identify}) {
  const tickets=new Map(), busy=new Set()
  const expected=new URL(origin)
  const transport=identify??((req,peer)=>requestTransport(req,peer,expected,{admitDesktop}))
  const ensure = (req,peer) => {
    const h = req.headers
    const refused = '仅限经核实的本人通过 DSH 界面操作。'
    check(ownerPeer(peer) && req.method==='POST' && req.url===route
      && hasRequestMarker(req)
      && /^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']??''), refused)
    const admitted=transport(req,peer)
    check(admitted,refused)
    return admitted
  }
  function ticket(peer,scope,view) {
    for(const [id,t] of tickets)if(t.until<=clock()||t.peer.signal.aborted)tickets.delete(id)
    if(tickets.size>=512)tickets.delete(tickets.keys().next().value)
    const token=fresh()
    tickets.set(token,{scope,peer,until:clock()+120000,
      sessions:new Set(view.sessions.map(s=>s.id)),tasks:new Set(view.tasks.map(t=>t.id)),
      programs:new Set(view.programs.map(p=>p.id)),
      proposals:new Map(view.proposals.map(p=>[p.id,p.revision])),
      interactive:new Set(view.proposals.filter(p=>p.interactive===true).map(p=>p.id)),
      grants:new Map(view.grants.map(g=>[g.id,g.revision]))})
    return token
  }
  return async function endpoint(req,res,peer) {
    let changing=false, committed=false, lock, receipt
    try {
      const admission=ensure(req,peer)
      const body=await json(req)
      check(body&&typeof body.op==='string'&&Object.hasOwn(fields,body.op),'不支持这项操作。')
      keys(body,['op','sessionId','tab',...(body.op==='view'?[]:['token']),...fields[body.op]])
      const sessionId=text(body.sessionId,180), binding=sessions.binding(sessionId)
      check(binding && ['current','all','tasks'].includes(body.tab),'请选择本机的普通主会话。')
      const scope=digest(sessionId,binding,body.tab,admission.channel,admission.origin)
      const guard=()=>{
        const current=ensure(req,peer)
        check(!res.destroyed&&sessions.binding(sessionId)===binding
          &&current.channel===admission.channel&&current.origin===admission.origin,'会话或来源已变化，请刷新查看。')
      }
      if(body.op!=='view') {
        const t=tickets.get(body.token)
        check(t&&t.peer===peer&&t.scope===scope&&t.until>clock(),'此确认已失效。请刷新核对。')
        if(body.op==='displayed') {
          check(body.tab==='current' && t.interactive.has(body.id) && t.proposals.get(body.id)===body.revision,
            '请选择当前界面上的有效项目。')
          guard()
          center.displayed(sessionId,body.id,body.revision,admission.channel)
          send(res,200,{ok:true})
          return
        }
        if(body.op==='propose'){
          const task=body.tab==='tasks'
          const subjects=task?t.tasks:t.sessions
          check(body.scope===(task?'task':'session')&&Array.isArray(body.subjects)&&body.subjects.every(id=>subjects.has(id)),
            '目标不在已查看的范围内。跨会话申请请从全部会话页开始。')
          const batch=Object.hasOwn(body,'targets')
          check(batch!==Object.hasOwn(body,'target'),'请选择一个目标字段。')
          if(batch)check(body.action==='read'||body.action==='create','仅文本读写支持多个目标。')
          if(body.action==='program')check(t.programs.has(body.target),'只允许选择已登记的本机程序。')
        }else{
          const set=['accept','dismiss','revise'].includes(body.op)?t.proposals:t.grants
          check(set.has(body.id)&&set.get(body.id)===body.revision,'请选择当前界面上的有效项目。')
        }
        check(!busy.has(sessionId),'此会话有一笔操作正在处理，请查看回执。')
        lock=sessionId;busy.add(lock);tickets.delete(body.token);guard();changing=true
        const result=await center.command(body,guard)
        committed=true
        for(const [k,v] of tickets)if(v.peer===peer&&v.scope===scope)tickets.delete(k)
        receipt=commandReceipt(body.op,result)
      }
      const view=await center.view(sessionId,body.tab)
      guard()
      send(res,200,{ok:true,view:{...view,token:ticket(peer,scope,view)},receipt})
    } catch(e) {
      const uncertain=committed||changing&&(!(e instanceof Notice)||e.uncertain)
      send(res, e instanceof Notice ? 400 : 503,{ok:false,error:publicError(e),uncertain})
    } finally {if(lock)busy.delete(lock)}
  }
}
