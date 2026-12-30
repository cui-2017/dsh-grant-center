import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, fstatSync, lstatSync, openSync, opendirSync, readSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  canonicalProtectedRoots, changed, entryIdentity, entryVersion, exactPath, inspectPath, OperationError,
  readFlags, sameFileVersion, within,
} from './op-path.mjs'
import { containsSensitiveText } from './op-text.mjs'

const unavailable = '未找到可用的本机预登记程序。'
const badCatalog = '本机程序目录或登记内容无法核验。'
const idPattern = /^[a-z][a-z0-9_-]{0,47}$/
const assetPath = /^(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,63}\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,63}$/
const digest = /^[a-f0-9]{64}$/
const maxCatalogBytes = 64 * 1024
const maxAssetBytes = 64 * 1024 * 1024
const maxBundleBytes = 128 * 1024 * 1024
const maxAssets = 128
const maxReceiptBytes = 1024

function requireCatalog(condition) {
  if (!condition) throw new OperationError(badCatalog)
}

function keys(value, fields) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field))
}

function publicDescription(value, maxLength) {
  return typeof value === 'string' && value === value.trim() && value.length > 0 && value.length <= maxLength &&
    value.isWellFormed() && !/[\p{C}\p{Zl}\p{Zp}]/u.test(value) && !containsSensitiveText(value)
}

function validAsset(asset) {
  return keys(asset, ['path', 'sha256']) && typeof asset.path === 'string' && asset.path.length <= 200 &&
    assetPath.test(asset.path) && typeof asset.sha256 === 'string' && digest.test(asset.sha256)
}

function parseEntry(entry) {
  requireCatalog(keys(entry, ['id', 'label', 'effects', 'interpreter', 'script', 'dependencies', 'fixedArgs', 'timeoutMs']))
  requireCatalog(typeof entry.id === 'string' && idPattern.test(entry.id) && publicDescription(entry.label, 80) &&
    publicDescription(entry.effects, 320))
  requireCatalog(validAsset(entry.interpreter) && entry.interpreter.path === 'runtime/python.exe' &&
    validAsset(entry.script) && /^app\/.+\.py$/.test(entry.script.path))
  requireCatalog(Array.isArray(entry.dependencies) && entry.dependencies.length <= maxAssets - 2 &&
    entry.dependencies.every(validAsset))
  const assets = [entry.interpreter, entry.script, ...entry.dependencies]
  const paths = assets.map((asset) => asset.path.toLowerCase())
  requireCatalog(new Set(paths).size === assets.length &&
    paths.every((value) => value.startsWith('runtime/') || value.startsWith('app/')))
  requireCatalog(Array.isArray(entry.fixedArgs) && entry.fixedArgs.length <= 16 && entry.fixedArgs.every((argument) =>
    typeof argument === 'string' && /^[-a-zA-Z0-9_.=]{1,96}$/.test(argument)))
  requireCatalog(Number.isInteger(entry.timeoutMs) && entry.timeoutMs >= 100 && entry.timeoutMs <= 60000)
  return entry
}

export function parseProgramCatalog(raw) {
  let value
  try { value = JSON.parse(raw) } catch { throw new OperationError(badCatalog) }
  requireCatalog(keys(value, ['version', 'programs']) && value.version === 1 && Array.isArray(value.programs) &&
    value.programs.length <= 16)
  const programs = value.programs.map(parseEntry)
  requireCatalog(new Set(programs.map(({ id }) => id)).size === programs.length)
  return programs
}

export function localCatalogPath() {
  const appData = process.env.LOCALAPPDATA
  if (process.platform !== 'win32' || !appData) return null
  try { return path.join(exactPath(appData), 'DshGrantCenter', 'programs.json') } catch { return null }
}

function loadFile(filename, limit, collect = false, expectedDevice) {
  const { stat } = inspectPath(filename)
  requireCatalog(stat.isFile() && stat.nlink === 1n && stat.size <= BigInt(limit) &&
    (expectedDevice === undefined || stat.dev === expectedDevice))
  const handle = openSync(filename, readFlags)
  try {
    requireCatalog(sameFileVersion(stat, fstatSync(handle, { bigint: true })))
    const hash = createHash('sha256')
    const bytes = Buffer.alloc(collect ? Math.max(Number(stat.size), 1) : 65536)
    let position = 0
    while (position < Number(stat.size)) {
      const count = readSync(handle, bytes, collect ? position : 0, Math.min(65536, Number(stat.size) - position), position)
      requireCatalog(count > 0)
      hash.update(bytes.subarray(collect ? position : 0, (collect ? position : 0) + count))
      position += count
    }
    const current = inspectPath(filename).stat
    requireCatalog(sameFileVersion(stat, fstatSync(handle, { bigint: true })) && sameFileVersion(stat, current))
    return { stat, sha256: hash.digest('hex'), bytes: collect ? bytes.subarray(0, position) : undefined }
  } finally {
    closeSync(handle)
  }
}

export function exactProtectedCatalog(catalogFile, workspaces) {
  const known = localCatalogPath()
  if (!catalogFile || !known) throw new OperationError(unavailable)
  requireCatalog(exactPath(catalogFile) === known)
  const parent = path.dirname(known)
  const temporaryRoots = [tmpdir(), process.env.TEMP, process.env.TMP,
    path.join(path.dirname(parent), 'Temp')].filter((value) => value && path.isAbsolute(value))
  const excluded = canonicalProtectedRoots([...workspaces, ...temporaryRoots])
  requireCatalog(!excluded.some((root) => within(parent, root) || within(root, parent)))
  return known
}

function loadCatalog(filename) {
  const loaded = loadFile(filename, maxCatalogBytes, true)
  let raw
  try { raw = new TextDecoder('utf-8', { fatal: true }).decode(loaded.bytes) } catch { throw new OperationError(badCatalog) }
  return { filename, programs: parseProgramCatalog(raw), sha256: loaded.sha256, stat: loaded.stat }
}

function inventory(root, device, assets, directories, depth = 0) {
  requireCatalog(depth <= 10 && directories.length < maxAssets)
  const { stat } = inspectPath(root)
  requireCatalog(stat.isDirectory() && stat.dev === device)
  directories.push([root, entryVersion(stat)])
  const handle = opendirSync(root)
  const dir = []
  try {
    while (true) {
      const entry = handle.readSync()
      if (entry === null) break
      requireCatalog(dir.length < maxAssets)
      dir.push(entry)
    }
  } finally {
    handle.closeSync()
  }
  for (const entry of dir.sort((left, right) => left.name < right.name ? -1 : Number(left.name > right.name))) {
    const name = exactPath(path.join(root, entry.name))
    if (entry.isDirectory()) {
      inventory(name, device, assets, directories, depth + 1)
    } else {
      requireCatalog(entry.isFile() && assets.size < maxAssets)
      assets.add(name)
    }
  }
}

function pythonIsolation(entry, root, runtime, device) {
  const dependencyPaths = new Set(entry.dependencies.map(({ path: filename }) => filename))
  const isolated = [...dependencyPaths].filter((filename) => /^runtime\/python3[0-9]{2}\._pth$/.test(filename))
  requireCatalog(isolated.length === 1)
  const file = isolated[0]
  const version = path.basename(file, '._pth')
  requireCatalog(dependencyPaths.has(`runtime/${version}.zip`) && dependencyPaths.has(`runtime/${version}.dll`))
  const { bytes, sha256 } = loadFile(assetFilename(root, file), 4096, true, device)
  const registration = entry.dependencies.find(({ path: filename }) => filename === file)
  requireCatalog(sha256 === registration.sha256)
  const lines = bytes.toString('latin1').split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
  requireCatalog(lines.length >= 1 && lines.length <= 2 && lines[0] === `${version}.zip` &&
    (lines.length === 1 || lines[1] === '.'))
  const alternate = [...runtime].some((filename) => /(?:\._pth|pyvenv\.cfg)$/i.test(filename) && filename !== file)
  requireCatalog(!alternate)
}

function assetFilename(root, filename) {
  return exactPath(path.join(root, ...filename.split('/')))
}

export function verifyProgramBundle(catalog, entry) {
  const parent = path.dirname(catalog.filename)
  const root = exactPath(path.join(parent, 'programs', entry.id))
  const device = catalog.stat.dev
  const rootEntries = inspectPath(root).entries
  requireCatalog(rootEntries.every(({ stat }) => stat.isDirectory() && stat.dev === device))
  const inventoryFiles = new Set()
  const directories = []
  inventory(root, device, inventoryFiles, directories)
  const assets = [entry.interpreter, entry.script, ...entry.dependencies]
  requireCatalog(inventoryFiles.size === assets.length)
  const filenames = new Set(assets.map(({ path: filename }) => filename))
  pythonIsolation(entry, root, filenames, device)
  let total = 0
  const evidence = assets.map((asset) => {
    const filename = assetFilename(root, asset.path)
    requireCatalog(inventoryFiles.has(filename))
    const { stat, sha256 } = loadFile(filename, Math.min(maxAssetBytes, maxBundleBytes - total), false, device)
    requireCatalog(sha256 === asset.sha256)
    total += Number(stat.size)
    return [asset.path, sha256, entryVersion(stat)]
  })
  return {
    root,
    interpreter: assetFilename(root, entry.interpreter.path),
    script: assetFilename(root, entry.script.path),
    args: Object.freeze([...entry.fixedArgs]),
    timeoutMs: entry.timeoutMs,
    evidence: [rootEntries.map(({ name, stat }) => [name, entryIdentity(stat)]), directories, evidence],
  }
}

export function listPrograms(catalogFile, workspaces) {
  const filename = exactProtectedCatalog(catalogFile, workspaces)
  return loadCatalog(filename).programs.map(({ id, label, effects }) => ({ id, label, effects }))
}

// The read-only worker calls this after the host checks where the catalog may reside.
export function prepareProgram({ target, workspace, filename, systemRoot }) {
  if (typeof target !== 'string' || !idPattern.test(target)) throw new OperationError(unavailable)
  const catalog = loadCatalog(filename)
  const entry = catalog.programs.find(({ id }) => id === target)
  if (!entry) throw new OperationError(unavailable)
  const bundle = verifyProgramBundle(catalog, entry)
  const system = inspectPath(systemRoot)
  requireCatalog(system.stat.isDirectory())
  bundle.systemRoot = systemRoot
  const systemEntries = system.entries.map(({ name, stat }) => [name, entryIdentity(stat)])
  const catalogVersion = entryVersion(catalog.stat)
  const staged = {
    action: 'program', target: entry.id, workspace, effects: entry.effects, lockKey: `program:${entry.id}`,
    identity: createHash('sha256').update(JSON.stringify([
      catalog.sha256, catalogVersion, entry, bundle.evidence, systemEntries,
    ])).digest('hex'),
    bundle, catalogVersion, systemEntries,
  }
  verifyProgramUnchanged(staged, filename, systemRoot)
  return staged
}

function verifySnapshot(filename, expected, isDirectory, includeVersion) {
  const stat = lstatSync(filename, { bigint: true })
  const actual = includeVersion ? entryVersion(stat) : entryIdentity(stat)
  if ((isDirectory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n) ||
    actual.some((value, index) => value !== expected[index])) throw new OperationError(changed)
}

// The worker already checked the contents, canonical paths and complete inventory.
export function verifyProgramUnchanged({ bundle, catalogVersion, systemEntries }, filename, systemRoot) {
  if (systemRoot !== bundle.systemRoot) throw new OperationError(changed)
  const [parents, directories, files] = bundle.evidence
  for (const [name, identity] of parents) verifySnapshot(name, identity, true, false)
  for (const [name, identity] of systemEntries) verifySnapshot(name, identity, true, false)
  verifySnapshot(filename, catalogVersion, false, true)
  for (const [name, version] of directories) verifySnapshot(name, version, true, true)
  for (const [name, , version] of files) {
    verifySnapshot(assetFilename(bundle.root, name), version, false, true)
  }
}

const receiptDetails = new Map([
  ['ok', { status: 'ok', detail: '程序回执确认完成。' }],
  ['no_change', { status: 'ok', detail: '程序回执确认没有变化。' }],
  ['failed', { status: 'failed', detail: '程序回执确认失败。' }],
  ['partial', { status: 'partial', detail: '程序回执确认部分完成。' }],
  ['unknown', { status: 'unknown', detail: '程序回执无法确认效果。' }],
])

const invalidReceipt = { status: 'unknown', detail: '程序执行后的结果无法确认。' }
const noStartCodes = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ENOEXEC', 'EINVAL'])

export function programReceipt(bytes) {
  if (bytes.length > maxReceiptBytes) return { ...invalidReceipt }
  const text = bytes.toString('latin1')
  const match = /^[\t\r\n ]*\{[\t ]*"status"[\t ]*:[\t ]*"([a-z_]+)"[\t ]*\}[\t\r\n ]*$/.exec(text)
  return { ...(receiptDetails.get(match?.[1]) ?? invalidReceipt) }
}

export function executeProgram({ bundle }, signal, spawnProcess = spawn) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ status: 'failed', detail: changed })
      return
    }
    const command = ['-I', '-B', '-S', '-X', 'utf8', bundle.script, ...bundle.args]
    let child
    try {
      child = spawnProcess(bundle.interpreter, command, {
        cwd: bundle.root, env: { SystemRoot: bundle.systemRoot, PATH: '' }, stdio: ['ignore', 'pipe', 'ignore'],
        shell: false, windowsHide: true,
      })
    } catch {
      resolve({ ...invalidReceipt })
      return
    }
    let settled = false
    let launched = false
    let length = 0
    const chunks = []
    const timer = setTimeout(abort, bundle.timeoutMs)

    function finish(result) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      resolve(result)
    }

    function abort() {
      if (settled) return
      finish({ ...invalidReceipt })
      try { child.kill('SIGKILL') } catch { /* Receipt remains unknown. */ }
      child.stdout?.destroy()
      child.unref()
    }

    child.once('spawn', () => { launched = true })
    child.on('error', (error) => {
      if (!launched && !child.pid && noStartCodes.has(error.code)) {
        finish({ status: 'failed', detail: '无法启动登记程序。' })
      } else {
        abort()
      }
    })
    child.stdout?.on('error', abort)
    child.stdout?.on('data', (chunk) => {
      length += chunk.length
      if (length > maxReceiptBytes) abort()
      else chunks.push(chunk)
    })
    child.once('close', (code, termination) => finish(launched && code === 0 && termination === null
      ? programReceipt(Buffer.concat(chunks, length))
      : { ...invalidReceipt }))
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
  }).catch(() => ({ ...invalidReceipt }))
}
