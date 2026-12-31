# DSH Grant Center

[简体中文](README.md) · English

Give your assistant temporary access to specific operations. Review several exact targets in one request, set a use limit and expiration, and revoke grants that are still active. Grant Center is an unofficial community extension for DeepSeek Harness Desktop on Windows, released under the MIT license.

![Illustration of a request to read notes.md and plan.txt to check the release list, valid for 15 minutes with one use per file.](docs/images/grants-en.svg)

*Original illustration using synthetic files.*

## Install v0.1.4

This release supports **DSH Desktop `0.4.0-rc.2` on Windows** as its host. Use the desktop client shipped with that host or the full DSH web interface connected to the same host, signed in as the owner with permission to respond. Desktop provides the Node 24 runtime, Zod, and the scheduling module. Installation and everyday use require no separate Node, Python, or npm dependencies.

The plugin is published on npm as `@cui-2017/dsh-grant-center`. In DSH Desktop, open **Plugins → Add plugin** and enter `@cui-2017/dsh-grant-center` (or pin the version with `@cui-2017/dsh-grant-center@0.1.4`). From the command line, run `dsh plugin add @cui-2017/dsh-grant-center`. To install offline or verify the archive, use the GitHub Release assets below:

1. Download `dsh-grant-center-0.1.4.tgz` and `SHA256SUMS.txt` from the assets on [GitHub Release v0.1.4](https://github.com/cui-2017/dsh-grant-center/releases/tag/v0.1.4). Keep both files in the same directory. Use a new directory if a file with that name already exists. Keep the archive intact.
2. Open PowerShell in the download directory. Paste and run the entire block below. Proceed when it prints `SHA-256 check passed`. Get the separately published checksum file from the same trusted release page.

   ```powershell
   & {
       $ErrorActionPreference = 'Stop'
       $package = 'dsh-grant-center-0.1.4.tgz'
       $pattern = '^([0-9A-Fa-f]{64})\s+\*?' + [regex]::Escape($package) + '\s*$'
       $entries = @(Select-String -LiteralPath '.\SHA256SUMS.txt' -Pattern $pattern)
       if ($entries.Count -ne 1) { throw 'Expected exactly one checksum entry for the package.' }
       $expected = $entries[0].Matches[0].Groups[1].Value
       $actual = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash
       if ($actual -ne $expected) { throw 'SHA-256 mismatch. Do not install this package.' }
       $packagePath = (Resolve-Path -LiteralPath $package).Path
       'SHA-256 check passed'
       $packagePath
   }
   ```

3. In DSH Desktop, open **Plugins** in the sidebar and click **Add plugin**. Paste the full local `.tgz` path printed above into the field and install. Select **Enable now** after installation, then check that package `@cui-2017/dsh-grant-center` at version `0.1.4` is running. Keep the verified local archive.
4. Open an ordinary main conversation running on the local host and choose the workspace write permission preset. It pairs `workspace-write` sandbox mode with the `ask` approval policy by default. Click **Grant center** or **0 active grants** in the conversation header. Check that **This session** loads and that the panel shows **Client 0.1.4**. The extension starts with no grants. Native DSH approvals run independently.

## Try it with two files

1. Manually create two UTF-8 files in your current workspace. Put `Sample release checklist drafted` in `notes.md` and `Sample release review pending` in `plan.txt`. Use a new practice directory if either name is already taken.
2. In **This session** in the grants panel, select **New request** and choose **Read one text file**. Enter the full absolute paths to the sample files, one per line. Enter `Check the release list` as the reason, set the duration to `15` minutes and the number of uses to `1`, choose **Count uses separately for each scope**, then select **Submit for review**. A batch can cover up to 12 scopes, calculated as the number of paths multiplied by the number of selected sessions.
3. Expand the card under **Pending grant requests** in the panel. Review both full targets, the read effect, the duration, and the one-use limit for each file. Select **Accept**. A request stays open for up to 10 minutes. Use **Modify** to remove items, shorten the duration, lower the use limit, or submit feedback. You can also cancel the request. Accepting registers the selected scopes and starts the 15-minute grant window.
4. Send a new message such as “Use the grant we just registered to read `notes.md` once and tell me what it contains.” In **Recent receipts**, expand the collapsed **Other receipts · N** section to see the successful read. Then expand the batch to check that `notes.md` has used its single read and `plan.txt` still has one use left.
5. Select **Revoke** on the `plan.txt` grant and then **Confirm revocation**. Verify that its status changes to **Revoked**. You can also look up the full grant ID in the same conversation and send `revoke grant <full ID>` on its own.

You can also ask the assistant to check several exact targets at once with `grant_preflight`. Preflight is optional. It reuses existing grants and requests review for uncovered scopes. `grant_status` checks the current conversation and the original request's decision. `grant_use` requires a fresh request from the owner, one valid grant, and a unique operation ID. `grant_revoke` requires a standalone revocation message from the owner with the full grant ID.

Registered grants appear in batches. Expand a batch to pause, review and resume, or revoke individual grants. Resuming keeps the original expiration. If you choose shared counting, all selected items use the same allowance.

## Permissions and data

- **Text operations** can read one regular UTF-8 file by its full path in the current workspace or exclusively create a file at an unused path, up to 64 KiB per file. The extension screens for common credential patterns and protected paths. Approve only non-sensitive text you are comfortable sharing with the model.
- **Program operations** are limited to previously reviewed Python packages and fixed arguments registered in a protected local directory. The catalog starts empty. A program runs with the host account's permissions, so its deployer must review its effects. **Automation** uses DSH's built-in scheduler. It requires a separately configured task with a receipt-only prompt and explicit owner approval. See [program and file constraints](docs/PROGRAMS.md) and [automation integration](docs/SCHEDULE.md).
- **State and receipts** are stored separately. Requests, grants, and reasons live in process memory. At first registration, the extension creates a local SQLite ledger as needed under `%LOCALAPPDATA%\DshGrantCenter`, isolated by DSH profile. It stores digests, receipt IDs, times, and statuses. Text returned by a read can enter the DSH conversation and reach that conversation's model. Keep private information out of reasons, feedback, and program labels. See the [privacy policy](PRIVACY.md).
- **The trust boundary** includes the host, owner identity, trusted clients, operating system, local account, and loaded plugins. Grants apply only to verified local main conversations. Subagents, forks, and remote execution hosts cannot inherit them. Switching execution hosts invalidates existing grants. Disabling or reloading the extension or restarting the host clears temporary requests and grants. Revocation blocks further use. Check any effects that have already occurred.

## Troubleshoot proposal cards and the gateway

If the proposal card is missing, open the grants panel in the original conversation to load its state. Check the client version, session reference, last successful refresh time, and original request. If loading fails and the panel offers **Refresh status**, select it to check again. Desktop and web report card visibility separately. `display=visible` only means that the card entered the viewport on a channel listed in `displayedOn`. The owner's decision determines whether a grant exists. Desktop and web must open the same main conversation on the same host. With the DSH Mobile gateway, open the default page after pairing and signing in.

| Displayed code | What to check |
| --- | --- |
| `GC-401` / `GC-403` | Sign in again or reopen from the trusted, signed-in DSH interface. Check that the connection has the owner's permission to respond. |
| `GC-ROUTE` / `GC-TYPE` | Refresh the full DSH page and check that it reaches the right host and that the extension is running. |
| `GC-GATEWAY` / `GC-NET` | Check the connection and host service. Refresh the status once they recover. |

After a refusal, cancellation, timeout, disconnect, or uncertain result, check the original request and recent receipts. Stop that attempt without replaying it under a new ID or through another entry point. When reporting a gateway error, share only the displayed code. Keep pairing links, sign-in parameters, cookies, and secrets private. To disable the extension, use the DSH Plugins page and check its resulting state.

## Test and package from source

Run the entire block below from the root of the `v0.1.4` source tree. The command-line tests use **Node 24**. The packer and its tests use the standard library from **Python 3.11 or newer**, with Python 3.13 verified. The source requires no dependency installation or front-end build.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    node --test --test-isolation=none
    if ($LASTEXITCODE -ne 0) { throw 'Grant Center tests failed.' }
    python -B -m unittest tools.test_pack
    if ($LASTEXITCODE -ne 0) { throw 'Packaging tests failed.' }
    python -I -B tools/pack.py .\dsh-grant-center-0.1.4.tgz
    if ($LASTEXITCODE -ne 0) { throw 'Packaging failed. Check the output path.' }
}
```

The packer uses an allowlist and prints the SHA-256 digest. It requires a `.tgz` path that does not exist. Keep existing local archives and choose a new directory or name for each rebuild. Write the release checksum to the separate `SHA256SUMS.txt` file after packaging.

Standard Node skips tests that depend on the desktop host. Run the full offline suite in a Windows DSH Desktop `0.4.0-rc.2` PowerShell environment with `DSH_NODE_EXECUTABLE` and `DSH_INSTALL_DIR` set. The suite uses synthetic data and covers the host scheduling algorithm and plugin mounting.

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
$env:DSH_GRANT_TEST_OFFICIAL = '1'
& $env:DSH_NODE_EXECUTABLE --test --test-isolation=none | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Grant Center tests failed.' }
```

## Project documentation

- [Architecture](ARCHITECTURE.md) · [Requirements and acceptance checks](docs/grant-center/requirements.md) · [Windows verification and recovery](docs/grant-center/windows.md)
- [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
- [Privacy](PRIVACY.md) · [Security policy](SECURITY.md). Use [GitHub private vulnerability reporting](https://github.com/cui-2017/dsh-grant-center/security/advisories/new) for security issues.
