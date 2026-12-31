import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');
const start = source.indexOf('    function bounded(');
const end = source.indexOf('    function button', start);
assert.ok(start >= 0 && end > start);
// Load the input, response, and state functions without mounting React or DSH.
const { bounded, reviewText, isAbsoluteFile, acceptPayload, approvalDraft, matchesDraft, proposalKey, controller,
  request, commandNotice, scopedView, noticeFor, visibleIntersection, displayPayload, recordDisplayAttempt, fileTargets, targetFields,
  grantGroups, briefReason, receiptNeedsAttention, remainingGrantUses, selectedProposalRows, actionSummary } = runInNewContext(
  `${source.slice(start, end)}\n({ bounded, reviewText, isAbsoluteFile, acceptPayload, approvalDraft, matchesDraft, proposalKey,
    controller, request, commandNotice, scopedView, noticeFor, visibleIntersection, displayPayload, recordDisplayAttempt, fileTargets,
    targetFields, grantGroups, briefReason, receiptNeedsAttention, remainingGrantUses, selectedProposalRows, actionSummary });`,
  { AbortController, timeoutMs: 10_000, pollMs: 12_000, maxRequestRows: 12, maxReviewText: 200 },
);

test('the lazy factory targets only the two additive conversation slots', () => {
  assert.match(source, /window\.__ModuleLoader__\.load\(/);
  assert.match(source, /id: '@cui-2017\/dsh-grant-center'/);
  assert.deepEqual([...source.matchAll(/require\('([^']+)'\)/g)].map(match => match[1]), ['react']);
  assert.match(source, /conversation\.session\.header\.utilities/);
  assert.match(source, /conversation\.input\.dock/);
  assert.match(source, /event\.nativeEvent\?\.isTrusted !== true/);
  assert.match(source, /grantId: \['授权编号', 'Grant ID'\]/);
  assert.doesNotMatch(source, /\b(?:console\.(?:log|warn|error|debug)|localStorage|sessionStorage|credentials\.get)\b/);
});

test('approval preserves exact IDs and only accepts narrowing', () => {
  const proposal = { id: 'proposal', revision: 4, rows: [{ id: 'a' }, { id: 'A' }], minutes: 60, uses: 5, shared: true };
  assert.deepEqual(structuredClone(acceptPayload(proposal, ['A'], '30', '2')), {
    op: 'accept', id: 'proposal', revision: 4, selected: ['A'], minutes: 30, uses: 2,
  });
  for (const selected of [[], ['A', 'A'], ['A', 'missing']]) {
    assert.equal(acceptPayload(proposal, selected, 30, 2), null);
  }
  assert.equal(acceptPayload(proposal, ['a'], 61, 1), null);
  assert.equal(acceptPayload(proposal, ['a'], 60, 6), null);
  assert.equal(bounded('1e2', 100), null);
  assert.equal(bounded('10080', 10080), 10080);
});

test('proposal summaries follow the narrowed selection, including an empty selection', () => {
  const proposal = { id: 'proposal', revision: 1, minutes: 30, uses: 1,
    rows: [{ id: 'read', action: 'read' }, { id: 'create', action: 'create' }] };
  const chosen = selectedProposalRows(proposal, ['create']);
  assert.equal(chosen.length, 1);
  assert.deepEqual(Array.from(actionSummary(chosen)), ['createShort']);
  assert.deepEqual(Array.from(actionSummary(selectedProposalRows(proposal, []))), []);
  assert.equal(acceptPayload(proposal, [], 30, 1), null);
  assert.match(source, /summaryActions = chosen\.length \? actionSummary\(chosen\).*t\('noSelectedTargets'\)/);
  assert.match(source, /t\('proposal'\), ' · ', t\('selected', \{ count: chosen\.length, max: proposal\.rows\.length \}\)/);
});

test('manual file requests require path input to be absolute', () => {
  assert.equal(isAbsoluteFile('C:\\synthetic\\note.txt'), true);
  assert.equal(isAbsoluteFile('/synthetic/note.txt'), true);
  assert.equal(isAbsoluteFile('C:note.txt'), false);
  assert.equal(isAbsoluteFile('synthetic/note.txt'), false);
  assert.equal(isAbsoluteFile('/synthetic/'), false);
  assert.equal(isAbsoluteFile('/file.txt\n/other.txt'), false);
});

test('manual file requests preserve exact targets and limit every target–subject pair', () => {
  const input = 'C:\\synthetic\\first file.txt\r\n\r\n/synthetic/第二.txt';
  const { paths, error } = fileTargets(input);
  assert.equal(error, undefined);
  assert.deepEqual(Array.from(paths), ['C:\\synthetic\\first file.txt', '/synthetic/第二.txt']);
  assert.deepEqual(structuredClone(targetFields(paths, 6)), { targets: Array.from(paths) });
  assert.equal(targetFields(paths, 7), null);
  assert.equal(targetFields(paths, 0), null);
  assert.equal(targetFields([], 1), null);
  assert.deepEqual(structuredClone(targetFields(['/synthetic/one.txt'], 12)), { target: '/synthetic/one.txt' });
  assert.equal(targetFields(['/synthetic/one.txt'], 13), null);
  const twelve = Array.from({ length: 12 }, (_, index) => `/synthetic/file ${index}.txt`);
  assert.deepEqual(structuredClone(targetFields(fileTargets(twelve.join('\n')).paths, 1)), { targets: twelve });
  assert.equal(fileTargets([...twelve, '/synthetic/extra.txt'].join('\n')).error, 'requestLimit');
  assert.equal(fileTargets('/synthetic/one.txt\n/synthetic/one.txt').error, 'duplicatePaths');
  for (const invalid of ['/valid.txt\nnot-absolute.txt', '/trailing.txt ', '/a\u200b.txt', `/${'x'.repeat(2048)}`]) {
    assert.equal(fileTargets(invalid).error, 'pathError');
  }
});

test('grant batches stay scoped, keep stable keys across refreshes, and count a shared pool once', () => {
  const base = { id: 'one', group: 'batch', status: 'active', revision: 1, remaining: 5, shared: true, expires: 300,
    action: 'read', scope: 'session', subject: 'first', groupReason: 'Batch reason', created: 70, reason: 'Private row history' };
  const grants = [base,
    { ...base, id: 'two', action: 'create', subject: 'other' },
    { ...base, id: 'three', status: 'paused' },
    { ...base, id: 'four', group: 'independent', status: 'active', shared: false, remaining: 2, groupReason: undefined, created: 80 },
    { ...base, id: 'five', group: 'independent', status: 'active', shared: false, remaining: 3, groupReason: undefined, created: 80 },
    { ...base, id: 'six', group: 'independent', status: 'expired', shared: false, remaining: 9, groupReason: undefined, created: 80 },
    { ...base, id: 'batch', group: undefined, status: 'revoked', groupReason: 'Unattributed', created: undefined },
    { ...base, id: 'legacy', group: undefined, status: 'active', expires: 100, remaining: 5, created: undefined }];
  const view = { grants, waiting: 0, proposals: [], recent: [], sessions: [], tasks: [], programs: [] };
  const current = scopedView('current', 'first', view);
  const all = scopedView('all', 'first', view);
  const batches = grantGroups('current', 'first', current.grants, 100);
  const [independent, shared, legacy1, legacy2] = batches;
  assert.equal(batches.length, 4);
  assert.equal(independent.rows.length, 3);
  assert.equal(independent.created, 80);
  assert.equal(independent.available, 2);
  assert.equal(independent.remaining, 5);
  assert.equal(independent.reason, null);
  assert.equal(shared.rows.length, 2);
  assert.equal(shared.available, 1);
  assert.equal(shared.remaining, 0);
  assert.equal(shared.sharedRemaining, 5);
  assert.equal(shared.reason, 'Batch reason');
  assert.equal(grantGroups('all', 'first', all.grants, 100)[1].sharedRemaining, 5);
  assert.deepEqual(Array.from(grantGroups('all', 'first', all.grants, 100)[1].actions), ['readShort', 'createShort']);
  assert.equal(legacy1.reason, null);
  assert.equal(legacy1.available, 0);
  assert.equal(legacy2.available, 0);
  assert.equal(legacy2.sharedRemaining, 0);
  assert.notEqual(legacy1.key, legacy2.key);
  assert.notEqual(legacy1.key, shared.key);
  assert.notEqual(shared.key, grantGroups('all', 'first', all.grants, 100)[1].key);
  assert.notEqual(shared.key, grantGroups('current', 'other', current.grants, 100)[1].key);
  const refreshed = grantGroups('current', 'first', current.grants.map(grant => ({ ...grant, revision: 2 })), 100);
  assert.equal(refreshed[1].key, shared.key);
  const conflict = grantGroups('all', 'first', [base, { ...base, id: 'unrelated', groupReason: 'Different reason' }], 100);
  assert.equal(conflict[0].reason, null);
  assert.equal(briefReason('line one\nline two'), 'line one line two');
  assert.equal(briefReason('😀'.repeat(80)), `${'😀'.repeat(72)}…`);
});

test('approval details stay explicit and urgent receipts stay visible', () => {
  for (const status of ['partial', 'failed', 'unknown', 'refused', 'invalid']) assert(receiptNeedsAttention({ status }));
  for (const status of ['accepted', 'ok', 'covered']) assert.equal(receiptNeedsAttention({ status }), false);
  assert.match(source, /revealLatest: true/);
  assert.match(source, /defaultExpanded: revealLatest && index === 0/);
  assert.match(source, /if \(expanded && card\.current && reportDisplayed/);
  assert.match(source, /expanded && h\('div', \{ ref: card, id: detailId/);
  assert.match(source, /key: batch\.key, batch, expanded: expandedBatches\.has\(batch\.key\)/);
  assert.match(source, /attention\.length > 0 && renderRows\(attention, true\)/);
  assert.match(source, /value === 'current' && currentWaiting > 0/);
  assert.match(source, /count: \['有效授权 \{count\}', '\{count\} active grants'\]/);
});

test('batch references distinguish matching entries and the cross-session label requires host confirmation', () => {
  const create = { scope: 'session', subject: 'owner', action: 'create', status: 'active', expires: 200, remaining: 4, shared: true, created: 70 };
  const grants = [
    { ...create, id: 'first', group: 'abc1def0-e004-4b48-8b06-17ae603bc621', crossSessionShared: true },
    { ...create, id: 'second', group: 'abc1def1-e004-4b48-8b06-17ae603bc621' },
    { ...create, id: 'third', group: 'abc1def2-e004-4b48-8b06-17ae603bc621', crossSessionShared: 'true' },
    { ...create, id: 'fourth', group: 'abc1def3-e004-4b48-8b06-17ae603bc621', shared: false, crossSessionShared: true },
    { ...create, id: 'deadbeef-private-legacy-id', crossSessionShared: true },
    { ...create, id: 'excluded-other', group: 'abc1def0-e004-4b48-8b06-17ae603bc621', subject: 'other', crossSessionShared: true },
  ];
  const view = { grants, waiting: 0, proposals: [], recent: [], sessions: [], tasks: [], programs: [] };
  const current = scopedView('current', 'owner', view);
  const batches = grantGroups('current', 'owner', current.grants, 100);
  assert.deepEqual(Array.from(batches, batch => batch.shortRef), ['abc1def0', 'abc1def1', 'abc1def2', 'abc1def3', undefined]);
  assert.deepEqual(Array.from(batches, batch => batch.crossSessionShared), [true, false, false, false, false]);
  assert.doesNotMatch(JSON.stringify(batches[0]), /excluded-other/);
  const task = { ...grants[0], id: 'task-grant', subject: 'task', scope: 'task' };
  const tasks = scopedView('tasks', 'owner', { ...view, grants: [task] });
  assert.equal(grantGroups('tasks', 'owner', tasks.grants, 100)[0].crossSessionShared, false);
  assert.match(source, /shortRef && h\('span', \{ className: 'dgc-muted' \}, t\('batchRef', \{ ref: shortRef \}\)\)/);
  assert.match(source, /if \(crossSessionShared\) metadata\.push\(t\('crossSessionShared'\)\)/);
  assert.match(source, /\.dgc-batch-title \{ display: flex; flex-wrap: wrap/);
});

test('one-shot file creation limits usable counts without hiding repeatable read budgets', () => {
  const now = 100;
  const create = { group: 'batch', action: 'create', status: 'active', expires: 200, remaining: 4, shared: false };
  const targets = ['first', 'second', 'third'].map(id => ({ ...create, id }));
  const aggregate = rows => grantGroups('current', 'owner', rows, now)[0];
  assert.equal(aggregate(targets).remaining, 3);
  assert.equal(aggregate([...targets, { ...create, id: 'read', action: 'read' }]).remaining, 7);
  const shared = targets.map(target => ({ ...target, shared: true }));
  assert.equal(aggregate(shared).sharedRemaining, 3);
  assert.equal(aggregate(shared.map(target => ({ ...target, remaining: 2 }))).sharedRemaining, 2);
  assert.equal(aggregate([{ ...shared[0], status: 'spent' }, { ...shared[1], status: 'paused' }, shared[2]]).sharedRemaining, 1);
  assert.equal(aggregate([...shared, { ...shared[0], id: 'read', action: 'read' }]).sharedRemaining, 4);
  assert.equal(remainingGrantUses({ ...create, action: 'read' }, now), 4);
  assert.equal(remainingGrantUses(create, now), 1);
  assert.equal(remainingGrantUses(shared[0], now), 1);
  for (const status of ['spent', 'revoked', 'expired', 'invalid']) {
    assert.equal(remainingGrantUses({ ...create, status, remaining: 3 }, now), null);
  }
  assert.equal(remainingGrantUses({ ...create, expires: now }, now), null);
  assert.equal(remainingGrantUses({ ...create, remaining: 0 }, now), null);
  assert.match(source, /remaining !== null && ` · \$\{t\(useLabel/);
  assert.match(source, /dgc-batch-title/);
  assert.match(source, /expanded && h\('div', \{ id: detailId[\s\S]*?t\('registeredAt'/);
});

test('proposal and feedback text preserves ordinary line breaks within the Host limit', () => {
  assert.match(source, /const maxReviewText = 200;/);
  assert.match(source, /maxLength: maxReviewText/);
  assert.equal(reviewText('  第一行\r\n第二行  ', 200), '第一行\n第二行');
  assert.equal(reviewText('一'.repeat(200), 200), '一'.repeat(200));
  assert.equal(reviewText('一'.repeat(201), 200), null);
  assert.equal(reviewText('😃'.repeat(101), 200), null);
  assert.equal(reviewText('\n ', 200), null);
  assert.equal(reviewText('字段\t内容', 200), '字段\t内容');
  assert.equal(reviewText('字段\u0000内容', 200), null);
  assert.equal(reviewText('字段\u200b内容', 200), null);
});

test('request uses one same-origin relative JSON POST with the supplied tab and token', async () => {
  const body = { op: 'dismiss', id: 'proposal', revision: 4, sessionId: 'session', tab: 'all', token: randomUUID() };
  const view = { token: randomUUID(), revision: 5, active: 1, waiting: 0, grants: [], proposals: [], recent: [], sessions: [], tasks: [], programs: [] };
  const signal = new AbortController().signal;
  let calls = 0;
  const response = await request((url, options) => {
    calls += 1;
    assert.equal(url, 'dsh-grant-center/v1');
    for (const [page, expected] of [
      ['https://mock.invalid/ui/', 'https://mock.invalid/ui/dsh-grant-center/v1'],
      ['http://192.0.2.42:3070/ui/?session=synthetic', 'http://192.0.2.42:3070/ui/dsh-grant-center/v1'],
      ['dsh-app://app/', 'dsh-app://app/dsh-grant-center/v1'],
    ]) assert.equal(new URL(url, new URL('./', page)).href, expected);
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.equal(options.signal, signal);
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.deepEqual(structuredClone(options.headers), { 'Content-Type': 'application/json', 'X-DSH-Grant-Center': '1' });
    assert.deepEqual(JSON.parse(options.body), body);
    return Response.json({ ok: true, view });
  }, body, signal);
  assert.equal(calls, 1);
  assert.deepEqual(structuredClone(response), { view });
});

test('all seven commands require a valid HTTP 400 refusal and never echo proxy error content', async () => {
  const body = { id: 'proposal', sessionId: 'session', tab: 'current', token: randomUUID() };
  const signal = new AbortController().signal;
  const proxyText = `Synthetic proxy error ${randomUUID()}`;
  const refusalBody = { ok: false, error: proxyText, uncertain: false };
  const view = { token: randomUUID(), revision: 1, active: 0, waiting: 0, grants: [], proposals: [], recent: [], sessions: [], tasks: [], programs: [] };
  for (const op of ['propose', 'accept', 'revise', 'dismiss', 'pause', 'resume', 'revoke']) {
    for (const [status, data] of [
      [502, refusalBody], [503, refusalBody], [504, refusalBody], [409, refusalBody], [403, refusalBody], [200, refusalBody],
      [400, { ...refusalBody, uncertain: true }], [400, { ...refusalBody, uncertain: undefined }],
      [400, { ...refusalBody, view }], [400, { ok: true, view }], [201, { ok: true, view }],
      [200, { ok: true, view, error: proxyText }], [200, { ok: true, view, uncertain: 'false' }],
    ]) {
      let calls = 0;
      const result = await request(() => {
        calls += 1;
        return Response.json(data, { status });
      }, { ...body, op }, signal);
      assert.equal(calls, 1);
      assert.deepEqual(structuredClone(result), { uncertain: true });
      assert.deepEqual(structuredClone(commandNotice(op, result)), { kind: 'unknown', key: 'unknown' });
    }
    const refusal = await request(() => Response.json(refusalBody, { status: 400 }), { ...body, op }, signal);
    assert.deepEqual(structuredClone(refusal), { refused: 'refused' });
    assert.deepEqual(structuredClone(commandNotice(op, refusal)), { kind: 'error', key: 'refused' });
    const stale = await request(() => Response.json({ ...refusalBody, error: '此确认已失效。请刷新核对。' }, { status: 400 }), { ...body, op }, signal);
    assert.deepEqual(structuredClone(commandNotice(op, stale)), { kind: 'error', key: 'stale' });
  }
});

test('a submission network or media type failure remains unknown without replay', async () => {
  const body = { op: 'accept', id: 'proposal', sessionId: 'session', tab: 'current', token: randomUUID() };
  const signal = new AbortController().signal;
  let calls = 0;
  const transport = await request(() => {
    calls += 1;
    throw new TypeError('Synthetic network failure');
  }, body, signal);
  assert.deepEqual(structuredClone(transport), { uncertain: true });
  assert.equal(calls, 1);
  const otherContent = await request(() => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }), body, signal);
  assert.deepEqual(structuredClone(otherContent), { uncertain: true });
});

test('view diagnostics distinguish status, media type, malformed data, and connection failure', async () => {
  const body = { op: 'view', sessionId: 'synthetic', tab: 'current' };
  const signal = new AbortController().signal;
  const privateText = 'synthetic-secret@example.invalid';
  const view = { token: randomUUID(), revision: 1, active: 0, waiting: 0, grants: [], proposals: [], recent: [], sessions: [], tasks: [], programs: [] };
  for (const [status, key, code] of [
    [401, 'readLogin', 'GC-401'], [403, 'readSource', 'GC-403'], [404, 'readRoute', 'GC-ROUTE'], [405, 'readRoute', 'GC-ROUTE'],
    [502, 'readGateway', 'GC-GATEWAY'], [503, 'readGateway', 'GC-GATEWAY'], [504, 'readGateway', 'GC-GATEWAY'],
  ]) {
    const reply = async () => new Response(privateText, { status, headers: { 'Content-Type': 'text/html' } });
    assert.deepEqual(structuredClone(await request(reply, body, signal)), { readIssue: { key, code } });
    assert.deepEqual(structuredClone(await request(reply, { ...body, op: 'accept' }, signal)), { uncertain: true });
  }
  const json = (data, status = 200) => () => Response.json(data, { status });
  const text = (type, data) => () => new Response(data, { headers: { 'Content-Type': type } });
  const network = () => { throw new TypeError(privateText); };
  const timeoutDuringRead = () => ({ ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/json' }),
    async json() { throw new DOMException(privateText, 'AbortError'); } });
  for (const [reply, key, code] of [
    [text('text/html', privateText), 'readNonJson', 'GC-TYPE'],
    [text('application/json', privateText), 'readInvalid', 'GC-DATA'],
    [json({ ok: true, view: { ...view, token: '' } }), 'readInvalid', 'GC-DATA'],
    [json({ ok: true, view, receipt: { status: 'pending' } }), 'readInvalid', 'GC-DATA'],
    [json({ ok: false, error: privateText, uncertain: true }, 400), 'readInvalid', 'GC-DATA'],
    [json({ ok: false, error: privateText }, 400), 'readRefused', 'GC-REFUSED'],
    [json({ ok: false, error: '请选择本机的普通主会话。' }, 400), 'readSession', 'GC-REFUSED'],
    [json({ ok: false, error: '仅限经核实的本人通过 DSH 界面操作。' }, 400), 'readSource', 'GC-REFUSED'],
    [network, 'readNetwork', 'GC-NET'], [timeoutDuringRead, 'readNetwork', 'GC-NET'],
  ]) {
    assert.deepEqual(structuredClone(await request(reply, body, signal)), { readIssue: { key, code } });
  }
  assert.deepEqual(structuredClone(await request(json({ ok: true, view }), body, signal)), { view });
  assert.match(source, /const clientVersion = '0\.1\.4'/);
  assert.match(source, /!snapshot\.readIssue && h\('span', null, t\('clientVersion', \{ version: clientVersion \}\)\)/);
  assert.equal([...source.matchAll(/h\(ReadStatus, \{ snapshot, t \}\)/g)].length, 2);
  assert.doesNotMatch(source, /document\.cookie|snapshot\.detail|X-Grant-Center/);
});

test('display acknowledgement uses the current ticket and accepts only a successful bare acknowledgement', async () => {
  const proposal = { id: 'proposal', revision: 4, interactive: true, until: 9000 };
  const ticket = randomUUID();
  const body = displayPayload('session', ticket, proposal, 8000);
  assert.deepEqual(structuredClone(body), {
    op: 'displayed', sessionId: 'session', tab: 'current', token: ticket, id: 'proposal', revision: 4,
  });
  assert.equal(displayPayload('session', ticket, { ...proposal, interactive: false }, 8000), null);
  assert.equal(displayPayload('session', ticket, { ...proposal, interactive: 'true' }, 8000), null);
  assert.equal(displayPayload('session', ticket, { ...proposal, revision: '4' }, 8000), null);
  assert.equal(displayPayload('session', ticket, proposal, 9000), null);
  assert.equal(displayPayload('session', undefined, proposal, 8000), null);
  assert.equal(displayPayload('session', ticket, undefined, 8000), null);
  const signal = new AbortController().signal;
  const result = await request((url, init) => {
    assert.equal(url, 'dsh-grant-center/v1');
    assert.equal(init.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(init.body), structuredClone(body));
    return Response.json({ ok: true });
  }, body, signal);
  assert.deepEqual(structuredClone(result), { displayed: true });
  for (const response of [Response.json({ ok: true }, { status: 503 }), Response.json({ ok: true, view: {} }),
    Response.json({ ok: false, error: 'Rejected' }), Response.json({ ok: 'true' })]) {
    assert.equal((await request(() => response, body, signal)).displayed, undefined);
  }
});

test('only positive card intersections qualify and receipt attempts are deduplicated by card version', () => {
  const square = { width: 20, height: 20 };
  const entry = { isIntersecting: true, boundingClientRect: square, intersectionRect: square };
  assert.equal(visibleIntersection(entry), true);
  assert.equal(visibleIntersection({ ...entry, isIntersecting: false }), false);
  assert.equal(visibleIntersection({ ...entry, boundingClientRect: { ...square, width: 0 } }), false);
  assert.equal(visibleIntersection({ ...entry, intersectionRect: { ...square, height: 0 } }), false);
  const attempts = new Map();
  const proposal = { id: 'card', revision: 1, until: 9000 };
  assert.equal(recordDisplayAttempt(attempts, 'first', proposal, 8000), true);
  assert.equal(recordDisplayAttempt(attempts, 'first', proposal, 8000), false);
  assert.equal(recordDisplayAttempt(attempts, 'first', { ...proposal, revision: 2 }, 8000), true);
  assert.equal(recordDisplayAttempt(attempts, 'second', proposal, 8000), true);
  assert.equal(recordDisplayAttempt(attempts, 'first', { ...proposal, revision: 3, until: 10000 }, 9000), true);
  assert.equal(attempts.size, 1);
});

test('refresh and display are driven by their own UI lifecycles', () => {
  assert.match(source, /function watch\(tab\) \{[\s\S]*?void refresh\(tab\);/);
  assert.match(source, /useEffect\(\(\) => source\.watch\(tab\), \[source, tab\]\);/);
  assert.match(source, /if \(firstSeat\) void refresh\('current'\);/);
  assert.match(source, /addEventListener\('focus', windowRestored\)/);
  assert.match(source, /addEventListener\('online', windowRestored\)/);
  assert.match(source, /if \(reads\.get\(tab\) !== read \|\| disposed\) return;/);
  assert.match(source, /if \(!scoped\.consistent\) \{\s+readFailed\(tab, 'inconsistent'/);
  assert.match(source, /show\(tab, \{ \.\.\.previous, view: null, phase, readIssue/);
  assert.match(source, /visibleIntersection\(entry\)\) void report\(\)/);
  assert.match(source, /doc\.visibilityState !== 'visible' \|\| win\.navigator\.onLine === false/);
  assert.match(source, /reportDisplayed: proposal\.interactive === true \? reportDisplayed : undefined/);
  assert.match(source, /reportDisplayed: tab === 'current' \? source\.reportDisplayed : undefined/);
  assert.match(source, /reportDisplayed: source\.reportDisplayed,/);
  assert.match(source, /displayPayload\(sessionId, tokens\.get\('current'\), proposal, now\)/);
  assert.match(source, /if \(!payload \|\| !recordDisplayAttempt/);
  assert.doesNotMatch(source, /closeButton.*focus|inputActions|\.sendMessage\(/);
});

test('owner action receipts require the shape and status for the specific command', async () => {
  const view = { token: randomUUID(), revision: 6, active: 1, waiting: 0, grants: [], proposals: [], recent: [], sessions: [], tasks: [], programs: [] };
  const body = { op: 'accept', id: 'proposal', revision: 4, sessionId: 'session', tab: 'current', token: randomUUID() };
  const signal = new AbortController().signal;
  const statuses = [
    ['accept', 'accepted', 'success', 'accepted', '登记 1 项。'],
    ['accept', 'partial', 'warning', 'partialGrant', '登记 1 项，另有 1 项失效。'],
    ['propose', 'covered', 'success', 'covered', '现有授权已覆盖。'],
    ['propose', 'pending', 'success', 'proposalPending', '待本人确认。'],
  ];
  for (const [op, status, kind, key, detail] of statuses) {
    const result = await request(() => Response.json({ ok: true, view, receipt: { status, detail } }), { ...body, op }, signal);
    assert.deepEqual(structuredClone(result.receipt), { status, detail });
    assert.deepEqual(structuredClone(commandNotice(op, result)), { kind, key, detail });
  }
  const good = { status: 'accepted', detail: '已有结果。' };
  for (const receipt of [undefined, null, false, 1, 'accepted', [], {}, { status: 'accepted' },
    { detail: '已有结果。' }, { status: 'accepted', detail: 1 }, { status: 'accepted', detail: ' ' },
    { ...good, token: randomUUID() }, { ...good, status: 'unknown' }, { ...good, status: 'covered' }, { ...good, status: 'refusal' }]) {
    const result = await request(() => Response.json({ ok: true, view, receipt }), body, signal);
    assert.deepEqual(structuredClone(result), { uncertain: true });
    assert.equal(commandNotice('accept', { view, receipt }).kind, 'unknown');
  }
  for (const [op, key] of [['revise','revised'], ['dismiss','dismissed'], ['pause','paused'], ['resume','resumed'], ['revoke','revoked']]) {
    const normal = await request(() => Response.json({ ok: true, view }), { ...body, op }, signal);
    assert.deepEqual(structuredClone(commandNotice(op, normal)), { kind: 'success', key });
    const incorrect = await request(() => Response.json({ ok: true, view, receipt: good }), { ...body, op }, signal);
    assert.deepEqual(structuredClone(incorrect), { uncertain: true });
  }
  for (const receipt of [undefined, good]) {
    const result = await request(() => Response.json({ ok: true, view, receipt }), { ...body, op: 'propose' }, signal);
    assert.deepEqual(structuredClone(result), { uncertain: true });
  }
  const jsonp = await request(() => new Response(JSON.stringify({ ok: true, view, receipt: good }), {
    headers: { 'Content-Type': 'application/jsonp' },
  }), body, signal);
  assert.deepEqual(structuredClone(jsonp), { uncertain: true });
  assert.deepEqual(structuredClone(commandNotice('accept', { error: '范围已变化。' })), { kind: 'unknown', key: 'unknown' });
  assert.doesNotMatch(source,/请等待新提案|退回助手|助手可查询意见|assistant can check the decision/);
});

test('current view and notices stay scoped while complete proposal metadata is preserved', () => {
  const own = { id: 'grant', scope: 'session', subject: 'current', action: 'read', target: '/synthetic.txt', status: 'active', text: 'excluded' };
  const other = { ...own, id: 'other-grant', subject: 'other' };
  const task = { ...own, id: 'task-grant', scope: 'task', subject: 'task', action: 'program' };
  const view = {
    active: 20, waiting: 20, viewRef: '5d825aa1', token: randomUUID(), grants: [null, own, other, task],
    proposals: [null, { id: 'proposal', subject: 'current', rows: [own], interactive: true }, { id: 'mixed', subject: 'current', rows: [own, other] },
      { id: 'cross', subject: 'current', rows: [other] }, { id: 'other-proposal', subject: 'other', rows: [other] },
      { id: 'task-proposal', subject: 'current', rows: [task] }, { id: 'malformed', subject: 'current', rows: [null] }],
    recent: [{ id: 'other-receipt', scope: 'session', current: false, detail: 'excluded' },
      { id: 'task-receipt', scope: 'task', current: true },
      { id: 'current-receipt', scope: 'session', current: true, detail: '已完成', output: 'excluded' }],
    sessions: [null, { id: 'current', label: 'Current' }, { id: 'other', label: 'Other' }],
    tasks: [null, { id: 'task', prompt: 'excluded' }], programs: [null, { id: 'program' }],
  };
  const current = scopedView('current', 'current', view);
  assert.equal(Object.hasOwn(current,'token'),false);
  assert.deepEqual(Array.from(current.grants, row => row.id), ['grant']);
  assert.deepEqual(Array.from(current.proposals, row => row.id), ['proposal']);
  assert.equal(current.active, 1);
  assert.equal(current.waiting, 1);
  assert.equal(current.consistent, false);
  assert.equal(current.viewRef, '5d825aa1');
  assert.equal(current.proposals[0].interactive, true);
  const consistent = scopedView('current', 'current', { ...view, waiting: 1, viewRef: undefined });
  assert.equal(consistent.consistent, true);
  assert.equal(consistent.viewRef, undefined);
  assert.equal(scopedView('current', 'current', { ...view, waiting: 0 }).consistent, false);
  assert.equal(scopedView('current', 'current', { ...view, waiting: 1, viewRef: 'unsafe code' }).viewRef, undefined);
  assert.deepEqual(Array.from(current.sessions, row => row.id), ['current']);
  assert.deepEqual(Array.from(current.programs, row => row.id), ['program']);
  assert.deepEqual(Array.from(current.proposals[0].rows, row => row.subject), ['current']);
  assert.deepEqual(Array.from(current.recent, row => row.id), ['current-receipt']);
  assert.doesNotMatch(JSON.stringify(current), /excluded/);
  const automation = scopedView('tasks', 'current', view);
  assert.deepEqual(Array.from(automation.grants, row => row.id), ['task-grant']);
  assert.deepEqual(Array.from(automation.proposals, row => row.id), ['task-proposal']);
  assert.equal(automation.proposals[0].interactive, false);
  assert.deepEqual(Array.from(automation.recent, row => row.id), ['task-receipt']);
  assert.equal(automation.tasks[0].id, 'task');
  assert.doesNotMatch(JSON.stringify(automation.tasks), /excluded/);
  const all = scopedView('all', 'current', view);
  assert.deepEqual(Array.from(all.proposals, row => row.id), ['proposal','mixed','cross']);
  const notice = { origin: 'panel', tab: 'tasks', detail: '仅自动化标签页。' };
  assert.equal(noticeFor(notice, 'panel', 'tasks'), notice);
  assert.equal(noticeFor(notice, 'panel', 'current'), null);
  assert.equal(noticeFor(notice, 'dock', 'tasks'), null);
});

test('a narrowing draft survives tab closure and refresh errors and still blocks stale approval', async t => {
  const now = Date.now();
  const owner = 'synthetic';
  const scope = { scope: 'session', subject: owner, action: 'read' };
  const proposal = { id: 'proposal', revision: 1, subject: owner, minutes: 15, uses: 2, until: now + 60_000,
    rows: [{ ...scope, id: 'left' }, { ...scope, id: 'right' }] };
  const token = randomUUID();
  const sent = [];
  let waiting = 1;
  let readError = false;
  const win = { setTimeout, clearTimeout, setInterval, clearInterval, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {},
    async fetch(url, init) {
      const body = JSON.parse(init.body);
      if (body.op !== 'view') sent.push(body);
      if (readError) return Response.json({ ok: false, error: 'Synthetic read failure' }, { status: 400 });
      const view = { token, revision: 6, active: 0, waiting, viewRef: '5d825aa1',
        grants: [], proposals: [proposal], recent: [], sessions: [], tasks: [], programs: [] };
      return Response.json({ ok: true, view, ...(body.op === 'accept' ? { receipt: { status: 'accepted', detail: '已登记。' } } : {}) });
    } };
  const doc = { defaultView: win, addEventListener() {}, removeEventListener() {} };
  const source = controller(owner, doc, null, () => {});
  const other = controller('other-session', doc, null, () => {});
  t.after(() => { source.dispose(); other.dispose(); });
  assert(matchesDraft(proposal, acceptPayload(proposal, ['left','right'], 15, 2), approvalDraft(proposal)));
  await source.refresh('current');
  const close = source.watch('all');
  source.saveDraft(proposal, { selected: ['left'], minutes: '5', uses: '1', editing: true });
  close();
  const event = { type: 'click', nativeEvent: { isTrusted: true } };
  const narrowed = acceptPayload(proposal, ['left'], 5, 1);
  const lastSuccess = source.getSnapshot().views.current.refreshedAt;
  assert(lastSuccess >= now);
  waiting = 2;
  await source.refresh('current');
  const inconsistent = source.getSnapshot().views.current;
  assert.equal(inconsistent.phase, 'inconsistent');
  assert.equal(inconsistent.view, null);
  assert.equal(inconsistent.refreshedAt, lastSuccess);
  assert.equal(inconsistent.viewRef, '5d825aa1');
  assert.equal(await source.mutate(event, 'current', 'dock', narrowed), false);
  assert.deepEqual(sent, []);
  await new Promise(resolve => setImmediate(resolve));
  waiting = 1;
  readError = true;
  await source.refresh('current');
  assert.equal(source.getSnapshot().views.current.phase, 'unavailable');
  assert.deepEqual(structuredClone(source.getSnapshot().views.current.readIssue), { key: 'readRefused', code: 'GC-REFUSED' });
  assert.equal(source.getSnapshot().views.current.refreshedAt, lastSuccess);
  readError = false;
  win.navigator.onLine = false;
  await source.refresh('current');
  assert.equal(source.getSnapshot().views.current.phase, 'offline');
  assert.deepEqual(structuredClone(source.getSnapshot().views.current.readIssue), { key: 'offline', code: 'GC-OFFLINE' });
  win.navigator.onLine = true;
  await source.refresh('current');
  assert.equal(source.getSnapshot().views.current.readIssue, undefined);
  assert.deepEqual(Array.from(source.getSnapshot().drafts.get(proposalKey(proposal)).selected), ['left']);
  assert.equal(other.getSnapshot().drafts.size, 0);
  const full = acceptPayload(proposal, ['left','right'], 15, 2);
  assert.equal(await source.mutate(event,'current','dock',full), false);
  assert.deepEqual(sent, []);
  // The rejection refresh is asynchronous. Await its JSON parse before using the new ticket.
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await source.mutate(event,'current','dock',narrowed), true);
  assert.deepEqual(sent.map(({selected,minutes,uses})=>({selected,minutes,uses})), [{selected:['left'],minutes:5,uses:1}]);
  assert.notEqual(proposalKey(proposal), proposalKey({ ...proposal, revision: 2 }));
});
