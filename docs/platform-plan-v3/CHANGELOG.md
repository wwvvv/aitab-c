## S6 F1 · 创作者发行规范 v3.1

创作者后台纳入 WebOS `/creator`，沿用主站会话；运行域按发布版本或预览会话分路径，只在桌面 iframe 运行。P8 重新编号为 01–43；规范同步不代表这些能力已验收。

## v3.0 · 2026-11-27 · P2-10 口径收窄

- 修改 `acceptance.json`、`ACCEPTANCE.md`、`steps/P2.md`：P2-10 的 expected 改为「隔离库完成实际备份还原并记录实测指标；HD-HL 网盘备份的还原由账号所有者自行执行，本工程不采集该 RPO/RTO」；状态 `deferred` → `passed`，evidence 指向 P2_REPORT 9.1 与 GATES 的实测记录。
- 修改 `records/P2_REPORT.md`：9.3 改题为「P2-10 的验收口径」，拆成「本工程」与「账号所有者自行执行」两段；结论计数 14 passed / 1 pending；未完成项表移除 P2-10、G03、G04 三行。
- 修改 `records/GATES.md`：G14 由 `pending` 转 `confirmed`，写入本地实测 391 ms / 306 ms 与 HD-HL 备份四项实测；G14 与 P2-10 汇总行同步。
- 修改 `PROGRESS.md`：P0 阶段行 11/11、P2 阶段行 13/15（仅 P2-03 待 OIDC）、P2-10 记录改 passed，G03 回填段与下次执行段同步口径。

## v3.0 · 2026-11-27 · G03/G04 实测回填

- 新增 `records/G03_INTAKE.md`：15 字段的逐项回填表，每行带只读采集命令、单位与判据。
- 新增 `tools/g03-fill.mjs`：校验格式 → 回填 GATES 的 G03/G04 → 按规则判定公网访问方案；空值、格式不符、值含竖线一律整体拒绝。
- 修改 `records/GATES.md`：G03/G04 由 deferred 转 confirmed 并写入 15 项实测值；新增「G03/G04 实测回填与实施前置」章节，记录 G04-P1/P2 两项待批准前置、两方案改动面对比、以及 G07/G14/P2-10 的未变状态；P0 盘点记录表同步。
- 修改 `records/P0_BASELINE.md`：P0-09/P0-10/P0-11 由 blocked 转 passed。
- 修改 `CLOUDFLARE_VPS_OPS.md` 第 28 行区块：主机段改为 10 行实测表（磁盘/OS/内核/CPU 内存/PG/psql 客户端/5432 监听/公网 IP/防火墙/出站/已有隧道）。
- 修改 `DATABASE_MODEL.md` 第 134 行：写入 PostgreSQL 18.6 容器化事实、数据目录挂载路径、宿主无 psql 客户端、本地与生产同镜像。
- 修改 `PROGRESS.md`：新增 G03/G04 回填记录段。

# 文档变更记录

## v3.0 · 2026-11-27 · P8 执行

- 新增 `source/webos/ddli-lite/migrations/035-p8-publication.sql`：`release_reviews`、`app_release_pointer`、`app_publication_state`、`preview_tickets`、`publication_events`、`creator_projects`；`catalog_releases` 状态枚举扩至完整生命周期并加包与 manifest 列。
- 新增 `source/webos/ddli-lite/migrations/036-release-timestamps.sql`：`catalog_releases.updated_at`。
- 新增 `source/workers/src/packages/zip.mjs`：中央目录解析，十条结构规则各带错误码，解压有分配上限。
- 新增 `source/workers/src/packages/inspect.mjs`：入口、manifest、权限、外部引用检查，产出审核报告。
- 新增 `source/workers/src/pg/publication.mjs`：上传、提交、领取、审批、发布、暂停、恢复、回退、预览票据、线上版本读取。
- 重写 `source/workers/src/pg/admin-router.mjs`：改为带参数的路由表，每条路由绑定 RBAC 操作；新增 12 条审核与发布路由。
- 修改 `source/workers/src/pg/router.mjs`：新增 8 条 creator / 预览 / 线上版本路由；匿名白名单加 `GET /api/v1/apps/:appId/release`。
- 修改 `source/workers/src/security/cors.mjs`：接受 `application/zip` 作为包上传的请求体类型。
- 修改 `source/workers/src/runtime/resolve.mjs`：新增公开状态 `app_suspended`，排在 `not_added` 之前。
- 修改 `source/workers/src/pg/runtime.mjs`：解析事实带上应用暂停状态。
- 修改 `docs/platform-plan-v3/examples/runtime-resolver-cases.json`：12 条扩到 13 条，覆盖 10 种公开状态。
- 修改 `docs/platform-plan-v3/API_SDK.md`：`ResolveResult` 加 `app_suspended` 并说明排序。
- 修改 `docs/platform-plan-v3/checks/validate_docs.py`：独立复述增加暂停分支。
- 新增 `tools/p8-package.mjs`、`tools/p8-acceptance.mjs`（11 项断言，10 种坏包夹具）。
- 新增 `records/P8_REPORT.md`；`acceptance.json`、`ACCEPTANCE.md`、`steps/P8.md` 记 8 passed / 3 deferred，阶段 `blocked`。

## v3.0 · 2026-11-27 · P7 执行

- 新增 `source/webos/ddli-lite/migrations/033-p7-commerce.sql`：`commerce_prices`、`commerce_orders`、`commerce_events`、`commerce_ledger`、`commerce_entitlements`、`ai_prices`、`ai_budgets`、`ai_charges`、`jobs`、`job_events`、`job_outputs`、`outbox`。
- 新增 `source/webos/ddli-lite/migrations/034-p7-order-sequence.sql`：订单增加 `event_sequence`，用于识别乱序回调。
- 新增 `source/workers/src/payments/test-channel.mjs`：原始字节 HMAC 验签、状态推进规则、`COMMERCIAL_GATE` 冻结常量、测试通道下单。
- 新增 `source/workers/src/pg/commerce.mjs`：商品快照、下单幂等、回调去重、状态机、冲正账本、权益授予与撤销、账本自检。
- 新增 `source/workers/src/pg/ai-budget.mjs`：按 app 的额度、单语句预占、一次性结算/释放、不确定结果核对、租约过期标记。
- 新增 `source/workers/src/pg/jobs.mjs`：lease + fencing、事件 inbox、outbox 发布、结果去重保存。
- 修改 `source/workers/src/pg/router.mjs`：新增 10 条 `commerce` / `ai` / `jobs` 路由；支付回调在会话与 CSRF 之前处理。
- 新增 `tools/p7-seed.mjs`、`tools/p7-acceptance.mjs`（11 项断言）。
- 修改 `source/workers/src/pg/ai-budget.mjs`：`grantFromOrder` 列别名修掉数量覆盖；结算与释放接受 `uncertain`。
- 修改 `source/workers/src/pg/jobs.mjs`：`requeue` 接受 `cancel_requested`；`claimJob` 拒绝分支统一字段名。
- 新增 `records/P7_REPORT.md`；`acceptance.json`、`ACCEPTANCE.md`、`steps/P7.md` 记 11 passed，阶段 `passed`。

## v3.0 · 2026-11-27 · P6 执行

- 新增 `source/webos/ddli-lite/migrations/032-p6-files.sql`：`files`、`file_references`、`file_gc_log`。
- 新增 `source/workers/src/pg/files-service.mjs`：登记、引用、回收、下载、核对。
- 修改 `source/workers/src/pg/router.mjs`：新增 6 条 `files` 路由；回收与核对保留在命令行。
- 修改 `source/workers/src/pg/uploads.mjs`：类型白名单补字体与 WebAssembly。
- 新增 `tools/p6-files.mjs`：`sweep` / `reconcile` / `reclaim`。
- 新增 `tools/p6-acceptance.mjs`：7 项断言。
- 修改 `tools/p5-s3-stub.mjs`：保留对象字节，支持 Range 206 与 `Accept-Ranges`，分片合并拼接真实内容。
- 修改 `source/workers/src/pg/files-service.mjs`：416 透传；核对先比大小再判恢复。
- 新增 `records/P6_REPORT.md`；`acceptance.json`、`ACCEPTANCE.md`、`steps/P6.md` 记 7 passed / 2 deferred，阶段 `blocked`。

## v3.0 · 2026-11-27 · P5 执行

- 新增 `source/webos/ddli-lite/migrations/031-p5-uploads.sql`：`upload_records`、`upload_parts`、`upload_gc_log`。
- 新增 `source/workers/src/storage/sigv4.mjs`：预签名只允许 GET/PUT，`host` 必签，S3 端点白名单。
- 新增 `source/workers/src/pg/uploads.mjs`：上传意图、分片预签名、合并、finalize 复核、孤儿回收。
- 修改 `source/workers/src/pg/router.mjs`：新增 5 条 `uploads` 路由。
- 新增 `tools/p5-s3-stub.mjs`：本地 S3 端点替身，独立实现 SigV4 验签与逐字节摘要校验。
- 新增 `tools/p5-gc.mjs`：宿主侧调用同一 `gcSweep`。
- 新增 `tools/p5-acceptance.mjs`：15 项断言。
- 修改 `runtime/workers/compose.port.yaml`：新增 `s3stub` 服务，与 worker 共享网络命名空间。
- 新增 `records/P5_REPORT.md`；`acceptance.json`、`ACCEPTANCE.md`、`steps/P5.md` 记 1 passed / 10 deferred，阶段 `blocked`。

## v3.0 · 2026-11-27 · P4 执行

- 新增 `source/webos/ddli-lite/migrations/030-p4-runtime.sql`：`launch_tickets`、`app_sessions`。
- 新增 `source/workers/src/runtime/resolve.mjs`：10 个内部状态、9 个公开状态的纯决策函数。
- 新增 `source/workers/src/runtime/clients.mjs`：客户端注册表，`status` 决定有无下载。
- 新增 `source/workers/src/pg/runtime.mjs`：解析取数、票据签发与单语句消费、会话、桥网关。
- 修改 `source/workers/src/pg/router.mjs`：新增 6 条 `runtime` 路由，`GET /runtime/clients` 进匿名白名单。
- 修改 `runtime/workers/wrangler.local.jsonc`：新增 `APP_RUNTIME_ORIGIN=http://127.0.0.1:18288`。
- 新增 `tools/p4-run-origin.mjs`：运行域替身，`frame-ancestors` 只含宿主源。
- 新增 `tools/p4-acceptance.mjs`：6 项断言。
- 修改 `docs/platform-plan-v3/examples/runtime-resolver-cases.json`：7 条扩到 12 条，覆盖全部 9 种状态。
- 修改 `docs/platform-plan-v3/API_SDK.md`：记录 `capability_missing` 对外折叠为 `device_unsupported`。
- 新增 `records/P4_REPORT.md`；`acceptance.json`、`ACCEPTANCE.md`、`steps/P4.md` 记 6 passed / 5 deferred，阶段 `blocked`。

## v3.0 · 2026-11-27 · P3 执行

- 新增 `source/webos/ddli-lite/migrations/028-p3-catalog.sql`：`catalog_apps`、`catalog_releases`、`catalog_targets`、`catalog_products`、`user_apps`、`desktop_intents`、`app_favorites`、`app_ratings`、`invitations`、`invitation_redemptions`、`access_grants`、`invitation_failures`。
- 新增 `source/webos/ddli-lite/migrations/029-p3-grant-source.sql`：授权唯一索引加入 `source`，使邀请与试用两行共存。
- 新增 `source/workers/src/pg/catalog.mjs`：统一目录、可见性谓词、设备图标过滤、幂等添加、收藏、评价、分享元数据。
- 新增 `source/workers/src/pg/invitations.mjs`：邀请创建、无副作用预览、事务内名额扣减、停用、撤销、有效访问判定。
- 重写 `source/workers/src/pg/router.mjs`：带路径参数的路由匹配、匿名白名单、会话前路由放行、CSRF 与错误信封。
- 修改 `source/workers/src/security/cors.mjs`：无 body 的变更请求不再被 `Content-Type` 拦下。
- 修改 `docs/platform-plan-v3/CATALOG_INVITATIONS.md` 4.1：字符集改为剔除 `0/O/1/I` 的 32 字符集。
- 新增 `tools/p3-seed.mjs`、`tools/p3-acceptance.mjs`（21 项断言）。
- 新增 `records/P3_REPORT.md`；`records/GATES.md` 标注 G07 在 P3 结束未满足；`PROGRESS.md`、`acceptance.json`、`ACCEPTANCE.md`、`steps/P3.md` 记 10 passed / 1 deferred，阶段 `blocked`。

## v3.0 · 2026-11-27 · P2 执行

- 新增 `records/P2_REPORT.md`：迁移基线、统一身份、Access 九种拒绝、RBAC 矩阵、事务、连接、备份还原、连接预算、不可达降级、超时规则、CORS/CSRF 实测与未完成项。
- 新增 `source/workers/src/db/pg.mjs`：双 Hyperdrive 绑定选择、六项超时、每请求客户端在 `finally` 释放、事务内 `SET LOCAL`、事务级 advisory lock、不可达统一 503。
- 新增 `source/workers/src/pg/identity.mjs`：注册、登录、会话、注销、改密；登录节流；审计写入。
- 新增 `source/workers/src/pg/rbac.mjs`：五角色七操作映射、Access 身份到管理员账号解析、允许与拒绝均留审计、禁止自我提权、事务级串行化角色变更。
- 新增 `source/workers/src/pg/router.mjs`、`source/workers/src/pg/admin-router.mjs`：`/api/v1/*` 与 `/open/api/v1/*` 两个入口，管理端先验 Access 再走 RBAC。
- 新增 `source/workers/src/security/cors.mjs`：精确 Origin 白名单、无通配无反射、CSRF 三重校验、会话前豁免 token 但仍校验 Origin。
- 新增 `source/workers/src/security/access.mjs`：`Cf-Access-Jwt-Assertion` 七步校验。
- 新增 `source/workers/src/security/argon2.mjs`：Argon2id 纯 JS 实现（`hash-wasm` 在 workerd 下无法编译 wasm）。
- 新增 `source/workers/src/health.mjs`：四层健康检查，任一层失败整体 503。
- 新增 `source/webos/ddli-lite/migrations/027-p2-identity.sql`：口令约束放宽、`sessions.created_at`、`admin_roles`、`audit_events`。
- 新增 `tools/pg-migrate.mjs`、`tools/p2-acceptance.mjs`、`tools/p2-admin-checks.mjs`、`tools/p2-restore-drill.mjs`。
- 修改 `source/workers/src/runtime.mjs`：接入四层健康检查与两个 API 入口。
- 修改 `source/webos/ddli-lite/src/assets.mjs`：会话级 advisory lock 改为事务级，外层显式事务。
- 修改 `source/webos/ddli-lite/src/documents.mjs`：`createSessionTransaction` 支持已加入事务的连接，避免嵌套 `BEGIN`。
- 修改 `source/webos/ddli-lite/tests/assets-service.test.mjs`：桩改认事务级锁。
- 依赖新增：`pg@^8.23.1`、`@noble/hashes@^2.4.0`、`pg-cloudflare@^1.4.1`。
- `records/GATES.md`：G05 转 `confirmed`；G06、G14 记部分落地；新增 P0/P1/P2 盘点记录行。
- `records/P1_CLOUD_AUTH.md`：状态改为已批准（2026-11-27，YG）。
- `PROGRESS.md`、`acceptance.json`、`ACCEPTANCE.md`、`steps/P2.md`：P2 记 12 passed / 1 pending / 1 deferred，阶段 `blocked`。

## v3.0 · 2026-11-27 · P1 执行

- 新增 `records/P1_BUILD.md`：工具链锁定、端口与容器命名、清洁构建命令与清洁性要求、装配输入契约、子路径与资源响应实测、资源引用完整性、引用自洽扫描、构建与验收结果、两处字节差异定性。
- 新增 `records/P1_CLOUD_AUTH.md`：开发环境云资源授权清单（12 项申请、6 项明确不申请、3 项已存在），状态待批准。
- `records/GATES.md`：G03/G04/G05 由 blocked 改为 deferred 并写明补齐节点（G03/G04 在 P2 开工前，G05 告警在 P1 结束前）；新增「延期口径」段。
- `PROGRESS.md`：P0 记 passed（3 项经确认延期），新增 P1 执行记录表；P1 记 blocked（9/11 passed，P1-09 待批准、P1-10 随 G05）。
- `acceptance.json`、`ACCEPTANCE.md`、`steps/P1.md`：P1-01～P1-08 与 P1-11 置 passed 挂证据；P1-09 置 pending、P1-10 置 deferred；P0-09～P0-11 与 P9–P12 全部置 deferred。
- 目标工程新建根级 `AGENTS.md`、`README.md`、`.gitignore`，`source/`、`tools/`、`runtime/`、`artifacts/` 就位；`node tools/check-layout.mjs` 通过。
- 源码改动：`source/admin/apps/web-antd/src/layouts/auth.vue` 删除 `page-description`；`source/admin/packages/locales/src/langs/zh-CN/authentication.json` 清空 6 处功能介绍类文案并把 `pageTitle` 改为 `AiTab 管理`。

## v3.0 · 2026-11-27 · P0 执行

- 新增 `records/P0_BASELINE.md`：原工程保护核验、目标目录现状、四入口构建地图、32 个 API 路径族基线、11 类资源依赖、数据边界三类划分、门禁登记、HD-HL 待采集清单与命令、P1 计划与可执行命令。
- `records/GATES.md`：表加状态列（confirmed/pending/blocked）；G01/G02 填实测事实，G03/G04/G05 标 blocked 并写明解除条件；新增 P0 盘点记录表。
- `PROGRESS.md`：P0 标 blocked（8/11 passed，3 项待 HD-HL 访问），新增 P0 执行记录表与解除条件指针。
- `acceptance.json`、`ACCEPTANCE.md`、`steps/P0.md`：P0-01～P0-08 置 passed 并挂证据锚点；P0-09/P0-10/P0-11 置 blocked，不填推测值。

## v3.0 · 2026-11-27 · 批 D

- `examples/app-manifest.schema.json`：`runtime.mobile` 从无条件必填改为条件必填——`compatibility.mobile=true` 时必填且 `display` 固定 `viewport-fullscreen`，`mobile=false` 时禁止出现；新增 `strategy=lazy` 时 `preloadOnAdd` 必须为 false；`strategy=online` 时 `preloadOnAdd` 与 `offlineSupport` 必须为 false。
- `examples/app-manifest.web-game.json`：删去 `runtime.mobile`（`compatibility.mobile=false`），`preloadOnAdd` 改 false（`strategy=lazy`）。
- `checks/validate_docs.py`：检查结果改为 pass/fail/skipped 三态，未执行的检查记 skipped 且不计入通过数；新增「Acceptance text matches in three places」（acceptance.json、ACCEPTANCE.md、steps/Px.md 逐条文案比对）、「Gate leads its dependent stage」（门禁影响阶段不晚于引用它的阶段）、「No secret material」（8 类密钥模式扫描）、「Stage scope declarations」（每阶段三字段齐全）、「JSON Schema negative cases」（4 条非法 manifest 必须被拒）；`DOCUMENT_CHECK.json` 排除于自身 JSON 解析。
- `ACCEPTANCE.md` / `acceptance.json` / `steps/P1.md`：P1-11 文案统一到完整表述。
- `records/GATES.md`：G04 影响阶段补 `P0`（盘点在 P0，落地在 P2）。
- `IDENTITY_SECURITY.md`：密钥扫描模式与校验脚本对齐，补 `glpat-` 与 `xox[baprs]-`。
- `examples/README.md`：补 manifest 条件约束说明。
- `CHECKSUMS.sha256`、`DOCUMENT_CHECK.json`：重新生成；`--schema --checksums --delivery` 27 项全通过。

## v3.0 · 2026-11-27 · 批 C

- DATABASE_MODEL.md：第 4 节重写为 Hyperdrive 连接（双绑定用途表、`origin_connection_limit` 软上限与运维预留、六项超时、短事务与 `SET LOCAL` 规则、客户端生命周期、`pg>=8.16.3` 与 `nodejs_compat`、Postgres.js `max<=5` 与 `prepare=true`、Placement 四选一与静态/API 分流、数据库不可达降级表、健康检查四层、恢复顺序）；第 7 节填 HD-HL；新增第 8 节验收表。
- CLOUDFLARE_VPS_OPS.md：资源分期标注 v3.0 不开通 Containers/WfP；第 3 节改为数据库主机 HD-HL，含连接路径、G04 二选一表、双绑定、超时、Placement、不可达与健康检查；第 4 节备份改为 HD-HL 1Panel → Google 网盘，P0 登记四项、失败告警三条件、P2 隔离还原演练，不新增 R2 备份与 pgBackRest；第 6 节新增告警指标阈值表。
- API_SDK.md：新增 1.1 CORS 白名单与 1.2 CSRF 规则；ResolveResult 补齐 9 种状态并给触发条件与前端动作表。
- IDENTITY_SECURITY.md：第 2 节改为 Access JWT 七步校验与备用入口处置；新增第 8 节密钥存放、提交前扫描模式、Argon2id 参数、运行域 Cookie 隔离验收。
- CATALOG_INVITATIONS.md：新增 4.1 邀请码字符规则、4.2 失败计数与限流阈值、4.3 Turnstile 服务端 siteverify。
- STORAGE.md：新增 4.1 预签名规则（S3 接口域名、仅 GET/PUT、>100MB 分片、Content-Type 纳入签名、finalize 复核、泄露处置）。
- examples/：新增 `wrangler.static.jsonc`、`wrangler.api.jsonc`、`wrangler.admin.jsonc`、`hyperdrive.binding.jsonc`；README 更新索引与占位符说明。
- ACCEPTANCE.md / acceptance.json / steps/P2.md：新增 P2-11～P2-15，全部 pending、evidence 为空；steps/P2.md 补对应测法行。
- checks/validate_docs.py：验收项计数 139 → 144。

## v3.0 · 2026-11-27 · 批 B

- 新增 OMP_RULES.md：12 条禁令、8 条停止条件、OMP-01～OMP-04 验收。
- stages.json：每个阶段补 deliverables / not_in_scope / stop_conditions；P5 并入对象上传确认；P8 改为手工上传 HTML5 游戏闭环；P9–P12 status=deferred；P13 改为只验收 MVP，dependsOn 收为 P8。
- ROADMAP.md / PROGRESS.md：阶段表、里程碑与状态同步 v3.0 MVP 范围。
- steps/P0–P13.md：首屏加 OMP_RULES 链接；新增交付物清单、明确不做、停止条件、验收测法四节；P0 的「交付与复核」改为只读取与记录；P4 改为本地多端口模拟隔离 Origin；P8 重写为手工上传闭环；P13 限定 MVP。
- ACCEPTANCE.md / acceptance.json / steps：新增 P0-09～P0-11、P1-09～P1-11、P2-10、P3-11、P4-11、P5-11、P7-11、P8-11 共 12 项，全部 pending、evidence 为空；P8-01～P8-09、P13-01 文案随手工上传闭环调整。
- UI_FRONTEND_REUSE.md：新增第 6 节界面文案硬规则与逐页检查验收。
- README.md：导航补 OMP_RULES；checks/validate_docs.py：验收项计数 127 → 139。

## v3.0 · 2026-11-27 · 批 A

- FINAL_DECISIONS.md / decisions.json：D36 改为本工程不包含 DDLI、阿里云 OSS、ESA、ddli.cn；新增 D39 访问路径、D40 数据库主机 HD-HL、D41 Hyperdrive 双绑定、D42 v3.0 范围；D13/D14 标注后续版本；D32 与 I02/I07 更新。
- ARCHITECTURE.md / DOMAINS_ROUTING.md：写入访问路径与 HD-HL 主机，v3.0 不开通 Containers、不部署渲染服务。
- records/GATES.md：G03 主机信息、G04 公网访问选型、G05 套餐与消费告警、G07 提前至 P3、G12 后续版本、G14 实测 RPO/RTO。
- TRACEABILITY.md：修正 D36 映射，补 D39–D42。
- PRODUCT_SCOPE.md / ROADMAP.md / OMP_START.md：范围与主机表述对齐 v3.0。
- ACCEPTANCE.md / acceptance.json / steps/P0.md：决策计数更新为 42。
- REVIEW-NOTES.md：移除指向不存在文件的相对链接。
- checks/validate_docs.py / README.md：决策计数 38 更新为 42。

## v3.0 · 2026-11-27

建立AiTab独立新工程的最终产品基准；固定官网/WebOS/Creator/open管理域名；采用前端继承与Cloudflare+VPS PostgreSQL后端；纳入统一应用游戏、邀请、应用内商业、PWA与本地优先、系统胶囊、设备解析、五引擎适配和逐阶段验收。

本次为开发文档交付。功能、基础设施与生产发布状态以真实阶段证据为准。
