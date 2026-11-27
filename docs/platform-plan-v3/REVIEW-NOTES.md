# AiTab 平台开发方案 v3 审查报告（v2）

- 审查对象：`D:\opt\aitab-Cloudflare\docs\platform-plan-v3`（拷到盒子上的 ZIP，共 61 个文件，全部读完）
- 本版日期：2026-11-27（新加坡时间，UTC+8）
- 相对 REVIEW.md（v1）的更新依据：Aco 已确认只走 `aitab.de` + Cloudflare；主库在 **HD-HL**（荷兰机房，4C8G，磁盘大小未知）上的 PostgreSQL，经 Hyperdrive 连接；方案文档只写明确做法和可测验收，不写提示性风险或大陆合规门槛。
- 审查方式：只读。没改原始文件，没碰任何线上资源。Cloudflare 限制和价格以 developers.cloudflare.com 当天页面为准，出处见第 6 节。
- 机器校验（针对原始方案包，不是本报告）：
  - `python checks/validate_docs.py`：21/21 通过。
  - `--schema --checksums --delivery`：23/23 通过，59 个文件摘要与 `CHECKSUMS.sha256` 一致。
  - `decisions.json`↔`FINAL_DECISIONS.md`（38 条）、`acceptance.json`↔`ACCEPTANCE.md`↔`steps/P*.md`（127 条）逐条比对，标题和通过条件一致，没有矛盾。

---

## 0. 一句话总评

**文档写得规整，工程纪律到位，校验全部通过。Aco 已拍板的两项前提可以按这个架构往下做，但方案还要把大陆访问路径、HD-HL 连接和备份写成可执行约束；范围仍然过大，阶段依赖和给 omp 的指令也要改，否则容易跑偏。**

已确认、不再征求选择的前提：

1. **产品入口只用 `aitab.de` 及已列子域，流量走 Cloudflare。** `ddli.cn`、阿里云 OSS、ESA 不在本工程实施，仍属后续项目。
2. **主数据在 HD-HL 的 PostgreSQL，经 Hyperdrive 连接。** 这是有意选择。已知：机房在荷兰，4C8G；磁盘大小未知，P0 实测补齐。不要把它和可能存在的其他机器（例如腾讯云上海 VPS）混为一谈。

方案原文没有写「腾讯云上海」「4C4G」「40G」。v1 审查把背景里的另一台机器误当成数据库主机，本版已更正。GATES 里本来就把 VPS 规格留作待填，这一点是对的，只要补上 HD-HL 的已知事实，未知项继续留空待盘点。

---

## 1. 必须改的问题（按优先级）

### S1. 域名与国内访问路径：已确认，按硬规则写进文档

- **在哪**：`FINAL_DECISIONS.md` D36、D06–D09 / §4；`PRODUCT_SCOPE.md` §6；`ROADMAP.md` §3；`STORAGE.md` §1；`ARCHITECTURE.md` §1；`DOMAINS_ROUTING.md`
- **已确认**：只用 `aitab.de` 走 Cloudflare；不做大陆静态加速；`ddli.cn` / OSS / ESA 不纳入本工程。
- **技术事实（给 Aco 看，不必在方案里展开「风险论述」）**：Cloudflare 在中国大陆没有数据中心，大陆用户会被分到海外节点，延迟和可用性通常差于海外用户。[CN1] `.de` 不在工信部可备案后缀名单里，`aitab.de` 不能办 ICP 备案，也用不上 Enterprise China Network。[CN2][CN3] 大陆用户的完整路径是：**大陆网络 → Cloudflare 海外节点 →（需要查库时）经 Hyperdrive 到荷兰 HD-HL**。静态资源仍在离用户最近的 Cloudflare 海外节点提供。[PL1]
- **方案里要写成的硬规则（做法、约束、可测标准，不写「已接受的风险」）**：
  1. 产品域名仅 `aitab.de`、`www.aitab.de`、`web.aitab.de`、`creator.aitab.de`、`open.aitab.de`；运行域仍按 `APP_RUNTIME_DOMAIN` 待填。本工程不实施 `ddli.cn`、OSS、ESA、短链。
  2. 在 `ARCHITECTURE.md` / `DOMAINS_ROUTING.md` 用一句话写清访问路径：大陆与海外用户都经 Cloudflare；业务查询经 Hyperdrive 到达荷兰 HD-HL。
  3. P0 增加可测项：从大陆电信、联通、移动及手机网络，访问部署在 Workers 上的测试路由，记录延迟 p50、p95 和失败率，写入 `records/GATES.md`。没有这组数字不得把「大陆可用」写成对外承诺。
  4. 分享与官网规范网址（canonical）保持 `https://aitab.de/store/{appId}`，与现规范一致。
  5. D36 改为：本工程不包含 DDLI 展示站、ESA 短链和 `ddli.cn` 接入，另立后续项目。不要写成长篇范围解释。

### S2. 主库在荷兰 HD-HL + Hyperdrive：已确认，按硬规则补连接、事务、隧道、降级、备份和监控

- **在哪**：D31/D32；`DATABASE_MODEL.md`；`CLOUDFLARE_VPS_OPS.md` §3–§4；`records/GATES.md` G03/G04/G14
- **已确认**：主库就是 HD-HL 上的 PostgreSQL，经 Hyperdrive 连接。已知荷兰、4C8G；磁盘大小未知。
- **技术事实（给 Aco 看）**：Hyperdrive 的源库连接池会放在离数据库较近的区域，因此 **Cloudflare 到 PG 是欧洲区域内链路**，不再按「跨境回中国大陆」来评估。[HD3] 大陆用户的主要额外耗时在第一跳（大陆到 Cloudflare 海外节点）；若 Worker 默认跑在靠近用户的海外节点，每一次未命中缓存的查询还要再从该节点打到荷兰。官方说明：一次请求里如果有多次顺序查询，远处每次大约 20–30ms、靠近数据库约 1–3ms，次数会叠加；**若每次请求只有一次查询，Placement 不缩短端到端延迟**。[HD3][PL1] 单机仍是故障点，方案原文已写明，这点保留为运维约束即可。
- **方案里要写成的硬规则**：

#### S2.1 主机登记（P0 补齐未知项）

在 `records/GATES.md` G03 写入：**主机名 HD-HL，机房荷兰，4C8G，磁盘大小待测**。P0 只读盘点并登记：磁盘总量/已用/IO、剩余内存、操作系统、已装服务与端口、是否已有 PostgreSQL 及版本/扩展、公网 IP、防火墙、现有备份、是否允许安装 `cloudflared`。不填写未测数值。不把其他机器的规格写进 G03。

#### S2.2 Worker 放置（Placement）

对会多次访问 PostgreSQL 的业务 Worker，使用 Placement，把执行位置靠近荷兰的数据库。[PL1][HD3]

- HD-HL 不是主流云厂商区域上的托管库。官方对应方式是 **`placement.host`**（对主机:端口做 TCP 探测，把 Worker 放在延迟最低的数据中心），例如 `"placement": { "host": "<数据库主机>:5432" }`。不要用 `aws:eu-central-1` 这类区域名去「近似」荷兰，除非数据库就部署在该云区域。[PL1]
- `placement` 的 `mode` / `region` / `host` / `hostname` **四选一，不能同时写**。[PL1]
- **Smart Placement**（`mode: "smart"`）适用于多个后端、或后端位置不固定的 Worker；只影响 `fetch` 事件处理；没有 `fetch` 的 Worker 无效；分析部署后最多约 15 分钟；只考虑该 Worker 曾经运行过的地点。[PL1]
- 静态资源始终从离用户最近的节点提供。若 `run_worker_first=true` 且启用 Placement，静态请求也会先到靠近数据库的位置，静态首字节变慢。因此：静态走资源优先；仅 `/api/*`、`/auth/*`、受保护预览等路径 `run_worker_first`；需要靠近数据库时，把 API 做成单独 Worker 再开 Placement。[SA1][PL1]

#### S2.3 Hyperdrive 连接、超时、重试

- 建 **两个** Hyperdrive 配置，绑定到同一数据库：一个用于可缓存的公开目录读；一个使用 `--caching-disabled`，用于认证、会话、邀请、权益、价格、同步版本、任务状态。写入不会自动让查询缓存失效。默认缓存 `max_age` 60 秒、`stale_while_revalidate` 15 秒。[HD5]
- `origin_connection_limit` 是软上限（故障时可能多于设定值），最小 5。Workers Paid 单配置最多可到 1,500（以 [HD9][HD2] 为准；部分 API 文档仍写付费默认 60、上限 100，实施时以当前 dashboard/CLI 实际可设值为准，不要按过时 API 说明锁死）。**两个配置的上限之和，必须低于 PostgreSQL `max_connections`，并预留管理、备份、本机运维连接。** 从保守值起步，按实测再调。[HD9]
- 固定超时：Hyperdrive 初始连接 15 秒、空闲 10 分钟、单条语句最长 60 秒。[HD2] PostgreSQL 侧设置 `statement_timeout`、`lock_timeout`、`idle_in_transaction_timeout`。调用外部模型或对象存储之前结束数据库锁与事务。
- Worker 内每个请求创建/获取客户端，在 `finally` 按驱动约定释放，不跨请求复用有状态客户端。推荐 `pg@8.16.3` 以上，并启用 `nodejs_compat`。[HD10] 若用 Postgres.js：`max` 不超过 5（Worker 每次调用对外同时连接上限是 6 [W1]），`prepare: true`，禁止 `prepare: false`。[HD10]
- 连接池耗尽时的典型错误是 `Failed to acquire a connection from the pool`，常见原因是长事务。[HD2] 重试只用于已声明幂等的读或已有幂等键的写；普通写失败不盲目重试。
- 用 `application_name` 识别来自 Hyperdrive 的连接（驱动若自带名称会覆盖默认值）。[HD10]

#### S2.4 短事务

Hyperdrive 使用事务级连接池。禁止把多步远程操作包进一个长事务；禁止会话级 advisory lock（`pg_advisory_lock` 等）；允许事务级 `pg_advisory_xact_lock` 以及事务内 `SET LOCAL`。连接回到池时会被 `RESET`，不能依赖跨请求的 session 变量。[HD3] 邀请领取、支付回调、额度预留、同步提交保持「锁范围小、在事务内完成、外部调用放在事务外」。

#### S2.5 隧道与网络（P0 盘点公网条件后选定一种，写入 GATES）

官方三种连法：[HD6]

1. 数据库对公网全部 IP 开放——不采用。
2. 数据库对公网开放，但防火墙/ACL **只放行 Cloudflare IP 段**（列表以 [CF-IPS] 为准，需可更新），并启用 TLS。
3. 数据库只在私网，VPS 上运行 Cloudflare Tunnel，再交给 Hyperdrive。私有库的推荐做法是 **Workers VPC + Tunnel**（不必再配 Access 应用和 service token）；备选是 Tunnel + Access。[HD4][HD8]

硬约束：

- **5432 不对整个公网开放。**
- P0 登记 HD-HL 是否有公网 IP、当前防火墙、能否安装 `cloudflared` 后，在方式 2 与方式 3 中选一个写入 GATES，未经确认不改生产防火墙、不安装隧道。
- 无论哪种方式，数据库必须开 TLS。Hyperdrive 不支持明文连接；默认 `sslmode=require`。生产对方式 2 使用 `verify-full`，并上传签发库证书的 CA。[HD7] 方式 3 里，Workers VPC 默认按 `verify_full` 校验证书，自签证书必须显式调整校验模式，否则握手失败。[HD4]
- Hyperdrive 直连（方式 2）只能打到公网 IP，不能打到 `10/8`、`192.168/16` 这类私网地址。[HD11]
- 若账号开了 Super Bot Fight Mode，隧道出现 `websocket: bad handshake` 时，将 Definitely Automated 设为 Allow。[HD8]

#### S2.6 VPS 不可用时的行为

- 登录、支付、邀请领取、权益变更在数据库不可达时返回明确的「服务暂不可用」，**不得显示成功、不得写入本地伪成功状态**。
- 已缓存在本地、且发行声明支持离线的应用，可继续本地工作；云端 AI、付款、邀请兑换、最新权限变更不可在离线或数据库故障时伪装成功。
- 健康检查覆盖：Worker → Hyperdrive → PostgreSQL，以及（若采用隧道）`cloudflared` 进程与隧道状态。失败触发告警。
- 恢复：在隔离主机从备份还原，校验记录数、账本、文件索引、登录与关键业务后，经审批再切流。备份不等于自动高可用。不在数据库主机上部署 OpenMotion 渲染或其他重负载引擎。

#### S2.7 备份

- **现状（已确认）**：HD-HL 上的数据库由 1Panel 管理面板定时备份到 Google 网盘。方案沿用这套机制，不另建 pgBackRest、R2 备份或 WAL 归档。
- P0 只读登记：1Panel 备份频率、保留份数、备份格式（逻辑 dump 或其他）、Google 网盘目标路径、最近一次成功时间；不填写未查到的值。
- P2 在隔离环境用 Google 网盘上的最新备份做一次真实还原，校验记录数、账本、文件索引和登录；记录实际 RPO/RTO（RPO 不会小于 1Panel 的备份间隔），不把未演练的「RPO≤15 分钟、RTO≤4 小时」写成已承诺目标。
- 监控：1Panel 备份任务失败或超过一个周期没有新备份时要告警。

#### S2.8 磁盘与监控告警

- 磁盘容量以 P0 实测为准，不写猜测值。登记：总容量、已用、WAL 与备份占用、增长余量。
- 告警至少包括：磁盘使用率（建议阈值 80% 告警、90% 紧急，P0 按实际盘符确认）、WAL 持续增长、连接数接近 `max_connections`、归档延迟/失败、CPU 与内存、PostgreSQL 进程存活、Hyperdrive 连接/查询失败、隧道存活（若启用）。
- 4C8G 的并发与连接上限在 P2 压测后写入 GATES，不在文档里预先写死承载人数。

#### S2.9 PostgreSQL 版本与扩展

- 主版本、扩展、备份工具兼容性在 P0/P2 用实际安装与驱动/Drizzle 矩阵锁定，不从 OpenMotion 的 PostgreSQL 17 文档自动选定版本。
- 需要的扩展在迁移文档中列清单（例如后续 schema 实际用到的），空库迁移与恢复演练必须包含这些扩展。

### S3. 范围过大，14 个阶段串起 5 个外部引擎

- **在哪**：`ROADMAP.md`、`stages.json`、`INTEGRATIONS.md`、`steps/P8.md`–`steps/P12.md`
- **问题**：完整 v3.0 包含 WebOS/PWA、身份、应用中心、邀请、运行胶囊、本地同步、R2、支付与 AI 账本，外加 VibeSDK、OpenGame、OpenMotion、OpenDesign、codex-slides 的多租户改造，以及 Workers for Platforms。P13 要求全部完成才能正式发布。OpenMotion 还要 PG17、Redis、BullMQ 和四个角色，不能默认 4C8G 的 HD-HL 能兼跑这些服务。
- **要改成**：把 **MVP 定为 P0–P6，加上 P7 的测试通道支付与 AI 额度**。P8 改为「手工上传的 HTML5 游戏走完审核→发布→运行」，不绑 OpenGame。P9–P12 整体放到后续版本。P13 只验收 MVP 范围。在 `ROADMAP.md` / `stages.json` / `PROGRESS.md` 同步修改依赖与里程碑文字。

### S4. 阶段依赖顺序有硬伤

- **在哪**：`stages.json`、`steps/P4.md`、`steps/P5.md`、`steps/P2.md`、`records/GATES.md`
- **问题**：
  1. P4 要求独立运行 Origin 和跨 Origin 桥接验收，但运行域门禁 G07 排在 P8/P9，`examples/domains.json` 里 `runtimeDomain` 仍是 `null`。
  2. P5 同步要求「先上传并确认对象，再提交引用」，依赖 P6 的文件服务，但 P6 在 P5 之后。
  3. P2 要验证 Hyperdrive、私有连接和备份还原，需要真实云资源与 HD-HL 访问授权，但各阶段只写「须另行授权」，没有授权清单和时机。
- **要改成**：
  - G07 提前到 P3 结束前完成采购/填写；或 P4 先用本地不同端口模拟隔离 Origin，真实域名验收放到运行域就绪之后，并在步骤里写明。
  - P5 与 P6 对调，或把「对象上传/确认」并入 P5 的交付清单。
  - P1 结束提交一份「开发环境云资源授权清单」（Worker、两个 Hyperdrive 配置、R2 bucket、Access 应用等），列出是否写入远端、是否产生费用；Aco 批准后，P2 才允许创建。

### S5. 给 omp 的阶段指令过模板化，验收多数不可测

- **在哪**：`steps/P0.md`–`steps/P13.md` 中「操作范围」「交付与复核」「完成汇报」（14 个文件几乎相同）；`TEST_RELEASE.md` §4
- **问题**：P0 写明只写文档、不写业务代码，但「交付与复核」又要求「实现文件、自动化测试、浏览器证据」。各阶段缺少交付文件清单、「不要做什么」、停止条件，以及每个验收 ID 的测法和阈值。性能写「无明显阻塞」「约 10%」，无法判定通过。禁止事项散落各处，没有统一入口。
- **要改成**：
  - 新增 `OMP_RULES.md`，所有阶段链接它。内容只列禁令和停止条件，不写论述。至少包括：不修改 `D:\opt\ddlitab`；不把密钥、连接串、Token 写入代码、文档、样例、日志或阶段报告；未获书面批准不得 `deploy`、远程迁移、改 DNS、改 HD-HL 防火墙、安装隧道、开通付费资源；不运行上游 setup；生产密钥用 Worker Secrets，本地用 `.dev.vars` 并加入 `.gitignore`。
  - 每个 `steps/Px.md` 增加：交付物清单、明确不做、停止条件、每个验收 ID 的命令或手工步骤与通过阈值。
  - 修正 P0「交付与复核」与「只写文档」的冲突。
  - 性能验收给出：大陆与海外两类网络下核心 API 的 p95 目标（P0 基线测出后再填具体毫秒值）、与旧版首屏对比的允许差值、所用工具。

### S6. 安全规范缺口：CORS、密钥、人机验证与限流、运行域 Cookie、密码哈希

- **在哪**：`API_SDK.md`；`IDENTITY_SECURITY.md`；`STORAGE.md` §4；`CATALOG_INVITATIONS.md` §4
- **问题与要写入的硬规则**：
  1. **CORS**：在 `API_SDK.md` 增加「跨域与 CSRF」一节。允许的 Origin 仅 `https://aitab.de`、`https://web.aitab.de`、`https://creator.aitab.de`（管理 API 仅 `https://open.aitab.de`）。禁止 `Access-Control-Allow-Origin: *`，禁止把请求里的 Origin 原样反射回去。带凭据的写操作同时校验 CSRF / Origin。公开只读 GET 与带凭据接口分别写明。
  2. **密钥**：在 `IDENTITY_SECURITY.md` 增加存放规则：生产用 Worker Secrets；本地 `.dev.vars` 入 `.gitignore`；R2 预签名只用单 bucket 最小权限的 S3 API 令牌；Hyperdrive 连接串视为密钥；提交前做密钥扫描；阶段报告和 `records/COMMANDS.md` 禁止明文。
  3. **人机验证与限流**：邀请码/链接失败按账号与 IP 计数；达到约定阈值（文档给出默认数字，例如每小时失败 N 次后要求 Turnstile，超过 M 次锁定）必须走 Turnstile，服务端调用 siteverify，不得只靠前端小部件。注册、登录、AI 任务提交同样设配额。
  4. **运行域 Cookie**：同一运行域下的应用子域互相隔离 Cookie（运行域加入 Public Suffix List，或运行域上的应用不使用 Cookie）。免费通用证书只覆盖一级通配符，多级子域单独验证。作为 P4/P8 可测项。
  5. **密码哈希**：写明算法与参数。免费 Workers 每次请求 CPU 仅 10ms，[W1] 不满足高迭代哈希时，该 Worker 必须使用 Workers Paid，并在 G05 写明。

### S7. 套餐与费用前提未写明

- **在哪**：`CLOUDFLARE_VPS_OPS.md` §1/§6；G05
- **要写成的硬规则**：开发阶段即开通 **Workers Paid**（每账号每月最低 5 美元）。[W2] Dynamic Workers、Artifacts、Containers 仅在付费计划提供。[DW1][ART][CT] Workers for Platforms 另计 25 美元/月，随对应阶段单独批准后再开通。[WFP] Hyperdrive 免费计划每天 10 万次查询，超出即失败，因此同样按付费计划使用。[HD1] P1 配置 Workers 消费告警或消费上限；写明触达上限会使**该账号下全部 Worker**拒绝新请求。[W2] 价格表见第 5 节，实施时按当时官方页复核。

---

## 2. 建议改的问题

| # | 位置 | 问题 | 要改成 |
|---|---|---|---|
| M1 | `STORAGE.md` §4 | 未写 R2 预签名限制。 | 预签名只能用于 `<账号ID>.r2.cloudflarestorage.com`，不能用于自定义域名；不支持 POST 表单；有效期 1 秒到 7 天；Worker 的 R2 绑定不能签名，须用 aws4fetch（或同等库）加 S3 密钥；`Content-Type` 纳入签名；大文件用分片上传。[R2P] |
| M2 | `STORAGE.md` §3 | 经 Worker 上传时，请求体受域名套餐限制，Free/Pro 为 100MB。[W1] | 超过 100MB 一律预签名分片上传；Worker 只做登记与 finalize。 |
| M3 | `API_SDK.md` §5 | `ResolveResult` 只列 5 种状态，`RUNTIME_CAPABILITIES.md` 与样例有 9 种。 | DTO 补齐 9 种，并与 `examples/runtime-resolver-cases.json` 一致。 |
| M4 | `examples/app-manifest.schema.json` | `compatibility.mobile=false` 仍强制 `runtime.mobile.display`；`lazy` 与 `preloadOnAdd: true` 同时出现。 | `mobile` 仅在 `compatibility.mobile=true` 时必填；禁止 `lazy` 且 `preloadOnAdd=true`，或写清二者关系。 |
| M5 | `checks/validate_docs.py` | 未加 `--schema` 时该项记为 passed；可追溯检查只搜 ID 字符串。 | 跳过的检查记为 `skipped`，不计入通过数。增加：验收标题/条件三处逐条比对、阶段依赖的门禁不晚于该阶段、密钥模式扫描。 |
| M6 | `TRACEABILITY.md` | D06、D36、D38 等映射像机械生成，对不上主题。 | 按实际归属改表，避免 P0-02 空过。 |
| M7 | `IDENTITY_SECURITY.md` §2 | Access 校验方向正确，缺具体步骤。 | 读 `Cf-Access-Jwt-Assertion` 头（不要只靠 Cookie）；按 JWT 的 `kid` 匹配 `public_certs`；校验 iss、aud、exp；密钥从团队域名的 certs 端点取，不写死公钥。关闭未保护的 `workers.dev` 与预览 URL，或给它们同样加 Access。[AC1] Access 免费计划最多 50 个用户，超出按当时定价开通付费。[AC2] |
| M8 | `CLOUDFLARE_VPS_OPS.md` §2、I06 | `cf` CLI 为 1.0 候选版，用 `cloudflare.config.ts`。有 `wrangler.jsonc` 的项目不能直接跑 `cf dev/build/deploy`，需先 `cf migrate`。[CF-CLI1][CF-CLI2] 方案没有配置样例。 | P1 提交每个部署单元的配置样例（不含真实 ID）：`compatibility_date`、`nodejs_compat`、两个 Hyperdrive 绑定、`assets.run_worker_first` 数组、`not_found_handling`、`observability`、业务 Worker 的 `placement.host`。同一部署单元只使用一种配置格式。 |
| M9 | `COMMERCE_AI_JOBS.md` §3 | `cf-aig-collect-log-payload: false` 用法正确。[AIG1] 2026-09-24 后新建的 AI Gateway 按 Workers Logs 计费与保留。 | 在 G09 与 P7-09 写明：默认不收集私人正文；P7 抽检日志无提示/响应原文。 |
| M10 | `LOCAL_FIRST_PWA.md` §4 | 同步协议方向正确，缺冲突界面与保留期。 | 按数据类型（桌面布局、笔记、阅读进度）写合并规则和冲突时的界面；写明 tombstone 保留天数与长期离线后的全量拉取条件。 |
| M11 | `CATALOG_INVITATIONS.md` §4 | 128bit 链接与摘要存储已写，邀请码长度和失败次数没有数字。 | 给出默认：邀请码长度与字符集；同一账号/IP 每小时失败次数阈值（与 S6 的 Turnstile 规则一致）。 |
| M12 | Workers Static Assets | 免费每版本最多 20,000 个文件，付费 100,000；**单文件最大 25MiB**。[W1] | P0-05 统计文件数与最大文件；超过的改放 R2。 |
| M13 | `ARCHITECTURE.md` §3 | 兼容 `/dtab/*` 时可能继承旧的宽松 CORS/Cookie。 | P0-04 登记每个旧接口的 CORS、Cookie、CSRF；不安全的项标明「兼容但收紧」，并列入对应阶段验收。 |

---

## 3. 可以延后或砍掉的范围

| 项 | 处理 |
|---|---|
| P9 VibeSDK、P10 OpenMotion、P11 OpenDesign、P12 Slides | 整体延后到下一版本。OpenMotion 的 Redis/四角色不部署在 HD-HL 数据库主机上。 |
| P8 与 OpenGame 解绑 | 首期只做「上传 HTML5 游戏包→审核→发布→应用中心获取→运行」。 |
| Workers for Platforms | 延后；首期只发纯前端应用/游戏。 |
| 创作者结算、真实打款、订阅续费 | 延后。P7 只做免费/试用/买断，走测试支付通道；账本可测试、可对账。 |
| 作者邀请的「覆盖未来应用」「转让后重评估」 | 延后。首期做单应用与版本邀请。 |
| 数据库 RLS 作为额外防线 | 延后。首期以应用层授权为准，并写进验收。 |
| Web Push、DO 房间、排行榜、多终端空 SDK | 做到最小；`client-registry.json` 保持 `planned`。 |
| 系统胶囊「举报」「权限」等 | 首期只做关闭/返回与应用详情。 |

---

## 4. 做得好的地方

- 已确认决策、实施设计、环境门禁三类分得清楚；验收初始全是 pending，没有编造资源 ID 或域名所有权。
- JSON 与 Markdown 一致，有校验脚本和交付摘要。
- 认证/权益查询关闭 Hyperdrive 缓存、Service Binding 不传递用户身份、Access JWT 需校验、Queues 至少一次投递因此要幂等、AI Gateway 可只记元数据：这些与官方文档一致。
- 订单金额由服务端快照决定；支付回调验原文和签名；按 provider/eventId 防重；退款走冲正；AI 额度先预留再结算，未知结果进入对账状态。
- 官方代码与第三方/生成代码的 Origin 分开；启动票据短时、单次、只存哈希。
- 本地优先不依赖 Service Worker 长期存活；「缓存状态不等于购买权益」。
- 原工程只读；付费、部署、DNS、生产迁移须单独批准；每阶段结束停止等待确认。
- VPS 规格在方案里没有写死猜测值（G03 待填），本版只需补 HD-HL 已知事实。

---

## 5. 成本（美元，2026-11-27 查询，实施时复核官方页）

| 项目 | 免费额度 | 付费价格 | 何时用到 | 出处 |
|---|---|---|---|---|
| Workers Paid | 每天 10 万请求、每次 CPU 10ms | 每账号每月最低 5；每月含 1000 万请求与 3000 万 CPU 毫秒；超出每百万请求 0.30、每百万 CPU 毫秒 0.02；静态资源请求免费 | 开发阶段即需要 | [W2] |
| Hyperdrive | 免费每天 10 万次查询 | 付费计划不限次数，不另收费 | P2 起 | [HD1] |
| R2 | 每月 10GB、100 万次 A 类、1000 万次 B 类 | 每 GB·月 0.015；A 类每百万次 4.50；B 类每百万次 0.36；出流量免费 | P6 文件、发布物 | [R2] |
| Queues | 免费每天 1 万次操作 | 每月含 100 万次，超出每百万次 0.40 | P7 | [W2] |
| Workflows | 免费每天 3000 步 | 每月含 50 万步，超出每 10 万步 0.80；存储超出每 GB·月 0.20 | P7 按需 | [W2] |
| Durable Objects | 有免费额度 | 请求超出每百万次 0.15；时长超出每百万 GB·秒 12.50 | 后续引擎阶段 | [W2] |
| D1 | 免费单库 500MB | 付费单库 10GB；写入超出每百万行 1.00；存储超出每 GB·月 0.75 | 仅后续 VibeSDK 等 | [W2][D1] |
| Dynamic Workers | 仅付费计划 | 每月含 1000 个不同 Dynamic Worker，超出每个每天 0.002（2026-05-26 起计费） | 后续预览/生成代码 | [DW1] |
| Artifacts | 需要 Workers Paid | 以官方定价页为准（本次未逐项核对） | 后续源码版本 | [ART] |
| Containers | 免费计划无 | 按 10ms 计：内存每 GiB·秒 0.0000025、CPU 每 vCPU·秒 0.000020（有月含量）；出流量按区域 | 后续引擎，不部署在 HD-HL | [CT] |
| Workers for Platforms | 无 | 每月 25，含 2000 万请求 | 延后 | [WFP] |
| Workers AI | 每天 1 万 Neurons | 每 1000 Neurons 0.011；部分模型须付费 | P7 | [WAI] |
| AI Gateway 日志 | 2026-09-24 后新建网关按 Workers Logs | 付费每月含 2000 万条，超出每百万条 0.60 | P7 | [AIG1][W2] |
| Cloudflare Access | 最多 50 个用户免费 | 超出后按当时官方定价（查阅时为每人每月 7） | open 后台 | [AC2] |
| Cloudflare China Network | — | 无公开价格，且本工程不使用 | 不实施 | [CN1] |
| 第三方模型、支付手续费、HD-HL 主机续费 | — | 方案未锁定供应商，这里不写数字 | P7 / 运维 | — |

Workers 消费上限按账号生效，触达后全部 Worker 拒绝新请求。[W2] 生产优先用邮件告警加应用内预算，慎用硬上限。

---

## 6. 官方出处

- [CN1] 大陆访客走境外节点 / China Network：https://developers.cloudflare.com/support/troubleshooting/general-troubleshooting/geographic-traffic-routing/
- [CN2] 工信部《中国互联网域名体系》：https://domain.miit.gov.cn/indexd.html
- [CN3] 阿里云 ICP 备案域名核验：https://help.aliyun.com/zh/icp-filing/basic-icp-service/user-guide/prepare-and-check-the-domain-name
- [HD1] Hyperdrive 定价：https://developers.cloudflare.com/hyperdrive/platform/pricing/
- [HD2] Hyperdrive 限制：https://developers.cloudflare.com/hyperdrive/platform/limits/
- [HD3] Hyperdrive 原理（连接池位置、事务模式、Placement 与多次查询延迟）：https://developers.cloudflare.com/hyperdrive/concepts/how-hyperdrive-works/
- [HD4] Workers VPC 连接私有数据库（推荐）：https://developers.cloudflare.com/hyperdrive/configuration/connect-to-private-database-vpc/
- [HD5] Hyperdrive 查询缓存：https://developers.cloudflare.com/hyperdrive/concepts/query-caching/
- [HD6] 防火墙与三种连法：https://developers.cloudflare.com/hyperdrive/configuration/firewall-and-networking-configuration/
- [HD7] Hyperdrive TLS：https://developers.cloudflare.com/hyperdrive/configuration/tls-ssl-certificates-for-hyperdrive/
- [HD8] Tunnel + Access：https://developers.cloudflare.com/hyperdrive/configuration/connect-to-private-database/
- [HD9] 连接池调参：https://developers.cloudflare.com/hyperdrive/configuration/tune-connection-pool/
- [HD10] 连接 PostgreSQL / 驱动：https://developers.cloudflare.com/hyperdrive/configuration/connect-to-postgres/
- [HD11] 故障排查（公网 IP、TLS）：https://developers.cloudflare.com/hyperdrive/observability/troubleshooting/
- [CF-IPS] Cloudflare IP 段：https://www.cloudflare.com/ips/
- [PL1] Workers Placement（Smart Placement 与 `host` 探测）：https://developers.cloudflare.com/workers/configuration/placement/
- [W1] Workers 限制：https://developers.cloudflare.com/workers/platform/limits/
- [W2] Workers 定价：https://developers.cloudflare.com/workers/platform/pricing/
- [D1] D1 限制：https://developers.cloudflare.com/d1/platform/limits/
- [R2] R2 定价：https://developers.cloudflare.com/r2/pricing/
- [R2P] R2 预签名 URL：https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- [SA1] Static Assets 与 `run_worker_first`：https://developers.cloudflare.com/workers/static-assets/binding/
- [DW1] Dynamic Workers 定价：https://developers.cloudflare.com/dynamic-workers/pricing/
- [ART] Artifacts：https://developers.cloudflare.com/artifacts/
- [CT] Containers 定价：https://developers.cloudflare.com/containers/pricing/
- [WFP] Workers for Platforms 定价：https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/platform/pricing/
- [WAI] Workers AI 定价：https://developers.cloudflare.com/workers-ai/platform/pricing/
- [AIG1] AI Gateway 日志：https://developers.cloudflare.com/ai-gateway/observability/logging/
- [AC1] 校验 Access JWT：https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- [AC2] Zero Trust 套餐：https://www.cloudflare.com/plans/zero-trust-services/
- [CF-CLI1] cf CLI（1.0 RC）：https://developers.cloudflare.com/cf/
- [CF-CLI2] 编码代理使用 cf：https://developers.cloudflare.com/cf/agents/

`SOURCES.md` 中 CF01、CF02、CF04、CF08、CF10、CF11、CF12 已抽查，页面存在，与方案引用用途一致。

---

## 7. 交给 omp 的修订指令

把本报告以 `REVIEW-NOTES.md` 为名放入 `docs\platform-plan-v3\` 后使用。下列文字可直接交给 omp。

```text
你在 D:\opt\aitab-Cloudflare\docs\platform-plan-v3\ 修订开发文档。只改文档，不写业务代码，不修改 D:\opt\ddlitab，不执行 deploy、远程迁移、DNS 变更、云资源创建、付费开通，不改 HD-HL 防火墙，不安装隧道，不运行上游 setup。不把密钥、Token、连接串、账号 ID 写入文档、样例、日志或报告。

先把当前 platform-plan-v3 复制到 docs\platform-plan-v3.bak-<日期>\，再开始。

写进方案的内容只允许是：做法、配置、约束、可测的验收标准。不要增加「风险提示」「已接受的风险」「合规提示」「建议咨询专业人士」这类段落，不要写大陆 ICP 许可证、游戏版号、生成式 AI 备案、GDPR/个人信息出境论述。不要写「为什么」，只写要做什么和如何验收。

前端硬规则（写进 UI_FRONTEND_REUSE.md 的 UI 规范，并加入每个含前端改动阶段的验收标准）：界面只放完成操作所必需的文案；禁止解释性段落、功能介绍、技术细节、开发提示和重复的帮助文字。验收：逐页检查，任何不影响用户完成操作的说明性文字都要删除。

已确定、直接按此写入，不要再列出选项请我选择：
- 产品入口仅 aitab.de 及已列子域，流量走 Cloudflare。本工程不实施 ddli.cn、阿里云 OSS、ESA、短链。
- 主数据库是主机 HD-HL 上的 PostgreSQL，经 Hyperdrive 连接。机房在荷兰，配置 4C8G，磁盘大小未知（P0 实测后填入 GATES，不猜容量）。
- 访问路径写成：用户 → Cloudflare（大陆用户到达海外节点）→ 业务查询经 Hyperdrive 到荷兰 HD-HL。
- v3.0 MVP = P0–P6 + P7 测试通道支付与 AI 额度；P8 改为手工上传 HTML5 游戏的审核发布运行闭环，不绑定 OpenGame；P9–P12 标为后续版本；P13 只验收 MVP。v3.0 不包含任何渲染能力（OpenGame、OpenMotion 及其他视频/游戏渲染），不开通 Containers，不部署渲染服务。
- 不要把其他机器（例如腾讯云上海 VPS）的规格写进本项目的 VPS 门禁。

第 1 步（只读，不改文件）：
阅读 README、FINAL_DECISIONS、ARCHITECTURE、CLOUDFLARE_VPS_OPS、DATABASE_MODEL、DOMAINS_ROUTING、IDENTITY_SECURITY、API_SDK、STORAGE、LOCAL_FIRST_PWA、ROADMAP、stages.json、records/GATES.md、全部 steps、以及 REVIEW-NOTES.md。
输出《修订方案》，按下面批 A–D 列出：文件、章节、改前要点、改后要点（具体规则与验收）、对 decisions/acceptance/stages 的影响、新增文件。
输出后停止，等待确认，不要开始修改。

第 2 步（确认后再改。每批结束必须运行
  python checks\validate_docs.py --schema
并把完整输出写入回报。检查失败先修好再进入下一批）：

批 A · 决策、路径、主机与门禁
- FINAL_DECISIONS.md 与 decisions.json 同步修改（两处文字一致）：D36 改为本工程不包含 DDLI/ESA/ddli.cn；补充访问路径与 HD-HL（荷兰、4C8G、磁盘待测、Hyperdrive）的实施默认值。更新 CHANGELOG.md。人工核对 TRACEABILITY.md，改正与主题不符的映射。
- ARCHITECTURE.md、DOMAINS_ROUTING.md 写明访问路径和主机，不写风险论述。
- records/GATES.md：G03 填入主机 HD-HL、荷兰、4C8G，磁盘/OS/已装服务/PG 版本/公网 IP/防火墙/备份现状保持待盘点。G04 写明：P0 盘点公网条件后，在「Cloudflare IP 白名单 + TLS verify-full」与「Workers VPC + Tunnel」中选定一种写入门禁；5432 不对整个公网开放；未批准不改防火墙、不装隧道。G05 写明开发即用 Workers Paid，WfP/Containers 单独批准，P1 配置消费告警，并注明触达消费上限会使账号下全部 Worker 拒绝新请求。G07 提前到 P3 结束前。G14 改为：P2 隔离还原后记录实测 RPO/RTO，不把未演练数字当作承诺。不要新增大陆合规类门禁条目。

批 B · 阶段、规则文件与验收
- 按 MVP 调整 stages.json、ROADMAP.md、PROGRESS.md。P5/P6：对调顺序，或把对象上传/确认并入 P5。P4：运行域未就绪时用本地不同端口模拟隔离 Origin，真实域名验收推迟到 G07 完成后，步骤里写清楚。P1 交付「开发环境云资源授权清单」，批准前 P2 不创建云资源。
- 新增 OMP_RULES.md（只列禁令与停止条件），所有 steps 链接它。
- 每个 steps/Px.md 增加交付物清单、明确不做、停止条件、每个验收 ID 的测法与阈值。修正 P0「交付与复核」与「只写文档」的冲突。
- 同步 acceptance.json、ACCEPTANCE.md、steps；新增项 status=pending、evidence=[]。

批 C · 连接、安全与存储规范
- DATABASE_MODEL.md、CLOUDFLARE_VPS_OPS.md 写入：两个 Hyperdrive 绑定（cached 与 caching-disabled）及各自用途；origin_connection_limit 为软上限，两配置之和低于 max_connections 并预留运维连接，从保守值起步；超时（15 秒建立、10 分钟空闲、语句 60 秒，以及 PG 的 statement/lock/idle_in_transaction 超时）；短事务；禁止会话级 advisory lock；事务内 SET LOCAL；每请求创建客户端并在 finally 释放；pg>=8.16.3 与 nodejs_compat；Postgres.js 时 max<=5 且 prepare=true。
- 多次查库的业务 Worker 配置 placement.host 为「数据库主机:5432」；placement 的 mode/region/host/hostname 四选一；不使用与 HD-HL 实际位置不符的云区域名。写明：单次查询的请求不依赖 Placement 缩短端到端延迟；静态资源与 API 的 Placement/run_worker_first 分开（静态资源优先，仅 /api/* /auth/* 与受保护预览走 Worker first）。
- 数据库不可达时：登录、支付、邀请领取返回「服务暂不可用」，不得显示成功。健康检查覆盖 Worker、Hyperdrive、PostgreSQL 及隧道（若启用）。恢复在隔离主机还原并校验后再切流。禁止在 HD-HL 上部署 OpenMotion 或其他重负载引擎。
- 备份：沿用 HD-HL 1Panel → Google 网盘的定时备份；P0 登记频率/保留/格式/路径；P2 用网盘备份做隔离还原演练；备份失败要告警。不新增 R2 备份或 pgBackRest。
- 监控告警：磁盘（P0 测容量后设 80%/90% 或同等阈值）、WAL、连接数、归档、CPU/内存、进程、Hyperdrive 失败、隧道存活。
- API_SDK.md：CORS 白名单仅 https://aitab.de、https://web.aitab.de、https://creator.aitab.de，管理 API 仅 https://open.aitab.de；禁止 * 与反射 Origin；写 CSRF 规则。ResolveResult 补齐 9 种状态。
- IDENTITY_SECURITY.md：密钥存放与扫描规则；密码哈希算法与参数；Access 校验读 Cf-Access-Jwt-Assertion，按 kid 匹配 public_certs，校验 iss/aud/exp；关闭未保护的 workers.dev 与预览 URL，或同样加 Access；运行域 Cookie 隔离的验收标准。
- CATALOG_INVITATIONS.md：邀请码字符规则；失败计数阈值；Turnstile 必须服务端 siteverify。
- STORAGE.md：预签名仅 S3 接口域名、不支持 POST、>100MB 分片、Content-Type 纳入签名。
- 新增 examples/ 下各部署单元配置样例，不含真实 ID，须包含 Hyperdrive 双绑定与业务 Worker 的 placement.host 占位符。

批 D · 样例与校验脚本
- 修正 app-manifest.schema.json：mobile 仅在 compatibility.mobile=true 时必填；lazy 与 preloadOnAdd 的约束；更新样例并使 --schema 通过。
- validate_docs.py：未执行的检查记为 skipped，不计入通过数；增加 acceptance 三处逐条比对、门禁不晚于依赖它的阶段、密钥模式扫描。
- 最后重新生成 CHECKSUMS.sha256 与 DOCUMENT_CHECK.json：运行 python checks\validate_docs.py --schema --checksums --delivery。

每批回报：修改文件列表、规则与验收变更摘要、validate_docs.py 完整输出、未完成项。然后停止，等待我说「继续」。
```
