# Cloudflare资源、VPS与运行保障

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 资源分期

| 时机 | 资源 | 具体用途 |
|---|---|---|
| 平台基础 | Workers/Static Assets、Service Bindings、Hyperdrive、R2 | 入口、业务、数据库和文件 |
| 管理上线 | Access、MFA、WAF/限流、Secrets、日志 | 管理保护与防滥用 |
| 异步任务 | Queues、必要Workflows、定时触发 | 后台事件、恢复和维护 |
| 创作引擎（P9–P12） | DO、Dynamic Workers、Artifacts | 后续版本；v3.0 不开通 Containers/Sandbox |
| 第三方后端发行（后续） | Workers for Platforms | v3.0 不开通，开通前单独批准 |
| 第三方 zip 静态运行域 | `app.aitab.de` 按应用版本或预览会话分路径 | 不是每应用一个子域；DNS/TLS/路由须经 G07，未开通前仅本地验收 |
| 应用实际需要 | Images、浏览器自动化、邮件、检索、实时媒体 | 单独预算与性能验证 |

v3.0（P0–P8）开通范围仅为第一行与第三行中实际用到的项；第四、五行属于后续版本。

每个资源记录account、environment、owner、binding、真实ID、配置来源、预算、凭据scope、保留/恢复策略。文档不预填未知账户ID或云资源ID。

## 2. CLI与构建

新平台优先采用Cloudflare `cf`及其配置体系，先读当前官方agent文档、安装版本help/schema和项目模板。现有ddlitab与继承的独立Wrangler子工程维持自己的已锁定工具链；同一部署单元只有一个权威配置来源。[CF04](SOURCES.md#cf04)

新项目不从旧工程整体拷贝Wrangler账户、数据库ID、密钥和运行目录。生成资源配置前验证目标环境和工具支持；一键setup可能创建云资源，先审阅其行为。构建成功只证明打包，不等同远程绑定与生产服务通过。

## 3. 数据库主机 HD-HL

主机 HD-HL：荷兰机房，4C8G。

| 项 | 实测值（2026-11-27 SSH 只读采集） |
|---|---|
| 磁盘 | `/dev/sda1` ext4，98 GiB，已用 66 GiB（71%）；无独立数据盘，PostgreSQL 数据在根分区 |
| OS / 内核 | Debian GNU/Linux 12 (bookworm)，6.1.0-52-amd64 |
| CPU / 内存 | 4 核 / 7.8 GiB，无 swap |
| PostgreSQL | 18.6，Docker 容器 `postgres:18.6-alpine`，数据目录 bind 挂载 `/opt/1panel/apps/postgresql/postgresql/data`（2.1 GiB） |
| 宿主 psql 客户端 | 无；`psql` 只在容器内 |
| 5432 监听 | 仅 `127.0.0.1:5432`（docker-proxy） |
| 公网 IP | `199.47.242.116`，`/etc/network/interfaces` 静态配置（`iface ens160 inet static`） |
| 防火墙 | iptables；`INPUT` 策略 ACCEPT 且无过滤链；1Panel 的 `1PANEL_BASIC*` 链已建但未挂载 |
| 出站 | 不受限（`api.cloudflare.com` 可达，DNS 16 ms） |
| 已有隧道 | `devspace-cloudflared.service`（Cloudflare Quick Tunnel，属 DevSpace 业务） |

采集命令与逐字段值见 [records/G03_INTAKE.md](records/G03_INTAKE.md)。

HD-HL 只运行 PostgreSQL 与既有运维组件。OpenMotion 与其他重负载引擎不部署在 HD-HL。

### 3.1 连接路径

```text
用户 → Cloudflare（大陆用户到达海外节点）→ Worker → Hyperdrive → HD-HL PostgreSQL
```

公网访问方式在 P0 盘点后于 G04 二选一，选定一种后写入本节：

| 方案 | 组成 | 前置 |
|---|---|---|
| A · IP 白名单 | Cloudflare IP 段白名单 + TLS `verify-full` + SCRAM | G03 记录公网 IP 与防火墙现状 |
| B · 私有链路 | Workers VPC Service + Tunnel → 5432 | 隧道安装须批准 |

选定前 5432 不对整个公网开放。防火墙变更与隧道安装按 G04 单独批准，批准后执行。[CF02](SOURCES.md#cf02)

数据库角色分离：业务、Admin、迁移、备份各自独立，权限最小化。

### 3.2 Hyperdrive 双绑定

| 绑定 | 缓存 | 用途 |
|---|---|---|
| `HYPERDRIVE_CACHED` | 启用 | 公共目录、公开详情、可缓存只读查询 |
| `HYPERDRIVE_DIRECT` | 关闭 | 写、事务、鉴权、邀请领取、权益、价格、支付回调、额度扣减 |

`origin_connection_limit` 是软上限，不是硬保证。两个配置之和必须低于 PostgreSQL `max_connections`，差额预留至少 5 个连接给迁移、备份与排障。从保守值起步（示例起点：每配置 5），按实测连接峰值调整。写入操作后需要新值的读路径走 `HYPERDRIVE_DIRECT`；写入不会自动让缓存条目失效。[CF01](SOURCES.md#cf01)

### 3.3 超时与事务

| 层级 | 参数 | 值 |
|---|---|---|
| Hyperdrive | 建立连接 | 15 秒 |
| Hyperdrive | 空闲连接 | 10 分钟 |
| Hyperdrive | 单条查询 | 60 秒 |
| PostgreSQL 角色 | `statement_timeout` | 60 秒 |
| PostgreSQL 角色 | `lock_timeout` | 5 秒 |
| PostgreSQL 角色 | `idle_in_transaction_session_timeout` | 30 秒 |

短事务；事务内用 `SET LOCAL` 设置请求上下文；禁用会话级 advisory lock；每请求创建客户端并在 `finally` 释放；驱动要求 `pg >= 8.16.3` 且开启 `nodejs_compat`；使用 Postgres.js 时 `max <= 5` 且 `prepare = true`。完整规则见 [DATABASE_MODEL.md](DATABASE_MODEL.md) 第 4 节。

### 3.4 Placement

- 多次查库的业务 Worker 配置 `placement.host` 为 `"<DB_HOST>:5432"`。
- `placement` 的 `mode`、`region`、`host`、`hostname` 四选一。
- 云区域名按 HD-HL 实际位置填写，排除与荷兰不符的区域名。
- 静态资源与 API 的 Placement、`run_worker_first` 分开配置：静态资源优先直出，仅 `/api/*`、`/auth/*` 与受保护预览走 Worker first。
- 单次查询的请求不依赖 Placement 缩短端到端延迟。Hyperdrive 不提供全球多主，集中写入的往返延迟按 P2 实测登记。

### 3.5 数据库不可达

| 场景 | 行为 |
|---|---|
| 登录 | 返回「服务暂不可用」，不建立会话 |
| 支付 | 返回「服务暂不可用」，不写订单 |
| 邀请领取 | 返回「服务暂不可用」，不扣名额 |
| 只读目录 | 有缓存按缓存返回并标注；无缓存返回「服务暂不可用」 |

健康检查覆盖四层：Worker 存活、Hyperdrive 连通、PostgreSQL 可查询、隧道存活（若启用方案 B）。任一层失败即整体标记不可用。

恢复顺序：隔离主机从网盘备份还原并校验 → 通过健康检查 → 审批切流。

## 4. 备份与恢复

备份沿用 HD-HL 上 1Panel 的定时备份任务，目标为 Google 网盘。P0 登记下列四项：

| 项 | 登记内容 |
|---|---|
| 频率 | 实际 cron 表达式与执行时区 |
| 保留 | 保留份数或天数 |
| 格式 | 导出格式与压缩方式 |
| 路径 | 备份产出目录与网盘目标目录（只记路径，不记凭据） |

备份失败必须告警，触发条件三者任一：任务退出码非 0、产出文件缺失或大小为 0、连续两次未生成新备份。

不新增 R2 备份通道，不引入 pgBackRest。

还原演练（P2）：在隔离主机用网盘备份还原 → 校验记录数、关键账本、文件索引 → 登录与业务探测 → 通过健康检查 → 审批切流。报告含演练起止时间与实测 RPO/RTO，写入 P2-10；未演练的数字不写入任何承诺。

## 5. 环境隔离

开发、预发布、生产的数据库、R2、队列、模型预算、支付模式、Cookie配置和管理策略分别登记。相同resource ID不会因为环境名字不同自动隔离。预览URL设置访问保护，测试数据不混入生产。

本地默认Docker Desktop隔离compose/容器网络，运行锁定的Workers工具与本地PostgreSQL；延续原工程可复现方式。端口检测后分配，例如18287仅为候选，不占用旧18187环境。真实模型和支付以独立授权启用。

## 6. 监控与成本

### 6.1 告警指标

| 指标 | 阈值 | 通知 |
|---|---|---|
| 磁盘使用率 | 80% 警告、90% 严重（P0 测容量后按实测容量折算绝对值） | 运维通道 |
| WAL 目录大小 | 超过 checkpoint 周期两倍仍增长 | 运维通道 |
| 连接数 | 达到 `max_connections` 的 80% | 运维通道 |
| WAL 归档 | 连续 2 个周期未成功归档 | 运维通道 |
| CPU / 内存 | 5 分钟均值 85% | 运维通道 |
| PostgreSQL 进程 | 进程不存在或 `pg_isready` 失败 | 运维通道 + 业务 |
| Hyperdrive 失败率 | 5 分钟内错误率 > 5% | 运维通道 |
| 隧道存活（方案 B） | 探测连续 3 次失败 | 运维通道 |
| 备份任务 | 见第 4 节三个触发条件 | 运维通道 |
| Workers 消费 | 接近预算阈值的 50% / 80% | 运维通道 |

### 6.2 其他监控

可用率、端到端延迟、错误率、R2 失败、队列积压、孤儿文件、同步冲突、任务重试。业务监控：添加到启动成功、付款到权益发放、邀请领取。

精确财务使用 PG 账本，观测事件允许独立分析服务。日志保留 request/job/app/version，不写敏感正文。每个应用有单任务预算、并发和日/月运营限额；超过策略暂停新任务并提示恢复路径。

## 7. 发布与回退

先构建和签名摘要 → 隔离环境验证 → 数据迁移/备份验证 → 发布清单审批 → 上传版本 → 健康与业务探测 → 放量。官网、用户端、Creator、Admin、引擎可独立发布，但兼容契约版本随清单一起验证。

回退代码、配置、发行指针、数据库、对象文件分别记录。数据迁移后的旧代码需要兼容性证明。资源删除、DNS切流、付费开通、真实交易和生产迁移均明确授权后执行。
