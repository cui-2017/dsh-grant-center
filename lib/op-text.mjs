import { constants, closeSync, fstatSync, fsyncSync, openSync, readSync, writeSync } from 'node:fs'
import path from 'node:path'
import {
  changed, entryIdentity, entryVersion, exactPath, inspectPath, OperationError, pathKey, readFlags, sameEntry,
  sameFileVersion, within,
} from './op-path.mjs'

export const MAX_TEXT_BYTES = 64 * 1024

const extensions = new Set(['.txt', '.text', '.md', '.markdown', '.rst', '.adoc'])
const sensitiveName = /(?:^|[^a-z0-9])(?:agents?|api[-_ ]?keys?|auth|authorization|config(?:uration)?s?|cookies?|credentials?|env|identity|keyring|login|memory|passwords?|private|recovery|secrets?|settings?|soul|tokens?|user|vault)(?:[^a-z0-9]|$)|凭据|密钥|口令|密码|令牌|配置|隐私|私钥|个人档案/i
const executableName = /\.(?:bat|cmd|com|dll|exe|jar|js|jsx|mjs|cjs|ts|tsx|lua|php|pl|ps1|psd1|psm1|py|pyc|rb|sh|vbs|wasm|wsf|zsh)\./i
const configurationName = /\.(?:cfg|conf|config|ini|json|jsonc|properties|toml|xml|yaml|yml)\./i
const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u
const secretText = /-----BEGIN [A-Z0-9 ]*(?:PRIVATE KEY|OPENSSH PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:github_pat_|gh[pousr]_|sk-(?:proj-|ant-)?|xox[baprs]-)[a-zA-Z0-9_-]{12,}/i
// Try each possible scheme run once, including runs with a prefix before their first letter.
const credentialUrl = /(?<![a-z0-9+.-])[0-9+.-]*[a-z][a-z0-9+.-]*:\/\/[^\s/:]+:[^\s/@]+@/i
const keyJoin = String.raw`[\p{Zs}\p{Pd}\t_.]*`
const keyStart = String.raw`(?<![a-z0-9])`
const assignment = String.raw`["'”’»›」』\x60]?\s*[:=]\s*`
const openingQuote = String.raw`(?:["'“‘«‹「『\x60]\s*)?`
const valueStart = String.raw`[^\s"'“”‘’«»‹›「」『』\x60,;，；]`
const fieldNames = [
  `(?:api|access|private|secret|signing)${keyJoin}keys?`,
  `access${keyJoin}key${keyJoin}(?:id|secret)`,
  `secret${keyJoin}access${keyJoin}keys?`,
  `(?:(?:access|refresh|session|auth|bearer|id|oauth|api|csrf)${keyJoin})?tokens?`,
  `(?:(?:client|api|app|application|consumer)${keyJoin})?secrets?`,
  `password(?:${keyJoin}hash)?|passwd|passphrase|credential`,
].join('|')
const chineseFieldNames = '密码|口令|密钥|令牌|凭据|私钥|认证凭证|访问凭证'
const ordinaryFieldNames = `tokenizer|token${keyJoin}count|secretary`
const credentialField = new RegExp(
  `(?:${keyStart}(?!(?:${ordinaryFieldNames})${assignment})(?:${fieldNames})|${chineseFieldNames})` +
  `[a-z0-9_"']*${assignment}${openingQuote}${valueStart}`, 'iu',
)
const authorizationHeader = new RegExp(
  `${keyStart}authorization${assignment}${openingQuote}` +
  String.raw`(?:(?:basic|bearer)\s*|(?:digest|negotiate|ntlm|dpop|oauth|aws4-hmac-sha256)\s+)` + openingQuote + valueStart,
  'iu',
)
const programHeader = /^(?:\s*#!|\s*<\?(?:php|xml)|\s*@echo\s+off\b|\s*#requires\b|\s*\[\s*[^\]\r\n]+\s*\]\r?\n\s*[\w.-]+\s*=)/i

export function containsSensitiveText(value) {
  const candidate = value.normalize('NFKC')
  return secretText.test(candidate) || credentialUrl.test(candidate) || credentialField.test(candidate) || authorizationHeader.test(candidate)
}

function validateText(text) {
  if (unsafeText.test(text) || containsSensitiveText(text) || programHeader.test(text.replace(/^\uFEFF/u, ''))) {
    throw new OperationError('文件含有不受支持的控制字符、程序标记或疑似凭据。')
  }
  return text
}

export function encodeText(content) {
  if (typeof content !== 'string' || content.length > MAX_TEXT_BYTES || !content.isWellFormed() ||
    Buffer.byteLength(content, 'utf8') > MAX_TEXT_BYTES) {
    throw new OperationError('待创建内容必须是 64 KiB 内的有效 UTF-8 文本。')
  }
  return Buffer.from(validateText(content), 'utf8')
}

export function prepareText({ action, target, workspace }, protectedRoots) {
  const root = exactPath(workspace)
  const file = exactPath(target)
  if (file === root || !within(file, root)) {
    throw new OperationError('文件必须位于当前工作区。')
  }
  if (protectedRoots.some((protectedRoot) => within(file, protectedRoot))) {
    throw new OperationError('文件位于受保护的目录。')
  }
  const parts = path.relative(root, file).split(path.sep)
  if (!extensions.has(path.extname(file).toLowerCase()) || parts.some((part) =>
    part.startsWith('.') || sensitiveName.test(part) || executableName.test(part) || configurationName.test(part))) {
    throw new OperationError('仅支持普通文档文本，敏感路径、程序和配置均受保护。')
  }
  const inspected = inspectPath(file, { missing: action === 'create' })
  const workspaceEntry = inspected.entries.find((entry) => entry.name === root)
  if (!workspaceEntry?.stat.isDirectory()) throw new OperationError('工作区无法核验。')
  if (action === 'create') {
    if (inspected.stat) throw new OperationError('目标已存在，创建操作不能覆盖。')
  } else if (!inspected.stat?.isFile() || inspected.stat.nlink !== 1n || inspected.stat.size > MAX_TEXT_BYTES) {
    throw new OperationError('目标必须是单链接、64 KiB 内的普通文本文件。')
  }
  return {
    action, target: file, workspace: root,
    effects: action === 'read' ? '读取一个 UTF-8 普通文本文件，最多 64 KiB。' : '独占新建一个 UTF-8 普通文本文件，最多 64 KiB。',
    lockKey: `file:${pathKey(file)}`,
    identity: inspected.entries.map(({ name, stat }) => [name,
      stat === inspected.stat && action === 'read' ? entryVersion(stat) : entryIdentity(stat)]),
    inspected,
  }
}

function verifyLocation(inspected, current, writing = false) {
  const previous = inspected.entries
  const expectedLength = writing ? previous.length + 1 : previous.length
  if (current.entries.length !== expectedLength || previous.some(({ name, stat }, index) =>
    name !== current.entries[index].name || !sameEntry(stat, current.entries[index].stat))) {
    throw new OperationError(changed)
  }
}

function withTarget({ target, inspected }, callback) {
  if (process.platform !== 'linux') return callback(target)
  const parent = inspected.stat ? inspected.entries.at(-2) : inspected.entries.at(-1)
  const descriptor = openSync(parent.name, readFlags | constants.O_DIRECTORY)
  try {
    if (!sameEntry(parent.stat, fstatSync(descriptor, { bigint: true }))) throw new OperationError(changed)
    const anchored = `/proc/self/fd/${descriptor}/${path.basename(target)}`
    return callback(anchored)
  } finally {
    closeSync(descriptor)
  }
}

function readText({ target, inspected }, anchored) {
  const descriptor = openSync(anchored, readFlags)
  try {
    const initial = fstatSync(descriptor, { bigint: true })
    const location = inspectPath(target)
    verifyLocation(inspected, location)
    if (!sameFileVersion(inspected.stat, initial) || !sameFileVersion(location.stat, initial)) {
      throw new OperationError(changed)
    }
    const bytes = Buffer.alloc(MAX_TEXT_BYTES + 1)
    let length = 0
    while (length < bytes.length) {
      const count = readSync(descriptor, bytes, length, bytes.length - length, length)
      if (count === 0) break
      length += count
    }
    const after = fstatSync(descriptor, { bigint: true })
    const current = inspectPath(target)
    verifyLocation(inspected, current)
    if (length > MAX_TEXT_BYTES || BigInt(length) !== initial.size || !sameFileVersion(initial, after) ||
      !sameFileVersion(current.stat, after)) throw new OperationError(changed)
    let text
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length))
    } catch {
      throw new OperationError('文件不是有效的 UTF-8 文本。')
    }
    return { status: 'ok', detail: '已读取文本。', text: validateText(text) }
  } finally {
    closeSync(descriptor)
  }
}

function createText({ target, inspected }, anchored, bytes) {
  const descriptor = openSync(anchored, 'wx', 0o600)
  let written = false
  try {
    const initial = fstatSync(descriptor, { bigint: true })
    const location = inspectPath(target)
    verifyLocation(inspected, location, true)
    if (!sameFileVersion(location.stat, initial) || initial.size !== 0n) throw new OperationError(changed)
    let offset = 0
    while (offset < bytes.length) {
      const count = writeSync(descriptor, bytes, offset, bytes.length - offset, offset)
      if (count === 0) throw new OperationError('写入中断。')
      offset += count
    }
    fsyncSync(descriptor)
    written = true
    const after = fstatSync(descriptor, { bigint: true })
    const current = inspectPath(target)
    verifyLocation(inspected, current, true)
    if (!sameEntry(initial, after) || !sameFileVersion(current.stat, after) || after.size !== BigInt(bytes.length)) {
      throw new OperationError(changed)
    }
    closeSync(descriptor)
    return { status: 'ok', detail: '已独占创建文本。' }
  } catch {
    try { closeSync(descriptor) } catch { /* The file may already exist. */ }
    return written
      ? { status: 'unknown', detail: '创建后的路径或文件状态无法核验。' }
      : { status: 'partial', detail: '已开始独占创建，文件可能为空或内容未完整写入。' }
  }
}

export function executeText(prepared, bytes) {
  return withTarget(prepared, (anchored) => prepared.action === 'read'
    ? readText(prepared, anchored)
    : createText(prepared, anchored, bytes))
}
