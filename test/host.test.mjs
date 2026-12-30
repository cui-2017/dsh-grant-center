import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Agent as HttpAgent, request as httpRequest } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { inject, mount } from '../index.mjs'
import { route } from '../lib/web.mjs'
import { makeSchedule, RESULT_PROMPT } from '../lib/schedule.mjs'
import { makeCenter } from '../lib/center.mjs'
import { makeStore } from '../lib/store.mjs'
import { hostEvidenceProjection, registerHostEvidence, workspaceRoots } from '../lib/host.mjs'
import { isDesktopHost } from '../lib/transport.mjs'

const origin='http://127.0.0.1:39091'
const fakeOwner=()=>({principal:{kind:'owner'},signal:new AbortController().signal,interactions:'answer'})
const normalHeaders={origin,host:new URL(origin).host,'x-dsh-grant-center':'1','content-type':'application/json','sec-fetch-site':'same-origin'}
const reader={action:'read',target:'ordinary.txt'}
const pre={reason:'Read a test document',requests:[reader]}
const manual={op:'propose',...reader,reason:pre.reason,scope:'session',subjects:['A'],minutes:15,uses:1,shared:false}
const grantBody=(view,p=view.proposals[0])=>({op:'accept',token:view.token,id:p.id,revision:p.revision,selected:p.rows.map(r=>r.id),minutes:p.minutes,uses:p.uses})
const textBlock=text=>({type:'text',text})
const localHost={kind:'local'}
const remoteDirectory={id:'synthetic-host',cwd:'/synthetic'}
const remoteHost={kind:'exec-host',...remoteDirectory}

function fixture(t,{execPolicy=true,mountDirectly=true}={}) {
  const agents=new Map(['A','B','child'].map(id=>[id,{id,session:{id,header:{id,...(id==='child'?{origin:'subagent'}:{})}}}]))
  const listeners=new Map(),tools=new Map(),http=new Map(),owner=fakeOwner()
  const state={turn:1,turnStart:1,runs:0,mode:'workspace-write',remote:false,selectedHost:undefined,allowedHosts:[localHost]}
  const evidence=new Map()
  const hostEvidence={stateOf:session=>evidence.get(session.id)?.state??hostEvidenceProjection.init()}
  function record(type,data,{id='A',ignorable=false}={}) {
    const previous=evidence.get(id)??{seq:-1,state:hostEvidenceProjection.init()}
    const seq=previous.seq+1
    evidence.set(id,{seq,state:hostEvidenceProjection.apply(previous.state,{type,data,seq,ignorable})})
  }
  let messageSeq=0
  const ctx={agents:{get:id=>agents.get(id),list:()=>Array.from(agents.values()),turnBoundaryOf:()=>({lastTurn:state.turn,openTurnStartSeq:state.turnStart})},
    sandboxPolicy:{resolve:({session})=>({sessionId:session.id,mode:state.mode,workspaceRoot:process.cwd()})},
    workingDirectory:{get:()=>process.cwd(),host:()=>state.selectedHost},agentPresets:{presetForSession:()=> 'ordinary'},
    workspaceRegistry:{resolveBySession:()=>({id:'workspace',defaultEnvironmentId:'base'}),archivedSessionIds:[],
      list:()=>[{defaultEnvironmentId:'base'}],environments:{require:()=>({resources:[{kind:'dir',path:process.cwd()}]})}},
    connection:{admit:req=>({peer:req.simulatedPeer})},
    'connection:authentication':{},storageDomain:{},sessionProjections:{},
    execHostPolicy:execPolicy?{currentHost:()=>state.remote?remoteHost:localHost,allowedHosts:()=>state.allowedHosts}:undefined,
    approval:{overrideOf:()=> 'ask'},get:key=>key==='execHostPolicy'&&ctx.execHostPolicy?{...ctx.execHostPolicy}:undefined,
    on(name,f){assert(!listeners.has(name));listeners.set(name,f);return ()=>listeners.delete(name)},
    tools:{register(d){tools.set(d.name,d);return ()=>tools.delete(d.name)}},
    webServer:{getOrigin:()=>origin,register(r){assert.equal(r.auth,'required');http.set(r.path,r.handler);return ()=>http.delete(r.path)}},
    schedule:{catalog:async()=>[]}}
  const operations={programs:async()=>[],prepare:async r=>({...r,stamp:'v1',effects:'plain text',lockKey:r.target}),
    execute:async (plan,{beforeEffect})=>{await beforeEffect();state.runs++;return {status:'ok',text:'demo text'}}}
  const services={operations,file:':memory:',hostEvidence}
  const unmount=mountDirectly?mount(ctx,services):undefined
  if(unmount)t.after(unmount)
  const emit=(name,event)=>listeners.get('agent/inbox/'+name)(event)
  async function prompt({id='A',peer=owner,kind='user',role='user',principal,discard=false,swap=false,headers=normalHeaders,text='example',content=[textBlock(text)]}={}){
    const agent=agents.get(id),message={id:`m-${++messageSeq}`,role,content,source:{rpcId:`browser-request-${messageSeq}`,kind,principal}}
    const req={simulatedPeer:peer,headers,method:'POST',url:'/api/session/prompt'}
    await listeners.get('connection/request')(req,{},async()=>{await Promise.resolve();emit('inserted',{agent,message})})
    if(discard)emit('discarded',{agent,message})
    if(swap)message.content[0].text='changed'
    emit('claimed',{agent,message,turn:state.turn})
  }
  async function tool(name,args={},id='A',extra={}){
    const d=tools.get(name);assert(d)
    return JSON.parse(await d.execute(args,{agent:agents.get(id),signal:new AbortController().signal,toolStep:{},host:undefined,...extra}))
  }
  async function request(input={},opts={}){
    const req=Readable.from([JSON.stringify({op:'view',sessionId:'A',tab:'current',...input})]);req.headers={...normalHeaders,...opts.headers}
    req.rawHeaders=Object.entries(req.headers).flat()
    req.method=opts.method??'POST';req.url=route
    const res={writeHead(code,headers){this.code=code;assert.match(headers['Cache-Control'],/no-store/)},end(raw){this.data=JSON.parse(raw)}}
    await http.get(route)(req,res,opts.peer??owner)
    return res.data
  }
  return Object.assign(state,{owner,agents,ctx,listeners,tools,http,prompt,tool,request,unmount,services,record})
}

async function approveSample(f,target=manual.target,sessionId='A') {
  const {view:start}=await f.request({sessionId})
  const proposed=await f.request({...manual,sessionId,subjects:[sessionId],target,token:start.token})
  assert.equal(proposed.ok,true)
  const accepted=await f.request({...grantBody(proposed.view),sessionId})
  assert.equal(accepted.ok,true)
  return accepted.view.grants.find(grant=>grant.target===target)
}

test('independent registration and disposal never take over native tools or approvals',async t=>{
  const f=fixture(t)
  assert.deepEqual([...f.tools.keys()],['grant_status','grant_preflight','grant_use','grant_revoke'])
  assert([...f.listeners.keys()].every(n=>n.startsWith('agent/inbox/')||n==='connection/request'))
  assert.equal((await f.tool('grant_status')).status,'ready')
  f.unmount();assert(!f.tools.size&&!f.http.size&&!f.listeners.size)
})
test('entry requires the projection and authentication services, while execution-host policy stays optional',async t=>{
  assert(inject.includes('sessionProjections'))
  assert(inject.includes('connection:authentication'))
  assert(!inject.includes('execHostPolicy'))
  const f=fixture(t,{execPolicy:false})
  await f.prompt()
  assert.equal((await f.tool('grant_preflight',pre)).status,'pending')
})
test('host evidence ignores ordinary messages without reading their payload',()=>{
  const initial=hostEvidenceProjection.init()
  const event={type:'user/message',seq:0,get data(){assert.fail('unrelated message payload was read')}}
  assert.equal(hostEvidenceProjection.apply(initial,event),initial)
})
test('mounted policy confirms local selection and permission across fresh service proxies',async t=>{
  const f=fixture(t)
  assert.notEqual(f.ctx.get('execHostPolicy'),f.ctx.get('execHostPolicy'))
  const grant=await approveSample(f)
  await f.prompt()
  assert.equal((await f.tool('grant_use',{id:grant.id,operationId:'proxy-stable-001'})).status,'ok')
  f.remote=true
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.remote=false;f.selectedHost=remoteDirectory
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.selectedHost=undefined;f.allowedHosts=[]
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.allowedHosts=[remoteHost]
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.allowedHosts=[localHost,{kind:'unknown'}]
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.allowedHosts=[localHost,remoteHost]
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.record('plugin:exec-host-policy/allowed-hosts',{hosts:f.allowedHosts},{ignorable:true})
  assert.equal((await f.tool('grant_status')).status,'ready')
})
test('local fallback verifies selection and allowed history separately and rebinds after explicit restoration',async t=>{
  const f=fixture(t,{execPolicy:false}),grant=await approveSample(f)
  const cwd=process.cwd()
  const allowed=(hosts)=>f.record('plugin:exec-host-policy/allowed-hosts',{hosts},{ignorable:true})
  f.selectedHost=remoteDirectory
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.selectedHost=undefined
  f.record('workspace-root/change',{cwd,host:remoteDirectory})
  allowed([localHost,remoteHost])
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  f.record('workspace-root/change',{cwd})
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  allowed([localHost])
  await f.prompt()
  await assert.rejects(f.tool('grant_use',{id:grant.id,operationId:'old-host-proof-001'}))
  assert.equal(f.runs,0)
  assert.equal((await f.tool('grant_preflight',pre)).status,'pending')
})
test('unknown host evidence is refused and service availability changes invalidate an existing grant',async t=>{
  const f=fixture(t),grant=await approveSample(f)
  f.ctx.execHostPolicy=undefined
  await f.prompt()
  await assert.rejects(f.tool('grant_use',{id:grant.id,operationId:'old-policy-proof-001'}))
  assert.equal(f.runs,0)
  f.record('plugin:exec-host-policy/allowed-hosts',{hosts:[localHost]})
  f.record('plugin:exec-host-policy/allowed-hosts',{hosts:[localHost]},{ignorable:true})
  assert.equal((await f.tool('grant_status')).status,'unavailable')
  assert.equal((await f.tool('grant_status',{},'B')).status,'ready')
  f.services.hostEvidence.stateOf=()=>{throw new Error('unavailable projection')}
  assert.equal((await f.tool('grant_status',{},'B')).status,'unavailable')
})
test('official Cordis derived plugin authenticates Desktop and Token browser requests end to end',{
  skip:process.env.DSH_GRANT_TEST_OFFICIAL!=='1',timeout:10000,
},async t=>{
  const fromInstall=createRequire(path.join(process.env.DSH_INSTALL_DIR,'package.json'))
  const load=name=>import(pathToFileURL(fromInstall.resolve(name)).href)
  const [cordis,connectionPlugin,{default:SessionData},{default:SessionProjections},{Session},{z},desktopAuthentication,{default:WebServer},tokenPlugin,{default:DeviceHub}]=await Promise.all([
    load('@deepseek-ai/cordis'),load('@deepseek-ai/dsh-client-connection'),load('@deepseek-ai/dsh-session-data-persisted'),
    load('@deepseek-ai/dsh-session-projection'),load('@deepseek-ai/dsh-session-store'),load('zod'),load('@deepseek-ai/dsh-host-authentication-desktop'),
    load('@deepseek-ai/dsh-host-webserver'),load('@deepseek-ai/dsh-host-authentication-token'),load('@deepseek-ai/dsh-device-hub'),
  ])
  const ctx=new cordis.Context(),f=fixture(t,{execPolicy:false,mountDirectly:false})
  t.after(()=>ctx.fiber.dispose())
  const official=new Set(['connection','connection:authentication','sessionData','sessionProjections','webServer'])
  for(const key of inject)if(!official.has(key))ctx.provide(key,f.ctx[key])
  await ctx.plugin(WebServer,{host:'127.0.0.1',port:0,compression:'none'})
  const authority='grant-fixture.internal',secondAuthority='grant-proxy.internal'
  await ctx.plugin(connectionPlugin,{trustedHosts:[authority,secondAuthority]})
  await ctx.plugin(SessionData)
  await ctx.plugin(SessionProjections)
  await ctx.plugin(DeviceHub)
  const credentials=new Map()
  ctx.provide('credentials',{
    readRecord:async key=>credentials.get(key),
    async modifyRecord(key,update){
      const next=await update(credentials.get(key))
      if(next!==undefined)credentials.set(key,next)
      return credentials.get(key)
    },
  })
  await ctx.plugin(tokenPlugin,{cookieMaxAgeDays:1})
  const runtime={platform:'win32',versions:{electron:process.versions.electron},connected:true,send() {}}
  assert.equal(isDesktopHost(ctx,desktopAuthentication,cordis,runtime),false)
  const secret=randomBytes(32).toString('base64url')
  await ctx.plugin(desktopAuthentication,{readSecret:()=>secret})
  assert.equal(isDesktopHost(ctx,desktopAuthentication,cordis,{...runtime,connected:false}),false)
  const data=await ctx.sessionData.create('A',{cwd:process.cwd()})
  const agent=f.agents.get('A')
  agent.session=Session.fromData(data,{mode:'create'})
  agent.session.append('workspace-root/change',{cwd:process.cwd()})
  const mounted=Promise.withResolvers()
  ctx.plugin({inject,async apply(scoped){
    try {
      const hostEvidence=await registerHostEvidence(scoped,z)
      assert.deepEqual(hostEvidence.stateOf(agent.session),{revision:0,selectedRemote:false,localOnly:true,unknown:false})
      scoped.effect(()=>mount(scoped,{...f.services,hostEvidence,isNativeDesktop:ctx=>isDesktopHost(ctx,desktopAuthentication,cordis,runtime)}));mounted.resolve(scoped)
    }catch(error){mounted.reject(error);throw error}
  }})
  const scoped=await mounted.promise
  assert.equal(isDesktopHost(scoped,desktopAuthentication,cordis,runtime),true)
  const base=ctx.webServer.getOrigin()
  const browser={'origin':base,'sec-fetch-site':'same-origin','authorization':'Bearer browser-fixture'}
  const desktop={cookie:`dsh-desktop-session=${secret}`}
  const owner=ctx.connection.createPeer({principal:{kind:'owner'},interactions:'answer'})
  ctx['connection:authentication'].register({authenticate:request=>request.headers.authorization===browser.authorization?owner:undefined})
  let requestCount=0, message
  ctx.connection.fetch.register({path:'/api/session/prompt',methods:['POST'],requestBody:'buffered',async fetch(){
    requestCount++
    ctx.emit('agent/inbox/inserted',{agent,message})
    return new Response('{}',{headers:{'content-type':'application/json'}})
  }})
  const carrier=new HttpAgent({keepAlive:true,maxSockets:1})
  t.after(()=>carrier.destroy())
  function http(method,route,headers,body) {
    return new Promise((resolve,reject)=>{
      const request=httpRequest(`${base}${route}`,{method,headers,agent:carrier},response=>{
        const chunks=[]
        response.on('data',chunk=>chunks.push(chunk))
        response.on('error',reject)
        response.on('end',()=>{
          const received=new Headers()
          for(let index=0;index<response.rawHeaders.length;index+=2)received.append(response.rawHeaders[index],response.rawHeaders[index+1])
          resolve(new Response(Buffer.concat(chunks),{status:response.statusCode,headers:received}))
        })
      })
      request.on('error',reject)
      request.end(body)
    })
  }
  const send=(route,headers,body={})=>http('POST',route,{...headers,'content-type':'application/json','x-dsh-grant-center':'1'},JSON.stringify(body))
  async function prompt(req) {
    f.turn++
    message={id:`official-demo-${f.turn}`,role:'user',content:[textBlock('Read a synthetic report')],source:{kind:'user',rpcId:`official-rpc-${f.turn}`}}
    const response=await send('/api/session/prompt',req)
    assert.equal(response.status,200)
    await response.text()
    ctx.emit('agent/inbox/claimed',{agent,message,turn:f.turn})
  }
  await prompt(browser)
  assert.equal((await f.tool('grant_preflight',pre)).status,'pending')
  await prompt(desktop)
  assert.equal((await f.tool('grant_preflight',{...pre,requests:[{...reader,target:'desktop.txt'}]})).status,'pending')
  await prompt({...desktop,origin:base})
  await assert.rejects(f.tool('grant_preflight',pre),/无法核实本机本人/)
  await prompt({...desktop,'x-forwarded-for':'192.0.2.2'})
  await assert.rejects(f.tool('grant_preflight',pre),/无法核实本机本人/)
  assert.equal(requestCount,4)

  const view={op:'view',sessionId:'A',tab:'current'}
  for(const headers of [browser,desktop]) {
    const response=await send(route,headers,view)
    assert.equal(response.status,200)
    const result=await response.json()
    assert.equal(result.ok,true)
    assert.equal(result.view.proposals.length,2)
  }
  for(const headers of [{...desktop,origin:base},{...desktop,'sec-fetch-site':'same-origin'},
    {...desktop,authorization:browser.authorization},{...desktop,forwarded:'for=192.0.2.2'},
    {authorization:browser.authorization}]) {
    const response=await send(route,headers,view)
    assert.equal(response.status,400)
    await response.text()
  }

  const entries=[]
  ctx.emit('webserver/entry-url',`http://${authority}/`,entries)
  const start=new URL(entries.find(entry=>entry.label==='dsh web').url)
  const chrome='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  const mobile='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  async function login(host,userAgent,operator=false){
    const query=new URLSearchParams(start.search)
    if(operator)query.set('interactions','answer')
    const response=await http('GET',`${operator?connectionPlugin.CONNECT_PATH:'/'}?${query}`,{host,'user-agent':userAgent})
    assert.equal(response.status,operator?302:303)
    const cookie=response.headers.getSetCookie()[0]?.split(';')[0]
    assert.equal(typeof cookie,'string')
    await response.text()
    return {host,cookie,'user-agent':userAgent}
  }
  const loginBrowser=await login(authority,chrome)
  const remote={...loginBrowser,origin:`http://${authority}`}
  await prompt(remote)
  const pending=await f.tool('grant_preflight',{...pre,requests:['web-fixture.txt','other-web.txt'].map(target=>({...reader,target}))})
  assert.equal(pending.status,'pending')
  const remoteView=await (await send(route,remote,view)).json()
  const secondTab=await (await send(route,remote,view)).json()
  const webCard=remoteView.view.proposals.find(item=>item.id===pending.id)
  assert.equal(webCard.rows.length,2)
  assert.equal(secondTab.view.proposals.find(item=>item.id===pending.id).revision,webCard.revision)
  const displayed={...view,op:'displayed',token:remoteView.view.token,id:pending.id,revision:webCard.revision}
  const sameAuthorityHttps={...remote,origin:`https://${authority}`,'sec-fetch-site':'same-origin'}
  const denied=await send(route,sameAuthorityHttps,displayed)
  assert.equal(denied.status,400)
  await denied.text()
  const displayedResponse=await send(route,remote,displayed)
  assert.deepEqual(await displayedResponse.json(),{ok:true})
  assert.deepEqual((await f.tool('grant_status',{id:pending.id})).displayedOn,['web'])
  const desktopView=await (await send(route,desktop,view)).json()
  assert.deepEqual(await (await send(route,desktop,{...displayed,token:desktopView.view.token})).json(),{ok:true})
  const decision=await send(route,remote,{...view,...grantBody(remoteView.view,webCard),selected:[webCard.rows[0].id],minutes:10,uses:1})
  const narrowed=await decision.json()
  assert.equal(narrowed.receipt.status,'accepted')
  assert.deepEqual(narrowed.view.grants.map(({target})=>target),['web-fixture.txt'])
  const staleTab=await send(route,remote,{...view,...grantBody(secondTab.view,webCard)})
  assert.equal(staleTab.status,400)
  await staleTab.text()
  const receipt=await f.tool('grant_status',{id:pending.id})
  assert.equal(receipt.status,'accepted')
  assert.deepEqual(new Set(receipt.displayedOn),new Set(['desktop','web']))
  assert.equal((await f.tool('grant_use',{id:receipt.grants[0],operationId:'remote-browser-run-1'})).status,'ok')
  assert.equal(f.runs,1)

  const phone={...await login(secondAuthority,mobile),origin:`https://${secondAuthority}`,'sec-fetch-site':'same-origin',
    'x-forwarded-proto':'https'}
  const phoneView=await send(route,phone,view)
  assert.equal(phoneView.status,200)
  await phoneView.text()
  const phonePeer=scoped.connection.admit({headers:phone}).peer
  assert.equal(scoped.get('deviceHub').lookup(phonePeer).kind,'phone')
  const webPeer=scoped.connection.admit({headers:remote}).peer
  assert.equal(scoped.get('deviceHub').lookup(webPeer).kind,'browser')
  await webPeer.dispose()
  const disconnected=await f.tool('grant_status')
  assert.equal(disconnected.grants,undefined)
  assert.match(disconnected.detail,/认证连接已断开/)
  const reconnected=await send(route,remote,view)
  assert.equal(reconnected.status,200)
  await reconnected.text()
  assert.notEqual(scoped.connection.admit({headers:remote}).peer,webPeer)
  assert.match((await f.tool('grant_status')).detail,/认证连接已断开/)
  await assert.rejects(f.tool('grant_use',{id:receipt.grants[0],operationId:'remote-browser-run-2'}),/无法核实本机本人/)

  const operator={...await login(authority,chrome,true),origin:remote.origin,'sec-fetch-site':'same-origin'}
  await prompt(operator)
  await assert.rejects(f.tool('grant_preflight',pre),/无法核实本机本人/)
  for(const [headers,status] of [[operator,400],[loginBrowser,400],[{...remote,'sec-fetch-site':'cross-site'},403],
    [{...remote,origin:'null'},403],[{...remote,host:'untrusted-fixture.invalid',origin:'http://untrusted-fixture.invalid'},403]]){
    const response=await send(route,headers,view)
    assert.equal(response.status,status)
    await response.text()
  }
})
test('status works on a live turn created before loading, new proposals require a fresh owner message',async t=>{
  const f=fixture(t);await assert.rejects(f.tool('grant_preflight',pre));assert.equal((await f.request()).view.waiting,0)
  for(const input of [{kind:'schedule'},{kind:'retry'},{peer:null},{discard:true},{swap:true},{headers:{...normalHeaders,origin:'https://invalid.invalid'}},{principal:{kind:'example'}},{peer:{...fakeOwner(),interactions:'none'}}]){
    await f.prompt(input);await assert.rejects(f.tool('grant_preflight',pre))
  }
  await f.prompt();await assert.rejects(f.tool('grant_preflight',pre,'child'));await assert.rejects(f.tool('grant_preflight',pre,'A',{host:{id:'remote'}}))
  f.remote=true;assert.equal((await f.tool('grant_status')).status,'unavailable');f.remote=false
  f.mode='read-only';await assert.rejects(f.tool('grant_preflight',pre));f.mode='workspace-write'
  assert.equal((await f.tool('grant_preflight',pre)).status,'pending')
})
test('owner endpoint refuses cross-origin, anonymous, absent desktop permission, stale and transferred tickets',async t=>{
  const f=fixture(t)
  for(const opts of [{headers:{origin:'https://untrusted.invalid'}},{headers:{'sec-fetch-site':'cross-site'}},{headers:{'x-dsh-grant-center':''}},{peer:{...fakeOwner(),interactions:'none'}},{peer:{...fakeOwner(),principal:{kind:'guest'}}},{method:'GET'}])assert.equal((await f.request({},opts)).ok,false)
  const start=(await f.request()).view
  assert.equal((await f.request({...manual,token:start.token,sessionId:'B'})).ok,false)
  assert.equal((await f.request({...manual,token:start.token},{peer:fakeOwner()})).ok,false)
  const result=await f.request({...manual,token:start.token});assert.equal(result.view.waiting,1)
  const body=grantBody(result.view);assert.equal((await f.request({...body,token:start.token})).ok,false)
  assert.equal((await f.request(body)).view.active,1);assert.equal((await f.request(body)).ok,false);assert.equal(f.runs,0)
})
test('no model self-approval; accept via isolated UI request, then execute once and isolate the receipt',async t=>{
  const f=fixture(t);await f.prompt();await f.prompt({id:'B'})
  const p=await f.tool('grant_preflight',pre)
  const a=await f.tool('grant_status');assert(!JSON.stringify(a).includes('token'))
  assert.equal(a.proposals[0].id,p.id);await assert.rejects(f.tool('grant_status',{op:'accept'}))
  assert.equal((await f.tool('grant_status',{},'B')).proposals.length,0)
  const waiting=f.tool('grant_status',{id:p.id,waitSeconds:1})
  const view=(await f.request()).view
  assert.equal((await f.request(grantBody(view))).ok,true)
  const decision=await waiting;assert.equal(decision.status,'accepted');assert.equal(f.runs,0)
  const a1={id:decision.grants[0],operationId:'first-id-0001'}
  await assert.rejects(f.tool('grant_use',{...a1,target:'different'}))
  assert.equal((await f.tool('grant_use',a1)).status,'ok');assert.equal(f.runs,1)
  await assert.rejects(f.tool('grant_use',a1));assert.equal((await f.tool('grant_status',{},'B')).recent.length,0)
})
test('current tab never proposes for a different session, all tab requires an explicit selection',async t=>{
  const f=fixture(t),local=(await f.request()).view
  assert.deepEqual(local.sessions.map(x=>x.id),['A'])
  const multi={...manual,subjects:['A','B']}
  assert.equal((await f.request({...multi,token:local.token})).ok,false)
  const all=(await f.request({tab:'all'})).view
  assert.deepEqual(all.sessions.map(x=>x.id),['A','B'])
  assert.equal((await f.request({...multi,tab:'all',token:all.token,subjects:['child']})).ok,false)
  const proposed=await f.request({...multi,tab:'all',token:all.token})
  assert.equal(proposed.view.waiting,1);assert.equal(proposed.view.proposals[0].rows.length,2)
  assert.equal((await f.request({sessionId:'B'})).view.waiting,0)
})
test('feedback is a decision for the original proposal only',async t=>{
  const f=fixture(t);await f.prompt();const p=await f.tool('grant_preflight',pre);const v=(await f.request()).view
  const result=await f.request({op:'revise',token:v.token,id:p.id,revision:v.proposals[0].revision,feedback:'Narrow to one file'})
  assert.equal(result.ok,true);assert.equal((await f.tool('grant_status',{id:p.id})).status,'revise')
  assert.equal(result.view.active,0);assert.equal(f.runs,0)
  const revised=await f.tool('grant_preflight',{...pre,reason:'Revised scope'})
  assert.notEqual(revised.id,p.id);assert.equal(revised.status,'pending')
})
test('an approved request can be recognized without suggesting a duplicate grant',async t=>{
  const f=fixture(t);const start=(await f.request()).view
  const pending=await f.request({...manual,token:start.token,reason:'First line\nnext line'})
  assert.equal(pending.receipt.status,'pending')
  const accepted=await f.request(grantBody(pending.view));assert.equal(accepted.receipt.status,'accepted')
  const covered=await f.request({...manual,token:accepted.view.token});assert.equal(covered.receipt.status,'covered')
  assert.equal(covered.view.active,1);assert.equal(covered.view.waiting,0);assert.equal(f.runs,0)
})
test('manual proposals and their feedback are never included in model status',async t=>{
  const f=fixture(t),v=(await f.request({tab:'all'})).view
  const r=await f.request({...manual,tab:'all',subjects:['B'],token:v.token,reason:'private-ui-only'})
  const p=r.view.proposals[0]
  assert.equal((await f.tool('grant_status')).proposals,undefined)
  await f.prompt();assert.deepEqual((await f.tool('grant_status')).proposals,[])
  await assert.rejects(f.tool('grant_status',{id:p.id}))
  const response=await f.request({op:'revise',tab:'all',token:r.view.token,id:p.id,revision:p.revision,feedback:'private-ui-only'})
  assert(response.ok);await assert.rejects(f.tool('grant_status',{id:p.id}))
  assert(!JSON.stringify(await f.tool('grant_status')).includes('private-ui-only'))
})
test('owner can query full grant IDs and revoke the one named in a standalone Chinese or English command',async t=>{
  const f=fixture(t)
  const plain=await approveSample(f,'plain.txt')
  const chinese=await approveSample(f,'chinese.txt')
  const english=await approveSample(f,'english.txt')
  await f.prompt({text:'请只读查询所有授权的完整编号。'})
  assert.deepEqual((await f.tool('grant_status')).grants.map(({id})=>id),[plain.id,chinese.id,english.id])

  for(const [grant,text] of [[plain,`撤销授权 ${plain.id}`],[chinese,`　请撤销授权　 ${chinese.id}。　`],[english,` Please Revoke  Grant ${english.id}! `]]){
    f.turn++
    await f.prompt({text})
    assert.deepEqual(await f.tool('grant_revoke',{id:grant.id}),{status:'revoked',id:grant.id})
    await assert.rejects(f.tool('grant_revoke',{id:grant.id}))
  }
  assert.equal((await f.request()).view.active,0)
  assert.equal(f.runs,0)
})
test('chat revocation refuses ambiguous content, extra blocks and model-selected IDs',async t=>{
  const f=fixture(t),{id}=await approveSample(f),other=await approveSample(f,'other.txt')
  const command=`撤销授权 ${id}`
  const invalid=[
    {text:'只查一下，不要撤销'}, {text:`不要${command}`}, {text:`「${command}」`}, {text:`> ${command}`},
    {text:`能否${command}？`}, {text:`${command}?`}, {text:`${command}可以吗？`}, {text:`${command}。再检查状态`},
    {text:`${command}\n${command}`}, {text:`撤销授权 ${id.slice(0,8)}`}, {text:`撤销授权 ${id} 和 ${other.id}`},
    {text:`revoke grant ${id}. Just an example`}, {text:`撤销授权 <${id}>`}, {role:'developer',text:command},
    {content:command}, {content:[textBlock(command),textBlock('')]},
    {content:[textBlock(command),{type:'file',attachment:{attachmentId:'sample',name:'example.txt',bytes:0}}]},
  ]
  for(const input of invalid){
    await f.prompt(input)
    await assert.rejects(f.tool('grant_revoke',{id}),/本人单独发送/,JSON.stringify(input))
  }
  await f.prompt({text:command})
  await assert.rejects(f.tool('grant_revoke',{id:other.id}),/同一编号/)
  await assert.rejects(f.tool('grant_revoke',{}),/同一编号/)
  assert.equal((await f.request()).view.active,2)
})
test('chat revocation cannot survive source changes, a closed turn or a different turn',async t=>{
  const f=fixture(t),{id}=await approveSample(f)
  const text=`撤销授权 ${id}`
  const revoke=(sessionId='A',extra)=>f.tool('grant_revoke',{id},sessionId,extra)
  for(const input of [{swap:true},{discard:true},{kind:'schedule'},{principal:{kind:'delegated'}},
    {peer:{...fakeOwner(),principal:{kind:'guest'}}},{peer:{...fakeOwner(),signal:AbortSignal.abort()}},
    {headers:{...normalHeaders,origin:'https://untrusted.invalid'}}]){
    await f.prompt({text,...input})
    await assert.rejects(revoke())
  }
  await f.prompt({text,id:'B'});await assert.rejects(revoke('B'))
  await f.prompt({text});await assert.rejects(revoke('B'))
  await assert.rejects(revoke('A',{signal:AbortSignal.abort()}))
  await assert.rejects(revoke('A',{toolStep:undefined}))
  await f.prompt({text:'只查看，不撤销。'});await assert.rejects(revoke())
  await f.prompt({text});f.turnStart=null;await assert.rejects(revoke())
  f.turnStart=2;await assert.rejects(revoke())
  await f.prompt({text});f.turn++;await assert.rejects(revoke())
  assert.equal((await f.request()).view.active,1)
})
test('chat revocation refuses an expired grant and the panel can revoke independently',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2031-05-04T00:00:00Z')})
  const f=fixture(t),expired=await approveSample(f,'expired.txt')
  t.mock.timers.tick(15*60_000)
  await f.prompt({text:`撤销授权 ${expired.id}`})
  await assert.rejects(f.tool('grant_revoke',{id:expired.id}))
  assert.equal((await f.request()).view.grants.find(g=>g.id===expired.id).status,'expired')

  const {id,revision}=await approveSample(f,'panel.txt')
  await f.prompt({text:'只查一下，不要撤销'})
  const {view}=await f.request()
  const revoked=await f.request({op:'revoke',token:view.token,id,revision})
  assert.equal(revoked.ok,true)
  assert.equal(revoked.view.grants.find(g=>g.id===id).status,'revoked')
})
test('native traffic delegates exactly once even if identity validation cannot run',async t=>{
  const f=fixture(t);let calls=0
  f.ctx.connection.admit=()=>{throw Error('unavailable')}
  const hook=f.listeners.get('connection/request')
  const req={method:'POST',url:'/api/session/prompt',headers:normalHeaders}
  await hook(req,{},async()=>{calls++});await hook({...req,url:'/api/other'}, {},async()=>{calls++})
  await assert.rejects(hook(req,{},async()=>{calls++;throw Error('original-error')}),/original-error/)
  assert.equal(calls,3)
})
test('program exclusion unions sandbox defaults, session roots and inactive workspace resources',t=>{
  const f=fixture(t),base=f.ctx.sandboxPolicy.resolve
  f.ctx.sandboxPolicy.workspaceRoot=path.resolve('fallback')
  f.ctx.sandboxPolicy.additionalWritableRoots=[path.resolve('global-extra'),path.resolve('extra')]
  f.ctx.sandboxPolicy.resolve=args=>({...base(args),additionalWritableRoots:[path.resolve('extra')]})
  f.ctx.workspaceRegistry.environments.require=()=>({resources:[{kind:'dir',path:path.resolve('saved')}]})
  const expected=[process.cwd(),...['fallback','global-extra','extra','saved'].map(dir=>path.resolve(dir))]
  assert.deepEqual(workspaceRoots(f.ctx).sort(),expected.sort())
  f.ctx.workspaceRegistry.environments.require=()=>({resources:[]});assert.throws(()=>workspaceRoots(f.ctx))
})
test('synthetic final scheduled delivery reaches a single reserved execution despite replay',async t=>{
  const start=Date.parse('2031-05-04T00:00:00Z'),tick=start+60_000
  const iso=ms=>new Date(ms).toISOString();let now=start,callback,calls=0
  let raw={record:{id:'task1',kind:'after',afterSeconds:60,scheduledAt:iso(tick),prompt:RESULT_PROMPT,title:'Sample'},createdAt:iso(now),updatedAt:iso(now),status:'active',
    target:{kind:'session',sessionId:'A'},involvedSessionIds:['A'],deliveryHistory:{records:[],earlierRecordsUnavailable:false,earlierRecordsPruned:false}}
  const domain={table:()=>({get:()=>raw})},ctx={on(n,f){callback=f;return ()=>{}},storageDomain:{get:()=>domain},schedule:{catalog:async()=>[]}}
  const seats={find:id=>({id,binding:'constant',workspace:path.resolve('.')}),binding:()=> 'constant',list:()=>[],check:()=>true}
  const store=makeStore(':memory:'),ops={programs:async()=>[],prepare:async r=>({...r,lockKey:'job',stamp:'one',effects:'count'}),execute:async(p,{beforeEffect})=>{await beforeEffect();calls++;return {status:'ok'}}}
  const c=makeCenter({sessions:seats,ops,store,clock:()=>now});t.after(c.dispose)
  c.attach(makeSchedule(ctx,{onDue:c.onDue,onInvalidate:c.onInvalidate,captureSession:seats.binding,checkSession:seats.check,clock:()=>now}))
  await c.command({op:'propose',scope:'task',subjects:['task1'],action:'program',target:'counter',reason:'test',sessionId:'A',minutes:5,uses:3,shared:false})
  const v=await c.view('A','tasks');await c.command({...grantBody(v),sessionId:'A'})
  now=tick+1;const receipt={messageId:'synthetic',scheduledAt:iso(tick),deliveredAt:iso(now),targetSessionId:'A'}
  raw={...raw,lastDelivery:receipt,status:'ended',updatedAt:iso(now),deliveryHistory:{...raw.deliveryHistory,records:[{...receipt,prompt:RESULT_PROMPT}]}}
  const change={domain:'schedule',table:'tasks',key:'task1',operation:'put',value:raw};callback(change)
  await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1)
  callback(change);await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1)
})
