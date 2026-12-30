import { createHash } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';

export const RESULT_PROMPT = 'Grant Center · 仅查看本轮脱敏回执，不调用原执行命令，不重跑。';

const ruleFields = {
  after: ['afterSeconds'],
  at: [],
  every: ['everySeconds'],
  daily: ['time', 'timeZone'],
  weekly: ['time', 'timeZone', 'weekdays'],
  cron: ['expression', 'timeZone'],
  rrule: ['rrule'],
};
const receiptFields = ['scheduledAt', 'deliveredAt', 'messageId', 'targetSessionId'];
const taskFields = [
  'record', 'target', 'status', 'involvedSessionIds', 'createdAt', 'updatedAt', 'lastDelivery',
  'deliveryHistory', 'pendingDelivery',
];

export function requireProof(condition, reason = 'schedule-proof-lost') {
  if (!condition) throw new Error(reason);
}

export function validId(value) {
  return typeof value === 'string' && value.length > 0;
}

export function epoch(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
    || value.startsWith('0000-')) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : NaN;
}

function fields(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => keys.includes(key));
}

function copyRule(record, id) {
  requireProof(record?.prompt === RESULT_PROMPT, 'schedule-result-prompt-required');
  requireProof(Object.hasOwn(ruleFields, record.kind));
  const extra = ruleFields[record.kind];
  requireProof(fields(record, ['id', 'kind', 'title', 'prompt', 'scheduledAt', ...extra])
    && record.id === id && validId(record.title) && Number.isFinite(epoch(record.scheduledAt)));
  const copy = { id, kind: record.kind, title: record.title, scheduledAt: record.scheduledAt };
  for (const key of extra) {
    const value = record[key];
    if (key === 'weekdays') {
      requireProof(Array.isArray(value) && value.length > 0 && value.length <= 7
        && value.every(day => Number.isInteger(day) && day >= 1 && day <= 7));
      copy[key] = [...value];
    } else if (key === 'afterSeconds' || key === 'everySeconds') {
      requireProof(Number.isSafeInteger(value) && value > 0);
      copy[key] = value;
    } else {
      requireProof(validId(value));
      copy[key] = value;
    }
  }
  return copy;
}

function copyTarget(target) {
  if (target?.kind === 'session') {
    requireProof(fields(target, ['kind', 'sessionId']) && validId(target.sessionId));
    return { kind: 'session', sessionId: target.sessionId };
  }
  requireProof((target?.kind === 'new_once' || target?.kind === 'new')
    && fields(target, target.kind === 'new' ? ['kind', 'create'] : ['kind', 'sessionId', 'create'])
    && (target.kind === 'new' || validId(target.sessionId)));

  const { create } = target;
  requireProof(fields(create, ['destination', 'cwd', 'agentPreset'])
    && (create.agentPreset === undefined || validId(create.agentPreset)));
  const expected = {};
  const destination = create.destination;
  if (destination === undefined) {
    requireProof(create.cwd === undefined || validId(create.cwd));
    if (create.cwd !== undefined) expected.cwd = create.cwd;
  } else {
    requireProof(create.cwd === undefined);
    switch (destination?.kind) {
      case 'workspace':
        requireProof(fields(destination, ['kind', 'workspaceId']) && validId(destination.workspaceId));
        expected.workspaceId = destination.workspaceId;
        break;
      case 'directory':
        requireProof(fields(destination, ['kind', 'cwd']) && validId(destination.cwd));
        expected.cwd = destination.cwd;
        break;
      default:
        requireProof(destination?.kind === 'default' && fields(destination, ['kind']));
    }
  }
  if (create.agentPreset !== undefined) expected.agentPreset = create.agentPreset;
  return {
    kind: target.kind,
    ...(target.kind === 'new_once' ? { sessionId: target.sessionId } : {}),
    legacy: destination === undefined,
    expected,
  };
}

function copyReceipt(receipt, history = false) {
  requireProof(fields(receipt, history ? [...receiptFields, 'prompt'] : receiptFields)
    && Number.isFinite(epoch(receipt.scheduledAt)) && Number.isFinite(epoch(receipt.deliveredAt))
    && validId(receipt.messageId) && receipt.messageId.trim() === receipt.messageId && validId(receipt.targetSessionId));
  return {
    scheduledAt: receipt.scheduledAt,
    deliveredAt: receipt.deliveredAt,
    messageId: receipt.messageId,
    targetSessionId: receipt.targetSessionId,
  };
}

// The storage domain has already decoded legacy envelopes into the current in-memory shape.
// Capture only the fields that constitute proof, discarding historical instruction text.
export function snapshotTask(value, id) {
  requireProof(fields(value, taskFields));
  const record = copyRule(value.record, id);
  const target = copyTarget(value.target);
  requireProof(['active', 'ended', 'paused'].includes(value.status)
    && Array.isArray(value.involvedSessionIds) && value.involvedSessionIds.every(validId)
    && (value.createdAt === undefined || Number.isFinite(epoch(value.createdAt)))
    && (value.updatedAt === undefined || Number.isFinite(epoch(value.updatedAt))));
  const pending = value.pendingDelivery;
  requireProof(pending === undefined || (target.kind === 'new' && fields(pending, ['targetSessionId'])
    && validId(pending.targetSessionId)));

  const receipt = value.lastDelivery === undefined ? null : copyReceipt(value.lastDelivery);
  const history = value.deliveryHistory;
  requireProof(fields(history, ['records', 'earlierRecordsUnavailable', 'earlierRecordsPruned'])
    && Array.isArray(history.records) && typeof history.earlierRecordsUnavailable === 'boolean'
    && typeof history.earlierRecordsPruned === 'boolean');
  const records = history.records.map(entry => copyReceipt(entry, true));
  requireProof(equal(records.at(-1) ?? null, receipt)
    && new Set(records.map(entry => entry.messageId)).size === records.length);

  return {
    record, target, status: value.status,
    createdAt: value.createdAt ?? null, updatedAt: value.updatedAt ?? null,
    involved: [...value.involvedSessionIds],
    pending: pending?.targetSessionId ?? null,
    receipt, records,
    earlierUnavailable: history.earlierRecordsUnavailable,
    earlierPruned: history.earlierRecordsPruned,
    safeLatest: history.records.at(-1)?.prompt === RESULT_PROMPT,
  };
}

export function recurring(record) {
  return record.kind !== 'after' && record.kind !== 'at';
}

export function approvalStamp(task, binding) {
  return createHash('sha256').update(JSON.stringify([1, task, binding])).digest('hex');
}

export function displayTarget({ kind, sessionId, expected = {} }) {
  return [kind, sessionId, expected.workspaceId, expected.cwd, expected.agentPreset].filter(Boolean).join(' · ');
}

function assertNewReceipt(before, after, observedAt, armedAt) {
  const receipt = after.receipt;
  requireProof(receipt !== null && after.safeLatest && after.pending === null
    && !before.records.some(entry => entry.messageId === receipt.messageId));
  const slot = epoch(receipt.scheduledAt);
  const delivered = epoch(receipt.deliveredAt);
  requireProof(slot <= delivered && delivered >= armedAt && delivered <= observedAt
    && (before.receipt === null || delivered >= epoch(before.receipt.deliveredAt)));
  const revisedAt = before.updatedAt === null ? delivered : Math.max(delivered, epoch(before.updatedAt) + 1);
  requireProof(epoch(after.updatedAt) === revisedAt);

  // Time and count retention can drop old acknowledgments. Every retained old acknowledgment
  // must still be an unchanged member of the old history, in append order.
  let previousIndex = 0;
  for (const retained of after.records.slice(0, -1)) {
    while (previousIndex < before.records.length && !equal(before.records[previousIndex], retained)) previousIndex++;
    requireProof(previousIndex < before.records.length);
    previousIndex++;
  }
  const pruned = after.records.length < before.records.length + 1;
  requireProof(after.earlierUnavailable === (before.earlierUnavailable || pruned)
    && after.earlierPruned === (before.earlierPruned || pruned));
}

function assertDestination(before, after, timed) {
  const sessionId = after.receipt.targetSessionId;
  if (before.target.kind === 'new') {
    requireProof(equal(before.target, after.target) && before.pending === sessionId
      && !before.records.some(entry => entry.targetSessionId === sessionId) && equal(before.involved, after.involved));
    return;
  }
  requireProof(before.pending === null && before.target.sessionId === sessionId
    && equal(after.target, { kind: 'session', sessionId })
    && equal(after.involved, [...new Set([...before.involved, sessionId])]));
  requireProof(before.target.kind !== 'new_once' || timed, 'schedule-target-changed');
}

export function checkTransition(before, after, observedAt, armedAt, resolveRecurringOccurrence) {
  if (after.status === 'paused') throw new Error('schedule-paused');
  const { scheduledAt: previousSlot, ...previousRule } = before.record;
  const { scheduledAt: currentSlot, ...currentRule } = after.record;
  requireProof(before.status === 'active' && before.createdAt === after.createdAt
    && equal(previousRule, currentRule), 'schedule-changed');
  if (equal(before.receipt, after.receipt)) {
    requireProof(before.target.kind === 'new' && before.pending === null && after.pending !== null
      && !before.records.some(entry => entry.targetSessionId === after.pending)
      && equal({ ...before, pending: after.pending }, after), 'schedule-changed');
    return false;
  }

  assertNewReceipt(before, after, observedAt, armedAt);
  const timed = previousSlot !== currentSlot || before.status !== after.status;
  assertDestination(before, after, timed);
  if (!timed) return false;

  const receiptSlot = after.receipt.scheduledAt;
  const slot = epoch(receiptSlot);
  requireProof(slot >= epoch(previousSlot));
  const occurrence = recurring(before.record)
    ? resolveRecurringOccurrence({ ...before.record, prompt: RESULT_PROMPT }, slot)
    : { occurrenceAt: previousSlot };
  requireProof(occurrence?.occurrenceAt === receiptSlot);
  const next = occurrence.nextScheduledAt;
  if (next === undefined) {
    requireProof(after.status === 'ended' && currentSlot === receiptSlot);
  } else {
    requireProof(after.status === 'active' && currentSlot === next && epoch(next) > slot);
  }
  return true;
}
