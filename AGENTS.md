# 目录约束

源码仅放 `source/`；文档仅放 `docs/`；维护脚本仅放 `tools/`；私密配置仅放 `runtime/`；生成产物仅放 `artifacts/`。不得在根目录新增其他文件或目录。禁止复制旧 `.artifacts`、`node_modules`、数据库或账号文件入源码。所有新增文件需先确定类别；不允许静默自动搬动未知文件。每批相关项目修改完成后、交付前运行一次 `node tools/check-layout.mjs`；修复检查发现的问题后再运行，只读审阅不运行。云端部署需明确确认，包括匿名和预览部署；同一目标、范围和风险不变时不重复确认。

# 工程边界

- 本工程为 `D:\opt\aitab-Cloudflare`；`D:\opt\ddlitab` 只读参考，保留原工程、账号、文件与运行环境。
- 产品入口仅 `aitab.de` 及已列子域，流量走 Cloudflare。
- 本工程不实施 `ddli.cn`、阿里云 OSS、ESA、短链。
- 主数据库为 HD-HL 上的 PostgreSQL，经 Hyperdrive 连接。
- v3.0 不含任何渲染能力，不开通 Containers，不部署渲染服务。
- 禁令与停止条件见 [docs/platform-plan-v3/OMP_RULES.md](docs/platform-plan-v3/OMP_RULES.md)。

# 文案

前端只保留必要标题、字段、按钮和真实状态；禁止展示开发说明、实现细节、设计解释、重复引导、占位免责声明或调试痕迹。实现与设计说明只写入 `docs/`，不得留在界面。失败原因、恢复操作、影响数据/资金/权限的必要风险及必须保留的版权署名不得省略；署名放在适当的政策或来源页面，不作为常驻说明。开发沟通同样简洁。

# 本地测试环境

本地测试默认使用 Docker Desktop 与 `source/container/compose.workers.yaml`，入口见 `docs/platform-plan-v3/records/P1_BUILD.md`。本工程使用独立端口与独立数据目录，不占用参考工程的 18187 环境。保留 `runtime/` 中的数据库、文件与私密配置，不删除卷或重置数据。本地默认不连接远程 AI；需要真实云端 AI 时另行确认。

# 浏览器与组件开发

页面测试使用 ego 浏览器及其专属 skill。新增或修改界面严格沿原版组件模块深度适配，先核对原组件与数据路径；禁止手写替代设置窗口、分类导航或标准表单控件，禁止全局样式强行改造组件内部结构。具体约定见 `docs/platform-plan-v3/UI_FRONTEND_REUSE.md`。

# 密钥

`runtime/`、`.dev.vars`、`*.pem` 私钥、连接串、Token、账号 ID 一律不进 Git、不进文档、不进样例、不进日志。提交前扫描规则见 `docs/platform-plan-v3/IDENTITY_SECURITY.md` 第 8.2 节。
