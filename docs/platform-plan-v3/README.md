# AiTab v3.0 开发包

编制日期：2026-11-27。目标工程：`D:\opt\aitab-Cloudflare`。参考工程：`D:\opt\ddlitab`（只读）。

## 从这里开始

本包以本次会话最终决策为依据，提供产品规范、后端架构、前端复用、数据/API、安全、浏览器本地化、Studio接入、阶段任务和验收。它是待实施的开发规范，不是已完成项目。

推荐放置：`D:\opt\aitab-Cloudflare\docs\platform-plan-v3\`。ZIP内已有 `platform-plan-v3/` 顶层目录，解压到新工程 `docs/` 即可；已有同名目录先备份/比较，保持其他文件原样。本轮没有将文件写入你的Windows目录。

优先阅读 [最终决策](FINAL_DECISIONS.md)，然后把 [OMP启动指令](OMP_START.md) 交给本地AI。先P0，随后按 [路线图](ROADMAP.md)逐阶段执行。

## 固定入口

| 域名 | 职责 |
|---|---|
| aitab.de / www.aitab.de | 独立设计的官网；www跳转主域 |
| web.aitab.de | 网页WebOS及手机PWA |
| creator.aitab.de | 应用/游戏创作发行 |
| open.aitab.de | 独立受保护的管理员后台 |
| APP_RUNTIME_DOMAIN（待定） | 第三方代码及预览隔离基础设施 |

## 阅读导航

| 主题 | 文件 |
|---|---|
| 产品与用户体验 | [PRODUCT_SCOPE](PRODUCT_SCOPE.md)、[最终决策](FINAL_DECISIONS.md) |
| 架构和域名 | [ARCHITECTURE](ARCHITECTURE.md)、[DOMAINS_ROUTING](DOMAINS_ROUTING.md) |
| 统一身份与安全 | [IDENTITY_SECURITY](IDENTITY_SECURITY.md) |
| 目录、邀请与分享 | [CATALOG_INVITATIONS](CATALOG_INVITATIONS.md) |
| 运行与胶囊 | [RUNTIME_CAPABILITIES](RUNTIME_CAPABILITIES.md) |
| 本地化与PWA | [LOCAL_FIRST_PWA](LOCAL_FIRST_PWA.md) |
| 文件与数据库 | [STORAGE](STORAGE.md)、[DATABASE_MODEL](DATABASE_MODEL.md) |
| 接口与商业任务 | [API_SDK](API_SDK.md)、[COMMERCE_AI_JOBS](COMMERCE_AI_JOBS.md) |
| 创作与发行 | [CREATOR_PUBLISHING](CREATOR_PUBLISHING.md)、[INTEGRATIONS](INTEGRATIONS.md) |
| UI与工程 | [UI_FRONTEND_REUSE](UI_FRONTEND_REUSE.md)、[PROJECT_STRUCTURE](PROJECT_STRUCTURE.md) |
| 运维与验收 | [CLOUDFLARE_VPS_OPS](CLOUDFLARE_VPS_OPS.md)、[TEST_RELEASE](TEST_RELEASE.md)、[ACCEPTANCE](ACCEPTANCE.md) |
| 执行与进度 | [ROADMAP](ROADMAP.md)、[PROGRESS](PROGRESS.md)、[OMP_START](OMP_START.md)、[OMP_RULES](OMP_RULES.md) |
| 证据和待定项 | [SOURCE_BASELINE](SOURCE_BASELINE.md)、[SOURCES](SOURCES.md)、[GATES](records/GATES.md) |
| 样例 | [examples/README](examples/README.md) |

另见 [决策追踪矩阵](TRACEABILITY.md)：42项决策均对应实施规范和阶段。

## 内容效力

用户已确认的产品边界见decisions.json及FINAL_DECISIONS；数据库、endpoint、TTL和资源划分是本包给出的实施设计；VPS规格、PG主版本、商户、模型、运行域、CLI版本和上游提交是实际验证门禁。

源码观察只证明当前读取内容，GitHub README不代表自托管或Cloudflare兼容性已验证。正式部署前固定版本并执行对应测试。

## 文档校验

在本包目录运行 `python checks/validate_docs.py`。如已安装jsonschema，可额外执行严格JSON Schema样例验证；生成本包时已运行该项。校验结果和初始工程验收分开：DOCUMENT_CHECK.json记录文档检查，acceptance.json记录功能验收。

交付快照验证可使用 `python checks/validate_docs.py --schema --checksums --delivery`；`--delivery`要求全部功能验收仍为pending，仅用于原始交付包。正常开发更新状态后使用默认模式，并为passed项填写证据。

CHECKSUMS.sha256是交付快照。后续OMP更新PROGRESS或专题文档后，原始摘要自然会变化；更新记录需重新生成，而不是删除用户改动来匹配旧摘要。

## 版本维护

阶段任务和验收ID共同更新。关键决策改变记录在CHANGELOG；旧讨论中的其他域名/品牌不作为本包的配置。安全与数据保护约束保留，普通产品文案使用简洁正向表达。
