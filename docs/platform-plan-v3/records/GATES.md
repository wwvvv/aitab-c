# 实施待验证项与批准记录

> 本文件保留既有环境盘点和批准记录。运行域统一为 `https://app.aitab.de`；G07 门禁只验收 DNS、Universal SSL 与 Worker 路由实际开通状态。

日期：2026-11-27（P0 盘点后更新）。下列参数不影响需求文档完成，仅在对应实施阶段成为门禁。

状态取值：`confirmed` 已核实、`pending` 未开始、`deferred` 已知延期且写明补齐节点、`blocked` 被外部条件阻塞。`deferred` 与 `blocked` 均不得填推测值。

| ID | 待定项 | 影响阶段 | 状态 | 需要的证据/批准 |
|---|---|---|---|---|
| G01 | 目标目录当前状态、父级AGENTS、独立仓库 | P0/P1 | confirmed | 盘点结果：`D:\opt\aitab-Cloudflare` 仅含 `docs/`，不是 Git 仓库，无父级 AGENTS。独立仓库初始化属 P1 动作 |
| G02 | 新工程框架/CLI/Node及包管理确切版本 | P1 | confirmed | 参考工程实测：workers/webos Node `>=24` + npm，admin Node `^22.18\|\|^24.12` + pnpm `>=11`，pdf-engine Node `>=20.16`。新工程锁定版本在第 P1 记录 `.nvmrc`、锁文件与 CLI 版本 |
| G03 | HD-HL 磁盘容量/OS/已装服务/PG 版本/公网IP/防火墙/备份现状 | P0/P2 | confirmed | 磁盘 98 GiB（ext4）；OS Debian GNU/Linux 12 (bookworm)；内核 6.1.0-52-amd64；PostgreSQL 18.6；公网 199.47.242.116；防火墙 iptables: INPUT policy ACCEPT；1PANEL_BASIC/BEFORE/AFTER 链已建但未挂载到 INPUT，实际不生效；服务 postgresql(容器), docker, 1panel-core, openresty(容器), redis(容器), mysql(容器), ssh, cloudflared, cron；备份 10 2 * * * 保留 7 份 sql；路径 /opt/1panel/backup/tmp (本地暂存，上传后清空); GoogleDrive 1panel-Backup/199.47.242.116/。**2026-11-27 实测回填**，采集自 [G03_INTAKE.md](G03_INTAKE.md) |
| G04 | Hyperdrive/VPC/Tunnel、TLS和数据库角色 | P0/P2/P13 | confirmed | 5432 对公网=closed，公网 IP=fixed，出站=open。**选定 方案 A：Cloudflare IP 白名单 + TLS verify-full**。5432 不对整个公网开放；未批准不改防火墙、不装隧道 |
| G05 | Cloudflare账户、预算、资源配额 | 各阶段 | confirmed | 开发即用 Workers Paid。WfP 与 Containers 单独批准，v3.0 不开通 Containers。触达消费上限会使账号下全部 Worker 拒绝新请求。**2026-11-27 批准 [P1_CLOUD_AUTH.md](P1_CLOUD_AUTH.md) 第 1 节第 1–12 项**；P1-10 的告警阈值 50% / 80% 随账户侧落地 |
| G06 | OIDC实现与用户/Creator登录流程 | P2 | pending | **2026-11-27：密码登录 + 会话 Cookie 已落地并验证**（[P2_REPORT.md](P2_REPORT.md) 第 3 节）；Creator 后台沿用 `web.aitab.de` 用户会话，不设独立 client；OIDC 授权码 + PKCE 未选定实现，P2-03 因此 pending。选定后补协议兼容与安全测试 |
| G07 | `app.aitab.de` DNS、Universal SSL 与 Worker 路由 | P3/P4/P8 | deferred | 运行主机名已定为 `https://app.aitab.de`，正式路径 `/<appId>/<version>/`、预览路径 `/preview/<previewSession>/`；需实际开通 DNS、Universal SSL 与 Worker 路由，并验证隔离/嵌入。**2026-11-27：**本地多端口模拟已验证跨源无 CORS、`frame-ancestors` 仅含宿主源、运行域无 Cookie、会话 Cookie host-only；真实域名下重跑同一组断言待 G07。该记录不表示 DNS/TLS 已开通。
| G08 | 支付商户、区域、币种、退款与结算规则 | P7/P13 | pending | 测试通道；真实付款/提现授权 |
| G09 | AI供应商、商业调用范围、模型/价格版本 | P7及引擎 | pending | 实际调用、预算与日志策略批准 |
| G10 | 五个上游仓库commit/锁文件及许可范围 | P0及各引擎 | pending | UPSTREAM_LOCK、授权/署名记录、构建证据 |
| G11 | 路径部署、iframe与PWA实际兼容 | P4/P5/P8–12 | pending | 原生体验/手机实机测试 |
| G12 | OpenMotion Redis/BullMQ及容器运行安排 | P10 | pending | 后续版本；v3.0 不部署，真实任务闭环、隔离、资源与成本在后续版本验收 |
| G13 | 官网公开详情/分享/下载契约交接 | P3/P13 | pending | 用户设计交付后的官网联调证据 |
| G14 | 恢复目标与备份期限 | P2/P13 | confirmed | **2026-11-27：本地隔离备份还原演练完成**（29 表 136 行，差异 0，备份 391 ms，还原 306 ms，见 P2_REPORT 9.1），恢复目标以该实测口径记录。HD-HL 备份频率 `10 2 * * *`、保留 7 份、`pg_dump \| gzip`、本地上传 GoogleDrive，四项实测见 [G03_INTAKE.md](G03_INTAKE.md)。HD-HL 网盘备份的还原由账号所有者自行执行，本工程不采集其 RPO/RTO |
| G15 | 发布范围与生产切流 | P13 | pending | 验收、预算、备份、回退、明确批准 |

本机新目录路径、版本示例、容器名称和预算初值都是设计参数。主机 HD-HL 已知位于荷兰、4C8G，磁盘与系统参数以 P0 盘点结果为准。云端部署、DNS调整、付费开通、生产迁移、真实模型调用和支付按批准范围执行。

记录格式：ID / 状态 / 证据路径 / 确定值 / 批准人及日期 / 影响文档。

## P0 盘点记录

| ID | 状态 | 证据路径 | 确定值 |
|---|---|---|---|
| G01 | confirmed | [P0_BASELINE.md](P0_BASELINE.md) 第 4 节、PROGRESS.md | 目标目录仅 `docs/`；参考工程 HEAD `89f0472…`，分支 `feat/migration-makers`，tracked 修改 0 |
| G02 | confirmed | [P0_BASELINE.md](P0_BASELINE.md) 第 4.2 节 | 见上表 G02 行 |
| G03 | confirmed | [G03_INTAKE.md](G03_INTAKE.md) | 2026-11-27 SSH 只读实测回填，15 项齐备，见主表 G03 行 |
| G04 | confirmed | [G03_INTAKE.md](G03_INTAKE.md) 第 4 节 | 5432 closed / IP fixed / 出站 open → 方案 A；实施前置见下节 |
| G05 | confirmed | [P1_CLOUD_AUTH.md](P1_CLOUD_AUTH.md) | 2026-11-27 批准；范围见清单第 1 节 |
| G06 | pending | [P2_REPORT.md](P2_REPORT.md) 第 3–4 节 | 密码登录 + 会话已落地；OIDC 授权码流程未选型 |
| G14 | confirmed | [P2_REPORT.md](P2_REPORT.md) 第 9 节、[G03_INTAKE.md](G03_INTAKE.md) | 本地演练实测 391 ms / 306 ms，差异 0；备份频率与保留实测；HD-HL 还原由所有者自行执行 |

## 延期口径

2026-11-27 确认：G03（含磁盘容量、OS、已装服务、PG 版本、公网 IP、防火墙、备份现状）、G04（公网访问方式二选一）**在 P2 开工前补齐**；G05 的消费告警在 P1 结束前配置完成。P0 记为 passed（8 项通过、3 项延期），P1 可开工。补齐前 P2 不创建云资源、不改防火墙、不装隧道。

2026-11-27 第二批：授权清单获批，G05 转 `confirmed`。G03/G04 的只读盘点结果由用户回填后转 `confirmed`；在到齐之前，P2 只做本地隔离 PostgreSQL 验证，不配置 Hyperdrive 远端、不改 HD-HL 防火墙、不装隧道。

## 2026-11-27 · P7 商业门禁状态

| 项 | 状态 | 说明 |
|---|---|---|
| 真实支付商户 | 关闭 | `COMMERCIAL_GATE.realProvider = false`；仅测试通道 |
| 真实模型调用 | 关闭 | `COMMERCIAL_GATE.realModels = false`；AI 价格表只有测试模型 |
| 提现与创作者打款 | 关闭 | `COMMERCIAL_GATE.withdrawal = false` |

三者是代码中的冻结常量，修改需走发布签收。测试证据与真实验证分开记录。

## 2026-11-27 · P8 运行域状态

> 本历史记录已作废（2026-11-27）：宿主源预览不构成不同源运行证据。当前运行域与验收基线见本文件 G07、[CREATOR_PUBLISHING.v3.1.md](../CREATOR_PUBLISHING.v3.1.md) 与 [PROGRESS.md](../PROGRESS.md)。

| 项 | 状态 | 说明 |
|---|---|---|
| 预览 origin | 本地隔离模拟 | 本地向量不代表真实运行域；正式路径为 `https://app.aitab.de/preview/<previewSession>/`，实际 DNS/TLS/路由待 G07 |
| 真机运行证据 | 未采集 | P8-09 与 P8-11 标 deferred，需 Android 与 iOS 实机 |
| OpenGame / Containers / 渲染 | 未启用 | 与本阶段范围一致 |

## 2026-11-27 · G03/G04 实测回填与实施前置

SSH 只读采集于 HD-HL（`199.47.242.116:22109`），15 项全部实测，无推测值。原始命令见 [G03_INTAKE.md](G03_INTAKE.md)。

### 实测要点

| 项 | 实测 | 影响 |
|---|---|---|
| 磁盘 | `/dev/sda1` ext4 98 GiB，已用 66 GiB（71%），PG 数据 2.1 GiB | 容量确认，磁盘告警阈值按 78 GiB / 88 GiB（80% / 90%）设 |
| OS / 内核 | Debian 12 bookworm，6.1.0-52-amd64，4C / 7.8 GiB | 与已知 4C8G 一致 |
| PostgreSQL | **18.6，运行在 Docker 容器**（`postgres:18.6-alpine`），非宿主安装 | 数据目录 bind 挂载 `/opt/1panel/apps/postgresql/postgresql/data`；宿主无 `psql` 客户端 |
| 5432 监听 | 仅 `127.0.0.1:5432`（docker-proxy） | 公网不可达，来源是绑定地址而非防火墙 |
| 防火墙 | `iptables -t filter -S INPUT` 只有 `-P INPUT ACCEPT` | **1Panel 的 1PANEL_BASIC / _BEFORE / _AFTER 链已建但未挂到 INPUT，规则不生效** |
| 出站 | `api.cloudflare.com` 403、`api.ipify.org` 回本机 IP、DNS 16 ms | 出站不受限 |
| 已有隧道 | `devspace-cloudflared.service` active（Cloudflare Quick Tunnel，DevSpace 用，已跑 2 天） | 属另一套业务，不复用 |

### G04 实施前置

方案 A 要求 5432 可被 Cloudflare 侧连接，而当前 5432 仅绑 loopback。要走到方案 A，必须依次完成两项，**每项都需单独批准**：

| 前置 | 内容 | 为何必须 |
|---|---|---|
| G04-P1 | 让防火墙真正生效：把 `1PANEL_BASIC_BEFORE` / `1PANEL_BASIC` / `1PANEL_BASIC_AFTER` 挂到 `INPUT`，或改用明确的白名单链 | 当前 `INPUT` 策略为 ACCEPT 且无过滤链，任何将来 bind 到 `0.0.0.0` 的服务会立刻对公网可达 |
| G04-P2 | 5432 改为可被白名单访问：端口转发或改绑定 + 仅放行 Cloudflare 回源段 + `ssl=on` + `pg_hba.conf` 要求 `hostssl ... scram-sha-256` | 方案 A 的前提是连接来自 Cloudflare，当前该路径不存在 |

在 G04-P1 完成前，5432 的不可达性仅由绑定地址（`127.0.0.1`）提供，`INPUT` 链无过滤规则。改绑定的同时必须让过滤链生效，两件事同一次变更内完成并验证。

### 两方案的改动面

方案 A 的改动面：挂载过滤链（G04-P1）+ 5432 改绑或转发并只放行 Cloudflare 回源段（G04-P2）+ 开 `ssl=on` 与 `hostssl` 认证。三项都在主机侧，改动防火墙与端口暴露面。

方案 B 的改动面：5432 保持只绑 loopback，隧道由出站建立，防火墙与绑定都不动。主机上 `devspace-cloudflared.service` 已运行 2 天，出站隧道路径在该主机上已验证可跑通。

### 其他门禁状态

| 门禁 | 状态 | 依据 |
|---|---|---|
| G14 | confirmed | 本地演练实测指标已录；备份频率/保留/格式/路径四项实测齐备 |
| G07 | deferred | 运行主机名固定为 `https://app.aitab.de`，实际 DNS、Universal SSL、Worker 路由待 G07 开通验收 |
| P2-10 | passed | 验收对象改为本地隔离演练的实测指标；HD-HL 网盘备份的还原由账号所有者自行执行，本工程不采集该 RPO/RTO |
