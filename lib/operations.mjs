import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { exactProtectedCatalog, executeProgram, listPrograms, localCatalogPath, verifyProgramUnchanged } from './op-program.mjs'
import { canonicalProtectedRoots, changed, exactPath, OperationError } from './op-path.mjs'
import { encodeText, prepareText, executeText } from './op-text.mjs'
import { verifyInWorker } from './op-verify-worker.mjs'

const policyVersion = 'grant-center-operations-2'
const fields = ['action', 'target', 'workspace', 'effects', 'stamp', 'lockKey']
const genericFailure = '无法核验目标或完成操作。'

function safeDetail(error) {
  if (error instanceof OperationError) return error.message
  if (error?.code === 'EEXIST') return '目标已存在，创建操作不能覆盖。'
  return genericFailure
}

function ensureSame(plan, current) {
  if (!plan || fields.some((field) => plan[field] !== current[field])) throw new OperationError(changed)
}

function hasOnly(value, names) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every((name) => names.includes(name))
}

function makePlan(staged, roots) {
  const { action, target, workspace, effects, lockKey, identity } = staged
  const stamp = createHash('sha256').update(JSON.stringify([
    policyVersion, roots, action, target, workspace, effects, identity,
  ])).digest('hex')
  return { action, target, workspace, effects, lockKey, stamp }
}

function rootOptions(protectedRoots, catalogFile) {
  if (!Array.isArray(protectedRoots) || protectedRoots.some((root) => typeof root !== 'string' || !path.isAbsolute(root))) {
    throw new OperationError('受保护目录配置无效。')
  }
  if (catalogFile !== undefined && catalogFile !== null) exactPath(catalogFile)
  const home = homedir()
  const defaultCatalog = localCatalogPath()
  return [
    ...protectedRoots,
    path.resolve(fileURLToPath(new URL('../', import.meta.url))),
    path.join(home, '.dsh'), path.join(home, '.agents'), path.join(home, '.ssh'), path.join(home, '.gnupg'),
    process.env.DSH_HOME, process.env.DSH_PROFILE_DIR, process.env.DSH_STATE_DIR,
    defaultCatalog && path.dirname(defaultCatalog), catalogFile && path.dirname(catalogFile),
  ].filter((root) => typeof root === 'string' && path.isAbsolute(root))
}

export function makeOperations({ catalogFile, protectedRoots = [], getWorkspaces = () => [] } = {}) {
  const rootInputs = rootOptions(protectedRoots, catalogFile)

  function knownWorkspaces(current) {
    const result = getWorkspaces()
    if (!Array.isArray(result)) throw new OperationError('本机工作区范围无法核验。')
    return current === null ? result.map(exactPath) : [current, ...result.map(exactPath)]
  }

  function programLocation(workspace) {
    return {
      filename: exactProtectedCatalog(catalogFile, knownWorkspaces(workspace)),
      systemRoot: exactPath(process.env.SystemRoot),
    }
  }

  async function prepareInternal(request, signal) {
    if (!hasOnly(request, ['action', 'target', 'workspace'])) throw new OperationError('操作请求包含不受支持的字段。')
    const { action, target, workspace } = request
    if (action !== 'read' && action !== 'create' && action !== 'program') throw new OperationError('操作类型不受支持。')
    const canonicalWorkspace = action === 'program' && workspace === null ? null : exactPath(workspace)
    const requestForAction = { action, target, workspace: canonicalWorkspace }
    if (action === 'program') {
      const location = programLocation(canonicalWorkspace)
      const staged = await verifyInWorker({ target, workspace: canonicalWorkspace, ...location }, signal)
      const current = programLocation(canonicalWorkspace)
      if (location.filename !== current.filename || location.systemRoot !== current.systemRoot) throw new OperationError(changed)
      return { plan: makePlan(staged, canonicalProtectedRoots(rootInputs)), staged }
    }
    const roots = canonicalProtectedRoots(rootInputs)
    const staged = prepareText(requestForAction, roots)
    return { plan: makePlan(staged, roots), staged }
  }

  async function programs() {
    if (!catalogFile) return []
    try {
      return listPrograms(catalogFile, knownWorkspaces(null))
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw new OperationError(safeDetail(error))
    }
  }

  async function prepare(request) {
    try { return (await prepareInternal(request)).plan } catch (error) { throw new OperationError(safeDetail(error)) }
  }

  async function execute(plan, options = {}) {
    try {
      if (!hasOnly(plan, fields) || !hasOnly(options, ['content', 'signal', 'beforeEffect'])) {
        throw new OperationError('执行请求包含不受支持的字段。')
      }
      const { content, signal, beforeEffect } = options
      if (typeof beforeEffect !== 'function' || (signal !== undefined && !(signal instanceof AbortSignal)) || signal?.aborted) {
        throw new OperationError('当前执行授权不可用。')
      }
      const request = { action: plan.action, target: plan.target, workspace: plan.workspace }
      if (request.action !== 'create' && content !== undefined) throw new OperationError('此操作不接受附带内容。')
      const bytes = request.action === 'create' ? encodeText(content) : undefined
      const initial = await prepareInternal(request, signal)
      ensureSame(plan, initial.plan)
      if (signal?.aborted) throw new OperationError('当前执行授权不可用。')
      try { await beforeEffect() } catch { throw new OperationError('当前执行授权不可用。') }
      if (signal?.aborted) throw new OperationError('当前执行授权不可用。')
      const roots = canonicalProtectedRoots(rootInputs)
      if (initial.plan.action === 'program') {
        const { filename, systemRoot } = programLocation(initial.plan.workspace)
        ensureSame(initial.plan, makePlan(initial.staged, roots))
        verifyProgramUnchanged(initial.staged, filename, systemRoot)
        return await executeProgram(initial.staged, signal)
      }
      const current = prepareText(request, roots)
      ensureSame(initial.plan, makePlan(current, roots))
      return executeText(current, bytes)
    } catch (error) {
      return { status: 'failed', detail: safeDetail(error) }
    }
  }

  return { programs, prepare, execute }
}
