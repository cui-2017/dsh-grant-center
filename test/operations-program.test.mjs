import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { workspaceRoots } from '../lib/host.mjs'
import { makeOperations } from '../lib/operations.mjs'
import { executeProgram, parseProgramCatalog, programReceipt, verifyProgramBundle, verifyProgramUnchanged } from '../lib/op-program.mjs'
import { verifyInWorker } from '../lib/op-verify-worker.mjs'

function registration() {
  const data = new Map([
    ['runtime/python.exe', 'synthetic bytes that are never executable'],
    ['runtime/python313.dll', 'synthetic library bytes'],
    ['runtime/python313.zip', 'synthetic archive bytes'],
    ['runtime/python313._pth', 'python313.zip\n.\n# synthetic\n'],
    ['app/main.py', '# fixture only, never run\n'],
  ])
  const asset = (filename) => ({ path: filename, sha256: createHash('sha256').update(data.get(filename)).digest('hex') })
  const entry = {
    id: 'synthetic', label: '合成示例', effects: '读取合成样本并返回状态。',
    interpreter: asset('runtime/python.exe'), script: asset('app/main.py'),
    dependencies: ['runtime/python313.dll', 'runtime/python313.zip', 'runtime/python313._pth'].map(asset),
    fixedArgs: ['--synthetic'], timeoutMs: 3000,
  }
  return { entry, data, json: () => JSON.stringify({ version: 1, programs: [entry] }) }
}

function bundleFixture(t) {
  const temp = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'dsh-ops-program-fixture-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const { entry, data, json } = registration()
  const parent = path.join(temp, 'DshGrantCenter')
  mkdirSync(parent)
  const filename = path.join(parent, 'programs.json')
  writeFileSync(filename, json())
  const root = path.join(parent, 'programs', entry.id)
  for (const [asset, bytes] of data) {
    const name = path.join(root, ...asset.split('/'))
    mkdirSync(path.dirname(name), { recursive: true })
    writeFileSync(name, bytes)
  }
  return { filename, root, entry, data, temp }
}

test('default empty catalog and exact IDs only, including task requests', async () => {
  const operations = makeOperations()
  assert.deepEqual(await operations.programs(), [])
  for (const target of ['synthetic', 'python.exe app/main.py', 'SYNTHETIC', '../../synthetic']) {
    await assert.rejects(operations.prepare({ action: 'program', target, workspace: null }))
  }
  await assert.rejects(operations.prepare({ action: 'program', target: 'synthetic', workspace: null, args: [] }),
    /不受支持的字段/)
})

test('registration validates fixed format, one approved interpreter and bounded arguments', () => {
  const { entry, json } = registration()
  assert.deepEqual(parseProgramCatalog(json()), [entry])
  assert.throws(() => parseProgramCatalog(JSON.stringify({ version: 1, programs: [entry, entry] })))
  entry.fixedArgs = ['--one argument from a free string']
  assert.throws(() => parseProgramCatalog(json()))
  entry.fixedArgs = []
  entry.interpreter.path = 'runtime/powershell.exe'
  assert.throws(() => parseProgramCatalog(json()))
  entry.interpreter.path = 'runtime/python.exe'
  entry.script.path = 'app/../../another.py'
  assert.throws(() => parseProgramCatalog(json()))
  entry.script.path = 'app/main.py'
})

test('program labels and effects reject credential-like fields before displaying unmodified ordinary text', () => {
  const { entry, json } = registration()
  const samples = ['password=not-a-real-password', 'access_token：SAMPLE-VALUE', 'access_token＝测试',
    'refresh_token：xy', 'API_key：z', 'Authorization：Bearer SAMPLE', 'client_secret：sample',
    'ａｃｃｅｓｓ＿ｔｏｋｅｎ：sample', '“access_token”：SAMPLE', '凭据：SAMPLE', '引文“API—key”：甲',
    'API密钥＝SAMPLE', 'API令牌：SAMPLE', '服务A密码：SHOULD-NOT', 'AccessKeySecret：SAMPLE', 'password_hash=x',
    'Access-Key-ID：fixture', 'access key id：fixture', 'Access Key Secret: z', 'Access-Key-Secret=x']
  for (const field of ['label', 'effects']) {
    const original = entry[field]
    for (const sample of samples) {
      entry[field] = sample
      assert.throws(() => parseProgramCatalog(json()), undefined, `${field}: ${sample}`)
    }
    entry[field] = original
  }
  entry.label = 'ＡＰＩ说明：合成示例，tokenizer：BPE'
  entry.effects = 'Authorization: pending，tokenCount：120，secretary：example'
  assert.deepEqual(parseProgramCatalog(json()), [entry])
})

test('a synthetic bundle binds interpreter, script, dependency bytes and complete inventory', (t) => {
  const { filename, root, entry, data } = bundleFixture(t)
  const catalog = { filename, stat: statSync(filename, { bigint: true }) }
  assert.deepEqual(verifyProgramBundle(catalog, entry).args, ['--synthetic'])
  const runtimeFile = path.join(root, 'runtime', 'python313.zip')
  writeFileSync(runtimeFile, 'altered synthetic bytes')
  assert.throws(() => verifyProgramBundle(catalog, entry))
  writeFileSync(runtimeFile, data.get('runtime/python313.zip'))
  writeFileSync(path.join(root, 'runtime', 'extra.dll'), 'unregistered synthetic bytes')
  assert.throws(() => verifyProgramBundle(catalog, entry))
})

test('worker refuses concurrent verification and hands back a recheckable snapshot', async (t) => {
  const { filename, root, entry, temp } = bundleFixture(t)
  const input = { filename, target: entry.id, workspace: null, systemRoot: temp }
  const first = verifyInWorker(input)
  await assert.rejects(verifyInWorker(input), /未排队/)
  const verified = await first
  assert.equal(verified.target, entry.id)
  assert.doesNotThrow(() => verifyProgramUnchanged(verified, filename, temp))
  writeFileSync(path.join(root, 'app', 'unexpected.txt'), 'synthetic extra asset')
  assert.throws(() => verifyProgramUnchanged(verified, filename, temp), /执行条件已变化/)
  await assert.rejects(verifyInWorker(input), /无法核验/)
  const cancelled = new AbortController()
  cancelled.abort()
  await assert.rejects(verifyInWorker(input, cancelled.signal), /已取消/)
})

test('program authorization rechecks dependency and workspace drift before any spawn', { skip: process.platform !== 'win32' }, async (t) => {
  const { filename, root, entry, data, temp } = bundleFixture(t)
  const syntheticTemp = path.join(temp, 'isolated-temp')
  mkdirSync(syntheticTemp)
  const saved = new Map(['LOCALAPPDATA', 'TEMP', 'TMP', 'SystemRoot'].map((key) => [key, process.env[key]]))
  Object.assign(process.env, { LOCALAPPDATA: temp, TEMP: syntheticTemp, TMP: syntheticTemp, SystemRoot: syntheticTemp })
  try {
    let knownRoots = []
    const operations = makeOperations({ catalogFile: filename, getWorkspaces: () => knownRoots })
    const request = { action: 'program', target: entry.id, workspace: null }
    const preview = await operations.prepare(request)
    const dependency = path.join(root, 'runtime', 'python313.zip')
    let approvalCalls = 0
    const edited = await operations.execute(preview, { beforeEffect: async () => {
      approvalCalls++
      writeFileSync(dependency, 'mutated synthetic dependency')
    } })
    assert.equal(approvalCalls, 1)
    assert.equal(edited.status, 'failed')
    assert.match(edited.detail, /执行条件已变化/)
    writeFileSync(dependency, data.get('runtime/python313.zip'))
    const current = await operations.prepare(request)
    const controller = new AbortController()
    const aborted = await operations.execute(current, {
      signal: controller.signal, beforeEffect: async () => controller.abort(),
    })
    assert.equal(aborted.status, 'failed')
    assert.match(aborted.detail, /授权不可用/)
    const overlap = await operations.execute(current, {
      beforeEffect: async () => { knownRoots = [path.dirname(filename)] },
    })
    assert.equal(overlap.status, 'failed')
    assert.match(overlap.detail, /无法核验/)
    for (const overlappingRoot of [path.dirname(filename), temp, root]) {
      knownRoots = [overlappingRoot]
      await assert.rejects(operations.programs(), /无法核验/)
      await assert.rejects(operations.prepare(request), /无法核验/)
    }
    knownRoots = [syntheticTemp]
    assert.equal((await operations.programs())[0].id, entry.id)
    assert.deepEqual(await operations.prepare(request), current)

    await t.test('global sandbox directories exclude program bundles even without any open agents',async () => {
      const ctx = {
        agents: { list: () => [] }, workspaceRegistry: { list: () => [] },
        sandboxPolicy: { workspaceRoot: syntheticTemp },
      }
      const guarded = makeOperations({ catalogFile: filename, getWorkspaces: () => workspaceRoots(ctx) })
      assert.equal((await guarded.programs())[0].id, entry.id)
      assert.deepEqual(await guarded.prepare(request), current)
      for (const policy of [{ workspaceRoot: temp }, {
        workspaceRoot: syntheticTemp, additionalWritableRoots: [syntheticTemp, path.dirname(filename)],
      }]) {
        ctx.sandboxPolicy = policy
        await assert.rejects(guarded.programs(), /无法核验/)
        await assert.rejects(guarded.prepare(request), /无法核验/)
      }
    })
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test('process receipt only reveals the reviewed status enum', () => {
  const receipt = (text) => programReceipt(Buffer.from(text))
  assert.equal(receipt('{"status":"ok"}\r\n').status, 'ok')
  assert.equal(receipt('{"status":"no_change"}').status, 'ok')
  assert.equal(receipt('{"status":"failed"}').status, 'failed')
  assert.equal(receipt('{"status":"partial"}').status, 'partial')
  for (const raw of ['{"status":"credential-fixture"}', '{"status":"ok","text":"invalid-output-fixture"}',
    '{"status":"ok","status":"ok"}', 'fabricated external log\n{"status":"ok"}', ' '.repeat(1024) + '{"status":"ok"}']) {
    assert.equal(receipt(raw).status, 'unknown')
    assert.doesNotMatch(JSON.stringify(receipt(raw)), /fixture/)
  }
})

test('only a known pre-start failure is failed, and uncertain startup is unknown', async () => {
  const { entry } = registration()
  const bundle = {
    interpreter: 'synthetic', script: 'synthetic', root: 'synthetic', systemRoot: 'synthetic',
    args: entry.fixedArgs, timeoutMs: entry.timeoutMs,
  }
  const syncError = await executeProgram({ bundle }, undefined, () => { throw new Error('private fixture') })
  assert.equal(syncError.status, 'unknown')
  assert.doesNotMatch(JSON.stringify(syncError), /private fixture/)

  function childError(code, pid) {
    return () => {
      const child = Object.assign(new EventEmitter(), {
        pid, stdout: new PassThrough(), kill() {}, unref() {},
      })
      queueMicrotask(() => child.emit('error', Object.assign(new Error('private fixture'), { code })))
      return child
    }
  }
  assert.equal((await executeProgram({ bundle }, undefined, childError('ENOENT'))).status, 'failed')
  assert.equal((await executeProgram({ bundle }, undefined, childError('EIO'))).status, 'unknown')
  assert.equal((await executeProgram({ bundle }, undefined, childError('ENOENT', 123))).status, 'unknown')
  const abort = new AbortController()
  const result = await executeProgram({ bundle }, abort.signal, () => {
    abort.abort()
    return Object.assign(new EventEmitter(), { stdout: new PassThrough(), kill() {}, unref() {} })
  })
  assert.equal(result.status, 'unknown')
})
