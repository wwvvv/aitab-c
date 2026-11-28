# PostgreSQL数据模型与一致性

版本：v3.1 · 编制日期：2026-11-28 · 状态：开发规范，工程实施待验收

## 1. 建模原则

本章是逻辑模型及约束规范，不是可直接在生产执行的SQL迁移。P2生成正式Drizzle schema和SQL迁移，经空库、重放、升级及恢复验证后纳入版本库。

平台按单品牌建模。一个PostgreSQL实例可承载多个数据库/schema，但schema名称本身不提供权限隔离。平台身份、商业与访问记录维持单一权威；上游引擎保留各自数据存储的独立迁移和角色。

UUID类ID由服务端生成；时间使用UTC；金额以整数最小货币单位＋ISO货币保存；模型usage保留原始单位及精确价格版本，最终货币按明确规则舍入。大文件字节保存到对象存储。

## 2. 主要实体及约束

| 域 | 实体 | 重要字段/约束 |
|---|---|---|
| identity | users、sessions、roles、role_assignments | 规范化用户名/邮箱唯一；会话摘要、有效期、撤销；管理员realm独立 |
| catalog | `catalog_apps` | `app_id` 唯一；`kind` 为 `app`/`game`；新增 `type text NOT NULL DEFAULT 'zip' CHECK (type IN ('zip'))`；owner、visibility、状态 |
| catalog | `catalog_releases` | app/版本/渠道；不可变 artifactHash；新增 `extracted_prefix text`、`nickname_auth boolean NOT NULL DEFAULT false` |
| catalog | `catalog_targets` | release/device/display/verified/evidence；`display` 移除 `page`、`tab`，改约束前先检查存量 |
| publishing | `release_reviews` | 审核证据与 `checklist jsonb NOT NULL DEFAULT '{}'` |
| publishing | `preview_tickets` | 新增 `preview_session_hash`、`preview_session_expires_at`；仅存 session 哈希 |
| runtime | `rt_cloud_records` | 按 app/user 隔离；JSON 对象及字节数 |
| runtime | `rt_leaderboard_scores` | 按应用、榜、周期、用户保留最好成绩 |
| runtime | `rt_ai_usage` | 按用户与北京时间日期计次；具体口径按 O10 |
| runtime | `app_capability_grants` | 按应用开通云存储、AI 等能力 |
| projects | `creator_projects` | 保留 `engine` 约束（含 `opengame`/`openmotion`）；MVP 不写入，O7 |
| catalog | `user_apps`、`ratings`、`favorites` | 用户/应用唯一记录；计数可重建 |
| runtime | `launch_tickets`、`app_sessions`、`client_releases` | 票据摘要；app/release/origin 绑定 |
| access | `invitations`、`redemptions`、`access_grants` | token/code 摘要；领取限额与来源 |
| desktop | `desktop_documents`、`sync_operations`、`snapshots` | user/module/revision；操作幂等 |
| projects | `projects`、`project_members`、`engine_project_map` | owner/member；MVP zip 发布不依赖引擎适配 |
| storage | `files`、`file_refs`、`uploads` | 对象引用归属及上传状态 |
| commerce | `products`、`orders`、`payments`、`refunds`、`subscriptions` | 账务事实与状态 |
| entitlement | `entitlements`、`quota_reservations`、`usage_entries` | 权益与任务额度 |
| settlement | `journal_entries`、`journal_lines`、`settlements` | 不可变复式账本 |
| jobs | `jobs`、`job_attempts`、`outbox`、`inbox` | stable jobId；lease/fencing |
| audit | `audit_events` | 操作者/动作/资源/requestId；脱敏差异及时间 |

逻辑实体按实现阶段合理合并或拆分，唯一约束和授权边界保持一致。新增表需标注所有者、索引、增长策略和保留策略。物理表名与本工程迁移一致：发布设备目标为 `catalog_targets`，不是 `catalog_release_targets`。


## 3. 强一致事务

### 邀请领取
锁定邀请记录或执行有条件计数更新 → 判断状态及剩余名额 → 查/插入唯一redemption → 写access_grant和可选trial → 提交。重复已领取请求返回同一结果，不再次扣名额。

### 支付回调
验证签名/原文 → 以provider/eventId插入幂等inbox → 锁定对应订单 → 验证商户/应用/币种/金额与状态机 → 写订单、权益、资金账本、outbox → 提交。后续通知失败不回滚已确认的支付事实，采用任务重试。

### AI额度
条件预留可用额度 → 创建job和outbox → 提交后调用外部服务。终态以jobId唯一结算；未确认的供应商响应进入reconciling，不重复提交付费请求。预留过期也需确认外部任务是否仍可能产生费用。

### 同步
校验当前用户/资源权限及baseRevision → 幂等operation → 写文档新revision和快照 → 提交。版本冲突返回冲突信息，不静默覆盖本地最新数据。

## 4. Hyperdrive 连接

### 4.1 两个绑定

| 绑定 | Hyperdrive 缓存 | 用途 |
|---|---|---|
| `HYPERDRIVE_CACHED` | 启用 | 公共目录、公开详情、静态化列表等可缓存只读查询 |
| `HYPERDRIVE_DIRECT` | 关闭 | 写、事务、鉴权、邀请领取、权益、价格、支付回调、额度扣减、同步版本、任务状态 |

两个绑定指向同一 HD-HL PostgreSQL（荷兰）。业务代码按用途选择绑定，不按调用点临时切换。数据库写入不自动让 `HYPERDRIVE_CACHED` 已有条目失效；写后需要新值的路径必须走 `HYPERDRIVE_DIRECT`。[CF01](SOURCES.md#cf01)

### 4.2 连接上限

`origin_connection_limit` 是每个 Hyperdrive 配置对源库的软上限，不是硬保证。

- `HYPERDRIVE_CACHED` 与 `HYPERDRIVE_DIRECT` 的 `origin_connection_limit` 之和必须低于 PostgreSQL `max_connections`。
- 差额至少预留 5 个连接给迁移、备份、运维与人工排障。
- 从保守值起步（示例起点：两个配置各 5），按实测连接数与等待时间调整，不一次拉满。
- 调整前记录 `max_connections`、当前占用峰值与调整依据。

### 4.3 超时

| 层级 | 参数 | 值 |
|---|---|---|
| Hyperdrive | 建立连接超时 | 15 秒 |
| Hyperdrive | 空闲连接超时 | 10 分钟 |
| Hyperdrive | 单条查询超时 | 60 秒 |
| PostgreSQL 角色 | `statement_timeout` | 60 秒 |
| PostgreSQL 角色 | `lock_timeout` | 5 秒 |
| PostgreSQL 角色 | `idle_in_transaction_session_timeout` | 30 秒 |

### 4.4 事务规则

- 只写短事务：不在事务内调用外部模型、对象存储、支付网关或 HTTP 请求。
- 禁用会话级 advisory lock（`pg_advisory_lock`）。需要互斥时用行锁、条件更新或 `pg_advisory_xact_lock`。
- 请求级上下文（RLS 角色、租户、操作者）在事务内用 `SET LOCAL` 设置，随事务结束自动清除。
- 不依赖连接池保留跨请求的 session 变量。
- 一个业务事务使用同一个已获取 client。

### 4.5 客户端生命周期

- 每个请求创建客户端，在 `finally` 中释放，禁止模块级单例持有连接。
- 驱动要求：`pg >= 8.16.3` 且 Worker 开启 `nodejs_compat`。
- 使用 Postgres.js 时 `max <= 5`，且保持 `prepare = true`。

### 4.6 Placement

- 多次查库的业务 Worker 配置 `placement.host` 为 `"<DB_HOST>:5432"`（示例占位符）。
- `placement` 的 `mode`、`region`、`host`、`hostname` 四选一，不同时设置。
- 不使用与 HD-HL 实际位置不符的云区域名；HD-HL 位于荷兰，不填美洲或亚太区名。
- 静态资源与 API 的 Placement 和 `run_worker_first` 分开配置：静态资源优先直出，仅 `/api/*`、`/auth/*` 与受保护预览走 Worker first。
- 单次查询的请求不依赖 Placement 缩短端到端延迟，Placement 用于减少多次查库请求的往返。

### 4.7 RLS

使用 RLS 时以最小权限角色和事务内 `SET LOCAL` 实现，测试连接复用后上下文不会串用户；初期应用层资源授权为必需，RLS 策略作为经过完整测试的额外防线。

### 4.8 数据库不可达

| 场景 | 行为 |
|---|---|
| 登录 | 返回「服务暂不可用」，不建立会话，不显示成功 |
| 支付 | 返回「服务暂不可用」，不写订单，不提示已付款 |
| 邀请领取 | 返回「服务暂不可用」，不扣名额，不发放 grant |
| 只读目录 | 有缓存则按缓存返回并标注；无缓存返回「服务暂不可用」 |

健康检查覆盖四层：Worker 存活、Hyperdrive 连通、PostgreSQL 可查询、（若启用隧道）隧道存活。任一层失败即整体标记不可用。

恢复顺序：在隔离主机从网盘备份还原并校验 → 通过健康检查 → 再切流。禁止在故障主机上直接修复后立即切流。

## 5. 索引与查询

目录按发行/可见性/类别/排序建立组合索引并在SQL分页，避免加载全表再筛选。权限过滤先于LIMIT/返回。文件按owner/app/project/status索引，事件与job按状态/可执行时间索引；反查引用和回收候选有专用索引。

排行榜和分析可异步重建；金钱、计费和授权直接读权威记录。分析平台采样结果不作为结算输入。

## 6. 迁移与历史数据

新工程建立独立账号、库与对象存储环境。参考工程历史账号按已记录决定留在旧系统；公开目录与获准素材可按导入清单迁入。迁移脚本只能读取批准的数据范围，输出数量、摘要、错误和回退记录。

迁移采用expand→兼容代码→验证→收敛顺序。代码回退不自动回退数据；破坏性变更执行前需要备份与恢复演练。生产迁移不与普通请求路径混跑。

## 7. 参数待锁定

主机 HD-HL：荷兰，4C8G，磁盘 98 GiB（ext4，无独立数据盘）。PostgreSQL 18.6，运行在 Docker 容器 `postgres:18.6-alpine`，数据目录 bind 挂载 `/opt/1panel/apps/postgresql/postgresql/data`（2.1 GiB）。宿主无 `psql` 客户端，运维命令经 `docker exec` 进入容器。

本地隔离环境使用同一镜像 `postgres:18.6-alpine`，大版本与生产一致，迁移脚本在两侧行为相同。

`max_connections`、扩展与实测 RPO/RTO 在 P2 演练后回填 [records/GATES.md](records/GATES.md)。OpenMotion 部署文档使用 PostgreSQL 17，仅作兼容性样本，不自动决定本工程版本。[UP02](SOURCES.md#up02)

| P8-43 | 新增运行时表与列、约束按 CREATOR_PUBLISHING.md §11；不改已有迁移；存量 `catalog_targets` 先只读检查，历史记录按 §11 报告，不删除、不改写、不伪造替代证据 | |

| 验收 ID | 测法 | 阈值 |
|---|---|---|
| P2-07 | 并发请求后检查连接释放 | 无串用户，`finally` 全部释放 |
| P2-08 | 撤销后立即读 | 走 `HYPERDRIVE_DIRECT`，读到新值 |
| P2-11 | 核对 `origin_connection_limit` 与 `max_connections` | 两者之和 + 5 ≤ `max_connections` |
| P2-12 | 断开 HD-HL，依次调用登录/支付/邀请领取 | 三处均返回「服务暂不可用」，无成功响应 |
| P2-13 | 健康检查四层分别注入故障 | 每层失败均被检出 |
| P2-14 | 事务内执行 `pg_advisory_lock` | 代码扫描 0 命中；`SET LOCAL` 仅在事务内 |
