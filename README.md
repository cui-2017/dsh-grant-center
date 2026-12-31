# DSH Grant Center · 授权中心

简体中文 · [English](README.en.md)

为助手临时开放指定操作。一次申请可列出多个确切目标，由你逐项确认，设定使用次数和有效期，并随时撤销仍有效的授权。授权中心是面向 Windows 上 DeepSeek Harness Desktop 的非官方社区扩展，采用 MIT 许可证。

![授权申请示意图。读取 notes.md 和 plan.txt，理由为核对发布清单，有效期 15 分钟，每项 1 次。](docs/images/grants-zh.svg)

*原创流程示意，使用合成文件。*

## 安装 v0.1.4

此版宿主仅支持 **Windows 上的 DSH Desktop `0.4.0-rc.2`**。使用该宿主提供的桌面客户端，或连接同一宿主、以本人身份登录且能应答的完整 DSH 网页。桌面内置 Node 24 运行时、Zod 和调度模块，安装和一般使用无需另装 Node、Python 或 npm 依赖。

插件已发布到 npm，包名为 `@cui-2017/dsh-grant-center`。在 DSH 桌面的 **插件 → 添加插件** 中输入 `@cui-2017/dsh-grant-center`（或固定版本 `@cui-2017/dsh-grant-center@0.1.4`）即可在线安装；也可以使用命令行 `dsh plugin add @cui-2017/dsh-grant-center`。无法联网或希望离线安装并核对压缩包时，使用下面的 GitHub Release 资产：

1. 从 [GitHub Release v0.1.4](https://github.com/cui-2017/dsh-grant-center/releases/tag/v0.1.4) 的资产下载 `dsh-grant-center-0.1.4.tgz` 和 `SHA256SUMS.txt`。把两份文件放在同一目录，已有同名文件时使用新目录。保持压缩包原样。
2. 在下载目录打开 PowerShell，粘贴并运行下面整段命令。看到 `SHA-256 校验通过` 后再安装。校验清单随 Release 单独发布，请从同一可信发布页获取。

   ```powershell
   & {
       $ErrorActionPreference = 'Stop'
       $package = 'dsh-grant-center-0.1.4.tgz'
       $pattern = '^([0-9A-Fa-f]{64})\s+\*?' + [regex]::Escape($package) + '\s*$'
       $entries = @(Select-String -LiteralPath '.\SHA256SUMS.txt' -Pattern $pattern)
       if ($entries.Count -ne 1) { throw '校验清单须有且只有一条对应安装包的记录。' }
       $expected = $entries[0].Matches[0].Groups[1].Value
       $actual = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash
       if ($actual -ne $expected) { throw 'SHA-256 不匹配，请勿安装。' }
       $packagePath = (Resolve-Path -LiteralPath $package).Path
       'SHA-256 校验通过'
       $packagePath
   }
   ```

3. 在 DSH 桌面打开侧栏的 **插件**，点 **添加插件**，在输入框粘贴上一步输出的本地 `.tgz` 完整路径，然后安装。安装完成后选 **立即启用**，核对包名 `@cui-2017/dsh-grant-center`、插件版本 `0.1.4` 和实际运行状态。保留校验过的本地安装包。
4. 打开一个以本机为执行主机的普通主会话，选择 **工作区内修改**。DSH 默认将此选项设为 `workspace-write` 沙箱模式和 `ask` 审批策略。从会话顶部的 **授权中心** 或 **有效授权 0** 打开面板，确认 **当前会话** 能加载，面板显示 **客户端 0.1.4**。扩展初次启动时授权为空，DSH 原生审批独立运行。

## 用两个文件试一次

1. 在当前工作区手工创建两个 UTF-8 文件。`notes.md` 写入 `示例发布清单已整理`，`plan.txt` 写入 `示例发布待核对`。已有同名文件时使用一个新的演练目录。
2. 在授权面板的 **当前会话** 点 **新建申请**。选择 **读取一个文本文件**，每行填一个样例文件的完整绝对路径。填写理由 `核对发布清单`，有效期 `15` 分钟，次数 `1`，选 **每个作用域独立计次**，然后点 **提交申请以复核**。一次最多 12 项，多选会话时按路径数乘以会话数计算。
3. 在面板的 **待审授权申请** 中展开申请卡，核对两个完整目标、读取效果、期限和各 1 次的额度，点 **接受**。申请最多等待 10 分钟。你可以通过 **修改** 减少项目、时长或次数，也可退回意见或取消。接受只登记所选范围，15 分钟从此时起算。
4. 另发一条消息，例如「请用刚登记的扩展授权读取 `notes.md` 一次，并告诉我文件内容」。在 **最近回执** 中展开默认折叠的 **其他回执 · N**，查看这次读取的成功记录。再展开该批授权，核对 `notes.md` 的次数已用尽，`plan.txt` 仍余 1 次。
5. 对 `plan.txt` 那项选择 **撤销**，再点 **确认撤销**，核对状态变为 **已撤销**。也可在同一会话查到该项完整授权编号后，单独发送 `撤销授权 <完整编号>`。

你也可以让助手用 `grant_preflight` 一次预检多个确切目标。预检是可选的，已有授权会被复用，缺口才形成待审申请。`grant_status` 可查询当前会话和原申请结果。`grant_use` 要求一条新的本人请求、一项有效授权及唯一操作编号。`grant_revoke` 要求本人单独发送含完整编号的撤销命令。

登记后的授权按批次显示，可展开逐项暂停、复核恢复或撤销。恢复沿用原到期时间。选择共享计次时，所选项共同消耗同一额度。

## 权限范围和数据

- **文本**仅支持在当前工作区按完整路径读取一个普通 UTF-8 文件，或在空缺路径独占新建，单文件最多 64 KiB。常见凭据特征与受保护路径会被筛查。只批准适合交给模型的非敏感文本。
- **程序**仅支持事先审核并登记在受保护本机目录中的固定 Python 包和参数，默认目录为空。程序沿用宿主账户权限，其副作用由部署者审核。**自动化**沿用 DSH 内建调度，仅接受单独配置、提示词只查脱敏回执的任务，并由本人明确确认授权。详见 [固定程序和文件约束](docs/PROGRAMS.md)及[自动化接入](docs/SCHEDULE.md)。
- **状态和回执**分开保存。申请、授权及理由留在进程内。首次登记时按需创建本机 SQLite 回执库，按 DSH 配置隔离，位于 `%LOCALAPPDATA%\DshGrantCenter`，记录摘要、回执号、时间和状态。扩展读出的文件正文可进入 DSH 会话并提供给该会话的模型。理由、反馈和程序标签也应避免私密信息。详见 [隐私说明](PRIVACY.md)。
- **信任边界**包括宿主、所有者身份、可信客户端、操作系统、本机账户及已加载的插件。扩展授权仅适用于已核实的本地主会话，无法转给子助手、分叉会话或远端执行主机。切换执行主机后原授权失效。停用、重载或重启会清空临时申请与授权。撤销会阻止后续使用，已发生的效果需自行核对。

## 卡片和网关排查

看不到建议卡时，在原会话打开授权面板触发读取，核对客户端版本、会话短码、上次成功刷新时间及原申请。如果读取失败且面板显示 **刷新状态**，可点击重查。桌面和网页各自报告卡片可见性。`display=visible` 仅说明卡片在 `displayedOn` 所列渠道进入过可视区，是否授权以本人决定为准。桌面和网页须打开同一宿主的同一主会话。使用 DSH Mobile 网关时，从已配对、已登录的默认页面进入。

| 界面错误 | 处理方式 |
| --- | --- |
| `GC-401` / `GC-403` | 重新登录，或从已登录且受信的 DSH 界面重开。核对连接是否具备本人应答权限。 |
| `GC-ROUTE` / `GC-TYPE` | 刷新完整 DSH 页面，确认连到正确宿主且扩展已运行。 |
| `GC-GATEWAY` / `GC-NET` | 检查连接和宿主服务，恢复后刷新状态。 |

遇到拒绝、取消、超时、断连或结果不明，先核对原申请和近期回执，勿改号重提或换入口重跑。需要报告网关问题时仅提供界面错误码，避免分享配对链接、登录参数、Cookie 或密钥。需要停用时，在 DSH 的插件页停用并核对实际状态。

## 从源码测试与打包

在 `v0.1.4` 的源码根目录运行以下整段命令。命令行测试使用 **Node 24**，打包和打包测试使用 **Python 3.11 或更高版本**的标准库，已用 Python 3.13 验证。源码无需依赖安装或前端构建。

```powershell
& {
    $ErrorActionPreference = 'Stop'
    node --test --test-isolation=none
    if ($LASTEXITCODE -ne 0) { throw '授权中心测试未通过。' }
    python -B -m unittest tools.test_pack
    if ($LASTEXITCODE -ne 0) { throw '打包测试未通过。' }
    python -I -B tools/pack.py .\dsh-grant-center-0.1.4.tgz
    if ($LASTEXITCODE -ne 0) { throw '打包失败，请检查目标路径。' }
}
```

打包脚本按白名单生成包并输出 SHA-256。它只接受尚不存在的 `.tgz` 目标。保留已有的本地安装包，重新打包时选新目录或新文件名。发布校验值在打包完成后写入独立的 `SHA256SUMS.txt`。

普通 Node 会跳过依赖桌面宿主的用例。在具有 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR` 的 Windows DSH Desktop `0.4.0-rc.2` PowerShell 环境中运行完整离线套件。用例使用合成数据，覆盖宿主调度算法与插件挂载。

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
$env:DSH_GRANT_TEST_OFFICIAL = '1'
& $env:DSH_NODE_EXECUTABLE --test --test-isolation=none | Out-Host
if ($LASTEXITCODE -ne 0) { throw '授权中心测试未通过。' }
```

## 项目文档

- [架构](ARCHITECTURE.md) · [需求与验收](docs/grant-center/requirements.md) · [Windows 验收与恢复](docs/grant-center/windows.md)
- [贡献指南](CONTRIBUTING.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)
- [隐私说明](PRIVACY.md) · [安全政策](SECURITY.md)。安全问题请走 [GitHub 私密漏洞报告通道](https://github.com/cui-2017/dsh-grant-center/security/advisories/new)。
