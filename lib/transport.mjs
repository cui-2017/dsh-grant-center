import { ownerPeer } from './web.mjs'

const desktopCookie = /^dsh-desktop-session=[A-Za-z0-9_-]{43}$/u
const untrustedHeader = /^(?:origin$|sec-fetch-site$|authorization$|proxy-|forwarded$|via$|x-(?:forwarded(?:-|$)|real-ip$|client-ip$|original-|rewrite-url$|envoy-|authorization$|auth-|api-key$|access-token$)|cf-connecting-ip$|true-client-ip$|api-key$)/u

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
