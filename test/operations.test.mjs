import assert from 'node:assert/strict'
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync,
  utimesSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { makeOperations } from '../lib/operations.mjs'
import { containsSensitiveText, MAX_TEXT_BYTES } from '../lib/op-text.mjs'

function fixture(t) {
  const root = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'dsh-ops-fixture-'))
  const workspace = path.join(root, 'workspace')
  mkdirSync(workspace)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, workspace }
}

const authorize = async () => {}

test('withholds credential-like fields on read and before authorizing writes', async (t) => {
  const { workspace } = fixture(t)
  const operations = makeOperations()
  const source = path.join(workspace, 'report.txt')
  const target = path.join(workspace, 'new-report.txt')
  const createPlan = await operations.prepare({ workspace, action: 'create', target })
  const fields = ['密码', '口令', '令牌', '密钥', '凭据', 'token', 'access_token', 'refresh-token', 'API key', 'password']
  const samples = fields.flatMap(field => ['=', ':', '：', '＝'].map(separator => `${field}${separator}SAMPLE-VALUE`))
  samples.push('access_token＝测试', 'refresh_token：xy', 'API_key：z', 'Authorization：Bearer SAMPLE',
    '“Authorization”：Basic a', 'Proxy-Authorization: DPoP x', 'client_secret：sample', 'ａｃｃｅｓｓ＿ｔｏｋｅｎ：sample',
    '“access_token”：SAMPLE', '凭据：SAMPLE', '示例accessToken＝“Ｘ”', '示例密码：甲', 'API—key: z',
    'AWS.Secret Access Key=U', '“clientSecret” = “x”', '`refresh-token`: `z`', '私钥=甲',
    'API密钥＝SAMPLE', 'API令牌：SAMPLE', '服务A密码：SHOULD-NOT', 'AccessKeySecret：SAMPLE',
    'Access-Key-ID：fixture', 'access key id：fixture', 'Access Key Secret: z', 'Access-Key-Secret=x',
    'password_hash=x', 'secret_value=x', 'access_token_value=x', 'api_key_label=x', 'credentialKey=x',
    'app+https://a:b@example.invalid', '123.+-https://a:b@example.invalid')
  for (const content of samples) {
    writeFileSync(source, content)
    const readPlan = await operations.prepare({ workspace, action: 'read', target: source })
    const read = await operations.execute(readPlan, { beforeEffect: authorize })
    assert.equal(read.status, 'failed', content)
    assert.equal(read.text, undefined)
    assert.doesNotMatch(read.detail, /SAMPLE/)
    let authorized = false
    const write = await operations.execute(createPlan, {
      content, beforeEffect: async () => { authorized = true },
    })
    assert.equal(write.status, 'failed', content)
    assert.equal(authorized, false)
    assert.equal(existsSync(target), false)
    assert.doesNotMatch(write.detail, /SAMPLE/)
  }
})

test('ordinary text plans are stable and omit contents', async (t) => {
  const { workspace } = fixture(t)
  const target = path.join(workspace, '普通文档.md')
  const operations = makeOperations()
  const content = '普通说明：合成样本文字。\n第二行＝合成样本。\r\nＡＰＩ说明：公开信息。\nToken status: pending\nAuthorization: pending\n' +
    'tokenizer：BPE\ntokenCount：120\nsecretary：example\n'
  const plan = await operations.prepare({ action: 'create', target, workspace })
  assert.deepEqual(plan, await operations.prepare({ action: 'create', target, workspace }))
  assert.equal(existsSync(target), false)
  assert.deepEqual(Object.keys(plan).sort(), ['action', 'effects', 'lockKey', 'stamp', 'target', 'workspace'])
  assert.equal((await operations.execute(plan, { content })).status, 'failed')
  let approvals = 0
  const altered = await operations.execute({ ...plan, effects: 'altered fixture' }, {
    content, beforeEffect: async () => { approvals++ },
  })
  assert.equal(altered.status, 'failed')
  assert.equal(approvals, 0)
  const result = await operations.execute(JSON.parse(JSON.stringify(plan)), {
    content, beforeEffect: async () => { approvals++ },
  })
  assert.equal(result.status, 'ok', result.detail)
  assert.equal(approvals, 1)
  assert.equal(readFileSync(target, 'utf8'), content)
  assert.equal((await operations.execute(plan, { content, beforeEffect: authorize })).status, 'failed')
  await assert.rejects(operations.prepare({ action: 'create', target, workspace }))
  const read = await operations.prepare({ action: 'read', target, workspace })
  assert.equal(read.lockKey, plan.lockKey)
  assert.equal(JSON.stringify(read).includes(content), false)
  assert.deepEqual(await operations.execute(read, { beforeEffect: authorize }), {
    status: 'ok', detail: '已读取文本。', text: content,
  })
})

test('credential URL detection completes promptly on a full-size text with long scheme-like runs', () => {
  const ordinary = 'a'.repeat(MAX_TEXT_BYTES)
  const started = performance.now()
  assert.equal(containsSensitiveText(ordinary), false)
  assert.equal(containsSensitiveText(`1${ordinary.slice(2)}.`), false)
  assert(performance.now() - started < 1500)
})

test('rejects noncanonical, outside, protected, program, and sensitive paths', async (t) => {
  const { root, workspace } = fixture(t)
  const protectedRoot = path.join(workspace, 'protected')
  mkdirSync(protectedRoot)
  const operations = makeOperations({ protectedRoots: [protectedRoot] })
  const candidates = [path.join(root, 'outside.txt'), path.join(protectedRoot, 'document.txt'),
    workspace + path.sep + '..' + path.sep + 'outside.txt', workspace + path.sep + '.' + path.sep + 'alias.md',
    workspace + path.sep + path.sep + 'alias.md', path.join(workspace, 'document.txt:stream'),
    path.join(workspace, 'NUL.txt'), path.join(workspace, 'NUL .txt'), path.join(workspace, 'document.txt '),
    path.join(workspace, 'DOCUME~1.TXT'),
    path.join(workspace, 'script.py'), path.join(workspace, 'script.ps1.txt'), path.join(workspace, 'settings.txt'),
    path.join(workspace, '.env.txt'), path.join(workspace, 'credential notes.md'), path.join(workspace, 'app.json.txt'),
    path.join(workspace, 'AGENTS.md'), path.join(workspace, '个人档案.txt')]
  for (const target of candidates) {
    await assert.rejects(operations.prepare({ action: 'create', target, workspace }), undefined, target)
  }
  const unprotected = path.join(workspace, 'protected-sibling.txt')
  assert.equal((await operations.prepare({ action: 'create', target: unprotected, workspace })).target, unprotected)
})

test('refuses junctions or symlink ancestors and hardlinked files', async (t) => {
  const { root, workspace } = fixture(t)
  const outside = path.join(root, 'outside')
  const redirect = path.join(workspace, 'redirect')
  mkdirSync(outside)
  symlinkSync(outside, redirect, process.platform === 'win32' ? 'junction' : 'dir')
  const original = path.join(outside, 'document.txt')
  writeFileSync(original, 'fabricated text')
  const hardlink = path.join(workspace, 'document.txt')
  linkSync(original, hardlink)
  const operations = makeOperations()
  for (const target of [path.join(redirect, 'document.txt'), hardlink]) {
    await assert.rejects(operations.prepare({ action: 'read', target, workspace }))
  }
  await assert.rejects(operations.prepare({ action: 'create', target: path.join(redirect, 'new.txt'), workspace }))
})

test('rechecks path and authorization after the callback and will not overwrite', async (t) => {
  const { root, workspace } = fixture(t)
  const directory = path.join(workspace, 'drafts')
  const outside = path.join(root, 'outside')
  mkdirSync(directory)
  mkdirSync(outside)
  const operations = makeOperations()
  const target = path.join(directory, 'new.txt')
  const plan = await operations.prepare({ action: 'create', target, workspace })
  const revoked = await operations.execute(plan, {
    content: 'fabricated', beforeEffect: async () => { throw new Error('fixture-private-error') },
  })
  assert.equal(revoked.status, 'failed')
  assert.doesNotMatch(JSON.stringify(revoked), /fixture-private-error/)
  assert.equal(existsSync(target), false)
  const occupied = await operations.execute(plan, {
    content: 'other text', beforeEffect: async () => { writeFileSync(target, 'fabricated existing file') },
  })
  assert.equal(occupied.status, 'failed')
  assert.equal(readFileSync(target, 'utf8'), 'fabricated existing file')
  const read = await operations.prepare({ action: 'read', target, workspace })
  const readAfterReplace = await operations.execute(read, {
    beforeEffect: async () => {
      renameSync(target, path.join(directory, 'previous.txt'))
      writeFileSync(target, 'fabricated replacement')
    },
  })
  assert.equal(readAfterReplace.status, 'failed')
  assert.equal(readAfterReplace.text, undefined)
  const newTarget = path.join(directory, 'another.txt')
  const linked = await operations.prepare({ action: 'create', target: newTarget, workspace })
  const redirected = await operations.execute(linked, {
    content: 'fabricated', beforeEffect: async () => {
      renameSync(directory, path.join(workspace, 'previous-drafts'))
      symlinkSync(outside, directory, process.platform === 'win32' ? 'junction' : 'dir')
    },
  })
  assert.equal(redirected.status, 'failed')
  assert.equal(existsSync(path.join(outside, 'another.txt')), false)
})

test('same-inode read edits invalidate the preview, including same-size edits with restored mtime', async (t) => {
  const { workspace } = fixture(t)
  const target = path.join(workspace, 'draft.txt')
  const operations = makeOperations()
  const request = { action: 'read', target, workspace }
  const time = 1_000_000_000
  writeFileSync(target, 'old fixture')
  utimesSync(target, time, time)
  const preview = await operations.prepare(request)
  const prior = statSync(target, { bigint: true })
  writeFileSync(target, 'new fixture')
  utimesSync(target, time, time)
  const edited = statSync(target, { bigint: true })
  assert.equal(edited.ino, prior.ino)
  assert.equal(edited.size, prior.size)
  assert.equal(edited.mtimeNs, prior.mtimeNs)
  const updated = await operations.prepare(request)
  assert.notEqual(updated.stamp, preview.stamp)
  let authorized = false
  const stale = await operations.execute(preview, { beforeEffect: async () => { authorized = true } })
  assert.equal(authorized, false)
  assert.equal(stale.status, 'failed')
  assert.equal(stale.text, undefined)
  const drifted = await operations.execute(updated, {
    beforeEffect: async () => { writeFileSync(target, 'late fixture') },
  })
  assert.equal(drifted.status, 'failed')
  assert.equal(drifted.text, undefined)
})

test('bounds text and withholds binary, malformed UTF-8 and likely credentials', async (t) => {
  const { workspace } = fixture(t)
  const operations = makeOperations()
  const target = path.join(workspace, 'sample.txt')
  const createPlan = await operations.prepare({ action: 'create', target, workspace })
  const contentSamples = ['a'.repeat(65537), '合'.repeat(22000), 'a\0b', '\ud800', 'password=not-a-real-password',
    '#!/synthetic/interpreter\nsample']
  for (const content of contentSamples) {
    const result = await operations.execute(createPlan, { content, beforeEffect: assert.fail })
    assert.equal(result.status, 'failed')
    assert.equal(existsSync(target), false)
  }
  const controller = new AbortController()
  const aborted = await operations.execute(createPlan, {
    content: 'fabricated', signal: controller.signal, beforeEffect: async () => controller.abort(),
  })
  assert.equal(aborted.status, 'failed')
  assert.equal(existsSync(target), false)
  for (const bytes of [Buffer.from([0xc0, 0xaf]), Buffer.from('a\0b'), Buffer.from(contentSamples[4])]) {
    writeFileSync(target, bytes)
    const read = await operations.prepare({ action: 'read', target, workspace })
    assert.deepEqual((await operations.execute(read, { beforeEffect: authorize })).status, 'failed')
  }
  writeFileSync(target, 'a'.repeat(65537))
  await assert.rejects(operations.prepare({ action: 'read', target, workspace }))
})
