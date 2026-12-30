import os from 'node:os'
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { check, digest, fresh, keys, Notice, publicError, text } from './values.mjs'
import { browserLogin, ownerPeer } from './transport.mjs'

const safeLabel = v => String(v??'').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,' ').trim().slice(0,72)
function environmentRoots(ctx, project) {
  const env=ctx.workspaceRegistry.environments.require(project.defaultEnvironmentId)
  check(Array.isArray(env.resources)&&env.resources.length,'缺少工作区目录。')
  return env.resources.map(resource=>{
    check(resource.kind==='dir'&&path.isAbsolute(resource.path),'工作区目录不可核实。')
    return resource.path
  })
}

function additionalRoots(policy) {
  const roots=policy.additionalWritableRoots??[]
  check(Array.isArray(roots),'无法核实额外目录。')
  return roots
}

export function workspaceRoots(ctx) {
  const sandbox=ctx.sandboxPolicy
  const roots=new Set(additionalRoots(sandbox))
  if(sandbox.workspaceRoot!==undefined)roots.add(sandbox.workspaceRoot)
  for(const project of ctx.workspaceRegistry.list())for(const p of environmentRoots(ctx,project))roots.add(p)
  for(const {session} of ctx.agents.list()) {
    const policy=sandbox.resolve({session})
    check(policy.sessionId===session.id,'工作区已变化。')
    roots.add(ctx.workingDirectory.get(session));roots.add(policy.workspaceRoot)
    for(const p of additionalRoots(policy))roots.add(p)
  }
  check([...roots].every(p=>typeof p==='string'&&path.isAbsolute(p)),'无法核实本机目录。')
  return [...roots]
}

const allowedHostsRecord='plugin:exec-host-policy/allowed-hosts'
const localHost=host=>host?.kind==='local'&&Object.keys(host).length===1
const remoteHost=host=>typeof host?.id==='string'&&host.id.length>0&&typeof host.cwd==='string'
function validAllowedHosts(hosts) {
  return Array.isArray(hosts)&&hosts.length>0&&[...hosts].every(host=>localHost(host)
    ||host?.kind==='exec-host'&&remoteHost(host)&&Object.keys(host).length===3)
    &&new Set(hosts.map(host=>host.kind==='local'?'local':`exec-host:${host.id}`)).size===hosts.length
}

// The working-directory projection owns current selection. The separate, ignorable
// allowed-hosts record survives even when the optional exec-host-policy plugin is absent.
export const hostEvidenceProjection = {
  key:'dshGrantCenterHostEvidence',stateVersion:1,
  init:()=>({revision:-1,selectedRemote:false,localOnly:true,unknown:false}),
  apply(state,event) {
    const {type,seq}=event
    if(type==='workspace-root/change') {
      const {data}=event
      const host=data?.host
      return {...state,revision:seq,selectedRemote:host!==undefined,
        unknown:state.unknown||typeof data?.cwd!=='string'||(host!==undefined&&!remoteHost(host))}
    }
    if(!type.startsWith('plugin:exec-host-policy/'))return state
    const {data}=event
    const valid=type===allowedHostsRecord&&event.ignorable===true&&validAllowedHosts(data?.hosts)&&Object.keys(data).length===1
    return {...state,revision:seq,localOnly:valid&&data.hosts.every(localHost),unknown:state.unknown||!valid}
  }
}

export function registerHostEvidence(ctx,z) {
  return ctx.sessionProjections.register({
    ...hostEvidenceProjection,
    stateSchema:z.object({revision:z.number().int().min(-1),selectedRemote:z.boolean(),localOnly:z.boolean(),unknown:z.boolean()}).strict(),
  })
}

export function makeSessions(ctx,hostEvidence) {
  const instances=new WeakMap()
  const boundary=digest(os.hostname(),os.homedir(),process.env.DSH_PROFILE_DIR,process.env.DSH_PROFILE)
  function find(id) {
    try {
      const a=ctx.agents.get(id), session=a?.session, h=session?.header
      if(!h || h.id!==id || id!==a.id || h.origin || h.parentSession || h.delegationDepth || ctx.workspaceRegistry.archivedSessionIds.includes(id))return null
      if(ctx.workingDirectory.host(session)!==undefined)return null
      const evidence=hostEvidence.stateOf(session)
      if(!evidence||!Number.isSafeInteger(evidence.revision)||evidence.selectedRemote!==false
        ||typeof evidence.localOnly!=='boolean'||evidence.unknown!==false)return null
      const policy=ctx.get('execHostPolicy')
      let hostBinding=['local',evidence.revision]
      if(policy!==undefined) {
        const hosts=policy.allowedHosts(session)
        if(!localHost(policy.currentHost(session))||!validAllowedHosts(hosts)
          ||!hosts.some(localHost)||hosts.every(localHost)!==evidence.localOnly)return null
        hostBinding=['policy',evidence.revision,hosts]
      } else if(!evidence.localOnly)return null
      const selected=ctx.sandboxPolicy.resolve({session})
      const mode=ctx.approval.overrideOf(session)??ctx.approval.config?.policy
      if(selected.sessionId!==id || selected.mode!=='workspace-write'||mode!=='ask')return null
      const workspace=ctx.workingDirectory.get(session)
      if(!path.isAbsolute(workspace)||workspace!==selected.workspaceRoot)return null
      const w=ctx.workspaceRegistry.resolveBySession(id), workspaceId=w?.id??null
      const preset=ctx.agentPresets.presetForSession(session)??h.agentPreset??null
      if(!instances.has(a))instances.set(a,fresh())
      const resources=w?environmentRoots(ctx,w):[]
      const binding=digest(boundary,instances.get(a),id,workspace,workspaceId,resources,preset,hostBinding,selected.additionalWritableRoots??[])
      let title
      try {title=ctx.get('sessionTitle')?.get(session)?.title} catch { /* optional label */ }
      return {id,workspace,workspaceId,preset,binding,label:`${safeLabel(title)||safeLabel(path.basename(workspace))||'本机会话'} · ${id.slice(-8)}`}
    } catch { return null }
  }
  return {
    find,binding:id=>find(id)?.binding??null,
    list:()=>ctx.agents.list().map(a=>find(a.id)).filter(Boolean),
    check(id,expected={}) {
      const s=find(id)
      return !!s&&(!expected.cwd||expected.cwd===s.workspace)&&(!expected.workspaceId||expected.workspaceId===s.workspaceId)
        &&(!expected.agentPreset||expected.agentPreset===s.preset)
    }
  }
}

const revokeCommand=/^[ \t\u3000]*(?:(?:请[ \t\u3000]*)?撤销授权|(?:please[ \t\u3000]+)?revoke[ \t\u3000]+grant)[ \t\u3000]+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[ \t\u3000]*[。.!！]?[ \t\u3000]*$/iu
function revokeGrantId(message) {
  const content=message.content
  if(message.role!=='user'||!Array.isArray(content)||content.length!==1)return undefined
  const block=content[0]
  if(block?.type!=='text'||typeof block.text!=='string')return undefined
  return revokeCommand.exec(block.text)?.[1]
}

// Only a fresh direct desktop prompt can drive an interactive effect. Reading
// the badge or the extension's status never requires this attestation.
export function makeOrigins(ctx,identify) {
  const incoming=new WeakMap(),current=new WeakMap()
  const prompt=new AsyncLocalStorage()
  const off=[]
  // Gateway binds invocation to a derived context. Keep only the peer of the
  // actual request until the delegated prompt returns. Never touch its body.
  off.push(ctx.on('connection/request',async (req,_res,next)=>{
    let marker
    try {
      if(req.method==='POST'&&req.url==='/api/session/prompt') {
        const peer=ctx.connection.admit(req).peer,transport=identify(req,peer)
        if(transport)marker={open:true,peer,remote:transport.remote}
      }
    }catch { /* A missing identity withholds extension access only. */ }
    if(!marker)return next()
    try{return await prompt.run(marker,next)}finally{marker.open=false}
  }))
  function observe(kind,fn){off.push(ctx.on(`agent/inbox/${kind}`, data=>{
    try{fn(data)}catch{if(data?.agent)current.delete(data.agent)}
  }))}
  observe('inserted',({agent,message})=>{
    const src=message?.source,marker=prompt.getStore(),peer=marker?.peer
    if(message?.id)incoming.get(agent)?.delete(message.id)
    if(!marker?.open||src?.kind!=='user'||src.principal!==undefined||!src.rpcId||!message.id||!ownerPeer(peer))return
    marker.open=false
    const map=incoming.get(agent)??new Map()
    if(map.size>=64)map.delete(map.keys().next().value)
    map.set(message.id,{rpcId:src.rpcId,peer,remote:marker.remote,proof:digest(message.id,src.rpcId,message.content)});incoming.set(agent,map)
  })
  observe('discarded',({agent,message})=>incoming.get(agent)?.delete(message.id))
  observe('claimed',({agent,message,turn})=>{
    const entry=incoming.get(agent)?.get(message.id);incoming.get(agent)?.delete(message.id)
    const src=message.source
    if(src.kind==='user'&&src.principal===undefined&&entry?.rpcId&&entry.rpcId===src.rpcId
      &&entry.proof===digest(message.id,src.rpcId,message.content)) {
      const revokeId=revokeGrantId(message)
      const turnStart=ctx.agents.turnBoundaryOf(agent.session)?.openTurnStartSeq
      if(turnStart!=null)current.set(agent,{turn,peer:entry.peer,remote:entry.remote,request:message.id,revokeId,turnStart})
      else current.delete(agent)
    } else if(src.kind==='schedule'&&message.id)current.set(agent,{turn,delivery:message.id})
    else if(!['time-context','system-prompt','tool'].includes(src.kind))current.delete(agent)
  })
  function turnProof(exec){
    const a=exec.agent,proof=current.get(a),boundary=ctx.agents.turnBoundaryOf(a.session)
    if(!proof||boundary?.openTurnStartSeq==null||proof.turn!==boundary.lastTurn||!exec.toolStep||exec.signal?.aborted!==false||exec.parent||exec.host)return null
    if(proof.request&&proof.turnStart!==boundary.openTurnStartSeq)return null
    return proof
  }
  function source(exec){
    const proof=turnProof(exec)
    if(proof?.delivery)return proof
    if(!ownerPeer(proof?.peer)||(proof.remote&&!browserLogin(ctx,proof.peer)))return null
    return proof
  }
  return {
    source,
    disconnected:exec=>turnProof(exec)?.peer?.signal?.aborted===true,
    check(exec) {
      const proof=source(exec)
      check(proof?.request,
        '本轮无法核实本机本人发起的新请求。停止此笔。独立的新需求仍可使用 DSH 原生工具。')
      return proof
    },
    dispose(){for(const fn of off.splice(0))fn();prompt.disable()}
  }
}

const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
const str=description=>({type:'string',description})
const ident=str('本会话回执中给出的编号。')
const request=schema({action:{type:'string',enum:['read','create','program']},target:str('本工作区内单个普通文本绝对路径，或已登记的固定程序 ID。')},['action','target'])
const instructions='每项新任务开始时先判断需要的权限。原生操作优先，普通操作不走扩展。仅对用户要求或预计重复的受控动作，用 grant_preflight 一次列明必要的确切目标并复用已有权限。pending 仅表示已创建申请。用 grant_status(id) 核对，display=visible 仅表示卡片曾在 displayedOn 所列桌面或网页渠道进入可视区，不能确认哪一终端或本人是否看到。本人决定另看状态。显示未知或来源断连时不自动重提。待确认时可以先做独立工作。没有有效授权不执行。申请与执行分开，退回仅按用户意见调整。原生或扩展拒绝、取消、超时、结果不明，停止原笔，不换通道、不重放。日程回合只查对应脱敏记录，不调用交互执行。'

export function installTools(ctx,center,sessions,origins) {
  const disposers=[]
  const add=(name,description,parameters,handler,options={})=>{
    const def={name,description,parameters,...options,
      output:{schema:{type:'string'},render:(_a,value)=>[{type:'text',text:value}]},
      async execute(args,exec){
        try {
          const a=exec.agent,id=a?.id
          check(a&&id&&ctx.agents.get(id)===a&&a.session?.id===id&&!exec.host&&!a.session.header?.origin&&!a.session.header?.parentSession,'仅供当前本机主会话使用。')
          if(name==='grant_status'&&!sessions.find(id))return JSON.stringify({status:'unavailable',detail:'当前范围不可用。请使用本机普通会话，保留原生权限。'})
          const binding=sessions.binding(id)
          check(binding,'当前主会话没有符合条件的工作区。')
          keys(args,Object.keys(parameters.properties))
          const guard=()=>{
            check(ctx.agents.get(id)===a&&sessions.binding(id)===binding&&!exec.signal.aborted,'会话或执行范围发生变化。')
            return origins.check(exec)
          }
          return JSON.stringify(await handler(args,id,guard,exec.signal,exec))
        } catch(e){
          throw new Error(publicError(e))
        }
      }}
    disposers.push(ctx.tools.register(def))
  }
  try {
    add('grant_status','只读当前上下文可见的授权与脱敏回执。可用助手申请编号等待决定，最长 60 秒。未核实来源只返回数量。不能批准。',schema({id:ident,waitSeconds:{type:'integer',minimum:0,maximum:60}}),async (args,id,guard,signal,exec)=>{
      if(args.id===undefined) {
        const result=center.forModel(id,origins.source(exec))
        if(origins.disconnected(exec))return {...result,detail:'本轮原请求的认证连接已断开。只能查看授权数量。请核对原申请，避免自动重提。'}
        return result
      }
      const proof=guard()
      text(args.id,70); const n=args.waitSeconds??0
      check(Number.isInteger(n)&&n>=0&&n<=60,'等待时间应在 0 至 60 秒之间。')
      const result=n?await center.wait(id,args.id,signal,n*1000,true):center.decision(id,args.id,true)
      check(guard()===proof,'原会话已变化。')
      return result
    },{timeoutMs:70000})
    add('grant_preflight','预检当前会话的一批确切动作。缺口形成待确认申请，pending 仅表示已创建。用 grant_status(id) 查询，display=visible 与 displayedOn 仅表明卡片曾在对应桌面或网页渠道进入可视区。本人同意以决定状态为准。显示未知时不自动重提。',schema({
      reason:str('用一句话解释所需范围，不含正文或凭据。'),requests:{type:'array',items:request,minItems:1,maxItems:12},
      minutes:{type:'integer',minimum:1,maximum:1440},uses:{type:'integer',minimum:1,maximum:100},shared:{type:'boolean'}
    },['reason','requests']),async (args,id,guard)=>{
      const proof=guard()
      check(Array.isArray(args.requests)&&args.requests.length<=12,'请选择 1 至 12 项。')
      const requests=args.requests.map(r=>{keys(r,['action','target']);return {...r,scope:'session',subject:id}})
      return center.preview(id,requests,{reason:args.reason,minutes:args.minutes??60,uses:args.uses??1,shared:args.shared??false},()=>check(guard()===proof,'本人输入已经改变。'),proof.request)
    },{guidance:{section:'tool:grant-center',order:'TOOL_READ',text:instructions}})
    add('grant_use','仅在当前本人请求中使用已生效的单项授权。只能读指定文本、新建不覆盖文本或执行事先登记的固定程序。禁止把拒绝或不明结果改号再试。',schema({
      id:ident,operationId:str('本次独立动作唯一编号，8–96 个英文字母、数字、下划线或短横线。'),content:str('仅 create 可提供待新建文本，最多 64 KiB。')
    },['id','operationId']),async(args,id,guard,signal)=>{
      const proof=guard()
      return center.use(id,args,signal,()=>check(guard()===proof,'原请求已发生变化。'))
    },{timeoutMs:180000})
    add('grant_revoke','仅当本人本轮单独发送「撤销授权 <完整编号>」或「revoke grant <完整编号>」时，撤销当前会话的对应授权。开头可加「请」或「please」，句末可加句号或叹号。查看编号用 grant_status。',schema({
      id:str('本人本轮撤销指令中的同一完整授权编号。')
    },['id']),async(args,id,guard)=>{
      const proof=guard(), revokeId=proof.revokeId
      check(revokeId&&args.id===revokeId,'请由本人单独发送「撤销授权 <完整编号>」或「revoke grant <完整编号>」，并使用同一编号。')
      await center.revokeOwn(id,revokeId,()=>check(guard()===proof,'原请求已发生变化。'))
      return {status:'revoked',id:revokeId}
    })
  } catch(e){for(const f of disposers)f();throw e}
  return ()=>{for(const f of disposers.splice(0))f()}
}
