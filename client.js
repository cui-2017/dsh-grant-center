window.__ModuleLoader__.load({
  id: '@cui-2017/dsh-grant-center',
  factory(require) {
    const React = require('react');
    const { createElement: h, useEffect, useId, useRef, useState, useSyncExternalStore } = React;
    const namespace = 'local-grant-center-ui';
    const headerSlot = 'conversation.session.header.utilities';
    const cardSlot = 'conversation.input.dock';
    const tabs = ['current', 'all', 'tasks'];
    const pollMs = 12_000;
    const timeoutMs = 10_000;
    const maxRequestRows = 12;
    const maxReviewText = 200;
    const clientVersion = '0.1.4';

    const copy = {
      title: ['授权中心', 'Grant center'],
      count: ['有效授权 {count}', '{count} active grants'],
      waiting: ['待审 {count}', '{count} pending'],
      loading: ['正在读取授权状态…', 'Loading grants…'],
      offline: ['连接中断。请重新连接以查看授权状态。', 'Connection lost. Reconnect to view grants.'],
      unavailable: ['未能读取授权状态。请刷新重试。', 'Could not load grants. Refresh to try again.'],
      readLogin: ['登录已过期。请重新登录。', 'Sign-in expired. Sign in again.'],
      readSource: ['来源或安全校验未通过。请从已登录的 DSH 界面重新打开。', 'The source or security check failed. Reopen from the signed-in DSH interface.'],
      readRoute: ['当前地址无法访问授权中心。请刷新 DSH 界面。', 'The grant center route is unavailable at this address. Refresh the DSH interface.'],
      readGateway: ['网关或授权服务暂不可用。请稍后刷新。', 'The gateway or grant service is unavailable. Refresh in a moment.'],
      readNonJson: ['授权服务返回了网页或其他非数据内容。请刷新 DSH 界面。', 'The grant service returned a page or another unexpected format. Refresh the DSH interface.'],
      readNetwork: ['无法连接授权服务或请求超时。请检查连接后刷新。', 'The grant service could not be reached or the request timed out. Check your connection and refresh.'],
      readInvalid: ['授权服务返回的状态格式无效。请刷新 DSH 界面。', 'The grant service returned invalid status data. Refresh the DSH interface.'],
      readRefused: ['授权服务未能读取当前会话。请核对会话和连接。', 'The grant service could not read this session. Check the session and connection.'],
      readSession: ['请在本机普通主会话中查看授权状态。', 'Open an eligible local main session to view grants.'],
      readSessionChanged: ['会话或来源已变化。请刷新查看。', 'The session or source changed. Refresh to check again.'],
      readClock: ['设备时间已回退，扩展授权已停止。请核对设备时间。', 'The device clock went backwards and grants were suspended. Check the device time.'],
      readClosed: ['授权中心已关闭。请刷新 DSH 界面。', 'The grant center is closed. Refresh the DSH interface.'],
      readDiagnostic: ['{code} · 客户端 {version}', '{code} · Client {version}'],
      clientVersion: ['客户端 {version}', 'Client {version}'],
      inconsistent: ['待审数量与当前范围内的申请不一致。请刷新核对。', 'The pending count does not match the requests in this scope. Refresh to check again.'],
      refreshedAt: ['上次成功刷新 {time}', 'Last successful refresh {time}'],
      viewRef: ['会话短码 {ref}', 'Session reference {ref}'],
      refresh: ['刷新状态', 'Refresh status'],
      refreshing: ['正在刷新…', 'Refreshing…'],
      unknown: ['结果不明。请先核对当前状态及近期回执。', 'Outcome unknown. Review the current state and recent receipts before proceeding.'],
      stale: ['当前状态已变化。请核对刷新后的内容。', 'The state has changed. Review the refreshed details.'],
      saving: ['正在提交…', 'Submitting…'],
      accepted: ['已登记授权', 'Grant registered'],
      partialGrant: ['部分范围已登记', 'Some scopes registered'],
      covered: ['已有授权覆盖', 'Covered by an existing grant'],
      refused: ['本次操作未通过', 'Request refused'],
      refusedScopeChanged: ['目标、版本或执行环境已变化。请核对当前状态。', 'The target, version, or environment changed. Review the current state.'],
      refusedBusy: ['已有操作正在处理。请查看回执。', 'An operation is already in progress. Check recent receipts.'],
      proposalPending: ['申请待复核', 'Request pending review'],
      revised: ['修改意见已记录，本次未授权。', 'Feedback recorded. No grant was issued.'],
      dismissed: ['申请已取消。', 'Request canceled.'],
      paused: ['授权已暂停。', 'Grant paused.'],
      resumed: ['授权已恢复。恢复本身不会运行操作。', 'Grant resumed. Resuming does not run the operation.'],
      revoked: ['授权已撤销。', 'Grant revoked.'],
      close: ['关闭', 'Close'],
      current: ['当前会话', 'This session'],
      all: ['全部会话', 'All sessions'],
      tasks: ['自动化', 'Automation'],
      session: ['会话', 'Session'],
      task: ['自动化任务', 'Automation task'],
      selected: ['已选 {count} / {max}', '{count} of {max} selected'],
      noSelectedTargets: ['尚未勾选目标', 'No targets selected'],
      proposals: ['待审授权申请', 'Pending grant requests'],
      proposal: ['授权申请', 'Grant request'],
      grants: ['授权记录', 'Grants'],
      entries: ['{count} 项', 'Items {count}'],
      batchRef: ['批次 {ref}', 'Batch {ref}'],
      availableEntries: ['{count} 项可用', '{count} usable'],
      usableUses: ['可用 {count} 次', '{count} uses available'],
      sharedUsableUses: ['共享可用 {count} 次', '{count} shared uses available'],
      crossSessionShared: ['跨会话共享', 'Shared across sessions'],
      earliestExpiry: ['最早到期 {time}', 'Earliest expiry {time}'],
      scheduledExpiry: ['原有效期至 {time}', 'Scheduled expiry {time}'],
      registeredAt: ['登记于 {time}', 'Registered {time}'],
      grantId: ['授权编号', 'Grant ID'],
      noGrants: ['此处暂无授权。', 'No grants here yet.'],
      recent: ['最近回执', 'Recent receipts'],
      noRecent: ['暂无回执。', 'No receipts yet.'],
      routineReceipts: ['其他回执 · {count}', 'Other receipts · {count}'],
      requestUntil: ['本申请有效至 {time}', 'Request expires {time}'],
      grantUntil: ['有效至 {time}', 'Expires {time}'],
      sharedRemaining: ['同组共享剩余 {count} 次', '{count} remaining across this group'],
      sharedTargetRemaining: ['本项最多 {count} 次（共享）', 'Up to {count} for this item (shared)'],
      remaining: ['剩余 {count} 次', '{count} remaining'],
      budgetShared: ['所选作用域共享 {count} 次', '{count} uses shared across selected scopes'],
      budgetIndependent: ['每个所选作用域各 {count} 次', '{count} uses per selected scope'],
      duration: ['有效期 {minutes} 分钟', 'Valid for {minutes} minutes'],
      durationInput: ['有效期（分钟）', 'Duration (minutes)'],
      usesInput: ['次数', 'Uses'],
      reason: ['申请说明', 'Reason for request'],
      textCount: ['{count} / {max}', '{count} / {max}'],
      textInvalid: ['请使用普通文字和换行，最多 {max} 字。', 'Use plain text and line breaks, up to {max} characters.'],
      scope: ['授权范围', 'Grant scope'],
      action: ['操作', 'Operation'],
      effects: ['效果', 'Effects'],
      target: ['完整目标', 'Full target'],
      read: ['读取一个文本文件', 'Read one text file'],
      create: ['新建一个文本文件', 'Create one text file'],
      program: ['运行一个登记程序', 'Run one registered program'],
      readShort: ['读取文本', 'Read text'],
      createShort: ['新建文本', 'Create text'],
      programShort: ['运行程序', 'Run program'],
      readEffect: ['读取指定文本文件。后续经授权的读取可能把文本返回给请求操作的助手。', 'Reads the specified text file. A later authorized read can return text to the requesting assistant.'],
      createEffect: ['在指定路径新建文本文件，已有文件会保留。实际内容由后续获准的操作提交。', 'Creates a text file at the specified path. Existing files are preserved. A later authorized operation supplies the content.'],
      onlyRegister: ['授权只登记权限。实际操作另行触发。', 'This registers permission only. The operation is triggered separately.'],
      accept: ['接受', 'Accept'],
      modify: ['修改', 'Modify'],
      cancel: ['取消', 'Cancel'],
      back: ['返回', 'Back'],
      acceptNarrowed: ['接受调整后的范围', 'Accept narrowed scope'],
      narrowHint: ['可减选范围、缩短时间或减少次数。', 'You can remove scopes, shorten the duration, or reduce the number of uses.'],
      feedback: ['修改意见', 'Requested changes'],
      return: ['提交修改意见', 'Submit feedback'],
      expiredRequest: ['申请已过期。', 'Request expired.'],
      pause: ['暂停', 'Pause'],
      resume: ['复核恢复', 'Review and resume'],
      confirmResume: ['确认恢复', 'Confirm resume'],
      reviewResume: ['核对上方原授权范围、剩余次数与到期时间。', 'Review the existing scope, remaining uses, and expiration above.'],
      revoke: ['撤销', 'Revoke'],
      confirmRevoke: ['确认撤销', 'Confirm revocation'],
      reviewRevoke: ['撤销后可通过新申请重新授权。', 'A new request is required to grant this scope again.'],
      active: ['有效', 'Active'],
      pausedState: ['已暂停', 'Paused'],
      revokedState: ['已撤销', 'Revoked'],
      expired: ['已过期', 'Expired'],
      spent: ['次数已用尽', 'Uses exhausted'],
      invalid: ['已失效', 'Invalidated'],
      ok: ['成功', 'Succeeded'],
      failed: ['失败', 'Failed'],
      partial: ['部分完成', 'Partially completed'],
      unknownStatus: ['结果不明', 'Outcome unknown'],
      statusRecorded: ['已记录', 'Recorded'],
      statusStopped: ['已停止', 'Stopped'],
      statusChecking: ['待核对', 'Awaiting review'],
      newRequest: ['新建申请', 'New request'],
      checkRequest: ['提交申请以复核', 'Submit for review'],
      fullPaths: ['文本文件路径', 'Text file paths'],
      pathLines: ['每行一个绝对路径。每个路径须在所选各会话的工作区内。', 'Enter one absolute path per line. Each path must be within every selected session’s workspace.'],
      requestRows: ['{count} / {max} 项授权范围', '{count} of {max} grant scopes'],
      requestLimit: ['路径数 × 会话数最多 {max} 项。', 'Paths × sessions may cover up to {max} scopes.'],
      duplicatePaths: ['同一路径只填写一次。', 'Enter each path once.'],
      chooseProgram: ['选择已登记程序', 'Choose a registered program'],
      noProgram: ['本机目录暂无已登记程序。', 'The local catalog has no registered programs.'],
      noSessions: ['暂无可授权的主会话。', 'No eligible main sessions.'],
      noTasks: ['暂无可授权的自动化任务。', 'No eligible automation tasks.'],
      taskHint: ['任务须使用仅查看脱敏回执的提示词。确认授权后，程序由后续符合条件的定时触发运行。', 'A task needs a result-only prompt. Once authorized, the program runs on later eligible scheduled occurrences.'],
      independent: ['每个作用域独立计次', 'Count uses separately for each scope'],
      shared: ['所选作用域共享次数', 'Share uses across selected scopes'],
      pathError: ['每行须为文本文件的完整绝对路径。', 'Each line must be a full absolute path to a text file.'],
      expiredReview: ['授权已过期。', 'Grant expired.'],
    };

    function bounded(value, max) {
      const text = String(value);
      if (!/^[0-9]+$/.test(text)) return null;
      const number = Number(text);
      return Number.isSafeInteger(number) && number >= 1 && number <= max ? number : null;
    }

    function reviewText(value, max) {
      const text = value.replace(/\r\n?/g, '\n').trim();
      if (!text || text.length > max || /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(text)) return null;
      return text;
    }

    function isAbsoluteFile(value) {
      return value.length > 1 && value.length <= 2048 && value === value.trim() && !/[\\/]$/.test(value)
        && !/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(value)
        && /^(?:\/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\)/.test(value);
    }

    function fileTargets(value) {
      const paths = value.split(/\r\n?|\n/).filter(line => line.trim());
      if (paths.length > maxRequestRows) return { paths, error: 'requestLimit' };
      if (paths.some(path => !isAbsoluteFile(path))) return { paths, error: 'pathError' };
      return { paths, error: new Set(paths).size === paths.length ? undefined : 'duplicatePaths' };
    }

    function targetFields(paths, subjectCount) {
      if (subjectCount < 1 || !paths.length || paths.length * subjectCount > maxRequestRows) return null;
      return paths.length === 1 ? { target: paths[0] } : { targets: paths };
    }

    function selectedProposalRows(proposal, selected) {
      return proposal.rows.filter(row => selected.includes(row.id));
    }

    function acceptPayload(proposal, selected, minutes, uses) {
      const time = bounded(minutes, proposal.minutes);
      const count = bounded(uses, proposal.uses);
      const rows = selectedProposalRows(proposal, selected).map(row => row.id);
      if (!time || !count || !rows.length || rows.length !== selected.length) return null;
      return { op: 'accept', id: proposal.id, revision: proposal.revision, selected: rows, minutes: time, uses: count };
    }

    const proposalKey = proposal => JSON.stringify([proposal.id, proposal.revision]);

    function approvalDraft(proposal) {
      return { selected: proposal.rows.map(row => row.id), minutes: String(proposal.minutes),
        uses: String(proposal.uses), feedback: '', editing: false, until: proposal.until };
    }

    function matchesDraft(proposal, payload, draft = approvalDraft(proposal)) {
      const expected = acceptPayload(proposal, draft.selected, draft.minutes, draft.uses);
      return !!expected && Array.isArray(payload.selected) && expected.minutes === payload.minutes && expected.uses === payload.uses
        && expected.selected.length === payload.selected.length && expected.selected.every((id, index) => id === payload.selected[index]);
    }

    const replyWithoutReceipt = { revise: 'revised', dismiss: 'dismissed', pause: 'paused', resume: 'resumed', revoke: 'revoked' };
    const statuses = {
      accepted: ['success', 'accepted'], partial: ['warning', 'partialGrant'],
      covered: ['success', 'covered'], pending: ['success', 'proposalPending'],
    };

    function commandReceipt(op, value) {
      const allowed = op === 'propose' ? ['pending', 'covered'] : op === 'accept' ? ['accepted', 'partial'] : [];
      if (!allowed.length) return value === undefined && (op === 'view' || Object.hasOwn(replyWithoutReceipt, op));
      return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 2
        && Object.hasOwn(value, 'status') && allowed.includes(value.status)
        && Object.hasOwn(value, 'detail') && typeof value.detail === 'string' && !!value.detail.trim();
    }

    function readHttpIssue(status) {
      if (status === 401) return { key: 'readLogin', code: 'GC-401' };
      if (status === 403) return { key: 'readSource', code: 'GC-403' };
      if (status === 404 || status === 405) return { key: 'readRoute', code: 'GC-ROUTE' };
      if ([502, 503, 504].includes(status)) return { key: 'readGateway', code: 'GC-GATEWAY' };
      return null;
    }

    function refusalKey(error, fallback) {
      switch (error) {
        case '仅限经核实的本人通过 DSH 界面操作。': return 'readSource';
        case '请选择本机的普通主会话。':
        case '仅可使用已核实的本机主会话，原生操作不受影响。': return 'readSession';
        case '会话或来源已变化，请刷新查看。': return 'readSessionChanged';
        case '时钟已回退。已停止扩展授权，请核对设备时间。': return 'readClock';
        case '授权中心已关闭。': return 'readClosed';
        default: return fallback;
      }
    }

    function commandRefusalKey(error) {
      switch (error) {
        case '范围已变化。':
        case '此确认已失效。请刷新核对。':
        case '请选择当前界面上的有效项目。':
        case '预览或确认已失效，请先查看当前状态。': return 'stale';
        case '目标、版本或执行环境变化，本次未获授权。': return 'refusedScopeChanged';
        case '此会话有一笔操作正在处理，请查看回执。': return 'refusedBusy';
        default: return refusalKey(error, 'refused');
      }
    }

    async function request(fetch, body, signal) {
      const reading = body.op === 'view';
      const changing = !reading && body.op !== 'displayed';
      const failed = (key, code) => reading ? { readIssue: { key, code } } : { uncertain: true };
      const invalid = () => failed('readInvalid', 'GC-DATA');
      let response;
      try {
        response = await fetch('dsh-grant-center/v1', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
          headers: { 'Content-Type': 'application/json', 'X-DSH-Grant-Center': '1' }, body: JSON.stringify(body),
        });
      } catch {
        return failed('readNetwork', 'GC-NET');
      }
      const httpIssue = reading && readHttpIssue(response.status);
      if (httpIssue) return { readIssue: httpIssue };
      if (!reading && response.status !== 200 && !(changing && response.status === 400)) return invalid();

      try {
        if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
          return failed('readNonJson', 'GC-TYPE');
        }
        const data = await response.json();
        if (data?.uncertain === true) return invalid();
        if (data?.ok === false && typeof data.error === 'string' && data.error) {
          if (reading) return failed(refusalKey(data.error, 'readRefused'), 'GC-REFUSED');
          if (changing && response.status === 400 && data.uncertain === false && data.error.trim()
            && Object.keys(data).length === 3) return { refused: commandRefusalKey(data.error) };
          return invalid();
        }
        if (!response.ok || data?.ok !== true) return invalid();
        if (body.op === 'displayed') return Object.keys(data).length === 1 ? { displayed: true } : { uncertain: true };
        if (changing && (data.uncertain !== undefined || data.error !== undefined)) return invalid();
        const view = data.view;
        if (!view || typeof view.token !== 'string' || !view.token || !Number.isSafeInteger(view.revision)
          || !Number.isSafeInteger(view.active) || !Number.isSafeInteger(view.waiting)
          || !['grants', 'proposals', 'recent', 'sessions', 'tasks', 'programs'].every(key => Array.isArray(view[key]))) {
          return invalid();
        }
        if (!commandReceipt(body.op, data.receipt)) return invalid();
        return data.receipt ? { view, receipt: data.receipt } : { view };
      } catch (error) {
        if (signal?.aborted || error?.name !== 'SyntaxError') return failed('readNetwork', 'GC-NET');
        return failed('readInvalid', 'GC-DATA');
      }
    }

    function commandNotice(op, { view, receipt, refused }) {
      if (!view) return refused ? { kind: 'error', key: refused } : { kind: 'unknown', key: 'unknown' };
      if (!commandReceipt(op, receipt)) return { kind: 'unknown', key: 'unknown' };
      if (!receipt) return { kind: 'success', key: replyWithoutReceipt[op] };
      const [kind, key] = statuses[receipt.status];
      return { kind, key, detail: receipt.detail };
    }

    function authorizationRow({ id, scope, subject, label, action, target, effects }) {
      return { id, scope, subject, label, action, target, effects };
    }

    const shortActions = { read: 'readShort', create: 'createShort', program: 'programShort' };

    function actionSummary(rows) {
      return [...new Set(rows.map(row => row.action).filter(action => Object.hasOwn(shortActions, action)))].map(action => shortActions[action]);
    }

    function safeReason(value) {
      return typeof value === 'string' ? reviewText(value, maxReviewText) : null;
    }

    function briefReason(reason) {
      if (!reason) return null;
      const characters = Array.from(reason.replace(/\s+/gu, ' '));
      return characters.length <= 72 ? characters.join('') : `${characters.slice(0, 72).join('')}…`;
    }

    function remainingGrantUses(grant, now) {
      if (!['active', 'paused'].includes(grant.status) || !(grant.expires > now) || !(grant.remaining > 0)) return null;
      return grant.action === 'create' ? 1 : grant.remaining;
    }

    function grantGroups(tab, sessionId, grants, now) {
      const groups = new Map();
      for (const grant of grants) {
        const key = JSON.stringify([tab, sessionId, grant.group ? 'group' : 'grant', grant.group || grant.id]);
        const rows = groups.get(key) ?? [];
        rows.push(grant);
        groups.set(key, rows);
      }
      return Array.from(groups, ([key, rows]) => {
        const available = rows.filter(grant => grant.status === 'active' && remainingGrantUses(grant, now) !== null);
        const shared = available.filter(grant => grant.shared === true);
        const remaining = available.filter(grant => grant.shared !== true).reduce((sum, grant) => sum + remainingGrantUses(grant, now), 0);
        const sharedPool = shared.length ? Math.min(...shared.map(grant => grant.remaining)) : 0;
        const reasons = new Set(rows.map(grant => grant.groupReason).filter(Boolean));
        const group = rows[0].group;
        return {
          key, rows, actions: actionSummary(rows), available: available.length, remaining,
          shortRef: typeof group === 'string' ? /^[a-z0-9]{8}/i.exec(group)?.[0] : undefined,
          created: Math.max(0, ...rows.map(grant => grant.created ?? 0)),
          sharedRemaining: shared.every(grant => grant.action === 'create') ? Math.min(sharedPool, shared.length) : sharedPool,
          crossSessionShared: rows.some(grant => grant.crossSessionShared === true),
          reason: reasons.size === 1 ? reasons.values().next().value : null,
        };
      }).sort((a, b) => b.created - a.created);
    }

    function receiptNeedsAttention({ status }) {
      return ['failed', 'partial', 'unknown', 'refused', 'refusal', 'invalid', 'expired', 'claimed', 'started'].includes(status);
    }

    function scopedView(tab, sessionId, { grants, proposals, recent, sessions, tasks, programs, warning, waiting, viewRef }) {
      const scope = tab === 'tasks' ? 'task' : 'session';
      const hasId = item => typeof item?.id === 'string' && !!item.id;
      const inScope = row => hasId(row) && row.scope === scope && (tab !== 'current' || row.subject === sessionId);
      const visibleGrants = grants.filter(inScope);
      const visibleProposals = proposals.filter(item => hasId(item) && item.subject === sessionId && Array.isArray(item.rows)
        && item.rows.length && item.rows.every(inScope));
      return {
        active: visibleGrants.filter(row => row.status === 'active').length, waiting: visibleProposals.length, warning,
        consistent: waiting === visibleProposals.length,
        viewRef: typeof viewRef === 'string' && /^[a-z0-9]{8}$/i.test(viewRef) ? viewRef : undefined,
        grants: visibleGrants
          .map(row => {
            const { revision, group, groupReason, created, expires, remaining, shared, status, reason, crossSessionShared } = row;
            const hasGroup = typeof group === 'string' && !!group;
            return { ...authorizationRow(row), revision, group: hasGroup ? group : undefined,
              groupReason: hasGroup ? safeReason(groupReason) : null, created: Number.isFinite(created) && created > 0 ? created : undefined,
              expires, remaining, shared, status, reason,
              crossSessionShared: hasGroup && row.scope === 'session' && shared === true && crossSessionShared === true };
          }),
        proposals: visibleProposals.map(item => {
          const { id, revision, reason, rows, minutes, uses, shared, until, interactive } = item;
          return { id, revision, reason: safeReason(reason), rows: rows.map(authorizationRow), minutes, uses, shared, until, interactive: interactive === true };
        }),
        recent: recent.filter(item => hasId(item) && item.scope === scope && (tab !== 'current' || item.current === true))
          .map(({ id, time, label, kind, status, detail }) => ({ id, time, label, kind, status, detail })),
        sessions: tab === 'tasks' ? [] : sessions.filter(item => hasId(item) && (tab !== 'current' || item.id === sessionId))
          .map(({ id, label }) => ({ id, label })),
        tasks: tab === 'tasks' ? tasks.filter(hasId).map(({ id, label, target, status }) => ({ id, label, target, status })) : [],
        programs: programs.filter(hasId).map(({ id, label, effects }) => ({ id, label, effects })),
      };
    }

    function noticeFor(notice, origin, tab) {
      return notice?.origin === origin && notice.tab === tab ? notice : null;
    }

    function hasArea(rect) {
      return rect.width > 0 && rect.height > 0;
    }

    function visibleIntersection(entry) {
      return entry.isIntersecting && hasArea(entry.boundingClientRect) && hasArea(entry.intersectionRect);
    }

    function displayPayload(sessionId, token, proposal, now) {
      if (!token || proposal?.interactive !== true || !Number.isSafeInteger(proposal.revision) || !(proposal.until > now)) return null;
      return { op: 'displayed', sessionId, tab: 'current', token, id: proposal.id, revision: proposal.revision };
    }

    function recordDisplayAttempt(attempts, sessionId, proposal, now) {
      for (const [key, until] of attempts) if (until <= now) attempts.delete(key);
      const key = JSON.stringify([sessionId, proposal.id, proposal.revision]);
      if (attempts.has(key)) return false;
      attempts.set(key, proposal.until);
      return true;
    }

    function observeDisplayed(node, report) {
      const doc = node.ownerDocument;
      const win = doc.defaultView;
      if (!win?.IntersectionObserver) return undefined;
      let observer;
      function observe() {
        observer?.disconnect();
        observer = undefined;
        if (doc.visibilityState !== 'visible' || win.navigator.onLine === false) return;
        const next = new win.IntersectionObserver(entries => {
          if (observer !== next || !node.isConnected || doc.visibilityState !== 'visible' || win.navigator.onLine === false) return;
          if (node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) return;
          const entry = entries.at(-1);
          if (entry && visibleIntersection(entry)) void report();
        }, { threshold: [0, Number.EPSILON] });
        observer = next;
        observer.observe(node);
      }
      doc.addEventListener('visibilitychange', observe);
      win.addEventListener('online', observe);
      observe();
      return () => {
        observer?.disconnect();
        observer = undefined;
        doc.removeEventListener('visibilitychange', observe);
        win.removeEventListener('online', observe);
      };
    }

    const emptyTab = Object.freeze({ view: null, phase: 'loading', refreshedAt: 0, viewRef: undefined });
    const offlineIssue = Object.freeze({ key: 'offline', code: 'GC-OFFLINE' });

    function controller(sessionId, doc, previousNotice, rememberUnknown, displayAttempts = new Map()) {
      const win = doc.defaultView;
      const listeners = new Set();
      const seats = new Set();
      const watched = new Map();
      const reads = new Map();
      const pendingRefresh = new Set();
      const reports = new Set();
      const tokens = new Map();
      const recovered = previousNotice ? { ...previousNotice, origin: previousNotice.tab === 'current' ? 'dock' : 'panel' } : null;
      let state = { views: {}, drafts: new Map(), busy: false, header: false, notice: recovered };
      let timer;
      let mutation;
      let disposed = false;

      function publish(update) {
        if (disposed) return;
        state = { ...state, ...update };
        for (const listener of listeners) listener();
      }

      function show(tab, snapshot) {
        publish({ views: { ...state.views, [tab]: snapshot } });
      }

      function applyView(tab, { token, ...view }) {
        const scoped = scopedView(tab, sessionId, view);
        if (!scoped.consistent) {
          readFailed(tab, 'inconsistent', { key: 'inconsistent', code: 'GC-SCOPE' }, scoped.viewRef);
          return;
        }
        tokens.set(tab, token);
        show(tab, { view: scoped, phase: 'ready', refreshedAt: Date.now(), viewRef: scoped.viewRef });
      }

      function readFailed(tab, phase, readIssue, viewRef) {
        const previous = state.views[tab] ?? emptyTab;
        tokens.delete(tab);
        show(tab, { ...previous, view: null, phase, readIssue, viewRef: viewRef ?? previous.viewRef });
      }

      function saveDraft(proposal, changes) {
        if (disposed || mutation || proposal.until <= Date.now()) return;
        const now = Date.now();
        const key = proposalKey(proposal);
        const drafts = new Map([...state.drafts].filter(([, draft]) => draft.until > now));
        drafts.set(key, { ...(drafts.get(key) ?? approvalDraft(proposal)), ...changes });
        publish({ drafts });
      }

      function clearDockSuccess() {
        if (noticeFor(state.notice, 'dock', 'current')?.kind === 'success') publish({ notice: null });
      }

      function begin() {
        const aborter = new AbortController();
        const timeout = win.setTimeout(() => aborter.abort(), timeoutMs);
        return {
          signal: aborter.signal,
          stop() { win.clearTimeout(timeout); aborter.abort(); },
          finish() { win.clearTimeout(timeout); },
        };
      }

      function clearReads() {
        for (const read of reads.values()) read.stop();
        reads.clear();
      }

      async function refresh(tab) {
        if (disposed || doc.hidden || reads.has(tab)) return;
        if (win.navigator.onLine === false) {
          if (state.views[tab]?.phase !== 'offline') readFailed(tab, 'offline', offlineIssue);
          return;
        }
        if (mutation) {
          pendingRefresh.add(tab);
          return;
        }
        const read = begin();
        reads.set(tab, read);
        const result = await request(win.fetch.bind(win), { op: 'view', sessionId, tab }, read.signal);
        read.finish();
        if (reads.get(tab) !== read || disposed) return;
        reads.delete(tab);
        if (result.view) applyView(tab, result.view);
        else readFailed(tab, 'unavailable', result.readIssue);
      }

      function refreshOpenTabs() {
        void refresh('current');
        for (const tab of watched.keys()) if (tab !== 'current') void refresh(tab);
      }

      function syncVisibility() {
        if (!disposed && !doc.hidden && (watched.size > 0 || [...seats].some(seat => seat.visible))) {
          if (timer === undefined) timer = win.setInterval(refreshOpenTabs, pollMs);
          return;
        }
        if (timer !== undefined) win.clearInterval(timer);
        timer = undefined;
      }

      function windowRestored() {
        if (seats.size || watched.size) refreshOpenTabs();
      }

      function visibilityChanged() {
        syncVisibility();
        if (!doc.hidden) {
          windowRestored();
          return;
        }
        clearReads();
        tokens.clear();
        const views = Object.fromEntries(Object.entries(state.views).map(([tab, snapshot]) => [tab,
          snapshot.view ? { ...snapshot, phase: 'refreshing' } : snapshot]));
        publish({ views });
      }

      function disconnected() {
        clearReads();
        tokens.clear();
        for (const tab of new Set(['current', ...watched.keys(), ...Object.keys(state.views)])) readFailed(tab, 'offline', offlineIssue);
      }

      function attach(node, kind) {
        const firstSeat = seats.size === 0;
        const seat = { kind, visible: !win.IntersectionObserver };
        seats.add(seat);
        function syncHeader() {
          const header = [...seats].some(item => item.kind === 'header' && item.visible);
          if (header !== state.header) publish({ header });
        }
        const observer = win.IntersectionObserver && new win.IntersectionObserver(entries => {
          if (!seats.has(seat)) return;
          seat.visible = entries.some(visibleIntersection);
          syncHeader();
          syncVisibility();
        });
        observer?.observe(node);
        syncHeader();
        syncVisibility();
        if (firstSeat) void refresh('current');
        return () => {
          observer?.disconnect();
          seats.delete(seat);
          syncHeader();
          syncVisibility();
        };
      }

      function watch(tab) {
        watched.set(tab, (watched.get(tab) ?? 0) + 1);
        syncVisibility();
        void refresh(tab);
        return () => {
          const count = watched.get(tab) ?? 1;
          if (count > 1) {
            watched.set(tab, count - 1);
            return;
          }
          watched.delete(tab);
          syncVisibility();
          if (tab === 'current') return;
          pendingRefresh.delete(tab);
          reads.get(tab)?.stop();
          reads.delete(tab);
          tokens.delete(tab);
          const { refreshedAt, viewRef } = state.views[tab] ?? emptyTab;
          show(tab, { ...emptyTab, refreshedAt, viewRef });
        };
      }

      async function reportDisplayed(id, revision) {
        if (disposed || mutation || doc.visibilityState !== 'visible' || win.navigator.onLine === false) return false;
        const snapshot = state.views.current;
        if (snapshot?.phase !== 'ready') return false;
        const proposal = snapshot.view.proposals.find(item => item.id === id && item.revision === revision);
        const now = Date.now();
        const payload = displayPayload(sessionId, tokens.get('current'), proposal, now);
        if (!payload || !recordDisplayAttempt(displayAttempts, sessionId, proposal, now)) return false;
        const report = begin();
        reports.add(report);
        const result = await request(win.fetch.bind(win), payload, report.signal);
        report.finish();
        reports.delete(report);
        return result.displayed === true;
      }

      async function mutate(event, tab, origin, payload) {
        if (disposed || mutation || doc.hidden || win.navigator.onLine === false
          || event.type !== 'click' || event.nativeEvent?.isTrusted !== true) return false;
        const snapshot = state.views[tab];
        const view = snapshot?.view;
        const token = tokens.get(tab);
        const noticeScope = { origin, tab };
        let valid = !!(snapshot?.phase === 'ready' && view && token && payload);
        if (valid && payload.op !== 'propose') {
          const proposal = ['accept', 'dismiss', 'revise'].includes(payload.op);
          const item = (proposal ? view.proposals : view.grants).find(row => row.id === payload.id);
          valid = !!item && item.revision === payload.revision;
          if (valid && proposal) valid = item.until > Date.now();
          if (valid && payload.op === 'accept') {
            valid = matchesDraft(item, payload, state.drafts.get(proposalKey(item)));
          }
          if (valid && payload.op === 'resume') valid = item.status === 'paused' && item.expires > Date.now() && item.remaining > 0;
          if (valid && payload.op === 'pause') valid = item.status === 'active';
          if (valid && payload.op === 'revoke') valid = ['active', 'paused'].includes(item.status);
        }
        if (!valid) {
          publish({ notice: { ...noticeScope, kind: 'error', key: 'stale' } });
          void refresh(tab);
          return false;
        }

        clearReads();
        const operation = begin();
        const unknown = { ...noticeScope, kind: 'unknown', key: 'unknown' };
        mutation = { operation, unknown };
        publish({ busy: true, notice: { ...noticeScope, kind: 'pending', key: 'saving' } });
        const result = await request(win.fetch.bind(win), { ...payload, sessionId, tab, token }, operation.signal);
        operation.finish();
        if (disposed) return false;
        mutation = undefined;
        tokens.clear();
        const notice = { ...noticeScope, ...commandNotice(payload.op, result) };
        rememberUnknown(notice.kind === 'unknown' ? notice : null);
        const succeeded = !!result.view && (notice.kind === 'success' || notice.kind === 'warning');
        const views = Object.fromEntries(Object.entries(state.views).map(([key, value]) => [key,
          value.view ? { ...value, phase: 'refreshing' } : value]));
        publish({ busy: false, views, notice });
        if (result.view && !doc.hidden && win.navigator.onLine !== false && (tab === 'current' || watched.has(tab))) applyView(tab, result.view);
        if ((!result.view || notice.kind === 'unknown') && (tab === 'current' || watched.has(tab))) void refresh(tab);
        if (tab !== 'current') void refresh('current');
        for (const other of watched.keys()) if (other !== tab && other !== 'current') void refresh(other);
        for (const pending of pendingRefresh) void refresh(pending);
        pendingRefresh.clear();
        return succeeded;
      }

      doc.addEventListener('visibilitychange', visibilityChanged);
      win.addEventListener('focus', windowRestored);
      win.addEventListener('online', windowRestored);
      win.addEventListener('offline', disconnected);
      return {
        attach, watch, refresh, mutate, reportDisplayed, saveDraft, clearDockSuccess,
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        dispose() {
          disposed = true;
          syncVisibility();
          clearReads();
          for (const report of reports) report.stop();
          reports.clear();
          if (mutation) {
            rememberUnknown(mutation.unknown);
            mutation.operation.stop();
          }
          tokens.clear();
          doc.removeEventListener('visibilitychange', visibilityChanged);
          win.removeEventListener('focus', windowRestored);
          win.removeEventListener('online', windowRestored);
          win.removeEventListener('offline', disconnected);
          listeners.clear();
        },
      };
    }

    function button(label, onClick, options = {}) {
      return h('button', { ...options, type: 'button', onClick }, label);
    }

    function textField(label, element) {
      return h('label', { className: 'dgc-field' }, h('span', null, label), element);
    }

    function ReviewField({ label, value, setValue, t }) {
      const id = useId();
      const invalid = !!value.trim() && !reviewText(value, maxReviewText);
      return h('label', { className: 'dgc-field' }, h('span', null, label),
        h('textarea', { rows: 2, maxLength: maxReviewText, value, onChange: e => setValue(e.target.value),
          'aria-describedby': id, 'aria-invalid': invalid }),
        h('small', { id, className: 'dgc-muted' }, invalid ? t('textInvalid', { max: maxReviewText })
          : t('textCount', { count: value.length, max: maxReviewText })));
    }

    function numberField(label, value, max, set) {
      return textField(label, h('input', { type: 'number', min: 1, max, step: 1, value, onChange: e => set(e.target.value) }));
    }

    const date = (time, locale, timeStyle = 'short') => Number.isFinite(time) && time > 0
      ? new Date(time).toLocaleString(locale, { dateStyle: 'medium', timeStyle }) : '—';

    function Notice({ state, origin, tab, t, clearSuccess }) {
      const notice = noticeFor(state.notice, origin, tab);
      return h('div', { className: 'dgc-notice dgc-detail', role: 'status', 'aria-atomic': true, 'data-kind': notice?.kind },
        notice?.key && h('strong', null, t(notice.key)), notice?.detail && h('p', { lang: 'zh', dir: 'auto' }, notice.detail),
        clearSuccess && notice?.kind === 'success' && button(t('close'), clearSuccess));
    }

    function ReadStatus({ snapshot, t }) {
      const issue = snapshot.readIssue;
      return h('p', { role: 'status', className: 'dgc-detail dgc-muted' },
        t(issue?.key ?? snapshot.phase), issue && ' ',
        issue && h('small', null, t('readDiagnostic', { code: issue.code, version: clientVersion })));
    }

    function scopeName(t, item) {
      return h('span', { className: 'dgc-scope' },
        h('strong', { dir: 'auto' }, item.label || item.subject),
        h('small', { className: 'dgc-muted' }, t(item.scope), ' · ', h('code', { dir: 'auto' }, item.subject)));
    }

    function effects(t, item) {
      return h('div', { className: 'dgc-column' },
        h('span', null, t(item.action)),
        h('div', null, h('small', { className: 'dgc-muted' }, t('target')), h('br'), h('code', { dir: 'auto' }, item.target)),
        h('p', { className: 'dgc-detail' }, h('small', { className: 'dgc-muted' }, t('effects')), h('br'), item.effects));
    }

    function ApprovalCard({ proposal, draft, update, t, locale, send, disabled, reportDisplayed, defaultExpanded, heading = 'h3' }) {
      const { editing, selected, minutes, uses, feedback } = draft ?? approvalDraft(proposal);
      const { id, revision } = proposal;
      const headingId = useId();
      const [open, setOpen] = useState(undefined);
      const expanded = open ?? defaultExpanded;
      const detailId = `${headingId}-details`;
      const card = useRef(null);
      const firstScope = useRef(null);
      const modifyButton = useRef(null);
      const enterFocus = useRef(false);
      const restoreFocus = useRef(false);
      const expired = proposal.until <= Date.now();
      const payload = acceptPayload(proposal, selected, minutes, uses);
      const base = { id, revision };
      const chosen = selectedProposalRows(proposal, selected);
      const readOnly = disabled || expired;
      const feedbackText = reviewText(feedback, maxReviewText);

      useEffect(() => {
        if (expanded && card.current && reportDisplayed && !readOnly) {
          return observeDisplayed(card.current, () => reportDisplayed(id, revision));
        }
      }, [id, revision, reportDisplayed, readOnly, expanded]);

      function edit() {
        enterFocus.current = true;
        update({ editing: true });
      }

      useEffect(() => {
        if (editing && enterFocus.current) {
          enterFocus.current = false;
          firstScope.current?.focus({ preventScroll: true });
        }
        if (!editing && restoreFocus.current) {
          restoreFocus.current = false;
          modifyButton.current?.focus({ preventScroll: true });
        }
      }, [editing]);

      const details = expanded && h('div', { ref: card, id: detailId, className: 'dgc-disclosure-body dgc-column' },
        proposal.reason && h('p', { className: 'dgc-detail' }, proposal.reason),
        h('ul', { className: 'dgc-column', 'aria-label': t('scope') }, (editing ? proposal.rows : chosen).map((row, index) => h('li', { key: row.id, className: 'dgc-scope' },
          editing ? h('label', { className: 'dgc-option' }, h('input', {
            type: 'checkbox', ref: index === 0 ? firstScope : undefined, checked: selected.includes(row.id), disabled: readOnly,
            onChange: e => update({ selected: e.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id) }),
          }), scopeName(t, row)) : scopeName(t, row), effects(t, row)))),
        h('p', { className: 'dgc-muted' }, t('onlyRegister')),
        editing ? h('div', { className: 'dgc-column' },
          h('p', null, t('narrowHint')),
          h('div', { className: 'dgc-fields' }, numberField(t('durationInput'), minutes, proposal.minutes, value => update({ minutes: value })),
            numberField(t('usesInput'), uses, proposal.uses, value => update({ uses: value }))),
          h('p', { className: 'dgc-muted' }, t('selected', { count: chosen.length, max: proposal.rows.length }),
            payload && ` · ${t(proposal.shared ? 'budgetShared' : 'budgetIndependent', { count: payload.uses })}`),
          h('div', { className: 'dgc-row' },
            button(t('acceptNarrowed'), e => void send(e, payload), { className: 'dgc-primary', disabled: readOnly || !payload }),
            button(t('back'), () => {
              restoreFocus.current = true;
              update({ editing: false });
            })),
          h(ReviewField, { label: t('feedback'), value: feedback, setValue: value => update({ feedback: value }), t }),
          h('div', { className: 'dgc-row' }, button(t('return'), e => void send(e, { ...base, op: 'revise', feedback: feedbackText }), { disabled: readOnly || !feedbackText })))
          : h(React.Fragment, null,
            payload && h('p', { className: 'dgc-muted' }, t('duration', { minutes: payload.minutes }), ' · ',
              t(proposal.shared ? 'budgetShared' : 'budgetIndependent', { count: payload.uses })),
            h('div', { className: 'dgc-row' },
              button(t(draft ? 'acceptNarrowed' : 'accept'), e => void send(e, payload), { className: 'dgc-primary', disabled: readOnly || !payload }),
              button(t('modify'), edit, { disabled: readOnly, ref: modifyButton }),
              button(t('cancel'), e => void send(e, { ...base, op: 'dismiss' }), { disabled: readOnly }))));
      const summaryActions = chosen.length ? actionSummary(chosen).map(key => t(key)) : [t('noSelectedTargets')];
      const summaryExpiry = expired ? t('expiredRequest') : t('requestUntil', { time: date(proposal.until, locale) });
      const summary = h('span', { className: 'dgc-summary' },
        h('strong', null, t('proposal'), ' · ', t('selected', { count: chosen.length, max: proposal.rows.length })),
        h('span', { className: 'dgc-muted' }, [...summaryActions, summaryExpiry].join(' · ')),
        !expanded && proposal.reason && h('span', { dir: 'auto', className: 'dgc-summary-reason' }, briefReason(proposal.reason)));
      return h('article', { className: 'dgc-disclosure dgc-pending', 'aria-labelledby': headingId },
        h(heading, { id: headingId }, button(summary, () => setOpen(!expanded), {
          className: 'dgc-summary-toggle', 'aria-expanded': expanded, 'aria-controls': expanded ? detailId : undefined,
        })), details);
    }

    const grantStatus = { active: 'active', paused: 'pausedState', revoked: 'revokedState', expired: 'expired', spent: 'spent', invalid: 'invalid' };
    const receiptStatus = {
      ok: 'ok', failed: 'failed', partial: 'partial', unknown: 'unknownStatus', accepted: 'accepted', covered: 'covered',
      pending: 'proposalPending', refused: 'refused', refusal: 'refused', invalid: 'invalid', dismissed: 'dismissed',
      revise: 'revised', revised: 'revised', paused: 'paused', active: 'active', revoked: 'revoked', expired: 'expired',
      spent: 'spent', cancelled: 'statusStopped', stopped: 'statusStopped', claimed: 'statusChecking', started: 'statusChecking',
    };

    function GrantItem({ grant, t, locale, send, disabled }) {
      const [review, setReview] = useState(null);
      const base = { id: grant.id, revision: grant.revision };
      const now = Date.now();
      const expired = grant.expires <= now;
      const remaining = remainingGrantUses(grant, now);
      const useLabel = grant.shared !== true ? 'remaining' : grant.action === 'create' ? 'sharedTargetRemaining' : 'sharedRemaining';
      return h('li', { className: 'dgc-column' }, scopeName(t, grant), effects(t, grant),
        h('p', { className: 'dgc-muted' }, t('grantId'), ' · ', h('code', { dir: 'auto' }, grant.id)),
        h('p', { className: 'dgc-muted' }, Object.hasOwn(grantStatus, grant.status) ? t(grantStatus[grant.status]) : grant.status,
          ' · ', t('grantUntil', { time: date(grant.expires, locale) }),
          remaining !== null && ` · ${t(useLabel, { count: remaining })}`),
        grant.reason && h('p', { className: 'dgc-detail' }, grant.reason),
        expired && grant.status === 'paused' && h('p', null, t('expiredReview')),
        review ? h('div', { className: 'dgc-column' },
          h('p', null, t(review === 'resume' ? 'reviewResume' : 'reviewRevoke')),
          h('div', { className: 'dgc-row' },
            button(t(review === 'resume' ? 'confirmResume' : 'confirmRevoke'), e => void send(e, { ...base, op: review }), {
              disabled: disabled || (review === 'resume' && (expired || grant.remaining < 1)),
              className: review === 'resume' ? 'dgc-primary' : 'dgc-danger',
            }), button(t('back'), () => setReview(null))))
          : ['active', 'paused'].includes(grant.status) && h('div', { className: 'dgc-row' },
            grant.status === 'active'
              ? button(t('pause'), e => void send(e, { ...base, op: 'pause' }), { disabled })
              : button(t('resume'), () => setReview('resume'), { disabled: disabled || expired || grant.remaining < 1 }),
             button(t('revoke'), () => setReview('revoke'), { disabled })));
    }

    function GrantBatch({ batch, expanded, toggle, t, locale, send, disabled }) {
      const detailId = useId();
      const { rows, actions, available, remaining, sharedRemaining, reason, created, shortRef, crossSessionShared } = batch;
      const dates = rows.map(grant => grant.expires).filter(time => Number.isFinite(time) && time > 0);
      const expiry = Math.min(...dates);
      const expiryKey = dates.some(time => time !== expiry) ? 'earliestExpiry' : available ? 'grantUntil' : 'scheduledExpiry';
      const status = rows[0].status;
      const commonStatus = !available && status !== 'active' && Object.hasOwn(grantStatus, status)
        && rows.every(grant => grant.status === status) && grantStatus[status];
      const metadata = [commonStatus ? t(commonStatus) : t('availableEntries', { count: available })];
      if (remaining > 0) metadata.push(t('usableUses', { count: remaining }));
      if (sharedRemaining > 0) metadata.push(t('sharedUsableUses', { count: sharedRemaining }));
      if (crossSessionShared) metadata.push(t('crossSessionShared'));
      if (dates.length) metadata.push(t(expiryKey, { time: date(expiry, locale) }));
      const statusLine = metadata.join(' · ');
      const summary = h('span', { className: 'dgc-summary' },
        h('span', { className: 'dgc-batch-title' },
          h('strong', null, actions.length ? actions.map(key => t(key)).join(' · ') : t('grants')),
          h('span', { className: 'dgc-muted' }, t('entries', { count: rows.length })),
          shortRef && h('span', { className: 'dgc-muted' }, t('batchRef', { ref: shortRef })),
          !expanded && reason && h('span', { dir: 'auto', className: 'dgc-summary-reason', title: reason }, briefReason(reason))),
        h('span', { className: 'dgc-muted' }, statusLine));
      return h('li', { className: 'dgc-disclosure' }, button(summary, toggle, {
        className: 'dgc-summary-toggle', 'aria-expanded': expanded, 'aria-controls': expanded ? detailId : undefined,
      }), expanded && h('div', { id: detailId, className: 'dgc-disclosure-body dgc-column' },
        reason && h('p', { className: 'dgc-detail', dir: 'auto' }, reason),
        created > 0 && h('p', { className: 'dgc-muted' }, t('registeredAt', { time: date(created, locale) })),
        h('ul', { className: 'dgc-grant-rows' }, rows.map(grant => h(GrantItem, {
          key: JSON.stringify([grant.id, grant.revision]), grant, t, locale, send, disabled,
        })))));
    }

    function RecentReceipts({ receipts, t, locale }) {
      const others = receipts.filter(receipt => !receiptNeedsAttention(receipt));
      const attention = receipts.filter(receiptNeedsAttention);
      function renderRows(rows, important) {
        return h('ul', { className: 'dgc-receipts' }, rows.map(receipt => {
          const status = receipt.kind === 'proposal' && receipt.status === 'partial' ? 'partialGrant'
            : Object.hasOwn(receiptStatus, receipt.status) ? receiptStatus[receipt.status] : 'statusRecorded';
          return h('li', { key: receipt.id, 'data-attention': important || undefined },
            h('div', { className: 'dgc-row' }, h('strong', { dir: 'auto' }, receipt.label), h('span', { className: 'dgc-muted' },
              t(status), ' · ', date(receipt.time, locale))),
            receipt.detail && h('p', { className: 'dgc-detail' }, receipt.detail));
        }));
      }
      return h('section', { className: 'dgc-column' }, h('h3', null, t('recent')),
        !receipts.length && h('p', { className: 'dgc-muted' }, t('noRecent')),
        attention.length > 0 && renderRows(attention, true),
        others.length > 0 && h('details', { className: 'dgc-receipt-history' },
          h('summary', { className: 'dgc-muted' }, t('routineReceipts', { count: others.length })), renderRows(others, false)));
    }

    function ManualRequest({ tab, view, t, sessionId, send, close, disabled }) {
      const task = tab === 'tasks';
      const scope = task ? 'task' : 'session';
      const choices = task ? view.tasks : tab === 'current' ? view.sessions.filter(item => item.id === sessionId) : view.sessions;
      const [selected, setSelected] = useState(() => tab === 'current' && choices.some(item => item.id === sessionId) ? [sessionId] : []);
      const [action, setAction] = useState(task ? 'program' : 'read');
      const [file, setFile] = useState('');
      const [program, setProgram] = useState('');
      const [reason, setReason] = useState('');
      const [minutes, setMinutes] = useState('30');
      const [uses, setUses] = useState('1');
      const [shared, setShared] = useState(false);
      const duration = task ? 10080 : 1440;
      const time = bounded(minutes, duration);
      const count = bounded(uses, 100);
      const subjects = choices.filter(item => selected.includes(item.id)).map(item => item.id);
      const catalog = view.programs.find(item => item.id === program);
      const isProgram = action === 'program';
      const { paths, error } = fileTargets(file);
      const rows = subjects.length * (isProgram ? 1 : paths.length);
      const pathError = error || (rows > maxRequestRows ? 'requestLimit' : undefined);
      const targets = isProgram ? catalog && targetFields([program], subjects.length)
        : !pathError && targetFields(paths, subjects.length);
      const reasonText = reviewText(reason, maxReviewText);
      const eligible = targets && reasonText && time && count;
      const group = useId();
      const pathHelp = `${group}-paths`;
      return h('div', { className: 'dgc-item' }, h('h3', null, t('newRequest')),
        task && h('div', { className: 'dgc-column' }, h('p', { className: 'dgc-muted' }, t('taskHint')),
          h('code', { lang: 'zh' }, 'Grant Center · 仅查看本轮脱敏回执，不调用原执行命令，不重跑。')),
        choices.length ? h('fieldset', null, h('legend', null, t('scope')), h('div', { className: 'dgc-options' }, choices.map(item => {
          const checked = selected.includes(item.id);
          return h('label', { key: item.id, className: 'dgc-option' },
            h('input', { type: 'checkbox', checked, disabled: disabled || (!checked && subjects.length >= maxRequestRows), onChange: () => {
              setSelected(checked ? selected.filter(id => id !== item.id) : [...selected.filter(id => subjects.includes(id)), item.id]);
            } }), h('span', { dir: 'auto' }, item.label || item.id, ' ', h('small', { className: 'dgc-muted' },
              h('code', null, item.id), task && item.status === 'active' ? ` · ${t('active')}` : ''),
            task && item.target && h('small', { className: 'dgc-muted dgc-column' }, item.target)));
        })), h('p', { className: 'dgc-muted' }, t('selected', { count: subjects.length, max: maxRequestRows })))
          : h('p', null, t(task ? 'noTasks' : 'noSessions')),
        !task && textField(t('action'), h('select', { value: action, onChange: e => setAction(e.target.value) },
          ['read', 'create', 'program'].map(value => h('option', { value, key: value }, t(value))))),
        isProgram ? (view.programs.length
          ? textField(t('chooseProgram'), h('select', { value: program, onChange: e => setProgram(e.target.value) },
            h('option', { value: '' }, t('chooseProgram')), view.programs.map(item => h('option', { value: item.id, key: item.id }, `${item.label} · ${item.id}`))))
          : h('p', null, t('noProgram')))
          : h('div', { className: 'dgc-column' },
            textField(t('fullPaths'), h('textarea', { rows: 3, autoComplete: 'off', spellCheck: false, value: file, dir: 'auto',
              onChange: e => setFile(e.target.value), 'aria-invalid': !!pathError, 'aria-describedby': pathHelp })),
            h('div', { id: pathHelp, className: 'dgc-muted' }, h('p', null, t('pathLines')),
              h('p', null, t(pathError || 'requestRows', { count: rows, max: maxRequestRows }))),
            h('p', { className: 'dgc-muted' }, t(action === 'read' ? 'readEffect' : 'createEffect'))),
        isProgram && catalog && effects(t, { action, target: program, effects: catalog.effects }),
        h(ReviewField, { label: t('reason'), value: reason, setValue: setReason, t }),
        h('div', { className: 'dgc-fields' }, numberField(t('durationInput'), minutes, duration, setMinutes), numberField(t('usesInput'), uses, 100, setUses)),
        h('fieldset', null, h('legend', null, t('usesInput')), [false, true].map(value => h('label', { key: String(value), className: 'dgc-option' },
          h('input', { type: 'radio', name: group, checked: shared === value, onChange: () => setShared(value) }), t(value ? 'shared' : 'independent')))),
        h('p', { className: 'dgc-muted' }, t('onlyRegister')),
        h('div', { className: 'dgc-row' }, button(t('checkRequest'), async e => {
          if (!eligible) return;
          const ok = await send(e, { op: 'propose', scope, subjects, action, ...targets, reason: reasonText, minutes: time, uses: count, shared });
          if (ok) close();
        }, { className: 'dgc-primary', disabled: disabled || !eligible }), button(t('back'), close)));
    }

    function ProposalList({ proposals, drafts, saveDraft, t, locale, send, disabled, reportDisplayed, revealLatest = false, heading }) {
      const newestFirst = [...proposals].sort((a, b) => b.revision - a.revision);
      return newestFirst.map((proposal, index) => h(ApprovalCard, {
        key: proposalKey(proposal), proposal, draft: drafts.get(proposalKey(proposal)),
        update: changes => saveDraft(proposal, changes), t, locale, send, disabled, heading,
        reportDisplayed: proposal.interactive === true ? reportDisplayed : undefined, defaultExpanded: revealLatest && index === 0,
      }));
    }

    function Drawer({ id, sessionId, close, source, state, t, locale }) {
      const [tab, setTab] = useState('current');
      const [manual, setManual] = useState(false);
      const [expandedBatches, setExpandedBatches] = useState(() => new Set());
      const heading = useId();
      const snapshot = state.views[tab] ?? emptyTab;
      const view = snapshot.view;
      const currentWaiting = state.views.current?.view?.waiting ?? 0;
      const disabled = state.busy || snapshot.phase !== 'ready';
      const send = (e, body) => source.mutate(e, tab, 'panel', body);
      const batches = view ? grantGroups(tab, sessionId, view.grants, Date.now()) : [];
      useEffect(() => source.watch(tab), [source, tab]);

      function toggleBatch(key) {
        setExpandedBatches(previous => {
          const next = new Set(previous);
          if (!next.delete(key)) next.add(key);
          return next;
        });
      }

      return h('aside', { id, className: 'dgc-root dgc-panel', 'aria-labelledby': heading },
        h('div', { className: 'dgc-panel-head' },
          h('div', { className: 'dgc-row dgc-between' }, h('h2', { id: heading }, t('title')),
            button(t('close'), close)),
          h('nav', { className: 'dgc-row', 'aria-label': t('scope') }, tabs.map(value => button(h(React.Fragment, null, t(value),
            value === 'current' && currentWaiting > 0 && h('span', { className: 'dgc-count' }, t('waiting', { count: currentWaiting }))), () => {
            setTab(value);
            setManual(false);
          }, { key: value, 'aria-pressed': value === tab, disabled: state.busy }))),
          h('div', { className: 'dgc-row dgc-muted' },
            snapshot.refreshedAt > 0 && h('span', null, t('refreshedAt', { time: date(snapshot.refreshedAt, locale, 'medium') })),
            snapshot.viewRef && h('span', null, t('viewRef', { ref: snapshot.viewRef })),
            !snapshot.readIssue && h('span', null, t('clientVersion', { version: clientVersion }))),
          h(Notice, { state, origin: 'panel', tab, t })),
        h('div', { className: 'dgc-panel-body' },
          view ? h(React.Fragment, null,
            snapshot.phase === 'refreshing' && h('p', { role: 'status', className: 'dgc-muted' }, t('refreshing')),
            view.warning && h('p', { className: 'dgc-detail', role: 'status' }, view.warning),
            manual ? h(ManualRequest, { key: tab, tab, view, t, sessionId, send, close: () => setManual(false), disabled })
              : h('div', null, button(t('newRequest'), () => setManual(true), { className: 'dgc-primary', disabled })),
            view.proposals.length > 0 && h('section', { className: 'dgc-column' },
              h('h3', null, tab === 'current' ? t('proposals') : t('waiting', { count: view.proposals.length })),
              h(ProposalList, { proposals: view.proposals, drafts: state.drafts, saveDraft: source.saveDraft, t, locale, send, disabled,
                reportDisplayed: tab === 'current' ? source.reportDisplayed : undefined, heading: 'h4' })),
            h('section', { className: 'dgc-column' }, h('h3', null, t('grants')),
              batches.length ? h('ul', { className: 'dgc-batches' }, batches.map(batch => h(GrantBatch, {
                key: batch.key, batch, expanded: expandedBatches.has(batch.key), toggle: () => toggleBatch(batch.key), t, locale, send, disabled,
              }))) : h('p', { className: 'dgc-muted' }, t('noGrants'))),
            h(RecentReceipts, { receipts: view.recent, t, locale }))
            : h('div', { className: 'dgc-column' },
              h(ReadStatus, { snapshot, t }),
              ['unavailable', 'inconsistent'].includes(snapshot.phase) && h('div', null, button(t('refresh'), () => void source.refresh(tab))))));
    }

    function Surface({ kind, sessionId, Portal, source, useText }) {
      const state = useSyncExternalStore(source.subscribe, source.getSnapshot);
      const { t, locale } = useText();
      const [open, setOpen] = useState(false);
      const trigger = useRef(null);
      const id = useId();
      const snapshot = state.views.current ?? emptyTab;
      const view = snapshot.view;
      const label = view ? t('count', { count: view.active }) : t('title');
      const waiting = view?.waiting ? t('waiting', { count: view.waiting }) : null;
      const header = kind === 'header';
      const showTrigger = header || !state.header || open;

      function close() {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }

      function escape(event) {
        if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing) return;
        const active = trigger.current?.ownerDocument.activeElement;
        if (active !== trigger.current && active?.closest('.dgc-panel')?.id !== id) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }

      return h(React.Fragment, null,
        showTrigger && h('div', null, button(h(React.Fragment, null, label, waiting && h('span', { className: 'dgc-count' }, waiting)),
          () => open ? close() : setOpen(true), {
            className: 'dgc-trigger', ref: trigger, 'aria-expanded': open, 'aria-controls': open ? id : undefined,
            title: !view && snapshot.phase !== 'loading' ? t(snapshot.readIssue?.key ?? snapshot.phase) : undefined,
          })),
        !header && h(React.Fragment, null, h(Notice, { state, origin: 'dock', tab: 'current', t, clearSuccess: source.clearDockSuccess }),
          ['offline', 'unavailable', 'inconsistent'].includes(snapshot.phase) && h(ReadStatus, { snapshot, t }),
          view?.proposals.length > 0 && h('section', {
            className: 'dgc-stack', 'aria-label': t('proposals'),
          }, h(ProposalList, { proposals: view.proposals, drafts: state.drafts, saveDraft: source.saveDraft, t, locale,
            reportDisplayed: source.reportDisplayed, revealLatest: true,
            disabled: state.busy || snapshot.phase !== 'ready', send: (e, body) => source.mutate(e, 'current', 'dock', body) }))),
        open && h(Portal, { onKeyDownCapture: escape }, h(Drawer, { id, sessionId, close, source, state, t, locale })));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const dictionaries = Object.entries(copy);
        for (const [locale, index] of [['zh', 0], ['en', 1]]) {
          ctx.effect(() => ctx.locale.register(namespace, locale,
            Object.fromEntries(dictionaries.map(([key, pair]) => [key, pair[index]]))));
        }
        const t = ctx.locale.bind(namespace);
        const subscribeLocale = listener => ctx.locale.subscribe(listener);
        const getLocale = () => ctx.locale.getSnapshot();
        function useText() {
          const { active } = useSyncExternalStore(subscribeLocale, getLocale);
          return { t, locale: active };
        }

        const sessions = new Map();
        const unknown = new Map();
        const displayAttempts = new Map();
        let stopped = false;
        ctx.effect(() => () => {
          stopped = true;
          for (const entry of sessions.values()) entry.source.dispose();
          sessions.clear();
          unknown.clear();
          displayAttempts.clear();
        });

        function SessionSeat({ sessionId, kind, Portal }) {
          const node = useRef(null);
          const [source, setSource] = useState(null);
          useEffect(() => {
            if (stopped || !node.current || typeof sessionId !== 'string' || !sessionId) return undefined;
            const doc = node.current.ownerDocument;
            if (!doc.defaultView?.fetch) return undefined;
            let entry = sessions.get(sessionId);
            if (!entry) {
              const remember = notice => {
                if (stopped) return;
                unknown.delete(sessionId);
                if (notice) unknown.set(sessionId, notice);
                if (unknown.size > 24) unknown.delete(unknown.keys().next().value);
              };
              entry = { count: 0, source: controller(sessionId, doc, unknown.get(sessionId), remember, displayAttempts) };
              sessions.set(sessionId, entry);
            }
            entry.count += 1;
            const detach = entry.source.attach(node.current, kind);
            setSource(entry.source);
            return () => {
              detach();
              entry.count -= 1;
              if (!entry.count && sessions.get(sessionId) === entry) {
                sessions.delete(sessionId);
                entry.source.dispose();
              }
            };
          }, [sessionId, kind]);
          return h('div', { ref: node, className: kind === 'dock' ? 'dgc-root dgc-dock' : 'dgc-root dgc-header' },
            source && h(Surface, { kind, sessionId, Portal, source, useText }));
        }

        function seat(kind) {
          return function GrantSeat({ sessionId, useDocumentPortal }) {
            const Portal = useDocumentPortal();
            return h(SessionSeat, { key: sessionId, sessionId, kind, Portal });
          };
        }

        ctx.slots.inject(headerSlot, () => ctx.slots.register({ name: headerSlot, id: 'local-grant-center:header', order: 0 }, seat('header')));
        ctx.slots.inject(cardSlot, () => ctx.slots.register({ name: cardSlot, id: 'local-grant-center:requests', order: 30 }, seat('dock')));
      },
    };
  },
  meta() {
    return { stylesheets: { 'grant-center.css': { text: () => `
      .dgc-root { color: var(--dsw-alias-label-primary, CanvasText); font: inherit; min-inline-size: 0; overflow-wrap: anywhere }
      .dgc-root *, .dgc-panel { box-sizing: border-box }
      .dgc-root button, .dgc-root input, .dgc-root select, .dgc-root textarea { font: inherit }
      .dgc-root button { display: inline-flex; align-items: center; justify-content: center; gap: .35rem; min-block-size: 32px; padding: .3rem .65rem; border: 1px solid var(--dsw-alias-border-l2, GrayText); border-radius: 8px; background: var(--dsw-alias-bg-layer-1, Canvas); color: inherit; cursor: pointer; text-align: start }
      .dgc-root button:hover:not(:disabled), .dgc-root button[aria-pressed='true'], .dgc-root button[aria-expanded='true'] { background: var(--dsw-alias-bg-layer-2, Canvas) }
      .dgc-root button:disabled { opacity: .55; cursor: default }
       .dgc-root :is(button, input, select, textarea, summary):focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, Highlight); outline-offset: 2px }
      .dgc-root .dgc-primary { border-color: var(--dsw-alias-brand-primary, Highlight); font-weight: 650 }
      .dgc-root .dgc-danger { border-color: var(--dsw-alias-state-error-primary, GrayText) }
      .dgc-root .dgc-trigger { white-space: nowrap; background: transparent; border-color: transparent }
      .dgc-header { min-block-size: 1px }
      .dgc-count { color: var(--dsw-alias-label-primary, CanvasText); background: var(--dsw-alias-bg-layer-2, Canvas); border: 1px solid var(--dsw-alias-state-warn-primary, GrayText); border-radius: 99px; padding-inline: .35rem; font-size: .82em }
      .dgc-dock { display: grid; gap: .4rem }
      .dgc-stack { display: grid; gap: .5rem; max-block-size: min(48dvh, 320px); overflow: auto; padding: 3px }
      .dgc-panel { position: fixed; z-index: 40; inset-block-start: max(var(--dsh-frame-overlay-top, 12px), env(safe-area-inset-top)); inset-block-end: max(12px, env(safe-area-inset-bottom)); inset-inline-end: max(12px, env(safe-area-inset-right)); inline-size: min(420px, calc(100vw - 24px)); display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l2, GrayText); background: var(--dsw-alias-bg-layer-1, Canvas); border-radius: 14px; box-shadow: 0 10px 30px color-mix(in srgb, var(--dsw-alias-label-primary, CanvasText) 18%, transparent); overflow: hidden }
      .dgc-panel-head { display: grid; gap: .65rem; padding: .85rem 1rem .7rem; border-block-end: 1px solid var(--dsw-alias-border-l1, GrayText) }
      .dgc-panel-body { padding: .85rem 1rem; overflow: auto; display: grid; align-content: start; gap: .85rem; scrollbar-gutter: stable }
      .dgc-root :is(h2,h3,h4,p,ul,fieldset) { margin: 0 }
      .dgc-root h2 { font-size: 1.1em }
      .dgc-root :is(h3,h4) { font-size: 1em }
      .dgc-row { display: flex; align-items: baseline; gap: .4rem .6rem; flex-wrap: wrap }
      .dgc-between { justify-content: space-between }
      .dgc-column, .dgc-item, .dgc-fields { display: grid; gap: .5rem; min-inline-size: 0 }
       .dgc-item { padding: .7rem; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1, GrayText); background: var(--dsw-alias-bg-base, Canvas) }
       .dgc-root ul { list-style: none; padding: 0 }
       .dgc-batches { display: grid; gap: .3rem }
       .dgc-disclosure { min-inline-size: 0; border-block-end: 1px solid var(--dsw-alias-border-l1, GrayText) }
       .dgc-pending { border: 1px solid var(--dsw-alias-state-warn-primary, GrayText); border-radius: 8px; background: var(--dsw-alias-bg-layer-1, Canvas) }
       .dgc-root .dgc-summary-toggle { display: flex; justify-content: space-between; inline-size: 100%; padding: .5rem .6rem; border-color: transparent; background: transparent }
       .dgc-summary-toggle::after { content: ''; flex: none; inline-size: .4em; block-size: .4em; margin: .1em .25em 0 0; border: solid currentColor; border-width: 0 1px 1px 0; transform: rotate(45deg) }
       .dgc-summary-toggle[aria-expanded='true']::after { transform: rotate(225deg) }
       .dgc-summary { display: grid; min-inline-size: 0; gap: .2rem }
       .dgc-batch-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: .12rem .45rem; min-inline-size: 0 }
       .dgc-batch-title > .dgc-summary-reason { flex: 1 1 3ch; min-inline-size: 0 }
       .dgc-summary-reason { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
       .dgc-disclosure-body { padding: .45rem .65rem .65rem }
       .dgc-grant-rows > li + li { margin-block-start: .6rem; padding-block-start: .6rem; border-block-start: 1px solid var(--dsw-alias-border-l1, GrayText) }
       .dgc-receipts > li { padding: .3rem 0 .3rem .5rem; border-inline-start: 1px solid var(--dsw-alias-border-l1, GrayText) }
       .dgc-receipts > li[data-attention] { border-inline-start-color: var(--dsw-alias-state-warn-primary, GrayText) }
       .dgc-receipt-history > summary { cursor: pointer; padding-block: .25rem }
      .dgc-scope { display: grid; gap: .2rem; border-inline-start: 2px solid var(--dsw-alias-border-l2, GrayText); padding-inline-start: .5rem }
      .dgc-muted { color: var(--dsw-alias-label-secondary, CanvasText); font-size: .9em }
      .dgc-detail { white-space: pre-wrap; unicode-bidi: plaintext }
      .dgc-notice:empty { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%) }
      .dgc-notice { max-block-size: 26dvh; overflow: auto }
      .dgc-notice[data-kind='error'] { border-inline-start: 2px solid var(--dsw-alias-state-error-primary, GrayText); padding-inline-start: .45rem }
      .dgc-notice:is([data-kind='unknown'], [data-kind='warning']) { border-inline-start: 2px solid var(--dsw-alias-state-warn-primary, GrayText); padding-inline-start: .45rem }
      .dgc-root code { font-family: var(--dsh-font-family-code, monospace); overflow-wrap: anywhere; white-space: pre-wrap; unicode-bidi: isolate }
      .dgc-root fieldset { border: 1px solid var(--dsw-alias-border-l1, GrayText); border-radius: 8px; min-inline-size: 0; padding: .5rem }
      .dgc-root legend { padding-inline: .25rem }
      .dgc-options { display: grid; gap: .2rem; max-block-size: 11rem; overflow: auto; padding: 3px }
      .dgc-option { display: flex; align-items: baseline; gap: .4rem; min-block-size: 28px }
      .dgc-option input { flex: none; accent-color: var(--dsw-alias-brand-primary, Highlight) }
      .dgc-fields { grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr)) }
      .dgc-field { display: grid; gap: .2rem; min-inline-size: 0 }
      .dgc-field :is(input,select,textarea) { color: inherit; background: var(--dsw-alias-bg-layer-1, Canvas); border: 1px solid var(--dsw-alias-border-l2, GrayText); border-radius: 7px; min-block-size: 34px; inline-size: 100%; min-inline-size: 0; padding: .3rem .5rem }
      .dgc-field textarea { resize: vertical }
      @media (pointer: coarse) { .dgc-root button, .dgc-option { min-block-size: 44px } .dgc-field :is(input,select,textarea) { font-size: max(1em,16px) } }
      @media (max-width: 520px) { .dgc-panel { inset-block-end: max(8px, env(safe-area-inset-bottom)); inset-inline-end: max(8px, env(safe-area-inset-right)); inline-size: min(380px, calc(100vw - 16px)); max-block-size: 75dvh; inset-block-start: auto } .dgc-panel-body { padding: .75rem } }
    ` } } };
  },
});
