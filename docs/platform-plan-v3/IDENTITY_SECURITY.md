# 身份、授权与安全边界

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 统一用户与独立会话

一个 `user_id` 关联 WebOS、Creator 与各应用身份。`web.aitab.de/creator` 复用普通主站会话；登录用户本人签署创作者协议即可上传，未签约、被封禁或资格被撤销时拒绝上传。open 管理员不授予创作者资格。Creator 不是管理员会话或独立 Origin/client。OAuth/OIDC 使用维护中的库、PKCE、state、nonce、精确回调白名单和服务端代码兑换。[AUTH01](SOURCES.md#auth01)

各可信 Origin 分别建立 host-only、Secure、HttpOnly 会话 Cookie；使用 `__Host-` 前缀时 Path 为 `/`。`web.aitab.de` 的 Creator 路径共享主站会话，但不使用管理员会话。SameSite 按登录流程验证设置，业务写入同时验证 Origin/CSRF。同一注册域的子域可能是 same-site，但仍是不同 origin；SameSite 本身不能替代 CSRF 和资源授权。

Creator 仅获得创作者业务权限并沿用主站会话。Admin 采用独立管理员会话及更严格的认证；普通用户或创作者会话不能直接升级为管理员身份。

## 2. 后台 open.aitab.de

后台页面、管理 API、WebSocket、下载和导出均受 Cloudflare Access 策略保护。[CF12](SOURCES.md#cf12)

### 2.1 Access JWT 校验步骤

1. 从请求头读 `Cf-Access-Jwt-Assertion`。请求头缺失即拒绝，不回退到其他身份来源。
2. 解析 JWT 头部取 `kid`，从 Access 的 `public_certs` 端点取对应公钥；`kid` 无匹配即拒绝。公钥集合按 `Cache-Control` 缓存，过期重新拉取。
3. 校验签名算法为 RS256，拒绝 `none` 与对称算法。
4. 校验 `iss` 等于本团队 Access 发行方（形如 `https://<team>.cloudflareaccess.com`）。
5. 校验 `aud` 包含本应用登记的应用标识（AUD tag），不匹配即拒绝。
6. 校验 `exp` 未过期、`nbf` 已生效；时钟偏移容差不超过 60 秒。
7. 通过后再执行 AiTab 管理员 RBAC：从中取 `email`，映射到管理员账号与角色。

应用只信任完成上述校验后的身份，不凭客户端可伪造的身份头放行。

### 2.2 备用入口

管理 Worker 的 `workers.dev` 域名与每个 Preview URL 二选一处理：关闭，或挂同一 Access 应用与同一 audience。选择结果写入阶段报告。

内部管理 Service Binding 同样校验调用者授权。

建议角色：平台管理员、应用审核、运营、客服、财务。角色按操作权限组合，敏感行为包含重新认证、变更理由与审计。审计记录 actor、action、resource、request_id、时间、结果及脱敏差异。

管理 Worker 的备用公网域名与预览入口采用一致防护；内部管理 Service Binding 也校验调用者授权。管理 API 和敏感响应使用 private/no-store。后台使用专用最小权限数据库角色，迁移和备份角色独立。

## 3. 受控请求上下文

入口从验证后的会话构建 `ActorContext`，包含 userId、clientId、applicationId（存在时）、角色、权限范围、requestId。服务端不把浏览器传来的 userId、appId、ownerId 当作已认证上下文。

同一服务函数被兼容路由、新 API 和任务调用时，共用资源授权规则。长期任务使用限定项目、操作、有效期的服务能力；每个关键副作用执行前复核目标状态。

Service Bindings 是私有调用机制，不是用户身份传播机制；绑定名称、Access头和队列消息不能替代业务授权。[CF03](SOURCES.md#cf03)

## 4. 官方与第三方浏览器边界

`web.aitab.de/apps/*` 中的代码属于同一 Origin，只承载平台审查并愿意共同承担同源风险的官方可信代码。LocalStorage/IndexedDB/OPFS 名称前缀只是组织方式。[WEB01](SOURCES.md#web01)

第三方 zip 应用、AI 生成代码与可执行预览在固定运行域 `https://app.aitab.de/<appId>/<version>/` 运行；预览使用 `/preview/<previewSession>/`。父域会话 Cookie 不共享到运行域。桌面 iframe sandbox 恰为 `allow-scripts`，不含 `allow-same-origin`；消息校验 `event.source`、`event.origin === "null"`、`frameToken`、消息版本及参数。

可信编辑器中的预览同样属于不可信执行内容。用户上传 SVG/HTML 等主动内容按类型隔离或作为附件下载，不能直接放在系统 Origin 执行。

## 5. 启动授权与持续会话

平台先验证用户、应用发行、访问资格、付费功能规则、设备能力及目标版本，再签发随机一次性启动票据。初始 TTL 建议60秒；票据哈希存储，绑定 user/app/release/targetOrigin/nonce/returnTarget。兑换在权威数据库事务内完成，重复兑换返回稳定失败结果。

优先使用 POST 或一次性交接机制传递票据。确需经 URL 引导时，票据短期且单次使用，服务日志脱敏，响应 `Referrer-Policy: no-referrer`，兑换后清理地址中的凭据。分享链接永不包含会话或启动票据。

兑换完成建立应用会话，支持正常刷新、项目深链和恢复。会话续期、账号封禁、发行撤销、应用资格变化有明确处理。应用暂停或付费功能失效时保留保存、导出等数据保护路径，具体商品策略明示。

“通过 AiTab 打开”落实为服务端授权，不依赖 Referer，也不承诺阻止用户保存已下载的纯前端代码。

## 6. 沙箱、网络与密钥

创作引擎服务与不可信项目执行分开。引擎使用自身最小权限角色；生成代码只获当前任务需要的项目能力。主数据库连接、平台模型密钥、支付密钥及管理员凭据不注入生成代码环境。

抓取、模型回调、素材下载执行目标白名单、协议限制、私网/元数据地址过滤、重定向复检、长度和超时限制。解包校验路径穿越、符号链接、嵌套压缩与大小上限。沙箱限制 CPU、内存、运行时长、并发与外部网络访问。[CF08](SOURCES.md#cf08)[CF09](SOURCES.md#cf09)

日志默认记录标识、状态、耗时和计量，身份凭据、邀请明文、付款敏感数据、私人正文做脱敏。用户删除、账号注销和资源清理形成可审计任务。

## 7. 安全验收

至少覆盖：跨用户访问、伪造appId、普通用户访问Admin、Access绕过、同站CSRF、邀请枚举、票据重放、对象存储越权、恶意预览读取平台数据、SSRF、上传与解包攻击、日志泄露。证据写入各阶段报告，不以安装WAF代替测试。

## 8. 密钥与凭据

### 8.1 存放

| 类别 | 位置 |
|---|---|
| Worker 运行时密钥（数据库连接串、支付密钥、模型密钥、JWT 签名密钥） | Workers Secrets（`wrangler secret put`），按环境分离 |
| 本地开发 | `.dev.vars`，文件列入 `.gitignore` |
| CI | 仓库 Secrets，运行时注入 |
| 数据库凭据 | Secrets 内的连接串，不写入 wrangler 配置文件 |

### 8.2 提交前扫描

- 提交与文档生成前执行密钥模式扫描，命中即阻断。
- 扫描模式：`eyJ[A-Za-z0-9_-]{10,}`（JWT）、`sk-[A-Za-z0-9]{16,}`、`AKIA[0-9A-Z]{16}`、`postgres(ql)?://[^ ]*:[^ ]*@`、`-----BEGIN [A-Z ]*PRIVATE KEY-----`、`ghp_[A-Za-z0-9]{20,}`、`glpat-[A-Za-z0-9_-]{20,}`、`xox[baprs]-[A-Za-z0-9-]{10,}`。执行实体为 `checks/validate_docs.py` 的 `No secret material` 检查。
- 上游 commit SHA（40 位十六进制）不计入密钥模式。
- 文档、样例、日志、报告中出现真实账号 ID、资源 ID、Token、连接串、密钥即判失败。

### 8.3 密码哈希

- 算法：Argon2id。
- 参数起点：`m=19456`（19 MiB）、`t=2`、`p=1`，按目标耗时 50–100 ms 在 P2 实测后固定。
- 每个口令独立 16 字节随机 salt；输出包含算法与参数的编码串，便于后续升级。
- 参数升级时在登录成功路径透明重算，不改用户口令。
- 校验使用常量时间比较；登录失败响应统一措辞，不区分账号是否存在。

### 8.4 运行域 Cookie 隔离验收

- `web.aitab.de` 与 `open.aitab.de` 会话 Cookie 必须 host-only，不得设置 `Domain=.aitab.de`；建议使用 `__Host-` 前缀。
- 从 `app.aitab.de` 发起的请求不能携带主站或管理后台会话 Cookie；运行域响应不设置能写回主站的 Cookie。
- 运行域直接文档访问（`Sec-Fetch-Dest` 不是 `iframe`）须 302 到 `web.aitab.de/`，响应包含 `Vary: Sec-Fetch-Dest`。
- 运行域 iframe sandbox 恰为 `allow-scripts`，不含 `allow-same-origin`；其源为不透明源。
- 跨域消息须同时校验 `event.source`、`event.origin === "null"` 与 `frameToken`，缺一即丢弃。
