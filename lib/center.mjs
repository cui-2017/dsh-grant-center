import path from 'node:path'
import { check, count, digest, fresh, keys, Notice, publicError, text } from './values.mjs'

const minute = 60_000
const maxRows = 12
const displayChannels = ['desktop', 'web']
const windows = { session: 1440, task: 10080 }
const unresolved = new Set(['unknown','started','claimed','partial'])
const resultNames = { ok:'已完成', failed:'未完成', cancelled:'启动前停止', unknown:'结果待核', partial:'部分完成', claimed:'已占用，待核验', started:'已发起，待核验' }
const duplicate = '同一编号已经处理，或目标被占用。请查原回执，不重发。'
const stale = '预览或确认已失效，请先查看当前状态。'
const unchanged = '目标、版本或执行环境变化，本次未获授权。'
const scopeLimit = scope => {
  check(Object.hasOwn(windows, scope), '请选择会话或自动化任务。')
  return windows[scope]
}
function cleanReason(v) {
  check(typeof v==='string'&&v.length<=200,'请用 200 个字符以内的说明。')
  return text(v.trim().replace(/[\r\n\t]+/g,' '),200)
}
function cleanAction(action) {
  check(['read','create','program'].includes(action), '此动作未开放。')
  return action
}
function limitList(v) {
  check(Array.isArray(v) && v.length && v.length <= maxRows, '每次请选择 1 至 12 项。')
  return v
}
function proposalRows(body) {
  const { scope, action } = body
  const subjects = Array.from(limitList(body.subjects), subject => text(subject,180))
  const multiple = Object.hasOwn(body,'targets')
  check(Object.hasOwn(body,'target') !== multiple,'请选择单个目标或文本文件列表。')
  check(!multiple || (scope==='session' && ['read','create'].includes(action)), '只有会话中的同一文本文件操作可以批选目标。')
  const targets = Array.from(multiple ? limitList(body.targets) : [body.target], target => text(target,2048))
  check(!multiple || targets.every(target => path.isAbsolute(target)), '批选目标必须是文本文件的完整绝对路径。')
  check(new Set(subjects).size===subjects.length && new Set(targets).size===targets.length,'同一范围请只选一次。')
  check(subjects.length * targets.length <= maxRows, '每次请选择 1 至 12 项。')
  return subjects.flatMap(subject => targets.map(target => ({scope,subject,action,target})))
}
function summaryRow(row) {
  const { id, subject, label, scope, action, target, effects } = row
  return { id, subject, label, scope, action, target, effects }
}
function summaryGrant(g) {
  return { ...summaryRow(g), revision:g.revision, group:g.group, expires:g.expires,
    remaining:g.pool.left, status:g.status, reason:g.reason, shared:g.shared }
}
function summaryProposal(p) {
  const { id, subject, revision, reason, rows, minutes, uses, shared, until } = p
  return { id, subject, revision, reason, rows:rows.map(summaryRow), minutes, uses, shared, until }
}
function decisionKey(row) {
  return digest(row.scope, row.subject, row.action, row.scope === 'task' ? 'task' : row.plan.lockKey)
}
function inView(row, owner, tab) {
  return row.scope === (tab === 'tasks' ? 'task' : 'session') && (tab !== 'current' || row.subject === owner)
}
function proposalInView(p, owner, tab) {
  return p.subject === owner && (tab !== 'current' || p.currentOnly) && p.rows.every(row => inView(row, owner, tab))
}

// Authority lives only in this incarnation. Durable storage contains reservations, not grants.
export function makeCenter({sessions, ops, store, clock = Date.now, monotonic = () => performance.now()}) {
  const grants = new Map(), proposals = new Map(), decisions = new Map(), receipts = []
  const inFlight = new Map(), seen = new Map(), listeners = new Map()
  const viewSeed = fresh()
  const viewRef = owner => digest(viewSeed,owner).slice(0,8)
  let schedule, revision = 0, stopped = false, wall = clock()
  function log(owner, scope, label, status, detail, id = fresh(), { kind = 'grant', delivery } = {}) {
    revision++
    receipts.unshift({owner,scope,label,status,detail,id,time:clock(),kind,delivery})
    if (receipts.length > 240) receipts.pop()
  }
  const due = entry => clock() >= entry.until || monotonic() >= entry.deadline
  function displayStatus(p) {
    const displayedOn = displayChannels.filter(channel => p.displayedOn.has(channel))
    return {viewRef:viewRef(p.subject),display:displayedOn.length?'visible':'unconfirmed',displayedOn}
  }
  const pending = p => ({status:'pending',id:p.id,until:p.until,...displayStatus(p)})

  function displayed(owner,id,version,channel='desktop') {
    const p = proposals.get(id)
    check(displayChannels.includes(channel) && !stopped && p?.turn && !p.deciding && p.revision===version && proposalInView(p,owner,'current')
      && sessions.binding(owner)===p.ownerBinding && clock()>=wall-1000 && !due(p),stale)
    p.displayedOn.add(channel)
  }

  function closeProposal(p, status, detail, extra = {}, reviewDetail = detail) {
    if (proposals.get(p.id) !== p) return
    proposals.delete(p.id)
    const result = {id:p.id, status, detail, ...extra, ...(p.turn ? displayStatus(p) : {})}
    decisions.set(p.id, {owner:p.subject, interactive:!!p.turn, result})
    if (decisions.size > 200) decisions.delete(decisions.keys().next().value)
    const currentOwner = proposalInView(p, p.subject, 'current') ? p.subject : null
    log(currentOwner, p.rows[0].scope, '授权申请', status, reviewDetail, p.id, { kind: 'proposal' })
    for (const resolve of listeners.get(p.id) ?? []) resolve(result)
    listeners.delete(p.id)
  }
  function invalidate(g, status, reason) {
    if (g.status !== 'active' && g.status !== 'paused' && !inFlight.has(g.id)) return
    g.status = status; g.reason = reason; g.revision++
    inFlight.get(g.id)?.abort()
    if (g.scope === 'task' && status !== 'paused') schedule?.unwatch(g.subject)
    log(g.subject, g.scope, g.label, status, reason)
  }
  function sweep() {
    check(!stopped, '授权中心已关闭。')
    const now = clock(), rollback = now < wall - 1000
    wall = Math.max(wall, now)
    for (const p of proposals.values()) if (rollback || due(p)) closeProposal(p, 'expired', '确认已过期，未登记。')
    for (const g of grants.values()) {
      if (rollback || due(g)) invalidate(g,'expired',rollback?'时钟回退，授权失效。':'已到期。')
      else if (g.scope === 'session' && sessions.binding(g.subject) !== g.binding) invalidate(g,'invalid',unchanged)
    }
    for (const [id,g] of grants) if (!['active','paused'].includes(g.status) && !inFlight.has(id) && now-g.created>24*60*minute) grants.delete(id)
    if (rollback) throw new Notice('时钟已回退。已停止扩展授权，请核对设备时间。')
  }
  function requireMain(id) {
    const session = sessions.find(id)
    check(session && session.binding, '仅可使用已核实的本机主会话，原生操作不受影响。')
    return session
  }
  async function prepare(scope, subject, action, target) {
    cleanAction(action); text(target, 2048); text(subject, 180); scopeLimit(scope)
    check(scope !== 'task' || action === 'program', '自动化仅允许已登记的固定程序。')
    const session = scope === 'session' ? requireMain(subject) : null
    let task=null
    if (scope==='task') {
      try { task=await schedule.prepare(subject) }
      catch { throw new Notice('任务无法核实。请检查定时规则、目标会话和只读回执指令。') }
    }
    const workspace = session?.workspace ?? null
    let plan
    try { plan = await ops.prepare({action,target,workspace}) } catch {
      throw new Notice('无法安全预览。请核对普通文本文件、目标是否已存在、受保护路径或已登记的程序版本。')
    }
    check(plan && plan.stamp && plan.lockKey && plan.action === action && plan.effects && plan.target, unchanged)
    const label = session?.label ?? `${task.label} · ${task.id} · ${task.target}`
    const binding = session?.binding ?? task?.stamp
    check(label && binding && (!session || sessions.binding(subject) === binding), unchanged)
    return { id:fresh(),scope,subject,label,action,target:plan.target,effects:plan.effects,task,plan,binding }
  }
  function match(row) {
    return [...grants.values()].find(g=>decisionKey(g) === decisionKey(row) && (['active','paused'].includes(g.status)||inFlight.has(g.id)))
  }
  const same = (a,b) => a.binding === b.binding && a.action === b.action && a.plan.stamp === b.plan.stamp
    && a.target === b.target && a.effects === b.effects && a.plan.lockKey === b.plan.lockKey
  async function preview(owner, requests, config, guard=()=>{}, turn) {
    sweep(); guard()
    const presenter = requireMain(owner), input = limitList(requests), scope = input[0].scope
    const minutes = count(config.minutes,scopeLimit(scope)), uses = count(config.uses,100)
    const reason = cleanReason(config.reason)
    check(typeof config.shared === 'boolean', '请确认额度方式。')
    const rows = [], covered = [], ids = new Set()
    for (const item of input) {
      check(item.scope === scope, '请分开核对普通会话与定时任务。')
      const row = await prepare(item.scope,item.subject,item.action,item.target)
      guard(); sweep()
      const k = decisionKey(row)
      check(!ids.has(k), '同一范围请只选一次。'); ids.add(k)
      const g = match(row)
      if (g) {
        check(g.status === 'active' && same(row,g) && g.pool.left>0, '已有范围暂停、被占用或发生变化，请先核对授权清单。')
        covered.push({id:g.id,action:g.action,target:g.target})
      } else rows.push(row)
    }
    if (!rows.length) return {status:'covered',covered}
    check(sessions.binding(owner) === presenter.binding, unchanged)
    const currentOnly = input.every(row=>inView(row,owner,'current'))
    const prior = [...proposals.values()].find(p=>p.subject===owner && rows.some(r=>p.rows.some(x=>decisionKey(x)===decisionKey(r))))
    if (prior) {
      check(Boolean(prior.turn) === Boolean(turn), '已有待处理的重叠申请。请先在授权中心核对。')
      check(prior.currentOnly===currentOnly && prior.rows.length===rows.length && prior.minutes===minutes
        && prior.uses===uses && prior.shared===config.shared && prior.reason===reason
        && rows.every(r=>prior.rows.some(x=>decisionKey(x)===decisionKey(r)&&same(x,r))), '已有待核对的重叠范围，请先处理原申请。')
      return {...pending(prior),covered}
    }
    if (turn) {
      const denied = seen.get(owner)
      check(denied?.turn!==turn || !rows.some(r=>denied.ids.has(decisionKey(r))), '本轮已经申请过该范围，请核对原记录，不重复申请。')
      const hold = denied?.turn===turn ? denied : {turn,ids:new Set()}
      rows.forEach(r=>hold.ids.add(decisionKey(r))); seen.set(owner,hold)
    }
    check(proposals.size < 60 && [...proposals.values()].filter(x=>x.subject===owner).length<6, '请先处理现有提案。')
    const p = {id:fresh(),subject:owner,turn,ownerBinding:presenter.binding,revision:++revision,rows,reason,currentOnly,minutes,uses,shared:config.shared,displayedOn:new Set(),
      until:clock()+10*minute,deadline:monotonic()+10*minute}
    proposals.set(p.id,p)
    return {...pending(p),covered}
  }
  async function accept(p, body, guard) {
    const selected = new Set(limitList(body.selected)), minutes = count(body.minutes,p.minutes), uses = count(body.uses,p.uses)
    check(selected.size===body.selected.length && [...selected].every(id=>p.rows.some(r=>r.id===id)),stale)
    const chosen = p.rows.filter(r=>selected.has(r.id)), verified = [], invalid = []
    check(!p.deciding,stale); p.deciding = true
    try {
      for (const r of chosen) {
        let ok=false
        try { ok = same(r,await prepare(r.scope,r.subject,r.action,r.target)) && !match(r) } catch { /* fail closed */ }
        if (ok) verified.push(r); else invalid.push(r.id)
      }
      sweep(); guard()
      check(proposals.get(p.id)===p && p.ownerBinding===sessions.binding(p.subject),stale)
      check(verified.length && !(p.shared && invalid.length),unchanged)
      check(grants.size+verified.length<=400, '登记数量已达上限，请核对现有范围。')
      const attached=[]
      try {
        for (const row of verified) if (row.task) {
          check(!match(row),stale)
          await schedule.watch(row.task); attached.push(row)
        }
        sweep(); guard(); check(proposals.get(p.id)===p && p.ownerBinding===sessions.binding(p.subject),stale)
        for (const row of verified) {
          check(!match(row),stale)
          check(row.task?schedule.isWatched(row.subject,row.binding):sessions.binding(row.subject)===row.binding,unchanged)
        }
        store.ready()
        const first = verified[0]
        const crossSessionShared = p.shared && first.scope==='session' && verified.some(row=>row.subject!==first.subject)
        const pool = {left:uses,crossSessionShared}, now=clock(), until=now+minutes*minute, deadline=monotonic()+minutes*minute
        const created = verified.map(r=>({...r,id:fresh(),revision:++revision,group:p.id,created:now,until,expires:until,deadline,
          shared:p.shared,pool:p.shared?pool:{left:uses},status:'active',groupReason:p.currentOnly? p.reason : undefined}))
        for (const g of created) {
          grants.set(g.id,g)
          log(g.subject,g.scope,g.label,'accepted',`${g.action} · 已登记，未执行。`,g.id)
        }
        const result = {grants:created.map(g=>g.id),invalid,skipped:p.rows.length-chosen.length}
        result.status=invalid.length?'partial':'accepted'
        result.detail=`登记 ${created.length} 项，失效 ${invalid.length} 项，跳过 ${result.skipped} 项。未执行业务。`
        const failedRows = chosen.filter(row => invalid.includes(row.id))
        const reviewDetail = [result.detail, ...failedRows.map(row => `未登记 · ${row.label} · ${row.target}`)].join('\n')
        closeProposal(p,result.status,result.detail,result,reviewDetail)
        return {...result, reviewDetail}
      } catch (e) {
        for (const row of attached) if(!match(row)) schedule.unwatch(row.subject)
        throw e
      }
    } catch (error) {
      closeProposal(p,'invalid','本次未登记。请核对原目标与版本。')
      throw error
    }
  }
  async function manageGrant(g,op,guard) {
    if(op==='revoke') { invalidate(g,'revoked','已撤销，已发起的操作须核对。'); return }
    if(op==='pause') { check(g.status==='active',stale); invalidate(g,'paused','暂停新操作。'); return }
    check(op==='resume' && g.status==='paused' && !inFlight.has(g.id),stale)
    const version=g.revision
    let ok = false
    try {
      const plan=await ops.prepare({action:g.action,target:g.target,workspace:g.plan.workspace})
      ok=same(g,{...g,plan,target:plan.target,effects:plan.effects}) && (!g.task || schedule.isWatched(g.subject,g.binding))
    } catch { /* invalid scope */ }
    sweep(); guard(); check(g.revision===version && g.status==='paused' && g.pool.left>0,stale)
    if(!ok){invalidate(g,'invalid',unchanged);throw new Notice(unchanged)}
    if(g.scope==='task')g.resumeAfter=clock()
    g.status='active';g.reason='已恢复，原到期时间和次数不变。';g.revision++
    log(g.subject,g.scope,g.label,g.status,g.reason)
  }
  async function command(body,guard=()=>{}) {
    sweep();guard();const owner=text(body.sessionId,180);requireMain(owner)
    const {op,tab}=body
    check(tab===undefined || ['current','all','tasks'].includes(tab),'未知视图。')
    if(op==='propose') {
      const rows=proposalRows(body)
      check(tab===undefined || rows.every(row=>inView(row,owner,tab)),stale)
      return preview(owner,rows,body,guard)
    }
    if(['pause','resume','revoke'].includes(op)) {
      const g=grants.get(body.id)
      check(g && g.revision===body.revision && ['active','paused'].includes(g.status)
        && (tab===undefined || inView(g,owner,tab)),stale)
      return manageGrant(g,op,guard)
    }
    const p=proposals.get(body.id)
    check(p && p.subject===owner && p.revision===body.revision && !p.deciding
      && (tab===undefined || proposalInView(p,owner,tab)),stale)
    if(op==='accept') return accept(p,body,guard)
    if(op==='revise') {
      const feedback=cleanReason(body.feedback)
      const used=seen.get(owner)
      if(used && p.turn && p.turn===used.turn)for(const row of p.rows)used.ids.delete(decisionKey(row))
      return closeProposal(p,'revise',feedback)
    }
    check(op==='dismiss','此请求不受支持。');closeProposal(p,'dismissed','本次申请已取消，没有登记。')
  }
  function recentInView(owner, tab) {
    return receipts.filter(r => inView({scope:r.scope, subject:r.owner}, owner, tab)).slice(0,30)
      .map(({owner:subject,delivery,...item})=>({...item,current:item.scope==='session'&&subject===owner}))
  }
  function current(owner) {
    sweep()
    return {
      grants:[...grants.values()].filter(g=>inView(g,owner,'current')).map(summaryGrant),
      proposals:[...proposals.values()].filter(p=>proposalInView(p,owner,'current')).map(summaryProposal),
      recent:recentInView(owner,'current'),
    }
  }
  async function view(owner,tab='current') {
    requireMain(owner);check(['current','all','tasks'].includes(tab),'未知视图。')
    let warning='',tasks=[],programs=[]
    if(tab==='tasks')try {tasks=await schedule.list()} catch {warning='暂时无法读取自动化目录。'}
    try {programs=await ops.programs()} catch {warning='本机程序目录未通过校验。'}
    sweep()
    const list=[...grants.values()].filter(g=>inView(g,owner,tab)).map(g=>({
      ...summaryGrant(g),created:g.created,
      ...(g.subject===owner && g.groupReason ? {groupReason:g.groupReason} : {}),
      ...(g.pool.crossSessionShared ? {crossSessionShared:true} : {}),
    }))
    const proposed=[...proposals.values()].filter(p=>proposalInView(p,owner,tab))
      .map(p=>({...summaryProposal(p),interactive:!!p.turn}))
    const recent=recentInView(owner,tab)
    const scope=tab==='tasks'?'task':'session'
    try {
      const { rows, hasLegacy } = store.recent({scope,owner:tab==='current'?owner:undefined})
      if (hasLegacy) warning=[warning,'存在无法归类的旧回执，原防重及占用记录仍有效。'].filter(Boolean).join(' ')
      for(const x of rows) if(!recent.some(y=>y.id===x.id)) {
        recent.push({...x,scope,current:tab==='current',kind:'execution',label:'本机执行记录',detail:resultNames[x.status]})
      }
    } catch { warning='本机回执不可读，禁止重发。' }
    recent.sort((a,b)=>b.time-a.time)
    return {viewRef:viewRef(owner),revision,active:list.filter(x=>x.status==='active').length,waiting:proposed.length,grants:list,
      proposals:proposed,recent:recent.slice(0,30),sessions:(tab==='all'?sessions.list():tab==='current'?[requireMain(owner)]:[]).map(({id,label})=>({id,label})),tasks,programs,warning}
  }
  function forModel(owner,source) {
    sweep()
    if(source?.delivery) {
      const recent=receipts.filter(r=>r.scope==='task'&&r.owner===owner&&r.delivery===source.delivery)
        .map(({id,status,time,detail})=>({id,status,time,detail}))
      return {status:recent.length?'reported':'pending_or_unavailable', recent}
    }
    const own=[...grants.values()].filter(g=>g.scope==='session'&&g.subject===owner)
    if(!source?.request)return {status:'ready', active:own.filter(g=>g.status==='active').length, detail:'仅可查看数量。操作需要新的本机本人输入。'}
    return {
      status:'ready',grants:own.map(summaryGrant),
      proposals:[...proposals.values()].filter(p=>p.turn&&proposalInView(p,owner,'current'))
        .map(p=>({...summaryProposal(p),...displayStatus(p)})),
      recent:receipts.filter(r=>r.kind==='execution'&&r.owner===owner&&r.scope==='session')
        .slice(0,20).map(({id,time,status})=>({id,time,status,detail:resultNames[status]}))
    }
  }
  function decision(owner,id,interactive=false) {
    sweep()
    const p=proposals.get(id)
    if(p?.subject===owner&&(!interactive||p.turn))return pending(p)
    const d=decisions.get(id);check(d?.owner===owner&&(!interactive||d.interactive),'未找到当前会话的助手提案。')
    return d.result
  }
  async function wait(owner,id,signal,ms,interactive=false) {
    const value=decision(owner,id,interactive)
    if(value.status!=='pending'||signal?.aborted)return value
    let finish,timer
    const group=listeners.get(id)??new Set()
    listeners.set(id,group)
    try {
      await new Promise(resolve=>{finish=resolve;group.add(resolve);timer=setTimeout(resolve,ms);signal?.addEventListener('abort',resolve,{once:true})})
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',finish);group.delete(finish);if(!group.size)listeners.delete(id)}
    return decision(owner,id,interactive)
  }
  async function execute(g,{op,owner,signal,guard,content,delivery}) {
    sweep();await guard();sweep()
    check(grants.get(g.id)===g && g.status==='active' && g.pool.left>0 && !inFlight.has(g.id),'授权失效、暂停、已用完或有在途操作。')
    const version=g.revision, control=new AbortController(), id=fresh()
    const combined=signal?AbortSignal.any([signal,control.signal]):control.signal
    check(!combined.aborted,'已取消。')
    const resource=g.plan.lockKey
    check(store.claim({op,id,scope:g.scope,subject:g.subject,resource,owner,time:clock()}),duplicate)
    inFlight.set(g.id,control);g.pool.left--;revision++
    let started=false, result
    const beforeEffect=async()=>{
      check(!started,'禁止重复启动。')
      await guard();sweep()
      check(!combined.aborted&&g.revision===version&&g.status==='active'&&inFlight.get(g.id)===control,'操作已被撤销或暂停。')
      store.started(id);started=true
    }
    try {
      try {
        result=await ops.execute(g.plan,{content,signal:combined,beforeEffect})
      } catch { result={status:started?'unknown':'cancelled'} }
      let status=started&&['ok','failed','partial','unknown'].includes(result?.status)?result.status:started?'unknown':'cancelled'
      if(!started){store.cancelled(id);g.pool.left++}
      else store.finish(id,status)
      if(unresolved.has(status))invalidate(g,'invalid','结果待核，不得重复执行。')
      if(status==='ok'&&g.action==='create')invalidate(g,'spent','新建已完成，禁止覆盖。')
      const detail=resultNames[status]
      log(owner,g.scope,g.label,status,detail,id,{kind:'execution',delivery})
      return {id,status,detail,...(status==='ok'&&g.action==='read'&&typeof result.text==='string'?{text:result.text}:{})}
    } catch {
      invalidate(g,'invalid','回执存储失败，保持待核。')
      log(owner,g.scope,g.label,'unknown','回执存储失败，禁止重放。',id,{kind:'execution',delivery})
      throw new Notice('回执状态不明，请先核对目标，不得重发。',true)
    } finally {
      inFlight.delete(g.id)
      const group=[...grants.values()].filter(item=>item.pool===g.pool)
      if(!g.pool.left&&!group.some(item=>inFlight.has(item.id)))for(const item of group)invalidate(item,'spent','次数已用完。')
    }
  }
  async function use(owner,args,signal,guard) {
    keys(args,['id','operationId','content']);const g=grants.get(args.id)
    check(g&&g.subject===owner&&g.scope==='session','未找到当前会话的授权项。')
    check(/^[a-zA-Z0-9_-]{8,96}$/.test(text(args.operationId,96)), '请指定唯一操作号。')
    check(g.action==='create'?typeof args.content==='string' && Buffer.byteLength(args.content)<=64*1024:args.content===undefined,'仅新建普通文件可附带限定文本。')
    return execute(g,{op:['manual',owner,args.operationId],owner,signal,guard,content:args.content})
  }
  async function onDue(event) {
    if(stopped)return
    const g=[...grants.values()].find(x=>x.scope==='task'&&x.subject===event.id&&x.binding===event.stamp&&['active','paused'].includes(x.status))
    if(!g)return
    try {
      const version=g.revision
      const guard=async()=>{
        await event.recheck()
        check(g.status==='active'&&g.revision===version&&(g.resumeAfter===undefined||Date.parse(event.slot)>g.resumeAfter),'本轮在暂停期间或授权已变化，未启动。')
      }
      return await execute(g,{op:['scheduled',event.id,event.slot],owner:event.sessionId,guard,delivery:event.messageId})
    } catch (error) {
      log(event.sessionId,'task',g.label,'stopped',publicError(error),undefined,{kind:'execution',delivery:event.messageId})
      return {status:'stopped'}
    } finally {if(event.terminal===true)invalidate(g,'expired','原计划自然结束。')}
  }
  function onInvalidate(id, reason) {
    const ended = reason === 'schedule-ended'
    for (const g of grants.values()) if (g.scope === 'task' && g.subject === id) {
      if (ended) invalidate(g,'expired','原计划自然结束。')
      else invalidate(g,'invalid','任务配置、投递凭据或有效状态已变化。')
    }
  }
  function dispose() {
    if(stopped)return
    stopped=true
    for(const p of proposals.values())closeProposal(p,'cancelled','授权中心已停用。')
    for(const c of inFlight.values())c.abort()
    schedule?.dispose();store.close()
  }
  return {preview,view,displayed,command,current,forModel,decision,wait,use,sweep,dispose,onDue,onInvalidate,
    attach(value){check(!schedule,'自动化已初始化。');schedule=value},
    async revokeOwn(owner,id,guard){const g=grants.get(id);check(g&&g.subject===owner&&g.scope==='session',stale);return command({op:'revoke',id,sessionId:owner,revision:g.revision},guard)} }
}
