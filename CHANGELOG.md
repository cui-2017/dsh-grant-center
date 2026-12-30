# 变更日志 / Changelog

[English](#english)

## v0.1.4

首次公开发行，适配 Windows 上的 DSH Desktop `0.4.0-rc.2`。`0.1.1` 至 `0.1.3` 为公开发行前的开发版本。

- 提供可限时、限次并可撤销的授权。支持读取指定工作区文本、不覆盖新建文本及运行预先登记的固定程序。保留本机防重回执，符合条件的自动化可由 DSH 定时投递触发。
- 支持原生桌面与受信 DSH 网页。分别记录各渠道的卡片可见状态，所有者的决定单独记录。同类文件申请可分组审阅并逐项确认，按需共享次数。
- 相比 `0.1.3`，新增对已配对、已登录的 DSH Mobile 网关的支持，并为登录、请求来源、路由、网关、网络及响应数据问题显示分类错误码。

## English

### v0.1.4

First public release, targeting DSH Desktop `0.4.0-rc.2` on Windows. Versions `0.1.1` through `0.1.3` were pre-release development versions.

- Adds revocable grants limited by time and use count. Grants can cover reading a specific workspace text file, creating one without overwriting, or running a registered fixed program. Local receipts prevent duplicate execution. Eligible automations can be triggered by DSH scheduled deliveries.
- Supports the native Desktop client and trusted DSH web clients. Card visibility is recorded by channel, with owner decisions recorded separately. Requests for the same file action can be reviewed as a group and approved item by item, with an optional shared use limit.
- Since `0.1.3`, adds support for paired, signed-in DSH Mobile gateways and displays distinct error codes for sign-in, request origin, routing, gateway, network, and response data problems.
