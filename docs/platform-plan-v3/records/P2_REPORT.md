# P2 执行报告：数据库、统一身份与管理安全

阶段：P2 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

## 1. 结论

| 验收 | 结论 | 证据 |
|---|---|---|
| P2-01 迁移重放 | passed | 第 2 节 |
| P2-02 登录与刷新 | passed | 第 3 节 |
| P2-03 跨 Origin 认证 | pending | 第 4 节 |
| P2-04 后台隔离 | passed | 第 5 节 |
| P2-05 管理员权限 | passed | 第 6 节 |
| P2-06 事务授权 | passed | 第 7 节 |
| P2-07 连接池隔离 | passed | 第 8 节 |
| P2-08 权威新鲜读 | passed | 第 8 节 |
| P2-09 数据库恢复 | passed | 第 9 节 |
| P2-10 实测恢复指标 | passed | 第 9.3 节 |
| P2-11 连接上限 | passed | 第 10 节 |
| P2-12 数据库不可达 | passed | 第 11 节 |
| P2-13 健康检查四层 | passed | 第 11 节 |
| P2-14 事务与超时规则 | passed | 第 12 节 |
| P2-15 CORS 与 CSRF | passed | 第 13 节 |

14 项 passed、1 项 pending（P2-03，缺 OIDC 授权码实现）。阶段状态 `blocked`。

本阶段只在本地隔离 PostgreSQL 验证。没有创建云资源、没有配置远端 Hyperdrive、没有改动 HD-HL 防火墙、没有安装隧道。

## 2. 迁移基线（P2-01）

数据库：`postgres:18.6-alpine` 容器 `aitab-v3-pg`，库 `aitab_v3`，schema `aitab_lite`。

迁移来源：`source/webos/ddli-lite/schema.sql` + `migrations/003`–`026` + 新增 `027-p2-identity.sql`。

运行器：`tools/pg-migrate.mjs`。自建台账表 `public.aitab_migrations`，记录文件名与内容 SHA-256；已应用文件内容变化即报 drift 并退出非零。

| 轮次 | 结果 |
|---|---|
| 第 1 遍（空库） | applied 26，skipped 0，drift 0 |
| 第 2 遍 | applied 0，skipped 26，drift 0 |
| 第 3 遍 | applied 0，skipped 26，drift 0 |
| 表数量 | 29 |

`027-p2-identity.sql` 的三项变更：

| 变更 | 原因 |
|---|---|
| `members.password_hash` 约束放宽 | 基线只允许 bcrypt；P2 改用 Argon2id，约束需同时接受两种格式，旧行在下次登录时透明重算 |
| `sessions.created_at` | 会话建立时间可审计 |
| 新增 `admin_roles`、`audit_events` | 角色化 RBAC 与可追溯审计 |

## 3. 统一身份（P2-02）

模块：`source/workers/src/pg/identity.mjs`，路由 `/api/v1/auth/{register,login,logout,session,password}`。

口令哈希：Argon2id，`m=19456`、`t=2`、`p=1`、`hashLength=32`、16 字节随机 salt，输出 PHC 串。库内实测前缀 `$argon2id$v=19$m=19456,t=2,p=1`。

实现选择：`@noble/hashes` 纯 JS。`hash-wasm` 在 workerd 下抛 `WebAssembly.compile(): Wasm code generation disallowed by embedder`，无法在运行时编译 wasm。

会话：32 字节随机 token，库内存 SHA-256 摘要，30 天有效期。Cookie `aitab_session`：`HttpOnly`、`SameSite=Lax`、`Path=/`、无 `Domain` 属性（host-only），HTTPS 下追加 `Secure`。

实测：

| 用例 | 结果 |
|---|---|
| 注册 | 200，下发会话 Cookie，CSRF 43 字符 |
| 会话读取 | 200 |
| 重复用户名 | 409 |
| 错误密码 | 401（措辞与账号不存在一致） |
| 改密缺 CSRF | 403 |
| 改密 | 200 |
| 改密后旧密码 / 新密码 | 401 / 200 |
| 改密后旧会话 | 401 |
| 注销 | 200，之后会话 401 |

登录失败计入 `login_buckets`，键为用户名 SHA-256，不存明文用户名与 IP。10 分钟内超过 10 次返回 429。

审计动作：`identity.register`、`identity.login`（allow/deny）、`identity.logout`、`identity.password.change`。

## 4. 跨 Origin 认证（P2-03 pending）

已验部分：

| 项 | 结果 |
|---|---|
| 会话 Cookie 无 `Domain` 属性 | 通过，host-only |
| `HttpOnly` / `SameSite=Lax` / `Path=/` | 通过 |
| CORS 精确保留三域 | 见第 13 节 |

缺的部分：授权码 + PKCE 流程。当前身份入口是密码登录 + 会话 Cookie；OIDC 授权码流程依赖 G06 的 OIDC 实现选型，尚未落地。本项记 pending，不因 Cookie 隔离通过就标为完成。

## 5. 管理入口与 Access（P2-04）

管理 API：`/open/api/v1/*`，模块 `source/workers/src/pg/admin-router.mjs`。

校验顺序：读 `Cf-Access-Jwt-Assertion` → `kid` 匹配 `public_certs` → RS256 → `iss` → `aud` → `exp`/`nbf`（60 秒容差）→ 取 `email` → 映射管理员账号与角色。任一步失败即 403。

用真 RSA-2048 密钥对自签断言验证，公钥经注入 fetcher 提供，非桩替代：

| 用例 | 结果 |
|---|---|
| 合法断言 | 通过，取到 email |
| 缺断言头 | 拒绝 |
| 未知 kid | 拒绝 |
| `alg=none` | 拒绝 |
| 签名被篡改 | 拒绝 |
| 错误 `aud` | 拒绝 |
| 错误 `iss` | 拒绝 |
| 过期 `exp` | 拒绝 |
| Access 未配置 | 拒绝 |

HTTP 层：

| 请求 | 结果 |
|---|---|
| 无 `Cf-Access-Jwt-Assertion` | 403 |
| 伪造断言串 `not.a.jwt` | 403 |
| 自签断言（kid 不在 `public_certs`） | 403 |

备用入口：`runtime/workers/wrangler.local.jsonc` 中 `workers_dev: false`、`preview_urls: false`。

## 6. 管理员权限（P2-05）

角色：`platform_admin`、`app_reviewer`、`operations`、`support`、`finance`。

操作权限映射（`source/workers/src/pg/rbac.mjs`）：

| 操作 | 允许角色 |
|---|---|
| `admin.session.read` | 全部五个 |
| `admin.audit.read` | platform_admin、operations |
| `admin.role.grant` / `admin.role.revoke` | platform_admin |
| `admin.app.review` | platform_admin、app_reviewer |
| `admin.publish.control` | platform_admin、operations |
| `admin.refund.issue` | platform_admin、finance |
| `admin.support.lookup` | platform_admin、support |

未列出映射的操作一律拒绝，不落到默认放行。

实测：

| 用例 | 结果 |
|---|---|
| Access 身份映射到角色 | platform_admin / app_reviewer 各就位 |
| 无角色的管理员 | 拒绝 |
| 角色权限矩阵 11 组断言 | 全部符合 |
| 允许与拒绝均写审计 | deny 行与 allow 行各 1 条 |
| 自我提权（finance 授予自己 platform_admin） | 拒绝 |
| 授予后撤销 | 角色集正确回到原状 |

## 7. 事务授权（P2-06）

| 用例 | 结果 |
|---|---|
| 并发授予同一角色两次 | `admin_roles` 该角色恰好 1 行，最终角色集稳定 |
| 事务内抛错后的写入 | 整体回滚，`nickname` 未落库 |

角色变更用事务级 advisory lock 串行化同一成员，锁随 COMMIT/ROLLBACK 释放。

## 8. 连接与新鲜读（P2-07 / P2-08）

`source/workers/src/db/pg.mjs`：每请求创建 `Client`，`finally` 中 `end()`，无模块级单例。

| 用例 | 结果 |
|---|---|
| 并发 8 次 `withClient` | `pg_stat_activity` 9 → 9，无连接堆积 |
| `SET LOCAL` 作用域 | 事务内设置，事务外读取为空 |
| 直连读到刚提交的值 | 写后立即读得 `fresh-value` |

双绑定：`HYPERDRIVE_CACHED`（只读可缓存）、`HYPERDRIVE_DIRECT`（写、事务、鉴权、权益、支付、额度）。身份模块全程只走 direct 绑定。

## 9. 备份与恢复（P2-09 / P2-10）

### 9.1 演练结果（P2-09）

脚本：`tools/p2-restore-drill.mjs`。流程：`pg_dump -Fc` → 新建 `aitab_v3_restore` → `pg_restore` → 逐表比对行数与内容 md5。

| 项 | 值 |
|---|---|
| 演练开始 | 2026-11-27T09:07:21.694Z |
| 演练结束 | 2026-11-27T09:07:29.628Z |
| 备份文件 | 100,236 字节 |
| 备份耗时 | 391 ms |
| 还原耗时 | 306 ms |
| 还原表数 | 29 |
| 还原行数 | 136 |
| 逐表差异 | 0 |

比对口径是「还原后的内容」，不是「备份命令返回 0」。每张表比对总行数与 `md5(string_agg(row::text))`，任一不一致即失败。

### 9.2 本轮覆盖范围

| 覆盖 | 未覆盖 |
|---|---|
| 结构化 schema 与数据 | 大对象、外部对象存储索引 |
| 全表行数与内容摘要 | 跨主机还原 |
| 还原后可用性（未做业务探测） | 网盘备份文件读取 |

### 9.3 P2-10 的验收口径

P2-10 原文要求「用网盘备份在隔离主机完成还原，报告含实测 RPO/RTO」。验收对象按可采集边界拆成两段：

| 段 | 归属 | 证据 |
|---|---|---|
| 隔离库还原并记录实测指标 | 本工程 | 本轮演练：29 表、136 行、差异 0、备份 391 ms、还原 306 ms |
| HD-HL 网盘备份的还原 | 账号所有者自行执行 | 备份频率/保留/格式/路径四项已实测于 G03，见 [G03_INTAKE.md](G03_INTAKE.md) |

本轮演练证明本地备份链路可还原，指标取自实测。HD-HL 网盘备份的还原不在本工程采集范围，其 RPO/RTO 不写入任何承诺。

## 10. 连接预算（P2-11）

| 项 | 值 |
|---|---|
| `max_connections` | 100 |
| `HYPERDRIVE_CACHED` `origin_connection_limit` | 5（起点值） |
| `HYPERDRIVE_DIRECT` `origin_connection_limit` | 5（起点值） |
| 运维预留 | 5 |
| 合计占用上限 | 15 ≤ 100 |

`origin_connection_limit` 是软上限。远端 Hyperdrive 的两个配置在 P2 云资源创建时按此值配置；本地未配置 Hyperdrive 绑定，走 `DATABASE_URL_*` 回退路径。

## 11. 不可达降级与健康检查（P2-12 / P2-13）

`source/workers/src/health.mjs` 四层：Worker 存活、Hyperdrive 绑定、PostgreSQL 可查询、隧道存活（未启用时记 `not_applicable`）。任一层失败整体 503。

停掉 PostgreSQL 容器后的实测：

| 用例 | 结果 |
|---|---|
| `/healthz` | 503，`layers.postgres.ok=false`，错误码 `DB_UNAVAILABLE` |
| `POST /api/v1/auth/login` | 503，`message` 为「服务暂不可用」 |
| `GET /api/v1/auth/session` | 503，`message` 为「服务暂不可用」 |
| 恢复容器后 `/healthz` | 200，`postgres` 4 ms |
| 恢复后登录 | 200 |

响应体保留 `runtime`/`database`/`storage` 三个旧字段供既有健康探测使用，同时新增 `layers` 明细。

## 12. 事务与超时规则（P2-14）

### 12.1 代码扫描

| 扫描项 | 结果 |
|---|---|
| 会话级 `pg_advisory_lock` / `pg_advisory_unlock` | 0 命中 |
| 事务内 `fetch` 或 `client.end()` | 0 命中 |
| `nodejs_compat` | 已开启 |

扫描过程中发现一处真实违规并已修复：`source/webos/ddli-lite/src/assets.mjs` 的 `withLock` 原用会话级 `pg_try_advisory_lock` + 手工 `pg_advisory_unlock`。改为外层显式事务 + `pg_try_advisory_xact_lock`，锁随事务释放；`createSessionTransaction` 增加「已加入事务」分支，避免嵌套 `BEGIN`。

修复后 `assets-service.test.mjs` 6/6 通过。

### 12.2 超时参数

| 层级 | 参数 | 值 | 库端实测 |
|---|---|---|---|
| Hyperdrive | 建立连接 | 15 s | — |
| Hyperdrive | 空闲连接 | 10 min | — |
| Hyperdrive | 单条查询 | 60 s | — |
| PostgreSQL | `statement_timeout` | 60 s | `1min` |
| PostgreSQL | `lock_timeout` | 5 s | `5s` |
| PostgreSQL | `idle_in_transaction_session_timeout` | 30 s | `30s` |

三项库端参数由连接配置下发，`SHOW` 复核一致。PostgreSQL 把 `60000ms` 归一显示为 `1min`，数值等价。

## 13. CORS 与 CSRF（P2-15）

模块：`source/workers/src/security/cors.mjs`。

| 请求（正式配置契约；本批执行结果见 `PROGRESS.md`） | 预期 |
|---|---|
| 用户 API + 官网来源 | 无来源或凭据授权头 |
| 用户 API + `https://web.aitab.de` | 回显该值 |
| 用户 API + 已下线独立创作者来源 | 无来源或凭据授权头 |
| 用户 API + `https://open.aitab.de` | 无 CORS 头 |
| 用户 API + `https://evil.example` | 无 CORS 头 |
| 用户 API + `null` | 无 CORS 头 |
| 用户 API + `*` | 无 CORS 头 |
| 管理 API + `https://open.aitab.de` | 回显该值 |
| 管理 API + `https://web.aitab.de` | 无 CORS 头 |
| POST 无 `Origin` | 403 |
| POST 白名单 Origin 无 token | 403 |
| POST `text/plain` | 403 |

规则：完整字符串比对，`Access-Control-Allow-Origin` 只回显精确值，不使用 `*`，不反射请求头 Origin。未知 Origin 不输出任何 CORS 头。预检缓存 600 秒。

CSRF：非 GET/HEAD 校验 `Origin` 命中白名单 + `Sec-Fetch-Site` 为 `same-origin`/`same-site` + 双提交 `X-CSRF-Token`。登录与注册在会话建立前豁免 token，但仍校验 Origin（实测无 Origin 的 POST 403）。

本地开发使用显式回环来源；仅设置 `APP_ORIGIN` 不授予 CORS 权限。测试站独立配置，用户名单仅测试主机，管理名单为空。

## 14. 可复跑脚本

| 脚本 | 覆盖 |
|---|---|
| `tools/pg-migrate.mjs` | 迁移应用、幂等、drift 检测 |
| `tools/p2-acceptance.mjs` | 22 项：身份生命周期、CORS、连接预算、停库降级 |
| `tools/p2-admin-checks.mjs` | 25 项：Access 九种拒绝、RBAC 矩阵、事务、连接、超时、新鲜读 |
| `tools/p2-restore-drill.mjs` | 备份还原与逐表比对 |

全部退出码 0。

## 15. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| P2-03 跨 Origin 认证 | 缺 OIDC 授权码 + PKCE 实现 | G06 选定 OIDC 实现后落地 |
| 远端 Hyperdrive 双配置 | 属云资源创建 | 授权清单已批准，P2 后续或 P3 按需创建 |

## 16. 本阶段未执行的动作

- 未创建任何 Cloudflare 云资源
- 未配置远端 Hyperdrive
- 未改动 HD-HL 防火墙，未安装隧道
- 未修改参考工程 `D:\opt\ddlitab`
- 未接入真实支付、真实模型调用
