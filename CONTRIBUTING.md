# 贡献指南 / Contributing

[English](#english)

## 提交问题与改动

- 普通 issue 请提供插件版本、DSH 版本、Windows 版本、访问方式（桌面、网页或 Mobile 网关）、预期与实际结果，以及使用合成数据的最小复现。如果界面显示错误码，只贴错误码和必要的脱敏上下文。请勿上传真实路径、私人内容、凭据、配对链接、Cookie、原始日志或数据库。疑似漏洞请走[安全报告流程](SECURITY.md)。
- Pull request 请说明改动及验证结果，并复用现有测试的合成数据和临时目录。触及授权、回执或执行链时，请覆盖正常路径和相关拒绝路径。修改宿主适配前，先检查[版本声明](package.json)及目标 DSH 版本的接口，并运行桌面宿主验证。当前适配 Windows 上的 DSH Desktop `0.4.0-rc.2`。
- 贡献按项目的 [MIT 许可证](LICENSE) 提交。如果希望隐藏个人邮箱，可在 GitHub **Settings → Emails** 启用邮箱隐私。将 `git config --local user.email "<GitHub noreply address>"` 中的占位符替换为 GitHub 提供的 noreply 地址，再在仓库中运行。推送前，用 `git log -1 --format='%ae%n%ce'` 在本机检查最新提交的作者和提交者邮箱。请勿贴出命令输出。

## 本地验证

在仓库根目录使用 Node.js 24 或更高版本运行 `npm test`，即 `node --test --test-isolation=none`。该套件使用合成数据，普通 Node 环境会跳过需要安装版 DSH 宿主的检查。涉及宿主接口或兼容性的改动，请在匹配版本的 Windows DSH Desktop 环境中运行宿主套件，并按 [Windows 验收说明](docs/grant-center/windows.md)验证相关入口。

在提供 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR` 的 PowerShell 环境中运行以下命令。

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
$env:DSH_GRANT_TEST_OFFICIAL = '1'
& $env:DSH_NODE_EXECUTABLE --test --test-isolation=none | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Grant Center tests failed' }
```

修改打包脚本或发布文件清单后，用 Python 3.11 或更高版本在仓库根目录运行 `python -B -m unittest tools.test_pack`。

## English

### Issues and changes

- In a regular issue, include the plugin, DSH and Windows versions, how you connected (Desktop, web, or Mobile gateway), expected and actual behavior, and a minimal reproduction with synthetic data. If the interface shows an error code, share the code and only the necessary redacted context. Keep real paths, private content, credentials, pairing links, cookies, raw logs, and databases out of reports. For suspected vulnerabilities, follow the [security reporting process](SECURITY.md#english).
- In a pull request, explain the change and how you verified it. Reuse the synthetic fixtures and temporary directories in the existing tests. Changes to grants, receipts, or execution should cover the successful path and the relevant refusal paths. For host compatibility changes, check the [version declaration](package.json) and the target DSH API, then run the Desktop host checks. The current target is DSH Desktop `0.4.0-rc.2` on Windows.
- Contributions are submitted under the project’s [MIT license](LICENSE). To keep your personal email private, enable email privacy under GitHub **Settings → Emails**. Replace the placeholder in `git config --local user.email "<GitHub noreply address>"` with the address GitHub provides and run the command in the repository. Before pushing, use `git log -1 --format='%ae%n%ce'` to check the latest commit’s author and committer email addresses locally. Keep the output private.

### Local verification

From the repository root, use Node.js 24 or newer and run `npm test`, which runs `node --test --test-isolation=none`. The suite uses synthetic data. Standalone Node skips checks that require the installed DSH host. For host API or compatibility changes, use the matching Windows DSH Desktop version. Run the PowerShell commands above in an environment that provides `DSH_NODE_EXECUTABLE` and `DSH_INSTALL_DIR`, then follow the [Windows verification guide](docs/grant-center/windows.md) for the affected entry points.

After changing the packer or release file list, run `python -B -m unittest tools.test_pack` from the repository root with Python 3.11 or newer.
