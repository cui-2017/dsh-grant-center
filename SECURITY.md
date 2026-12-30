# 安全策略 / Security Policy

[English](#english)

## 私下报告漏洞

在 GitHub 仓库的 **Security → Report a vulnerability** 提交私密报告。也可直接打开[漏洞报告页](https://github.com/cui-2017/dsh-grant-center/security/advisories/new)。如果私密报告入口尚未启用，只在普通 issue 请求开启该入口。等私报渠道可用后再提交漏洞细节。

请在私密报告中提供插件和 DSH 版本、Windows 版本、访问方式、影响，以及用合成数据复现的最小步骤。请勿上传个人或业务数据、凭据、原始日志、会话导出、配对链接或回执数据库。普通 issue 中请勿披露漏洞细节或附上复现材料。

## 信任边界

- 本版本适配 Windows 上的 DSH Desktop `0.4.0-rc.2`。扩展与 DSH 原生权限并行工作。扩展授权依赖可信的宿主、操作系统、本机账户、已加载的插件、所有者登录凭据和客户端。任一组件被控制时，扩展无法提供隔离。卡片进入可视区的回报只表示界面状态。批准须由经验证且可应答的所有者作出。
- 通过宿主信任的 DSH 网页或已配对、已登录的 DSH Mobile 网关远程访问时，文件和程序仍在 Windows 宿主上操作。远程登录无法证明请求来自哪一台物理设备。
- 固定程序以宿主账户权限运行。登记前核查它访问哪些文件和服务、写入什么、会向哪里发送数据，以及失败或取消后的行为。撤销授权无法撤回已经发生的副作用。结果不明时核对原回执和实际目标，切勿重放原操作或直接删除防重数据库。[固定程序约束](docs/PROGRAMS.md) · [数据与回执](PRIVACY.md)

## English

### Report a vulnerability privately

Go to **Security → Report a vulnerability** in the GitHub repository or use the [vulnerability report form](https://github.com/cui-2017/dsh-grant-center/security/advisories/new). If private reporting is unavailable, open a regular issue asking for it to be enabled. Wait for a private channel before sharing vulnerability details.

In the private report, include the plugin, DSH and Windows versions, the access method, the impact, and minimal reproduction steps using synthetic data. Keep personal and business data, credentials, raw logs, session exports, pairing links, and receipt databases out of reports. Keep vulnerability details and reproduction material out of public issues.

### Trust boundary

- This release targets DSH Desktop `0.4.0-rc.2` on Windows. The extension operates alongside DSH’s native permissions. Grants rely on a trusted host application, operating system, local account, loaded plugins, owner credentials, and client. Compromise of any of these breaks that trust boundary. Card visibility records a UI event. Approval requires an authenticated owner with permission to respond.
- When accessing the extension through a host-trusted DSH web client or a paired, signed-in DSH Mobile gateway, file and program operations still run on the Windows host. Remote sign-in cannot identify the physical device that made a request.
- Registered programs run with the host account’s privileges. Before registering one, review the files and services it accesses, what it writes, where it sends data, and how it handles failure or cancellation. Revocation cannot undo past side effects. If the outcome is uncertain, verify the original receipt and the actual target. Do not replay the operation or remove the deduplication database. [Program constraints](docs/PROGRAMS.md) · [Data and receipts](PRIVACY.md#english)
