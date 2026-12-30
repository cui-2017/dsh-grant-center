# 隐私说明 / Privacy Notice

[English](#english)

## 界面与会话

经验证的所有者可在适用的 DSH 视图查看授权元数据，包括文件完整路径、会话或任务标签、申请理由、退回意见，以及已登记程序的标签和作用说明。使用受信网页或 DSH Mobile 网关时，相应视图数据会传到远程客户端。请勿在理由、反馈、标签或作用说明中填写私人信息或凭据。

在已核实的当前会话中，助手可能通过工具看到该会话的授权元数据，包括目标路径。成功读取的文件正文会作为工具结果返回该会话，可能提供给会话使用的模型。新建文件的正文可作为工具输入提交。查看授权面板本身不会调用额外的模型。请只授权适合进入会话的文件。查询保留或传输方式时，也请查看 DSH 和模型提供方的设置及政策。

## 本机回执

临时授权、申请、页面票据及任务观察由扩展保存在进程内。Windows 宿主在 `%LOCALAPPDATA%\DshGrantCenter\receipts-<配置摘要>.sqlite` 保存每个 DSH 配置的防重记录。SQLite 记录包含操作、对象、资源和所属会话等标识的哈希、随机回执号、时间、作用域和有限状态，不保存原始文件路径、文件正文、聊天、命令、接收方或原始程序输出。哈希可用于关联记录，也可能与已知值比对，因此请按敏感数据保护回执。

回执会跨扩展重载或宿主重启保留。界面只显示近期记录，当前版本未设置自动清理期限。请勿直接删除或编辑数据库，以免丢失防重记录或未结占用。遇到部分完成或结果不明，核对原回执以及实际文件或程序副作用，切勿重放原操作。[安全策略](SECURITY.md) · [实现说明](ARCHITECTURE.md)

## English

### Interface and sessions

In the relevant DSH views, an authenticated owner can see grant metadata such as full file paths, session or task labels, request reasons, revision feedback, and registered program labels and effects. When you use a trusted web client or DSH Mobile gateway, the data for that view is sent to the remote client. Keep private information and credentials out of reasons, feedback, labels, and effect descriptions.

In a verified current session, the assistant may see grant metadata, including target paths, through its tools. A successful file read returns the file contents as a tool result in that session, where they may be provided to the session’s model. Content for a new file may be supplied as tool input. Viewing the Grants panel does not call an additional model. Approve only files that are suitable for the session. Consult DSH and your model provider for their settings and policies on retention and transmission.

### Local receipts

The extension keeps temporary grants, requests, view tickets, and task watches in process memory. The Windows host stores deduplication records per DSH profile at `%LOCALAPPDATA%\DshGrantCenter\receipts-<profile-hash>.sqlite`. SQLite stores hashes of operation, subject, resource and owner identifiers, plus a random receipt ID, time, scope, and a limited status. It omits raw file paths, file contents, chats, commands, recipients, and raw program output. Hashes can link records or be compared with known values, so treat receipts as sensitive data.

Receipts persist across extension reloads and host restarts. The interface displays recent records. This version sets no automatic deletion period. Leave the database intact to preserve deduplication records and unresolved reservations. For partial or uncertain outcomes, verify the original receipt and the actual file or program effects without replaying the operation. [Security policy](SECURITY.md#english) · [Implementation notes](ARCHITECTURE.md)
