## L04 最新本地浏览器结果（2026-10-29）

> **2026-11-01 唯一目标：1:1 复刻 iTab Web。** 当前对照为用户提供的 iTab 2.3.13。以原版视觉、交互、完整功能与持久化为验收标准；以下历史阶段缺口不等于缩减目标。当前结果见 [最新交付报告](../../docs/ddli/FUNCTIONAL_REPAIR_2026-10-31.md)，目标见 [当前基线](../../docs/ddli/ARCHITECTURE_ITAB_LITE_2026-10-28.md)。

登录、桌面保存刷新、官方壁纸、天气、便签和待办编辑持久化已实际浏览器通过；清缓存重登验证了文档服务端恢复。不是全部功能或云端验收。详见 [L04证据](../../docs/ddli/LITE_L04_BROWSER_EVIDENCE_2026-10-29.md)。

有界人工浏览器夹具（PowerShell）：
```powershell
$env:DDLI_LITE_BROWSER_FIXTURE="1"
$env:DDLI_LITE_TEST_NATIVE_STAGE="<absolute local native delivery directory>"
node scripts/test-postgres.mjs
# 另一个终端主动结束；否则30分钟自动结束
New-Item .artifacts/browser-stop -ItemType File -Force
```
夹具账号 browser-fixture，随机密码只在忽略的 `.artifacts/browser-password.local`，不可提交或输出到日志；结束自动删除。该模式只使用新建独立PG18 tmpfs测试库，不是长期本地部署。

以下旧阶段记录保持历史语境。

# DDLI iTab Lite — 原版交付与精简后端

## 2026-10-28 L02 当前状态

已接通原版静态交付、原版默认桌面、登录/会话/退出、桌面与便签待办同步，
以及带版本确认和重放保护的桌面重置。固定 1 小时会话，不支持自动续期；
注册、密码恢复和管理账号开通仍关闭/未实现。

认证使用 bcryptjs 3.0.3 + PostgreSQL 中的随机会话摘要，登录限流跨实例共享；
保留 Origin、CSRF、账号停用/撤销保护和 CAS，不采用 dalios 的直接覆盖写入。
schema.sql 目前为新独立数据库 schema2，不可应用到旧库，也不会在启动时执行。

### 本地运行入口

`npm start -- --native-stage <绝对产物目录> --defaults <原版公共默认配置绝对路径>`。
此前必须通过进程环境提供：

- `DDLI_LITE_MODE=local`
- `DDLI_LITE_ORIGIN=http://127.0.0.1:18138`
- `DDLI_LITE_DATABASE_URL`：显式新建的 loopback `ddli_lite_*` 数据库及受限角色
- `DDLI_LITE_CSRF_SECRET`：独立随机秘密，不能使用旧服务的值

入口不加载 .env、不建库、不建用户；启动时检查 PG18/schema2，原版资源逐项校验摘要。
运行与测试均不连接 dalios 数据库。数据/账号管理准备尚需单独执行受控步骤。

### 原版与 Makers 准备

`npm run prepare:native -- --origin <精确Origin>` 复用旧渲染器，在禁网临时容器中
生成独立只读产物；支持本地18138或HTTPS，不修改原件。
`npm run prepare:makers -- --native-stage <目录> --defaults <绝对路径> --origin <HTTPS> --output <新目录>`
按白名单组装617个文件，包含590静态资源、生成默认数据和云函数入口。
仅本地检查可以使用 `--local-check`；该产物禁止云端执行。

**官方CLI必须通过 `scripts/build-makers.mjs --candidate <目录> --cli <官方CLI绝对路径>` 运行。**
CLI1.6.40会把构建环境写入函数包，不能直接继承交互终端环境。包装器只传工具路径、
惰性构建账户元数据与公开Origin，不传数据库/会话秘密，不部署。
`scripts/verify-official.mjs` 用于官方生成入口的隔离验证（如存在，见 L02 证据）。

### 当前验收边界

本地认证/PG18/原版HTTP通过；Makers官方本地构建与路由生成通过。
仍缺：浏览器真实交互、天气/壁纸/站点目录等其他原版公共接口、注册/找回/账号维护、
旧用户显式迁移、独立外部PG18及秘密注入、平台真实rewrite顺序、云端整链与发布恢复。
**不是已上线网站，ready=false。** 本次没有留下运行中的预览服务或测试数据库。

下面 L01 记录为历史阶段，不代表以上能力仍未实现。

目标：iTab 原版前端 + Makers 精简后端 + 独立 PG18，不做应用平台。
本目录是**开发中的数据层切片，不是可部署整站**。

## 已实现

- `/dtab/desktop` 与 `/dtab/apps` 的 GET/PUT Request/Response 工厂；apps 指便签和待办。
- 会话摘要查询、事务内会话/成员状态检查、用户隔离与原子 revision CAS。
- 复用原有文档校验、CSRF 和 Cookie 解析，不依赖 Next/Payload 运行时。
- dalios 数据库池生命周期辅助函数及许可证/文件摘要来源记录。

## 本地验证

在此目录运行 `npm ci --ignore-scripts`、`npm test`、`npm run test:postgres`。
最后一条需要本机已有 `postgres:18.6-alpine` 镜像及 Docker。
脚本只创建自己的一次性 loopback/tmpfs 容器，不读取 .env、不访问现有数据库；
使用随机测试凭据，结束删除自有容器。没有持久卷。

`schema.sql` 仅供新独立数据库显式初始化，不是旧库迁移脚本；没有运行时 DDL。
测试角色配置在测试脚本中，不是完整生产数据库权限交付。

## L01 时尚未完成（历史）

登录/注册/续期/退出适配、原版默认桌面生成、公共数据接口、桌面重置、
Makers 入口/打包、外部 PG TLS/角色准备、原生浏览器和云端验收。
没有在此目录启动服务器或自动部署的命令。测试夹具不是产品账号。

详细范围及实际失败记录见
[2026-10-28 架构决定](../../docs/ddli/ARCHITECTURE_ITAB_LITE_2026-10-28.md)。
