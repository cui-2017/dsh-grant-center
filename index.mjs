import path from 'node:path'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { makeCenter } from './lib/center.mjs'
import { makeStore } from './lib/store.mjs'
import { makeSchedule } from './lib/schedule.mjs'
import { makeOperations } from './lib/operations.mjs'
import { registerHostEvidence, makeSessions, makeOrigins, installTools, workspaceRoots } from './lib/host.mjs'
import { browserLogin, isDesktopHost, makeDesktopAdmission, requestTransport } from './lib/transport.mjs'
import { makeEndpoint, route } from './lib/web.mjs'
import { check, digest } from './lib/values.mjs'

export const inject = ['tools','agents','workingDirectory','workspaceRegistry','sessionProjections','approval',
  'sandboxPolicy','agentPresets','webServer','schedule','storageDomain','connection','connection:authentication']

async function platformServices() {
  check(process.platform==='win32' && process.versions.electron, '仅支持 Windows Desktop。')
  const root=path.join(path.dirname(process.execPath),'resources','app.asar','dsh')
  const resolve=createRequire(path.join(root,'package.json'))
  const installed=resolve.resolve('@deepseek-ai/dsh-schedule')
  const schema=resolve.resolve('zod')
  check(installed.startsWith(root+path.sep),'无法核实宿主的调度模块。')
  check(schema.startsWith(root+path.sep),'无法核实宿主的数据校验模块。')
  const {resolveRecurringOccurrence}=await import(pathToFileURL(installed).href)
  const {z}=await import(pathToFileURL(schema).href)
  check(typeof resolveRecurringOccurrence==='function','无法核实调度时间。')
  const base=path.join(homedir(),'AppData','Local')
  check(base===process.env.LOCALAPPDATA,'本机用户目录不匹配。')
  const dir=path.join(base,'DshGrantCenter')
  const profile=digest(process.env.DSH_PROFILE,process.env.DSH_PROFILE_DIR).slice(0,20)
  let isNativeDesktop=()=>false
  try {
    const nativeModules=['@deepseek-ai/dsh-host-authentication-desktop','@deepseek-ai/cordis'].map(name=>resolve.resolve(name))
    if(nativeModules.every(entry=>entry.startsWith(root+path.sep))) {
      const [desktopAuthentication,cordis]=await Promise.all(nativeModules.map(entry=>import(pathToFileURL(entry).href)))
      isNativeDesktop=ctx=>isDesktopHost(ctx,desktopAuthentication,cordis)
    }
  }catch { /* Keep the original browser path if Desktop cannot be attested. */ }
  return {z,resolveRecurringOccurrence,dir,file:path.join(dir,`receipts-${profile}.sqlite`),isNativeDesktop}
}

// Tests inject a synthetic authority and a private receipt store.
export function mount(ctx,{dir,file,resolveRecurringOccurrence,operations,hostEvidence,isNativeDesktop=()=>false}) {
  const cleanup=[]
  let done=false
  function dispose(){
    if(done)return
    done=true
    for(const fn of cleanup.reverse())try{fn()}catch{ctx.logger?.warn('Grant center cleanup did not complete.')}
  }
  try {
    const sessions=makeSessions(ctx,hostEvidence)
    const ops=operations??makeOperations({
      catalogFile:path.join(dir,'programs.json'),
      protectedRoots:[dir,path.dirname(process.execPath),path.dirname(dir)],
      getWorkspaces:()=>workspaceRoots(ctx)
    })
    const store=makeStore(file)
    const center=makeCenter({sessions,ops,store})
    cleanup.push(()=>center.dispose())
    center.attach(makeSchedule(ctx,{
      onDue:center.onDue,onInvalidate:center.onInvalidate,checkSession:sessions.check,
      captureSession:sessions.binding,resolveRecurringOccurrence
    }))
    const origin=ctx.webServer.getOrigin(), expected=new URL(origin)
    const transport={
      admitDesktop:makeDesktopAdmission(ctx,()=>isNativeDesktop(ctx)),
      admitWeb:(req,peer)=>ctx.connection.admit(req).peer===peer&&browserLogin(ctx,peer),
    }
    const identify=(req,peer)=>requestTransport(req,peer,expected,transport)
    const origins=makeOrigins(ctx,identify)
    cleanup.push(origins.dispose)
    cleanup.push(installTools(ctx,center,sessions,origins))
    const handler=makeEndpoint({origin,center,sessions,identify})
    cleanup.push(ctx.webServer.register({kind:'exact',path:route,auth:'required',handler}))
    const timer=setInterval(()=>{try{center.sweep()}catch{/* Clock rollback already stops grants. */}},15000)
    timer.unref?.();cleanup.push(()=>clearInterval(timer))
    return dispose
  }catch(error){dispose();throw error}
}

export async function apply(ctx) {
  const {z,...services}=await platformServices()
  const hostEvidence=await registerHostEvidence(ctx,z)
  ctx.effect(()=>mount(ctx,{...services,hostEvidence}))
}
