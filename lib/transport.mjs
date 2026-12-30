const desktopCookie = /^dsh-desktop-session=[A-Za-z0-9_-]{43}$/u
const untrustedHeader = /^(?:origin$|sec-fetch-site$|authorization$|proxy-|forwarded$|via$|x-(?:forwarded(?:-|$)|real-ip$|client-ip$|original-|rewrite-url$|envoy-|authorization$|auth-|api-key$|access-token$)|cf-connecting-ip$|true-client-ip$|api-key$)/u
const loopback = new Set(['127.0.0.1','localhost','[::1]'])
const browserHeaders = ['host','origin','sec-fetch-site','sec-fetch-mode','sec-fetch-dest']

export const ownerPeer = peer => peer?.principal?.kind==='owner' && peer.interactions==='answer' && peer.signal?.aborted===false

export function isDesktopHost(ctx, desktopAuthentication, { Context }, runtime = process) {
  if (runtime.platform !== 'win32' || typeof runtime.versions.electron !== 'string'
    || runtime.connected !== true || typeof runtime.send !== 'function') return false

  const provider = ctx.registry.get(desktopAuthentication)
  const currentScope = ctx[Context.isolate]
  return !!provider && [...provider.fibers].some(fiber => {
    const scope = fiber.ctx[Context.isolate]
    return fiber.signal?.aborted === false && scope.connection === currentScope.connection
      && scope['connection:authentication'] === currentScope['connection:authentication']
  })
}

function desktopRequest(req, expected) {
  const { headers, rawHeaders, socket } = req
  if (!['http:', 'https:'].includes(expected.protocol) || expected.hostname !== '127.0.0.1'
    || socket?.remoteAddress !== '127.0.0.1' || socket.localAddress !== '127.0.0.1' || socket.destroyed !== false
    || socket.localPort !== Number(expected.port || (expected.protocol === 'https:' ? 443 : 80))
    || req.method !== 'POST' || headers?.host !== expected.host || typeof headers.cookie !== 'string'
    || !desktopCookie.test(headers.cookie) || !Array.isArray(rawHeaders) || rawHeaders.length % 2 !== 0
    || Object.keys(headers).some(name => untrustedHeader.test(name.toLowerCase()))) return false

  let host = 0, cookie = 0
  for (let index = 0; index < rawHeaders.length; index += 2) {
    const name = rawHeaders[index].toLowerCase(), value = rawHeaders[index + 1]
    if (untrustedHeader.test(name)) return false
    if (name === 'host' && (++host !== 1 || value !== headers.host)) return false
    if (name === 'cookie' && (++cookie !== 1 || value !== headers.cookie)) return false
  }
  return host === 1 && cookie === 1
}

export function makeDesktopAdmission(ctx, isNativeDesktop) {
  return (req, peer) => {
    try {
      if (isNativeDesktop() !== true || !ownerPeer(peer) || !desktopRequest(req, new URL(ctx.webServer.getOrigin()))) return false
      // Use the minimal authentication request used by Desktop Host at startup.
      // Only the official service sees the credential; the extension retains no copy.
      const authentication = ctx['connection:authentication']
      const admission = authentication.authenticate({ headers: { cookie: req.headers.cookie } })
      return admission?.peer === peer && ownerPeer(peer) && !authentication.authenticate({ headers: {} })?.peer
    } catch {
      return false
    }
  }
}

export function browserLogin(ctx, peer) {
  if(!ownerPeer(peer))return false
  try {
    const device=ctx.get('deviceHub')?.lookup(peer)
    return !!device && (device.kind==='browser'||device.kind==='phone')
      && typeof device.id==='string' && device.id.length>0 && Number.isSafeInteger(device.lastLoginAt) && device.lastLoginAt>0
  }catch { return false }
}

function browserOrigin(req) {
  const {headers,rawHeaders}=req
  const {origin,host}=headers
  if(typeof origin!=='string'||typeof host!=='string'||!Array.isArray(rawHeaders)||rawHeaders.length%2!==0)return null
  const url=new URL(origin)
  if(!['http:','https:'].includes(url.protocol)||url.origin!==origin||url.host!==host)return null
  const site=headers['sec-fetch-site'],mode=headers['sec-fetch-mode'],dest=headers['sec-fetch-dest']
  if(site!=='same-origin'&&('sec-fetch-site' in headers||url.protocol!=='http:'))return null
  if(('sec-fetch-mode' in headers&&!['cors','same-origin'].includes(mode))||('sec-fetch-dest' in headers&&dest!=='empty'))return null
  const raw=new Set()
  for(let index=0;index<rawHeaders.length;index+=2) {
    const name=rawHeaders[index].toLowerCase()
    if(!browserHeaders.includes(name))continue
    if(raw.has(name)||rawHeaders[index+1]!==headers[name])return null
    raw.add(name)
  }
  return browserHeaders.every(name=>raw.has(name)===Object.hasOwn(headers,name)) ? url : null
}

// Both routes are downstream of Connection's trusted authority and credential checks.
export function requestTransport(req,peer,expected,{admitDesktop,admitWeb}={}) {
  if(req.method!=='POST'||!req.headers||!ownerPeer(peer))return null
  const headers=req.headers,site=headers['sec-fetch-site']
  try {
    if(headers.host===expected.host&&loopback.has(expected.hostname)) {
      if(headers.origin===expected.origin&&site==='same-origin')return {channel:'web',origin:expected.origin,remote:false}
      if(!('origin' in headers)&&!('sec-fetch-site' in headers)&&admitDesktop?.(req,peer)===true) {
        return {channel:'desktop',origin:expected.origin,remote:false}
      }
      return null
    }
    const origin=browserOrigin(req)
    if(!origin||loopback.has(origin.hostname)||/^127(?:\.\d{1,3}){3}$/u.test(origin.hostname)
      ||admitWeb?.(req,peer)!==true)return null
    return {channel:'web',origin:origin.origin,remote:true}
  }catch { return null }
}
