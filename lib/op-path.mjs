import { constants, lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'

export class OperationError extends Error {}

export const invalidPath = '路径不是受支持的本机绝对规范路径。'
export const changed = '目标或执行条件已变化，请重新申请。'

const windows = process.platform === 'win32'
const forbiddenName = /^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/iu

export function exactPath(input) {
  if (typeof input !== 'string' || input.length > 2048 || !input.isWellFormed() ||
    input.normalize('NFC') !== input || /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(input)) {
    throw new OperationError(invalidPath)
  }
  if (windows ? !/^[a-z]:\\/i.test(input) : !input.startsWith('/')) {
    throw new OperationError(invalidPath)
  }
  const root = path.parse(input).root
  const rest = input.slice(root.length)
  const parts = rest ? rest.split(path.sep) : []
  for (const part of parts) {
    if (!part || part !== part.trim() || part === '.' || part === '..' || /[<>:"/\\|?*]/u.test(part) ||
      /[. ]$/u.test(part) || forbiddenName.test(part) || /~[0-9]+(?:\.|$)/u.test(part)) {
      throw new OperationError(invalidPath)
    }
  }
  return windows ? input[0].toUpperCase() + input.slice(1) : input
}

export function pathKey(value) {
  return windows ? value.toLowerCase() : value
}

export function within(value, root) {
  const parent = pathKey(root)
  const child = pathKey(value)
  return child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep)
}

export function canonicalEquals(left, right) {
  return windows ? left[0].toUpperCase() + left.slice(1) === right : left === right
}

// Use lstat at every component so an alias that resolves to the same volume is also refused.
export function inspectPath(value, { missing = false } = {}) {
  const root = path.parse(value).root
  const parts = value === root ? [] : value.slice(root.length).split(path.sep)
  const entries = [{ name: root, stat: lstatSync(root, { bigint: true }) }]
  let name = root
  for (let index = 0; index < parts.length; index++) {
    name = path.join(name, parts[index])
    let stat
    try {
      stat = lstatSync(name, { bigint: true })
    } catch (error) {
      if (missing && error.code === 'ENOENT' && index === parts.length - 1) break
      throw error
    }
    entries.push({ name, stat })
  }
  const last = entries.at(-1)
  const directories = last.name === value ? entries.slice(0, -1) : entries
  if (entries.some(({ stat }) => stat.isSymbolicLink() || stat.ino === 0n) ||
    directories.some(({ stat }) => !stat.isDirectory()) ||
    !canonicalEquals(realpathSync.native(last.name), last.name)) {
    throw new OperationError('目标路径包含链接、别名或无法核验的目录。')
  }
  return { entries, stat: last.name === value ? last.stat : null }
}

export function entryIdentity(stat) {
  return [stat.dev, stat.ino, stat.mode, stat.uid, stat.gid, stat.birthtimeNs].map(String)
}

export function entryVersion(stat) {
  return [...entryIdentity(stat), ...[stat.size, stat.mtimeNs, stat.ctimeNs, stat.nlink].map(String)]
}

export function sameEntry(left, right) {
  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode &&
    left.uid === right.uid && left.gid === right.gid && left.birthtimeNs === right.birthtimeNs
}

export function sameFileVersion(left, right) {
  return sameEntry(left, right) && right.isFile() && left.nlink === 1n && right.nlink === 1n &&
    left.size === right.size && left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs
}

export const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

export function canonicalProtectedRoots(inputs) {
  const protectedPaths = new Set()
  for (const input of inputs) {
    const root = path.normalize(input)
    protectedPaths.add(root)
    let ancestor = root
    while (true) {
      try {
        protectedPaths.add(path.join(realpathSync.native(ancestor), path.relative(ancestor, root)))
        break
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
        const parent = path.dirname(ancestor)
        if (parent === ancestor) throw error
        ancestor = parent
      }
    }
  }
  return [...protectedPaths].sort()
}
