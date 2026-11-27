# 开发环境云资源授权清单

阶段：P1 · 日期：2026-11-27 · 验收：P1-09

批准日期：2026-11-27。**批准范围仅限本清单第 1 节。第 2 节列出的一律不申请。**

本清单只列资源名、用途、预估费用与责任人。真实账户 ID、资源 ID、Token 在创建后写入 `runtime/`，不进本文件、不进文档、不进样例、不进日志。

## 1. 申请创建的资源

| # | 资源 | 名称 | 用途 | 阶段 | 预估费用 | 责任人 |
|---|---|---|---|---|---|---|
| 1 | Cloudflare Workers（部署单元） | `aitab-platform-<env>` | 业务入口：用户 API、鉴权、目录、同步 | P2 | Workers Paid $5/月起 | 待指派 |
| 2 | Cloudflare Workers（部署单元） | `aitab-open-<env>` | 管理后台，前置 Access | P2 | 含在 Workers Paid | 待指派 |
| 3 | Workers Static Assets | 随上述两个 Worker | 前端静态资源 | P2 | 含在 Workers Paid | 待指派 |
| 4 | Hyperdrive 配置 A | `aitab-<env>-cached` | 只读可缓存查询，`origin_connection_limit=5` | P2 | $0.012/查询缓存读起 | 待指派 |
| 5 | Hyperdrive 配置 B | `aitab-<env>-direct` | 写、事务、鉴权、支付、额度，`origin_connection_limit=5` | P2 | 按查询计费 | 待指派 |
| 6 | R2 Bucket | `aitab-<env>-public` | 公开运行资源（图标、壁纸、字体） | P2 | 存储 $0.015/GB·月；无出站费 | 待指派 |
| 7 | R2 Bucket | `aitab-<env>-private` | 用户私有文件、书籍 CAS | P2 | 同上 | 待指派 |
| 8 | Cloudflare Access 应用 | `open-<env>` | 管理后台身份校验，含 MFA | P2 | 免费版 50 用户内 | 待指派 |
| 9 | Workers Secrets | 按 Worker 分别设置 | `DATABASE_URL_DIRECT`、`DATABASE_URL_CACHED`、`SESSION_SIGNING_KEY` | P2 | $0 | 待指派 |
| 10 | Workers 消费告警 | 账户级 | 预算 50% / 80% 阈值通知 | P1 | $0 | 待指派 |
| 11 | Cloudflare Queues | `aitab-<env>-jobs` | 异步作业与 outbox 消费 | P7 | $0.40/百万操作起 | 待指派 |
| 12 | DNS 记录 | `web`、`creator`、`open` 子域 | 指向对应 Worker | P2 | $0（域名已在 Cloudflare） | 待指派 |

## 2. 明确不申请

| 资源 | 原因 |
|---|---|
| Containers / Sandbox | v3.0 不开通 |
| Workers for Platforms | v3.0 不开通，需单独批准 |
| 渲染服务（OpenGame / OpenMotion） | v3.0 不含任何渲染能力 |
| R2 备份通道 | 备份沿用 HD-HL 1Panel → Google 网盘 |
| 阿里云 OSS / ESA | 本工程不实施 |
| 短链服务 | 本工程不实施 |

## 3. 已存在、不需新建

| 项 | 状态 |
|---|---|
| `aitab.de` 域与 DNS 托管 | 已在 Cloudflare |
| HD-HL 主机（荷兰，4C8G） | 已存在，PostgreSQL 待 P0 盘点回填 |
| Workers Paid 套餐 | 已确定开发即用 |

## 4. 费用说明

- Workers Paid 为月费制，超出包含额度按请求与 CPU 时间计费。**触达账户消费上限会使该账号下全部 Worker 拒绝新请求**，因此第 10 项告警为强制项，P1 结束前必须配置并验证可触发。
- Hyperdrive 与 R2 按实际用量计费，开发环境预估月费低于 $10，最终以账户账单为准。
- 不预留预算额度不代表无限用量；每项资源创建时登记预算上限。

## 5. 批准

| 项 | 值 |
|---|---|
| 状态 | **已批准** |
| 批准范围 | 第 1 节第 1–9、12 项（P2 阶段）；第 10 项（P1 阶段） |
| 截止节点 | P2 开工前 |
| 批准人 | YG |
| 批准日期 | 2026-11-27 |

批准后在下方追加一行，并同步 `records/GATES.md` G05。

| 批准日期 | 批准人 | 范围 | 备注 |
|---|---|---|---|
| 2026-11-27 | YG | 第 1 节全部 12 项 | P2 阶段按需创建；每项创建时登记真实 ID 到 `runtime/`，不进文档 |
