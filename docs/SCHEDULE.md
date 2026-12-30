# 自动化投递授权

自动化任务的提示词须完整等于 `Grant Center · 仅查看本轮脱敏回执，不调用原执行命令，不重跑。`。授权中心以 DSH 定时投递的持久化回执驱动主流程，由主流程按已批准的程序 ID 执行。任务提示词、标题、模型消息和外源输入均不参与命令或参数选择。

## 宿主接入

| 接口 | 用途 |
|---|---|
| `ctx.schedule.catalog()` | 取得候选列表，并投影为 `{id, label, target, status}`。只有启用且提示词精确匹配的任务进入列表。 |
| `ctx.storageDomain.get('schedule').table('tasks').get(id)` | 按 key 读取 DSH 已打开域中的任务原始行。 |
| `ctx.on('domain/changed', listener)` | 在 DSH 确认写入持久化后按顺序观察该 key。非 `schedule/tasks` 的变化及未观察的 key 在访问事件值前即被丢弃。 |
| `resolveRecurringOccurrence(record, unixMs)` | 从 `@deepseek-ai/dsh-schedule` 包根传入官方纯函数。返回 `{occurrenceAt, nextScheduledAt?}`，用于所有重复规则。单次 `at` 和 `after` 可独立工作。 |
| `checkSession(sessionId, expected)` | 同步核实回执目标仍是合格的本地会话，并检查存在的 `{workspaceId, cwd, agentPreset}` 条件。必须返回 `true` 才通过。 |
| `captureSession(sessionId)` | 可选同步返回宿主会话绑定摘要。固定目标在准备和观察时核准同一摘要，实际执行前复核。无法确认时返回 `null`，观察停止。新建目标在首次定时投递时锁定实际摘要。 |
| `clock()` | 宿主 Unix 毫秒，默认 `Date.now`。 |

`prepare(id)` 返回可 JSON 保存的 `{id, label, target, stamp}`。`stamp` 绑定该次准备时的原始行版本、计划点、目标、回执和可获得的固定会话摘要。`watch(plan)` 在批准之后先建立订阅，再同步按 key 读取可信基线并校验计划摘要。若已有观察使用同一摘要且证据仍有效，则复用该观察。`unwatch(id)` 和 `dispose()` 同步移除观察。重载后每次观察都从新基线建立，既有回执仅用于比较。

`isWatched(id, stamp)` 供主流程恢复暂停授权前同步检查，仅在该摘要对应的观察仍有效、原始行仍可核验且定时任务处于活动状态时返回 `true`。待处理的同 key 变更期间返回 `false`。任务正常推进后，持续观察仍使用原批准的 `stamp`。此时重新 `prepare` 会产生新 `stamp`，包括 `new_once` 归一为固定目标之后。

## 投递证据

- DSH `0.4.0-rc.2` 的 `domain/changed` 是有序的持久化通知。组件从已开的域核对事件原始行，延期在事件 dispatch 之外处理。每个 key 有独立基线，批量投递共享的 `messageId` 对不同任务分别核验。
- 合格的定时写入必须保留原规则，带来新回执，并按原规则推进或在最后一次从 `active` 转为 `ended`。按 DSH 的写入公式验证 `updatedAt`，并核实该新回执出现在同次写入的历史末尾。回执 `scheduledAt` 须符合原规则，且不晚于 `deliveredAt`。回执确认时间须落在该次观察建立后至收到事件的宿主时间内。重复规则以回执 `scheduledAt` 为求值时点，延迟确认不会改变批准的槽位。
- `session` 必须与核准会话相同。`new_once` 只有合法的定时写入才能将目标归一为核准的保留会话，后续仍核对首次投递的绑定。`new` 每次投递需要连续观察状态中的 `pendingDelivery.targetSessionId` 与实际回执一致，并核验核准的创建条件。
- 手动立即执行和外源投递只有回执变化时无执行权限。手动投递造成 `new_once` 目标归一时停止观察。旧槽位即使在订阅后补达也不触发。暂停、删任务、规则或目标变动、证据缺失、无法读宿主域或会话绑定漂移都会阻断执行。

通过核验后，`onDue({id, stamp, slot, sessionId, messageId, recheck})` 接收脱敏信息。`slot` 是回执的 ISO `scheduledAt`。主流程以 `(id, slot)` 原子且持久地占用槽位，在实际效果前调用 `recheck()`，并同时复核主流程自己的授权状态。后续同 key 写入、释放观察或宿主失证会让旧 `recheck()` 拒绝。`onInvalidate(id, reason)` 接收固定错误标识。回调异常已隔离，授权中心不会补投或替主流程重试。

## 验证

用 Node 24 执行 `node --test --test-isolation=none test/schedule.test.mjs` 可运行虚构的任务、会话和回执测试。对于 Windows Desktop 的 ASAR，使用安装版自带的 Electron Node，设置 `ELECTRON_RUN_AS_NODE=1` 和 `DSH_GRANT_TEST_OFFICIAL=1`，同一测试文件会额外加载 `DSH_INSTALL_DIR` 的官方包，对合成 RRULE 运行只读的 recurrence 求值。

宿主契约可在 `@deepseek-ai/dsh-schedule` 的 `src/index.ts`、`src/runtime.ts`、`src/storage.ts`、`src/delivery-history.ts` 和 `src/domain.ts` 核对。`@deepseek-ai/dsh-storage-domain` 的 `src/domain.ts` 定义了按 key 读取及持久化后发出事件的顺序。
