# 给 OMP 的启动指令

请在 `D:\opt\aitab-Cloudflare` 实施 AiTab v3.0。先确认 `docs\platform-plan-v3\` 已完整解压并读取其中README。

## 依据

读取目标目录与父级适用AGENTS；以本开发包FINAL_DECISIONS为产品基准，专题规范为实施设计，records/GATES为环境门禁。参考 `D:\opt\ddlitab` 的实际源码、构建与交互，保持它只读；保留其全部未提交工作、账号、文件、数据库与现有运行环境。

优先读取：

1. README.md、FINAL_DECISIONS.md、PRODUCT_SCOPE.md。
2. SOURCE_BASELINE.md、PROJECT_STRUCTURE.md、UI_FRONTEND_REUSE.md。
3. ARCHITECTURE.md、DOMAINS_ROUTING.md、IDENTITY_SECURITY.md。
4. ROADMAP.md、PROGRESS.md、records/GATES.md。
5. steps/P0.md。

## 固定方向

AiTab单品牌；实施目录为新工程；官网 `aitab.de` / `www.aitab.de` 独立设计；WebOS/PWA位于 `web.aitab.de`，Creator后台位于 `web.aitab.de/creator` 并沿用主站用户会话；管理员专用后台位于 `open.aitab.de`。

现有WebOS、LightRead、Memora、Vben Admin和Studio前端完整继承，以接口与构建适配接入。平台后端采用Cloudflare Workers、TypeScript/Hono/Zod/Drizzle，主数据为 HD-HL PostgreSQL（荷兰，4C8G）经Hyperdrive访问，核心文件使用R2。

应用和游戏统一分发；平台基础免费、应用内独立收费包含AI；支持应用/作者邀请；普通分享进入应用详情；添加后按设备自动准备必要资源；手机仅viewport全屏，标题下显示支持设备图标；原生应用交互优先。

首发Web/PWA，后续客户端按能力协议扩展。官网视觉由用户另行设计；当前开发聚焦AiTab自身服务。运行域主机名固定为 `app.aitab.de`；G07 验收该域 DNS、证书与路由是否实际开通。

## 本轮执行范围：只执行P0

刷新参考工程与目标目录的Git/文件状态、规范、源码与实际运行记录。盘点前端、API、构建输入、存储、同步、测试与五个上游引擎依赖，写出最小复用/适配地图和P1计划。

若目标目录尚未存在，可以建立目标文档目录；若已存在先检查并保留。P0只在新工程docs写基线、门禁、进度和阶段报告，业务代码初始化留至P1。原工程只读。云资源、模型消费、真实支付、DNS、生产迁移和VPS配置在明确授权的后续阶段执行。

不要把示例manifest、API或历史测试报告当成新工程已实现。记录准确命令、环境、commit、问题与证据；未运行的验收保留pending。遇到上游兼容性差异，提出最小调整，不自动换框架或改产品边界。

## 交付

更新SOURCE_BASELINE、records/GATES、records/UPSTREAM_LOCK、records/COMMANDS、PROGRESS和acceptance.json。新增 `records/P0_REPORT.md`，汇报盘点结果、差异、保留内容、P1修改清单和阻塞条件。

完成P0报告后停止，等待确认进入P1。
