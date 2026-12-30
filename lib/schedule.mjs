import { isDeepStrictEqual as equal } from 'node:util';
import {
  RESULT_PROMPT, approvalStamp, checkTransition, displayTarget, epoch, recurring, requireProof, snapshotTask, validId,
} from './schedule-proof.mjs';

export { RESULT_PROMPT };

const DOMAIN = 'schedule';
const TABLE = 'tasks';
const EVENT = 'domain/changed';
const MAX_QUEUED_CHANGES = 64;
const reasons = new Set([
  'schedule-proof-lost', 'schedule-unavailable', 'schedule-deleted', 'schedule-paused', 'schedule-changed',
  'schedule-target-changed', 'schedule-result-prompt-required', 'schedule-session-mismatch',
]);

function reasonOf(error) {
  return reasons.has(error?.message) ? error.message : 'schedule-proof-lost';
}

export function makeSchedule(ctx, {
  onDue, onInvalidate, checkSession, captureSession, clock = Date.now, resolveRecurringOccurrence,
}) {
  const watches = new Map();
  let disposed = false;
  let stopListening;

  function now() {
    const value = clock();
    requireProof(Number.isSafeInteger(value));
    return value;
  }

  function openDomain() {
    const domain = ctx.storageDomain?.get(DOMAIN);
    requireProof(domain != null, 'schedule-unavailable');
    return domain;
  }

  function stored(domain, id) {
    requireProof(openDomain() === domain, 'schedule-unavailable');
    return domain.table(TABLE).get(id);
  }

  function bindingOf(sessionId) {
    if (captureSession === undefined) return null;
    const binding = captureSession(sessionId);
    requireProof(validId(binding), 'schedule-session-mismatch');
    return binding;
  }

  function authorizedBinding(sessionId, expected) {
    requireProof(checkSession(sessionId, { ...expected }) === true, 'schedule-session-mismatch');
    return bindingOf(sessionId);
  }

  function planFor(task, binding) {
    return {
      id: task.record.id,
      label: task.record.title,
      target: displayTarget(task.target),
      stamp: approvalStamp(task, binding),
    };
  }

  function enrolled(domain, id) {
    const row = stored(domain, id);
    requireProof(row !== undefined, 'schedule-deleted');
    const task = snapshotTask(row, id);
    requireProof(task.status === 'active', task.status === 'paused' ? 'schedule-paused' : 'schedule-changed');
    requireProof(!recurring(task.record) || typeof resolveRecurringOccurrence === 'function', 'schedule-unavailable');
    const binding = task.target.kind === 'session' && captureSession !== undefined
      ? authorizedBinding(task.target.sessionId, {}) : null;
    return { task, binding };
  }

  async function list() {
    try {
      requireProof(!disposed && typeof ctx.schedule?.catalog === 'function', 'schedule-unavailable');
      const catalog = await ctx.schedule.catalog();
      if (disposed) return [];
      return catalog.filter(entry => entry.status === 'active' && entry.prompt === RESULT_PROMPT
        && (!recurring(entry) || typeof resolveRecurringOccurrence === 'function'))
        .map(entry => ({
          id: entry.id,
          label: entry.title,
          target: displayTarget({ ...entry.target, expected: entry.target.create }),
          status: entry.status,
        }));
    } catch (error) {
      throw new Error(reasonOf(error));
    }
  }

  async function prepare(id) {
    try {
      requireProof(!disposed && validId(id), 'schedule-unavailable');
      const { task, binding } = enrolled(openDomain(), id);
      return planFor(task, binding);
    } catch (error) {
      throw new Error(reasonOf(error));
    }
  }

  function unwatch(id) {
    const state = watches.get(id);
    if (state === undefined) return;
    watches.delete(id);
    if (state.drainHandle !== undefined) clearImmediate(state.drainHandle);
    state.queue.length = 0;
  }

  function invalidate(state, reason) {
    if (watches.get(state.id) !== state) return;
    unwatch(state.id);
    try {
      // The documented invalidation callback is sync. Contain an accidental async rejection too.
      void Promise.resolve(onInvalidate(state.id, reason)).catch(() => {});
    } catch {
      // A caller's notification failure does not restore the watch.
    }
  }

  function assertCurrent(state) {
    requireProof(watches.get(state.id) === state && !disposed);
    const row = stored(state.domain, state.id);
    requireProof(row !== undefined, 'schedule-deleted');
    requireProof(equal(snapshotTask(row, state.id), state.task));
  }

  function isWatched(id, stamp) {
    const state = watches.get(id);
    if (state === undefined || state.stamp !== stamp || state.queue.length > 0 || state.lost
      || state.task?.status !== 'active') return false;
    try {
      assertCurrent(state);
      if (state.task.target.kind === 'session') {
        const binding = authorizedBinding(state.task.target.sessionId, state.expected);
        requireProof(binding === state.binding, 'schedule-session-mismatch');
      }
      return true;
    } catch (error) {
      invalidate(state, reasonOf(error));
      return false;
    }
  }

  function dispatch(state, sequence, observedAt, binding) {
    const { scheduledAt: slot, messageId, targetSessionId: sessionId } = state.task.receipt;
    const terminal = state.task.status === 'ended';
    const recheck = async () => {
      // A newer write immediately disqualifies this attempt, including while that write waits to be validated.
      requireProof(state.sequence === sequence, 'schedule-changed');
      try {
        assertCurrent(state);
        requireProof(now() >= observedAt);
        requireProof(authorizedBinding(sessionId, state.expected) === binding, 'schedule-session-mismatch');
        requireProof(state.sequence === sequence);
      } catch (error) {
        const reason = reasonOf(error);
        invalidate(state, reason);
        throw new Error(reason);
      }
    };

    void Promise.resolve().then(async () => {
      try {
        await recheck();
        // recheck's await yields. Check the subscription and sequence again before offering the receipt.
        requireProof(watches.get(state.id) === state && state.sequence === sequence);
        await onDue({ id: state.id, stamp: state.stamp, slot, sessionId, messageId, terminal, recheck });
      } catch {
        // Integration owns its claim and result. A failed callback is never replayed here.
      }
    });
  }

  function drain(state) {
    state.drainHandle = undefined;
    if (watches.get(state.id) !== state) return;
    try {
      requireProof(state.task !== undefined);
      for (const change of state.queue.splice(0)) {
        if (change.reason !== undefined) {
          invalidate(state, change.reason);
          return;
        }
        const prior = state.task;
        const next = snapshotTask(change.value, state.id);
        const timed = checkTransition(prior, next, change.observedAt, state.armedAt, resolveRecurringOccurrence);
        state.task = next;
        if (!timed) continue;

        const binding = authorizedBinding(next.receipt.targetSessionId, state.expected);
        if (prior.target.kind === 'session') {
          requireProof(binding === state.binding, 'schedule-session-mismatch');
        } else if (prior.target.kind === 'new_once') {
          state.binding = binding;
        }
        if (epoch(next.receipt.scheduledAt) >= state.armedAt) {
          dispatch(state, change.sequence, change.observedAt, binding);
        } else if (next.status === 'ended') {
          // The final slot predates approval. Its proven end closes the grant without offering a receipt.
          invalidate(state, 'schedule-ended');
          return;
        }
      }
    } catch (error) {
      invalidate(state, reasonOf(error));
    }
  }

  // The Host dispatches this listener inline after put/delete. Match scope and key before touching the value,
  // authenticate the selected row with a constant-time live read, and defer all parsing and callbacks.
  function changed(change) {
    let state;
    try {
      if (change?.domain !== DOMAIN || change.table !== TABLE) return;
      state = watches.get(change.key);
    } catch {
      return;
    }
    if (state === undefined || state.lost) return;
    const sequence = ++state.sequence;
    try {
      requireProof(state.task !== undefined && state.queue.length < MAX_QUEUED_CHANGES);
      const row = stored(state.domain, state.id);
      if (change.operation === 'deleted') {
        requireProof(row === undefined);
        state.queue.push({ reason: 'schedule-deleted' });
      } else {
        requireProof(change.operation === 'put' && row !== undefined && row === change.value);
        state.queue.push({ value: row, observedAt: now(), sequence });
      }
    } catch (error) {
      state.lost = true;
      state.queue.length = 0;
      state.queue.push({ reason: reasonOf(error) });
    }
    if (state.drainHandle === undefined) state.drainHandle = setImmediate(drain, state);
  }

  async function watch(plan) {
    let state;
    try {
      requireProof(!disposed && validId(plan?.id) && validId(plan.stamp), 'schedule-unavailable');
      const { id } = plan;
      const domain = openDomain();
      const existing = watches.get(id);
      if (existing === undefined) {
        state = { id, domain, sequence: 0, queue: [], lost: false };
        watches.set(id, state);
      }
      if (stopListening === undefined) {
        const stop = ctx.on(EVENT, changed);
        requireProof(typeof stop === 'function', 'schedule-unavailable');
        stopListening = stop;
      }
      const armedAt = now();
      const { task, binding } = enrolled(domain, id);
      const approved = planFor(task, binding);
      requireProof(plan.stamp === approved.stamp && plan.label === approved.label && plan.target === approved.target,
        'schedule-changed');
      if (existing !== undefined) {
        requireProof(isWatched(id, approved.stamp), 'schedule-changed');
        return;
      }
      requireProof(state.sequence === 0 && !state.lost);
      Object.assign(state, { task, binding, armedAt, stamp: approved.stamp, expected: task.target.expected ?? {} });
    } catch (error) {
      if (state !== undefined && watches.get(state.id) === state) unwatch(state.id);
      throw new Error(reasonOf(error));
    }
  }

  function dispose() {
    disposed = true;
    for (const id of watches.keys()) unwatch(id);
    try {
      stopListening?.();
    } catch {
      // No watched key remains if the Host has already disposed its context.
    }
    stopListening = undefined;
  }

  return { list, prepare, watch, unwatch, dispose, isWatched };
}
