# OMP 施工顺序（给 Tern / omp 直接用）

版本：2026-11-27（新加坡时间，UTC+8） · Aco 已确认顺序：S1 → S2 → S3 → S4 → S5 → S6
工程目录：`D:\opt\aitab-Cloudflare`；原版前端 `D:\opt\ddlitab` 只读，任何批次都不得修改、构建或提交。
规范以 `CREATOR_PUBLISHING.v3.1.md` 为准（创作者中心完全照搬小红书小工具）；创作者中心的细分批次在 `CREATOR-REWRITE-OMP.md`（F1–F9），对应本文件的 S6。

---

## 通用规则（每一批都适用）

每批固定四步：
1. **只读出方案**：不改任何文件，写清要改的文件、改前/改后要点、影响的验收项、要跑的构建与测试，然后停下，等 Aco 确认。
2. **确认后再改**：只改方案里列出的文件；一批做完再做下一批。
3. **跑构建和测试**：先跑本批列出的命令；失败先修复，再进入下一批。
4. **汇报并列可测验收项**：改了哪些文件、命令与结果、失败项、本批验收项逐条的通过/未通过。

红线（所有批次）：
- 不创建、修改、删除任何 Cloudflare 资源；不改 DNS、路由、WAF；不开通付费服务（含 Durable Objects、模型提供方）。需要时先列清单（名称、用途、是否收费），等 Aco 确认。
- 不把密钥、Token、密码、账号 ID 写进源码、文档、样例、日志或聊天；这些值一律由 Aco 本机的环境变量或 `wrangler secret` 提供。
- 不开 CORS `*`；不关 CSRF；不缓存 API 响应与用户数据。
- 不编账号 ID、记录、配额、价格；文档里没有的数值标“待定”。
- 文档里不写风险提示、合规、版权类段落。
- `allow-forms` 不加；zip 应用 iframe 的 `sandbox` 恰为 `allow-scripts`。
- Cloudflare 的命令与配置项，先查 Cloudflare 当前文档再写进方案，不凭记忆执行。

文档规则：
- 文档以新规范为准，只保留一份进度文档：`docs/platform-plan-v3/PROGRESS.md`（每批结束更新事实状态，不预标 passed）。
- `PROGRESS.md`、`records/P8_REPORT.md`、`records/GATES.md` 里与新规范不符的段落、表格、验收结论，在原位置标注“已作废”并指向新文档（见 S1 第 4 步的标注格式），不删除历史。
- `PROGRESS-AND-MINITOOL.md` 第四节里的 D 批、E 批同样标“已作废”，指向 `CREATOR-REWRITE-OMP.md`。

---

## S1　git init 并首次提交

目标：把当前工程纳入版本管理，之后每批都有可回退的提交。

只读方案要点：
- 列出 `.gitignore` 草案：`node_modules/`、`dist/`、`build/`、`.wrangler/`、`.dev.vars`、`*.env`、`.env.*`、本地数据库与日志、`D:\opt\aitab-Cloudflare` 下的临时输出目录。
- 列出准备纳入首次提交的目录与大致文件数，以及被忽略的内容。
- 用只读命令扫描候选文件里的密钥、Token、账号 ID 形态的字符串，**只报文件名与行号，不贴值**。

执行：
1. `git init`，默认分支名 `main`；本地仓库，不添加远端。
2. 写 `.gitignore`。
3. 首次提交纳入经复核的误报与获准的 FFmpeg 运行文件；仅 S2-c 所列五个文件暂缓，本地 `.git/info/exclude` 按根相对精确路径排除。历史复扫核对命中位置与类型，不把已确认的误报当作凭据。
4. 文档整理提交（单独一次提交）：按“文档规则”给 `PROGRESS.md`、`records/P8_REPORT.md`、`records/GATES.md`、`PROGRESS-AND-MINITOOL.md` 里过时部分加标注。标注格式固定一行：
   `> 已作废（2026-11-27）：以 CREATOR_PUBLISHING.md（v3.1）与 PROGRESS.md 为准，原因：<一句话>`
   同时在 `PROGRESS.md` 顶部写明“本文件是唯一进度文档”。
5. 不改任何业务代码。

构建与测试：本批无构建；跑 `git status`、`git log --oneline`、`git ls-files | wc -l` 与扫描命令。

验收项：
| ID | 检查 | 通过条件 |
|---|---|---|
| S1-01 | 仓库已初始化 | `git log` 至少两条提交：首次提交、文档整理；工作区干净 |
| S1-02 | 忽略规则有效 | `git ls-files` 中 `node_modules`、`dist`、`.wrangler`、`.dev.vars`、`.env*` 命中数为 0 |
| S1-03 | 历史里没有密钥与账号 ID | 对全部提交内容用 S1 扫描规则再扫一遍，命中数为 0（含被延后提交的两个文件） |
| S1-04 | 没有远端 | `git remote -v` 为空 |
| S1-05 | 过时标注完整 | 上述四个文件里的过时段落都有标注行，且指向的新文档存在；`PROGRESS.md` 是唯一进度文档 |
| S1-06 | 未碰业务代码与 `D:\opt\ddlitab` | 文档整理提交的改动文件全部在 `docs/` 下；`D:\opt\ddlitab` 无改动 |

---

## S2　修三个硬伤

做三件事，每件一次提交，彼此独立。

**S2-a　删 API 30 秒缓存**
- 文件：`source\workers\src\pg\router.mjs` 第 68–105 行（行号以当时文件为准，按函数/注释定位）。
- 做法：删除对 API 响应的缓存读写逻辑；API 响应统一 `Cache-Control: no-store`。不加任何替代缓存（不写 KV、不用 Cache API、不用内存缓存）。
- 测试：补一个用例——同一只读接口连续请求两次，数据库层各被查询一次；响应头含 `no-store`。

**S2-b　同源运行改为不同源 sandbox + CSP**
- 文件：`source\workers\src\pg\runtime.mjs` 第 82–86 行（`framePolicy`）。
- 做法：`framePolicy` 的 iframe `sandbox` 只剩 `allow-scripts`（去掉 `allow-same-origin`、`allow-forms`、`allow-downloads`、`allow-popups`）；运行页面响应带 `v3.1 §8.1` 的 CSP（含 `sandbox allow-scripts`、`connect-src 'none'`、`frame-ancestors` 仅主站）；运行页面地址改为来自运行域（`APP_RUNTIME_DOMAIN` 配置，本地用双源模拟），不再与主站同源。预览 `publication.mjs` 里的 `sandbox` 同步（约 804–805 行）。
- 测试：`framePolicy` 单元断言；运行页面响应头断言；本地双源下读主站 Cookie 为空（对应 P8-16 的本地向量）。
- 说明：完整运行域 Worker 在 S6/F3；这一步只改策略与响应头，保证再没有同源运行的路径。

**S2-c　移除账号 ID、测试固定口令与硬编码遥测 DSN**
- 暂缓清单：`source/workers/wrangler.jsonc`、`tools/deploy-imgbed-cloud.mjs`、`tools/test-cloud-browser.mjs`、`tools/test-cloud-readiness.mjs`、`source/apps/imgbed/functions/utils/middleware.js`。
- 做法：从两个文件里去掉账号 ID 字面量；`wrangler.jsonc` 不写 `account_id`，由 `CLOUDFLARE_ACCOUNT_ID` 环境变量提供；脚本改读 `process.env.CLOUDFLARE_ACCOUNT_ID`，缺失时报明确错误并退出（非 0）。README/OMP_START 里补一行环境变量名（只写变量名，不写值）。
- 测试：不设环境变量运行脚本得到明确错误；设一个占位值时脚本能走到下一步（不执行任何真实部署，只验证参数读取）。
- 两个数据库测试脚本的建角色、连接与清理使用环境变量提供的口令，不保留固定值或默认口令；缺失时在操作数据库前报错。图床遥测 DSN 改为配置注入或移除。
- S2 各项完成并复扫五个文件后，解除本机五条排除，再提交这五个文件；不强制加入仍被忽略的路径。

构建与测试：`pnpm`/`npm` 现有的 workers 测试命令（以 `package.json` 为准）、`node tools/check-layout.mjs`、相关 `tools\p*-acceptance.mjs` 里与上述三项有关的向量。

验收项：
| ID | 检查 | 通过条件 |
|---|---|---|
| S2-01 | 无 API 缓存 | `source/workers/src` 里对 API 响应、用户数据的缓存读写命中为 0（含 `caches.default`、`cache.put`、`cache.match`、KV 写缓存） |
| S2-02 | 响应不缓存 | API 响应头 `Cache-Control: no-store`；同接口连续两次请求，数据库层各一次查询（用例通过） |
| S2-03 | 运行策略 | `framePolicy` 的 `sandbox` 恰为 `allow-scripts`；仓库内 zip 运行路径不再出现 `allow-same-origin`、`allow-forms`、`allow-popups`、`allow-downloads` |
| S2-04 | 运行页响应头 | 运行页响应含 §8.1 的 CSP（`sandbox allow-scripts`、`connect-src 'none'`、无 `unsafe-eval`、`frame-ancestors` 仅主站） |
| S2-05 | 不同源 | 本地双源测试里，运行页读主站 Cookie 为空、访问 `localStorage` 抛异常 |
| S2-06 | 实际账号 ID 清零 | 配置、脚本与提交历史没有真实账号 ID；已分类的资源 ID、摘要和合成夹具不计入 |
| S2-07 | 脚本读环境变量 | 缺少 `CLOUDFLARE_ACCOUNT_ID` 时部署脚本退出码非 0 且提示变量名；有值时能读到 |
| S2-08 | 既有测试不退化 | workers 现有测试与 `check-layout` 通过；失败项逐条说明 |
| S2-09 | 数据库测试口令 | 两个脚本缺变量时不操作数据库；提供环境变量时用该值完成测试，不输出口令 |
| S2-10 | 图床遥测 | 无硬编码 DSN；未注入配置或移除遥测时不发送遥测事件 |

---

## S3　wrangler 切到 Hyperdrive + PostgreSQL，测试环境连通一条读写

目标：数据库由 HD-HL（荷兰）上的 PostgreSQL 经 Hyperdrive 提供，在测试环境完成一条真实读写。

只读方案要点（先停下等确认）：
- 现有 `wrangler.jsonc` 里与数据库相关的绑定逐项列出，说明将被替换或保留的部分。
- 需要 Aco 确认并执行或授权的**资源清单**（名称、用途、是否收费）：Hyperdrive 配置一个（指向 HD-HL 上的测试库）、测试库与专用低权限角色、`wrangler secret` 项。清单里只写名称，不写连接串。
- 前置条件核对表：HD-HL 上 PostgreSQL 的监听与 TLS 方式、Hyperdrive 到该库的网络路径、测试库名、角色权限（只给测试 schema）。核对结果由 Aco 提供，缺的写“待 Aco 提供”。
- 本地开发连接串走环境变量（`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_<绑定名>` 一类，具体以 Cloudflare 当前文档为准），不写进仓库。

执行（确认后）：
1. `wrangler.jsonc`：加 `hyperdrive` 绑定（Hyperdrive 配置 ID 由 Aco 创建后提供，通过环境或占位变量注入，不把 ID 以外的任何连接信息写入仓库）；移除不再使用的数据库绑定。
2. 数据访问层：统一一个 `getDb(env)`，使用 Cloudflare 文档支持的 PostgreSQL 驱动；每个请求内建连、用完关闭；不做连接缓存、不做查询结果缓存。
3. 新增 `tools/pg-smoke.mjs` 与对应的 Worker 内部诊断路由（仅测试环境启用，受测试密钥保护（密钥由 Aco 用环境变量提供），部署前删除开关由 S5 方案列出）：在测试 schema 里建一张 `smoke_test` 表（迁移文件，编号用新号，不改已有迁移），写一行、读回、对比、删除。
4. 本地：`wrangler dev` + 本地连接串跑通；测试环境：Aco 确认资源后在测试环境跑通。

构建与测试：workers 现有测试；`node tools/pg-smoke.mjs`（本地）；测试环境上的读写用例。

验收项：
| ID | 检查 | 通过条件 |
|---|---|---|
| S3-01 | 绑定切换 | `wrangler.jsonc` 里有 Hyperdrive 绑定，无旧数据库绑定；配置里没有连接串、密码、账号 ID |
| S3-02 | 驱动与连接方式 | 全部数据访问经 `getDb(env)`；没有跨请求复用的连接对象；没有查询结果缓存 |
| S3-03 | 本地读写 | `pg-smoke` 在本地写入一行并读回一致，随后删除，退出码 0 |
| S3-04 | 测试环境读写 | 测试环境的诊断路由完成一次写、读、删，返回一致；日志里没有连接串 |
| S3-05 | 迁移 | 新迁移文件在测试库可执行、可重复执行不报错；未修改既有迁移 |
| S3-06 | 资源清单与实际一致 | 实际创建的资源与方案里的清单逐项一致，没有清单外资源 |
| S3-07 | 既有测试不退化 | workers 现有测试通过 |

---

## S4　前端按当前目录结构分模块切到新 API

目标：桌面前端（`source\webos\ddli-lite` 及配套目录）按**当前目录结构**分模块，把 `/dtab/*` 与 `/ddli-ai/v1/*` 调用全部替换为新 API。目录不重组。

只读方案要点：
- 清单：用只读检索列出全部 `/dtab/*`、`/ddli-ai/v1/*` 调用点（文件、行号、方法、用途），按目录分模块。
- 对照表：每个旧路由 → 新路由（以 `API_SDK.md` 为准）。**没有对应新接口的单独列出，不自己编路由**，等 Aco 决定。
- 分批：每个模块一批（例如：会话/登录、应用中心、桌面设置与同步、AI 相关等，具体以检索结果分），每批说明改哪些文件、测哪些用例。
- 统一适配层：只在一个文件（如 `src/browser/api-client.mjs`）里放基础前缀、`credentials`、CSRF 头、错误归一；各模块通过它调用。

执行（确认后，按模块逐批）：
1. 建适配层与其测试。
2. 每个模块：替换调用、更新该模块测试、跑该模块相关构建与测试，再进入下一模块。
3. `/ddli-ai/v1/*` 对应的功能：不加 AI token 计费中转；新 API 里没有的先保留入口隐藏，不伪造成功。
4. 收尾：全仓检索旧路由命中数。

构建与测试：`records/P1_BUILD.md` 的构建命令、`node tools/check-layout.mjs`、前端 `tests/` 全部、每个模块新增的用例。

验收项：
| ID | 检查 | 通过条件 |
|---|---|---|
| S4-01 | 调用点清单完整 | 清单文件数与检索结果一致，每条有归属模块与新路由（或“待定”） |
| S4-02 | 旧路由不再可用 | S4-e 已确认：当前发布产物及浏览器不发旧 API 请求；各可启动入口直接访问旧 API 返回 404。保留未装配、不暴露的历史实现与独立测试，剩余命中列入 [S4-e 清单](records/S4E_LEGACY_INVENTORY.md)，不以删除历史测试达成零命中。 |
| S4-03 | 统一出口 | 所有对后端的请求都经适配层；请求同源、带 CSRF 头；没有 `*` 的 CORS 配置 |
| S4-04 | 模块构建与测试 | 每个模块一次提交，提交前该模块相关构建与测试通过 |
| S4-05 | 目录结构未变 | `git diff --stat` 里没有跨目录移动（rename）的文件，`check-layout` 通过 |
| S4-06 | 无对应接口的功能 | 清单中“待定”项的入口隐藏或禁用，没有伪造的成功状态 |
| S4-07 | 不缓存 | 前端不新增对 API 响应的本地缓存（Cache API、持久化请求缓存）命中为 0 |

---

## S5　用 workers.dev 部署测试版走通链路（不动 DNS）

目标：浏览器 → workers.dev 测试版 Worker → Hyperdrive → HD-HL PostgreSQL，登录、读写、前端页面完整走通。

只读方案要点（先停下等确认）：
- 资源清单：Worker 名称、workers.dev 子域启用、需要的绑定（Hyperdrive、R2 等，逐个列）、`wrangler secret` 项名称；是否收费。
- 明确**不做**：自定义域名、路由、DNS、WAF、Access 策略变更。
- 测试版的 Origin/Cookie 配置：主站源用 workers.dev 的测试地址，白名单精确到该地址，不开 `*`；会话 Cookie 保持 host-only，带 `__Host-` 前缀（HTTPS 下可用）。
- 运行域：`app.aitab.de` 属 G07，不在本批动；测试版的运行页用本地双源模拟或第二个 workers.dev 名称（若需要，作为清单里的单独一项等确认）。
- 回收清单：测试版下线时要删除的资源与步骤（只列，不执行）。

执行（确认后）：
1. 配置测试环境（`wrangler` 的 env），变量与密钥由 Aco 用环境变量/`wrangler secret` 提供。
2. 部署测试版；记录部署结果（Worker 名称、版本，不写任何密钥）。
3. 端到端冒烟：打开前端页面 → 登录 → 一次写、一次读 → 刷新后读到 → 退出。
4. 关闭或移除 S3 里的诊断路由（若只为测试存在）。

构建与测试：S4 的构建产物打包进测试版；端到端冒烟脚本 `tools/e2e-smoke.mjs`（新建，参数从环境变量读）。

验收项：
| ID | 检查 | 通过条件 |
|---|---|---|
| S5-01 | 资源与清单一致 | 实际创建的资源与方案清单逐项一致；无 DNS、路由、WAF、Access 改动 |
| S5-02 | 页面可访问 | workers.dev 测试地址返回前端页面，静态资源 200 |
| S5-03 | 登录链路 | 登录成功，会话 Cookie 为 host-only 且带 `__Host-` 前缀，响应头无 `Domain=` |
| S5-04 | 读写链路 | 经前端完成一次写与一次读，刷新后数据仍在；后端日志显示经 Hyperdrive |
| S5-05 | 响应头 | API 响应 `Cache-Control: no-store`；CORS 仅精确来源，无 `*`；CSRF 校验开启（缺头请求被拒） |
| S5-06 | 无密钥外泄 | 部署输出、日志、仓库里没有密钥、连接串、账号 ID |
| S5-07 | 诊断路由已移除 | 测试版上诊断路由返回 404 |
| S5-08 | 回收清单就绪 | 回收步骤文档存在，列出每个资源的删除方式（未执行） |

---

## S6　创作者中心

按 `CREATOR-REWRITE-OMP.md` 的批次 F1–F9 执行，每批仍是“只读方案 → 确认 → 改 → 构建测试 → 验收项”。与本文件前几批的衔接：

| OMP 批次 | 内容 | 依赖 |
|---|---|---|
| F1 | 方案文档换成 v3.1，验收项 176，P8-01–P8-43 | S1 的文档标注已完成 |
| F2 | 包规范与校验、库表、发布 API | S3（库） |
| F3 | 运行域 Worker（本地双源，不改 DNS） | S2-b |
| F4 | 桌面窗口 `kind:'zip'` | S4（前端已切新 API） |
| F5 | 创作者四页（`source/admin/apps/creator`，base `/creator/`） | F2 |
| F6 | 宿主侧 SDK 与本地缓存 | F3、F4 |
| F7 | 云存储、排行榜、限频、授权（Workers + Hyperdrive + PostgreSQL） | S3、F2 |
| F8 | AI 文本 | F7 |
| F9 | 闭环与收尾 | 全部；有真机才留证，否则 P8-25 保持 deferred |

S6 的验收项就是 `CREATOR_PUBLISHING.v3.1.md` 第 13 节的 P8-01–P8-43，各批对应关系写在 `CREATOR-REWRITE-OMP.md` 每批末尾的“本批验收”里。S6 全部完成后，在 `PROGRESS.md` 里写事实状态（passed / deferred / failed 各几项），不预标。
