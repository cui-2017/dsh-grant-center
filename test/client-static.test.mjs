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
  request, commandNotice, scopedView, noticeFor, visibleIntersection, displayPayload, recordDisplayAttempt } = runInNewContext(
  `${source.slice(start, end)}\n({ bounded, reviewText, isAbsoluteFile, acceptPayload, approvalDraft, matchesDraft, proposalKey,
    controller, request, commandNotice, scopedView, noticeFor, visibleIntersection, displayPayload, recordDisplayAttempt });`,
  { AbortController, timeoutMs: 10_000, pollMs: 12_000 },
);

test('the lazy factory targets only the two additive conversation slots', () => {
  assert.match(source, /window\.__ModuleLoader__\.load\(/);
  assert.match(source, /id: '@local\/dsh-grant-center'/);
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

test('manual file requests require path input to be absolute', () => {
  assert.equal(isAbsoluteFile('C:\\synthetic\\note.txt'), true);
  assert.equal(isAbsoluteFile('/synthetic/note.txt'), true);
  assert.equal(isAbsoluteFile('C:note.txt'), false);
  assert.equal(isAbsoluteFile('synthetic/note.txt'), false);
  assert.equal(isAbsoluteFile('/synthetic/'), false);
  assert.equal(isAbsoluteFile('/file.txt\n/other.txt'), false);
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

test('request uses one same-origin JSON POST with the supplied tab and token', async () => {
  const body = { op: 'dismiss', id: 'proposal', revision: 4, sessionId: 'session', tab: 'all', token: randomUUID() };
  const view = { token: randomUUID(), revision: 5, active: 1, waiting: 0, grants: [], proposals: [], recent: [], sessions: [], tasks: [], programs: [] };
  const signal = new AbortController().signal;
  let calls = 0;
  const response = await request((url, options) => {
    calls += 1;
    assert.equal(url, '/dsh-grant-center/v1');
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.equal(options.signal, signal);
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.headers['X-Grant-Center'], '1');
    assert.deepEqual(JSON.parse(options.body), body);
    return Response.json({ ok: true, view });
  }, body, signal);
  assert.equal(calls, 1);
  assert.deepEqual(structuredClone(response), { view });
});

test('request distinguishes explicit refusal and unknown outcomes without replay', async () => {
  const body = { op: 'accept', id: 'proposal', sessionId: 'session', tab: 'current', token: randomUUID() };
  const signal = new AbortController().signal;
  const refusal = await request(() => Response.json({ ok: false, error: 'Review again' }, { status: 409 }), body, signal);
  assert.deepEqual(structuredClone(refusal), { error: 'Review again' });
  const uncertain = await request(() => Response.json({ ok: false, error: 'Unknown', uncertain: true }), body, signal);
  assert.deepEqual(structuredClone(uncertain), { uncertain: true });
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
    assert.equal(url, '/dsh-grant-center/v1');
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
  assert.match(source, /show\(tab, \{ \.\.\.previous, view: null, phase, detail/);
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
  assert.equal(commandNotice('accept', { error: '范围已变化。' }).detail, '范围已变化。');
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
  const sent = [];
  let waiting = 1;
  let readError = false;
  const win = { setTimeout, clearTimeout, setInterval, clearInterval, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {},
    async fetch(url, init) {
      const body = JSON.parse(init.body);
      if (body.op !== 'view') sent.push(body);
      if (readError) return Response.json({ ok: false, error: 'Synthetic read failure' }, { status: 400 });
      const view = { token: 'synthetic-token', revision: 6, active: 0, waiting, viewRef: '5d825aa1',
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
  assert.equal(source.getSnapshot().views.current.refreshedAt, lastSuccess);
  readError = false;
  await source.refresh('current');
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
