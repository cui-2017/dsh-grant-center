import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { makeCenter } from '../lib/center.mjs';
import { makeSchedule, RESULT_PROMPT } from '../lib/schedule.mjs';
import { makeStore } from '../lib/store.mjs';

const START = Date.parse('2032-06-06T10:00:00.000Z');
const INTERVAL = 60_000;
const iso = offset => new Date(START + offset).toISOString();
const id = 'task-demo';
const fixed = { kind: 'session', sessionId: 'fixed-demo' };

function task({ key = id, target = fixed, record = { kind: 'every', everySeconds: 60 }, slot = INTERVAL } = {}) {
  return {
    record: { id: key, title: 'Synthetic task', prompt: RESULT_PROMPT, scheduledAt: iso(slot), ...record },
    target,
    status: 'active',
    involvedSessionIds: target.kind === 'new' ? [] : [target.sessionId],
    createdAt: iso(0), updatedAt: iso(0),
    deliveryHistory: { records: [], earlierRecordsUnavailable: false, earlierRecordsPruned: false },
  };
}

function deliver(previous, {
  slot = INTERVAL, delivered = slot + 50, next = undefined, messageId = 'message-demo',
  sessionId = previous.target.sessionId ?? previous.pendingDelivery?.targetSessionId, manual = false,
} = {}) {
  const result = structuredClone(previous);
  result.lastDelivery = { scheduledAt: iso(slot), deliveredAt: iso(delivered), messageId, targetSessionId: sessionId };
  result.deliveryHistory.records.push({ ...result.lastDelivery, prompt: previous.record.prompt });
  delete result.pendingDelivery;
  if (!manual) {
    result.record.scheduledAt = iso(next ?? slot);
    result.status = next === undefined ? 'ended' : 'active';
  }
  if (previous.target.kind === 'new_once') result.target = { kind: 'session', sessionId };
  if (previous.target.kind !== 'new') result.involvedSessionIds = [...new Set([...result.involvedSessionIds, sessionId])];
  result.updatedAt = new Date(Math.max(START + delivered, Date.parse(previous.updatedAt) + 1)).toISOString();
  return result;
}

function every(record, slot) {
  assert.equal(record.kind, 'every');
  const first = Date.parse(record.scheduledAt);
  const interval = record.everySeconds * 1000;
  const at = first + Math.floor((slot - first) / interval) * interval;
  return { occurrenceAt: new Date(at).toISOString(), nextScheduledAt: new Date(at + interval).toISOString() };
}

function environment(rows = [task()], options = {}) {
  const data = new Map(rows.map(row => [row.record.id, row]));
  const callbacks = new Set();
  const due = [];
  const invalidated = [];
  const calls = [];
  const bindings = new Map([[fixed.sessionId, 'binding-fixed-demo']]);
  let offset = 0;
  const clock = () => START + offset;
  let available = true;
  let reads = 0;
  const table = { get(key) { reads++; return data.get(key); } };
  const domain = { table(name) { assert.equal(name, 'tasks'); return table; } };
  const ctx = {
    storageDomain: { get(name) { assert.equal(name, 'schedule'); return available ? domain : undefined; } },
    schedule: {
      async catalog() {
        return [...data.values()].map(row => ({ ...row.record, target: row.target, status: row.status }));
      },
    },
    on(name, callback) {
      assert.equal(name, 'domain/changed');
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
  };
  function emit(event) {
    for (const callback of callbacks) assert.equal(callback(event), undefined);
  }
  function put(row, at) {
    offset = at;
    const key = row.record.id;
    data.set(key, row);
    emit({ domain: 'schedule', table: 'tasks', key, operation: 'put', value: row });
  }
  function remove(key) {
    data.delete(key);
    emit({ domain: 'schedule', table: 'tasks', key, operation: 'deleted' });
  }
  const make = () => makeSchedule(ctx, {
    clock,
    resolveRecurringOccurrence: every,
    captureSession: sessionId => bindings.get(sessionId) ?? null,
    checkSession(sessionId, expected) {
      calls.push({ sessionId, expected });
      return bindings.has(sessionId);
    },
    async onDue(receipt) { due.push(receipt); },
    onInvalidate(key, reason) { invalidated.push({ key, reason }); },
    ...options,
  });
  const schedule = make();
  return {
    schedule, make, data, due, invalidated, calls, bindings, emit, put, remove, clock,
    now(at) { offset = at; },
    offline() { available = false; },
    reads: () => reads,
  };
}

async function enroll({ schedule }, key = id) {
  const plan = JSON.parse(JSON.stringify(await schedule.prepare(key)));
  await schedule.watch(plan);
  return plan;
}

test('scopes the raw event before its value and dispatches a proven occurrence off the Host callback', async () => {
  const initial = task();
  const foreign = task({ key: 'foreign' });
  foreign.record.prompt = 'non-result-form synthetic instruction';
  const env = environment([initial, foreign]);
  const plan = await enroll(env);
  assert.deepEqual(await env.schedule.list(), [{ id, label: plan.label, target: plan.target, status: 'active' }]);
  assert.deepEqual(Object.keys(plan), ['id', 'label', 'target', 'stamp']);
  await assert.rejects(env.schedule.prepare('foreign'), /schedule-result-prompt-required/);
  const readCount = env.reads();
  for (const scope of [{ domain: 'foreign' }, { table: 'other' }, { key: 'foreign' }]) {
    env.emit({
      domain: 'schedule', table: 'tasks', key: id, ...scope, operation: 'put',
      get value() { assert.fail('unrelated raw value was read'); },
    });
  }
  assert.equal(env.reads(), readCount);
  env.put(deliver(initial, { next: 2 * INTERVAL, delivered: 2 * INTERVAL + 50 }), 2 * INTERVAL + 100);
  assert.equal(env.due.length, 0);
  await tick();
  assert.equal(env.due.length, 1);
  const { recheck, ...receipt } = env.due[0];
  assert.deepEqual(receipt, {
    id, stamp: plan.stamp, slot: iso(INTERVAL), sessionId: fixed.sessionId, messageId: 'message-demo', terminal: false,
  });
  await recheck();
  assert.equal(env.schedule.isWatched(id, plan.stamp), true);
  env.schedule.dispose();
  await assert.rejects(recheck());
});

test('manual or source-shaped receipt, even at the exact slot, cannot activate an unchanged rule', async () => {
  const initial = task();
  const env = environment([initial]);
  const plan = await enroll(env);
  const manual = deliver(initial, { manual: true, messageId: 'manual-demo' });
  env.put(manual, INTERVAL + 100);
  await tick();
  assert.deepEqual(env.due, []);
  assert.equal(env.schedule.isWatched(id, plan.stamp), true);
  env.put(deliver(manual, { next: 3 * INTERVAL, slot: 2 * INTERVAL }), 2 * INTERVAL + 100);
  await tick();
  assert.equal(env.due[0]?.slot, iso(2 * INTERVAL));
});

test('final timed put honors the old slot and ends the watch for resume', async () => {
  const initial = task({ record: { kind: 'at' } });
  const env = environment([initial], { resolveRecurringOccurrence: undefined });
  const plan = await enroll(env);
  env.put(deliver(initial), INTERVAL + 100);
  await tick();
  assert.equal(env.due.length, 1);
  assert.equal(env.due[0].terminal, true);
  assert.equal(env.schedule.isWatched(id, plan.stamp), false);
  await env.due[0].recheck();
  env.remove(id);
  await assert.rejects(env.due[0].recheck());
  await tick();
  assert.deepEqual(env.invalidated, [{ key: id, reason: 'schedule-deleted' }]);
});

test('watch binds the approved revision and reload primes without replaying historical receipts', async () => {
  const initial = task();
  const env = environment([initial]);
  const oldPlan = await env.schedule.prepare(id);
  const oldReceipt = deliver(initial, { next: 2 * INTERVAL });
  env.put(oldReceipt, INTERVAL + 100);
  await assert.rejects(env.schedule.watch(oldPlan), /schedule-changed/);
  const freshPlan = await enroll(env);
  env.schedule.dispose();
  const reloaded = env.make();
  await reloaded.watch(freshPlan);
  await tick();
  assert.deepEqual(env.due, []);
  env.put(deliver(oldReceipt, { slot: 2 * INTERVAL, next: 3 * INTERVAL, messageId: 'future-demo' }), 2 * INTERVAL + 100);
  await tick();
  assert.equal(env.due[0]?.messageId, 'future-demo');
});

test('old missed occurrence after watch is ignored while future advancement remains observable', async () => {
  const initial = task();
  const env = environment([initial]);
  env.now(INTERVAL + 10);
  await enroll(env);
  const caughtUp = deliver(initial, { next: 2 * INTERVAL });
  env.put(caughtUp, INTERVAL + 100);
  await tick();
  assert.deepEqual(env.due, []);
  env.put(deliver(caughtUp, { slot: 2 * INTERVAL, next: 3 * INTERVAL, messageId: 'future-demo' }), 2 * INTERVAL + 100);
  await tick();
  assert.equal(env.due[0]?.messageId, 'future-demo');
});

function grantEnvironment(t, initial, options = {}) {
  const owner = { id: fixed.sessionId, label: 'Synthetic session', binding: 'binding-fixed-demo' };
  const runs = [];
  const env = environment([initial], {
    ...options,
    onDue: receipt => center.onDue(receipt),
    onInvalidate(key, reason) {
      env.invalidated.push({ key, reason });
      center.onInvalidate(key, reason);
    },
  });
  const center = makeCenter({
    clock: env.clock,
    store: makeStore(':memory:'),
    sessions: { find: () => owner, list: () => [owner], binding: () => owner.binding },
    ops: {
      programs: async () => [],
      prepare: async request => ({ ...request, stamp: 'synthetic-plan', effects: 'Synthetic program', lockKey: 'synthetic' }),
      async execute(plan, { beforeEffect }) {
        await beforeEffect();
        runs.push(plan.target);
        return { status: 'ok' };
      },
    },
  });
  center.attach(env.schedule);
  t.after(() => center.dispose());
  const guard = () => {};
  const manage = (entry, op, extra) => center.command({
    id: entry.id, revision: entry.revision, sessionId: owner.id, tab: 'tasks', op, ...extra,
  }, guard);
  const grant = async () => (await center.view(owner.id, 'tasks')).grants[0];
  async function acceptGrant() {
    const pending = await center.preview(owner.id, [{
      scope: 'task', subject: initial.record.id, action: 'program', target: 'synthetic',
    }], { minutes: 5, uses: 3, shared: false, reason: 'Synthetic regression' }, guard);
    const [proposal] = (await center.view(owner.id, 'tasks')).proposals;
    assert.equal(proposal.id, pending.id);
    await manage(proposal, 'accept', { selected: [proposal.rows[0].id], minutes: 5, uses: 3 });
  }
  return { env, runs, manage, grant, acceptGrant };
}

test('grant resume skips a late paused slot and runs the future final slot once', async (t) => {
  const initial = task();
  const { env, runs, manage, grant, acceptGrant } = grantEnvironment(t, initial, {
    resolveRecurringOccurrence(record, slot) {
      return slot === START + 2 * INTERVAL ? { occurrenceAt: iso(2 * INTERVAL) } : every(record, slot);
    },
  });
  await acceptGrant();

  env.now(30_000);
  await manage(await grant(), 'pause');
  assert.equal((await grant()).status, 'paused');
  env.now(70_000);
  await manage(await grant(), 'resume');
  const late = deliver(initial, { next: 2 * INTERVAL, delivered: 75_000, messageId: 'late-demo' });
  env.put(late, 75_000);
  await tick();
  assert.deepEqual(runs, []);
  assert.equal((await grant()).remaining, 3);
  assert.equal((await grant()).status, 'active');

  const final = deliver(late, { slot: 2 * INTERVAL, messageId: 'final-demo' });
  env.put(final, 2 * INTERVAL + 100);
  await tick();
  assert.deepEqual(runs, ['synthetic']);
  const ended = await grant();
  assert.equal(ended.status, 'expired');
  assert.equal(ended.reason, '原计划自然结束。');
  assert.equal(ended.remaining, 2);
  env.put(final, 2 * INTERVAL + 200);
  await tick();
  assert.deepEqual(runs, ['synthetic']);
});

test('a final slot missed before approval closes the grant without starting a program', async (t) => {
  const initial = task({ record: { kind: 'at' } });
  const { env, runs, grant, acceptGrant } = grantEnvironment(t, initial);
  env.now(INTERVAL + 10);
  await acceptGrant();
  assert.equal((await grant()).status, 'active');

  const final = deliver(initial);
  env.put(final, INTERVAL + 100);
  await tick();
  assert.deepEqual(runs, []);
  assert.deepEqual(env.invalidated, [{ key: id, reason: 'schedule-ended' }]);
  const ended = await grant();
  assert.equal(ended.status, 'expired');
  assert.equal(ended.reason, '原计划自然结束。');
  assert.equal(ended.remaining, 3);
  env.put(final, INTERVAL + 200);
  await tick();
  assert.deepEqual(runs, []);
  assert.equal(env.invalidated.length, 1);
});

test('initial fixed binding is required before approval and verified again before use', async () => {
  const initial = task();
  const env = environment([initial]);
  env.bindings.clear();
  await assert.rejects(env.schedule.prepare(id), /schedule-session-mismatch/);
  env.bindings.set(fixed.sessionId, 'first-binding');
  const plan = await env.schedule.prepare(id);
  env.bindings.set(fixed.sessionId, 'later-binding');
  await assert.rejects(env.schedule.watch(plan), /schedule-changed/);
  await enroll(env);
  env.put(deliver(initial, { next: 2 * INTERVAL }), INTERVAL + 100);
  await tick();
  assert.equal(env.due.length, 1);
  env.bindings.set(fixed.sessionId, 'replaced-binding');
  await assert.rejects(env.due[0].recheck(), /schedule-session-mismatch/);
  assert.deepEqual(env.invalidated, [{ key: id, reason: 'schedule-session-mismatch' }]);
});

test('new_once normalizes only a proven timed put and retains its initial binding conditions', async () => {
  const target = { kind: 'new_once', sessionId: 'reserved-demo', create: {
    destination: { kind: 'workspace', workspaceId: 'workspace-demo' }, agentPreset: 'preset-demo',
  } };
  const initial = task({ target });
  const env = environment([initial]);
  const firstPlan = await enroll(env);
  env.bindings.set(target.sessionId, 'reserved-binding');
  const firstDelivery = deliver(initial, { next: 2 * INTERVAL });
  env.put(firstDelivery, INTERVAL + 100);
  await tick();
  assert.equal(env.due[0]?.sessionId, target.sessionId);
  assert.notEqual((await env.schedule.prepare(id)).stamp, firstPlan.stamp);
  assert.equal(env.schedule.isWatched(id, firstPlan.stamp), true);
  assert.deepEqual(env.calls.at(-1), {
    sessionId: target.sessionId, expected: { workspaceId: 'workspace-demo', agentPreset: 'preset-demo' },
  });
  env.put(deliver(firstDelivery, { slot: 2 * INTERVAL, next: 3 * INTERVAL, messageId: 'second-demo' }), 2 * INTERVAL + 100);
  await tick();
  assert.equal(env.due[1]?.stamp, firstPlan.stamp);
  assert.deepEqual(env.calls.at(-1).expected, { workspaceId: 'workspace-demo', agentPreset: 'preset-demo' });

  const manual = environment([initial]);
  await enroll(manual);
  manual.bindings.set(target.sessionId, 'reserved-binding');
  manual.put(deliver(initial, { manual: true }), INTERVAL + 100);
  await tick();
  assert.deepEqual(manual.due, []);
  assert.deepEqual(manual.invalidated, [{ key: id, reason: 'schedule-target-changed' }]);
});

test('new requires a matching independently observed reservation and clears it in the receipt', async () => {
  const target = { kind: 'new', create: { destination: { kind: 'directory', cwd: '/synthetic/cwd' } } };
  const initial = task({ target });
  const env = environment([initial]);
  await enroll(env);
  const reservation = { ...initial, pendingDelivery: { targetSessionId: 'fresh-demo' } };
  env.bindings.set('fresh-demo', 'binding-fresh-demo');
  env.put(reservation, INTERVAL);
  env.put(deliver(reservation, { next: 2 * INTERVAL }), INTERVAL + 100);
  await tick();
  assert.equal(env.due[0]?.sessionId, 'fresh-demo');
  assert.deepEqual(env.calls.at(-1).expected, { cwd: '/synthetic/cwd' });

  const missing = environment([initial]);
  await enroll(missing);
  missing.put(deliver(reservation, { next: 2 * INTERVAL }), INTERVAL + 100);
  await tick();
  assert.deepEqual(missing.due, []);
  assert.equal(missing.invalidated[0]?.reason, 'schedule-proof-lost');
});

test('task keys are independent when two receipts share the same inbox message', async () => {
  const one = task();
  const two = task({ key: 'second-task' });
  const env = environment([one, two]);
  await enroll(env);
  await enroll(env, two.record.id);
  env.put(deliver(one, { next: 2 * INTERVAL }), INTERVAL + 100);
  env.put(deliver(two, { next: 2 * INTERVAL }), INTERVAL + 100);
  await tick();
  assert.deepEqual(env.due.map(receipt => receipt.id), [id, two.record.id]);
});

test('changed, paused, and missing durable task evidence each stop eligibility', async () => {
  const initial = task();
  const changes = [
    row => ({ ...row, status: 'paused' }),
    row => ({ ...row, record: { ...row.record, everySeconds: 90 } }),
    row => ({ ...row, updatedAt: iso(INTERVAL + 51) }),
    row => ({ ...row, lastDelivery: { ...row.lastDelivery, targetSessionId: 'wrong-session' } }),
    row => ({ ...row, record: { ...row.record, scheduledAt: iso(3 * INTERVAL) } }),
    row => ({ ...row, record: { ...row.record, command: 'synthetic payload' } }),
    row => ({ ...row, record: { ...row.record, prompt: `${RESULT_PROMPT} extra` } }),
    row => ({ ...row, deliveryHistory: initial.deliveryHistory }),
  ];
  for (const change of changes) {
    const env = environment([initial]);
    const plan = await enroll(env);
    env.put(change(deliver(initial, { next: 2 * INTERVAL })), INTERVAL + 100);
    await tick();
    assert.deepEqual(env.due, []);
    assert.equal(env.schedule.isWatched(id, plan.stamp), false);
    assert.equal(env.invalidated.length, 1);
  }
  const env = environment([initial]);
  await enroll(env);
  env.put(deliver(initial, { next: 2 * INTERVAL }), INTERVAL + 20);
  await tick();
  assert.deepEqual(env.due, []);
  assert.equal(env.invalidated[0]?.reason, 'schedule-proof-lost');
});

test('queued pause or deletion cancels an earlier put before its callback, and storage failure blocks a pending effect', async () => {
  const initial = task();
  const timed = deliver(initial, { next: 2 * INTERVAL });
  const env = environment([initial]);
  await enroll(env);
  env.put(timed, INTERVAL + 100);
  env.put({ ...timed, status: 'paused' }, INTERVAL + 110);
  await tick();
  assert.deepEqual(env.due, []);
  assert.deepEqual(env.invalidated, [{ key: id, reason: 'schedule-paused' }]);

  const failing = environment([initial]);
  const plan = await enroll(failing);
  failing.put(timed, INTERVAL + 100);
  await tick();
  failing.offline();
  await assert.rejects(failing.due[0].recheck(), /schedule-unavailable/);
  assert.equal(failing.schedule.isWatched(id, plan.stamp), false);
});

test('clock rollback and a later same-key write each revoke a previously offered receipt', async () => {
  const initial = task();
  const timed = deliver(initial, { next: 2 * INTERVAL });
  const clockMoved = environment([initial]);
  await enroll(clockMoved);
  clockMoved.put(timed, INTERVAL + 100);
  await tick();
  clockMoved.now(INTERVAL + 90);
  await assert.rejects(clockMoved.due[0].recheck(), /schedule-proof-lost/);

  const newer = environment([initial]);
  const plan = await enroll(newer);
  newer.put(timed, INTERVAL + 100);
  await tick();
  const manual = deliver(timed, { slot: INTERVAL + 100, manual: true, messageId: 'newer-manual' });
  newer.put(manual, INTERVAL + 200);
  await assert.rejects(newer.due[0].recheck(), /schedule-changed/);
  await tick();
  assert.equal(newer.due.length, 1);
  assert.equal(newer.schedule.isWatched(id, plan.stamp), true);
});

test('retention may prune history but repeating a prior message identity is a loss of proof', async () => {
  const first = deliver(task(), { next: 2 * INTERVAL });
  const env = environment([first]);
  env.now(INTERVAL + 100);
  await enroll(env);
  const second = deliver(first, { slot: 2 * INTERVAL, next: 3 * INTERVAL, messageId: 'second-message' });
  second.deliveryHistory.records.shift();
  second.deliveryHistory.earlierRecordsUnavailable = true;
  second.deliveryHistory.earlierRecordsPruned = true;
  env.put(second, 2 * INTERVAL + 100);
  await tick();
  assert.equal(env.due[0]?.messageId, 'second-message');

  const repeated = deliver(second, { slot: 3 * INTERVAL, next: 4 * INTERVAL, messageId: 'second-message' });
  repeated.deliveryHistory.records.shift();
  env.put(repeated, 3 * INTERVAL + 100);
  await tick();
  assert.equal(env.due.length, 1);
  assert.equal(env.invalidated[0]?.reason, 'schedule-proof-lost');
});

test('a forged event and raising callbacks cannot release or affect another key', async () => {
  const initial = task();
  const second = task({ key: 'second' });
  const offered = [];
  const env = environment([initial, second], {
    async onDue(receipt) { offered.push(receipt); throw new Error('synthetic callback failure'); },
    async onInvalidate() { throw new Error('synthetic invalidation failure'); },
  });
  await enroll(env);
  await enroll(env, 'second');
  env.emit({ domain: 'schedule', table: 'tasks', key: id, operation: 'put', value: deliver(initial, { next: 2 * INTERVAL }) });
  env.put(deliver(second, { next: 2 * INTERVAL }), INTERVAL + 100);
  assert.deepEqual(offered, []);
  await tick();
  assert.deepEqual(offered.map(receipt => receipt.id), ['second']);
  env.schedule.unwatch('second');
  await assert.rejects(offered[0].recheck());
});

test('installed evaluator accepts a synthetic finite recurring final slot and ignores delayed delivery', {
  skip: process.env.DSH_GRANT_TEST_OFFICIAL !== '1',
}, async () => {
  const fromInstall = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  const moduleURL = pathToFileURL(fromInstall.resolve('@deepseek-ai/dsh-schedule'));
  const { resolveRecurringOccurrence } = await import(moduleURL.href);
  const initial = task({ record: {
    kind: 'rrule', rrule: 'DTSTART:20320606T100100Z\nRRULE:FREQ=MINUTELY;COUNT=2',
  } });
  const env = environment([initial], { resolveRecurringOccurrence });
  await enroll(env);
  const first = deliver(initial, { next: 2 * INTERVAL, delivered: 2 * INTERVAL + 10 });
  env.put(first, 2 * INTERVAL + 20);
  await tick();
  assert.equal(env.due[0]?.slot, iso(INTERVAL));
  assert.equal(env.due[0]?.terminal, false);
  env.put(deliver(first, { slot: 2 * INTERVAL, delivered: 3 * INTERVAL + 20, messageId: 'final-demo' }), 3 * INTERVAL + 30);
  await tick();
  assert.equal(env.due[1]?.slot, iso(2 * INTERVAL));
  assert.equal(env.due[1]?.terminal, true);
});
