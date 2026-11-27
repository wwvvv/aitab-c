# AiTab 开发进度审查 + 创作者中心借鉴小红书小工具评估

审查时间：2026-11-27 19:10（新加坡时间，UTC+8）；本版补充：2026-11-27 19:35（新加坡时间）。只读审查，除本报告被复制到方案目录外，未改动 Aco 电脑上的其他文件。

## 一句话结论

后端（服务端）P0–P8 在本地基本做完了，能跑通的验收脚本都有记录；但**还没有任何东西上云**。桌面、管理后台、阅读器、相册的前端源码在 P1 已经按原目录拷进了本工程，但它们还在调用旧接口，PROGRESS 里挂着的前端验收项也还没做；**创作者中心还不存在**。真正可用的 MVP 还差：把前端接到新接口并补齐界面、运行域（G07）、OIDC 登录（G06）、云资源创建和 P13 发布。小红书小工具**很值得学其中的“包规范 + 强制沙箱 + 注入式 SDK + 给 AI 用的改写口令”**，这几样大多能在 P8 收尾时顺手做进 MVP，不需要开通新的付费产品。MVP 里应用只有一种：上传 zip 包，在网页端沙箱里运行。

---

## 一、当前开发进度

### 1.1 哪个目录是当前在开发的

| 目录 | 判断 | 依据 |
|---|---|---|
| `D:\opt\aitab-Cloudflare` | **当前在开发的工程** | 今天（11/27）16:26–18:35 持续有改动；README/AGENTS 写明这是 v3.0 工程 |
| `D:\opt\ddlitab` | **前端原版，只读参考** | 最后提交 11/25 `89f0472`；代码不再改动。前端按本工程现有目录结构复制进来再改，不在原版上动 |
| `D:\opt\aitab` | 空目录 | 里面没有文件 |
| `D:\opt\DTab` | 另一个独立 Git 仓库（最近提交 11/24） | 不是这次前端迁移的源或目标 |

**注意：`D:\opt\aitab-Cloudflare` 不是 Git 仓库**（没有 `.git`），所以没有提交记录可查，进度只能靠文件时间和阶段报告判断。方案 G01 写的是“独立仓库初始化属 P1 动作”，P1 没做这一步。

**前端之前为什么没迁：** 方案里没有单独的“前端迁移”阶段；阶段报告把未完成的界面验收记成“主前端仓不在本工程内”。同时 `ddlitab` 被定为只读，不能在原版上改。所以后端在本工程做完了，前端源码虽然在 P1 已经拷过来，却还停在旧接口上，缺的验收项也没人接。现已明确：原版继续只读，在 `aitab-Cloudflare` 里改。

P1 已经把主要前端树拷进本工程，文件数与原版一致（`ddli-lite/src` 186、`admin/apps` 78、`lightread` 578、`memora` 289）。拷贝时不要覆盖本工程后来改过的文件（例如 P1-11 删过的说明文案、`ddli-lite` 里 027 号起的新迁移）。`source/creator/` 在两边都不存在，创作者门户要新建。

### 1.2 按阶段的进度表

证据来自 `docs\platform-plan-v3\PROGRESS.md` 和 `records\P*_REPORT.md`、`tools\p*-acceptance.mjs`。验收全部是在**本机 Docker 里的隔离 PostgreSQL**（`aitab-v3-pg`）上跑的，没有连 HD-HL，没有建 Cloudflare 资源。我没有重跑这些验收脚本（它们会写数据库）。我只跑了两个只读检查：`node tools/check-layout.mjs` 通过；`validate_docs.py --schema` 通过（总验收项 144：通过 74、待定 12、延后 58）。

| 阶段 | 内容 | 状态 | 验收 | 证据 / 还差什么 |
|---|---|---|---|---|
| P0 | 基线盘点 | ✅ 已完成 | 11/11 | `records/P0_BASELINE.md`、`G03_INTAKE.md`（HD-HL 已 SSH 只读实测） |
| P1 | 独立工程与构建 | 🟡 进行中 | 9/11 | 三端构建、本地 18287 端口环境已通；P1-09 云资源授权清单、P1-10 消费告警未落地（`records/P1_BUILD.md`、`P1_CLOUD_AUTH.md`） |
| P2 | 数据库、身份、后台安全 | 🟡 进行中 | 14/15 | 36 个迁移、Argon2id 密码登录、Access 校验、CORS/CSRF、备份还原演练都过了；**P2-03 跨站登录（OIDC，G06）没选型** |
| P3 | 应用中心、邀请、分享 | 🟡 进行中 | 10/11 | `p3-acceptance.mjs` 21 项通过；P3-11 等运行域（G07） |
| P4 | 运行授权、设备、胶囊 | 🟡 进行中 | 6/11 | 票据防重放、解析器（10 种状态）通过；5 项是前端交互，没做（持续使用、手机全屏、胶囊避让、保存退出、原生体验） |
| P5 | 离线/缓存/PWA/上传确认 | 🟡 进行中（主要是前端） | 1/11 | 只有服务端“对象上传确认”做了；10 项浏览器侧没做，还要真机 |
| P6 | R2 文件服务 | 🟡 进行中 | 7/9 | 服务端闭环过了（用的是本地 S3 替身，不是真 R2）；阅读器、相册界面没接 |
| P7 | 支付测试通道、AI 额度 | ✅ 已完成（测试通道） | 11/11 | 订单、回调、账本、AI 预算全过；真实支付/真实模型/提现三道门是关的（符合方案） |
| P8 | 创作者 + 手工上传 HTML5 游戏 | 🟡 进行中 | 8/11 | 服务端：包校验（10 种坏包）、候选→审核→发布→暂停→回退都过了；**创作者上传界面、整条链路真机跑通没做** |
| P9–P12 | VibeSDK / 视频 / 设计 / 幻灯片 | ⏸ 延后 | — | 方案定为后续版本 |
| P13 | MVP 验证、恢复演练、正式发布 | ⬜ 未开始 | — | `PROGRESS.md` 记 pending |

**大白话总结**：后端“骨架和规则”已经很完整，但它目前只活在你电脑的 Docker 里；已拷进来的前端还在走旧接口，创作者上传页还没有；没有域名、没有上云。

### 1.3 偏离方案 / REVIEW-NOTES 的地方

1. **正式 Worker 配置没切到新架构**：`source\workers\wrangler.jsonc` 和 `runtime\workers\wrangler.local.jsonc` 还是旧的 D1（Cloudflare 自带的 SQLite 数据库）绑定，**没有 Hyperdrive（Cloudflare 连外部数据库的连接加速器）绑定**；R2 桶名还是旧的 `ddli-public/ddli-private`；`"ai": {"remote": true}` 会让本地开发直连云端 AI，和 AGENTS.md“本地默认不连远程 AI”冲突。方案样例 `docs\...\examples\wrangler.api.jsonc` 是对的（有两个 Hyperdrive），但没同步到真实配置。现在代码靠 `DATABASE_URL_*` 变量兜底连本地库。
2. **公开 API 被缓存**：`source\workers\src\pg\router.mjs` 第 68–105 行的 `jsonPublic()` 给“应用目录列表、匿名应用详情、一个元信息接口”加了 `Cache-Control: public, max-age=30, s-maxage=30`（允许浏览器和 CDN 缓存 30 秒）。内容是公开数据、登录用户走 no-store，但这**违反了“不缓存 API 响应”的红线**。另外 Hyperdrive 的 cached 配置（查询缓存）也是一层缓存，是方案本来就设计的，需要你确认是否接受。
3. **旧的国内部署残留还在源码里**：`source\makers\`（腾讯 EdgeOne Makers 边缘函数）、`source\webos\ddli-lite\` 里的 Caddyfile、systemd 服务、`makers-config.example.json` 等。AGENTS.md 写了“不实施 ESA/OSS”、只走 Cloudflare，这些不会被部署，但会误导 omp。
4. **没有 Git**：见 1.1。没有版本历史就没法回退某一批改动，也没法对比 omp 每批改了什么。
5. **文档前后不一致**（会让 omp 误判进度）：
   - `PROGRESS.md` 开头写“八个服务端阶段全部完成”，表里却有 6 个 blocked；
   - `records/P8_REPORT.md` 第 1 节写 11/11 全部 passed，`PROGRESS.md` 和 `steps/P8.md` 写 8/11（3 项 deferred）；
   - `records/GATES.md` 的 G05 写“已批准 P1_CLOUD_AUTH 第 1–12 项”，`PROGRESS.md` 的 P1-09 还写“待批准”；
   - `PROGRESS.md` 末尾“本轮文档工作”一段还写着“未创建目标工程业务源码”，已过时；
   - G01 行还写“目标目录仅含 docs/”；
   - 阶段报告把界面记成“主前端仓不在本工程内”，与现已明确的迁移方式不符。
6. **测试分两套**：`source\workers\tests\` 里的 12 个单元测试是 11/14–11/25 的旧测试，没纳入 P2–P8 验收；新验收全在 `tools\p*-acceptance.mjs`，而且依赖 Docker 数据库。建议后续统一一个 `npm test` 入口。
7. **REVIEW-NOTES 的 MVP 定义**（P0–P6 + P7 测试通道 + P8 手工上传）和 `PROGRESS.md` 写的“v3.0 MVP 范围 P0–P8”一致，没偏。v3.0 没碰渲染、没开 Containers，也一致。

### 1.4 技术缺口（安全相关）

| 检查项 | 结果 |
|---|---|
| CORS 开了 `*` | **没有**。`source\workers\src\security\cors.mjs` 只精确放行 aitab.de / web / creator，后台只放行 open.aitab.de |
| 关了 CSRF | **没有**。P2-15 验证了缺 Origin、缺 token、text/plain 都返回 403 |
| 缓存 API 响应 | **有一处**，见 1.3 第 2 条 |
| 缓存用户数据 | 没发现。私有文件、会话、我的应用都是 `no-store` / `private, no-store` |
| 密钥写进代码 | 源码里没发现真实密钥（命中的都是测试夹具，如 `source\webos\ddli-lite\tests\*`）。**Cloudflare 账号 ID 写死在两个文件**：`source\workers\wrangler.jsonc`、`tools\deploy-imgbed-cloud.mjs`（AGENTS.md 要求账号 ID 不进源码/文档）。数据库密码在 `runtime\p2\pg.password`、`runtime\workers\.dev.vars`，属于 runtime 目录，符合约定 |
| 游戏运行沙箱 | **有缺口**：`source\workers\src\pg\runtime.mjs` 第 82–86 行正式运行用 `allow-scripts allow-same-origin`（允许脚本且保留同源身份）。如果所有游戏都放在同一个运行域下，**游戏之间能读到彼此的 localStorage/Cookie**；而且运行时响应**没有 CSP 头**（内容安全策略，浏览器级“能连哪些网址”的白名单），P8 只做了上传时的静态外链扫描，游戏运行时用拼接出来的网址照样能联网。预览票据（`publication.mjs` 804 行）没有 allow-same-origin，是对的 |
| HD-HL 防火墙 | `records/G03_INTAKE.md` 实测：`INPUT` 默认 ACCEPT、1Panel 规则链没挂上。5432 目前只听 127.0.0.1 所以暂时安全，但以后任何服务绑到 0.0.0.0 都会直接暴露公网。方案已列为 G04-P1，待你批准再改 |

### 1.5 建议的下一步（按顺序）

1. **先定两个门**：G07 运行域（建议一个独立的注册域名，下面每个应用一个子域名，见第二部分）；G06 OIDC 选型。这两个不定，P3/P4/P8 永远是 blocked。
2. **A 批工程卫生**（omp 先只读出提案）：Git 初始化、wrangler 配置切到 Hyperdrive + 新桶名 + 去掉账号 ID 和 remote AI、去掉 `jsonPublic` 缓存、文档前后矛盾可先列出来。
3. **B 批前端迁移**：从只读的 `D:\opt\ddlitab` 按本工程现有目录结构补齐/对齐前端，切到 P2–P8 新接口，补齐挂着的前端验收项。先出只读迁移提案，确认后再分小批改。
4. 然后是文档对齐、运行沙箱、创作者中心借鉴（C→D→E）。
5. **再批准上云**：按 `P1_CLOUD_AUTH.md` 第 1 节建资源（需要你逐项确认），然后做 G04-P1/P2（HD-HL 防火墙和 5432 白名单）。
6. 最后 P13。

---

## 二、小红书小工具是什么

资料来源：直接用 curl 抓到了 https://miniapp-sandbox.xiaohongshu.com/minitool/doc （页面标题“小工具容器能力清单”，最后更新 2026-11-25）。全文副本存在盒子 `/workspace/aitab-plan-review/xhs-minitool-doc-20261127.txt`。

### 2.1 一句话

小工具 = **一个打成 zip 的纯网页（HTML/CSS/JS），放进小红书 App 里一个“能力受限的浏览器”里运行**，通过 App 自动注入的 `window.xhs` 调用发笔记、存相册、AI 文本生成等原生能力。

### 2.2 要点

| 方面 | 内容 |
|---|---|
| 开发模式 | 不是低代码、不是模板拖拽，而是**“AI 改写口令 + Skill”**：上传页给一段口令，创作者把口令丢给自己的 AI 助手，AI 下载对应版本的 Skill（一套 SKILL.md + 校验/打包脚本），按规范改代码、校验、打 zip，再上传 |
| 技术栈 | 标准 Web；要求编译到 ES2017 / Chrome 61（照顾安卓旧 WebView）；Android 10+、iOS 18.4+ |
| 包规范 | 有且只有一个入口 HTML；文件类型白名单（html/css/js/图片/woff/json）；**JS 必须外置文件，不许内联脚本和 onclick=**；大资源放 `assets/` 目录可被平台托管分发 |
| 沙箱 | **页面不能联网**（fetch/XHR/WebSocket/外链图片字体全禁）；禁 eval / new Function / WebAssembly / iframe / window.open / 下载 / 跳站外；**每个小工具存储独立隔离、互不通信** |
| 平台 API（`window.xhs.miniTool`） | 发笔记、存相册、临时文件、本地缓存（单 key 1MB、总 10MB）、文件系统、发评论、分享、窗口信息（安全区/胶囊避让）、定位、振动、陀螺仪、屏幕常亮；内测：云存储（用户×小工具隔离，单条 64KB、单批 100 条）、排行榜、赞赏 |
| AI（`window.xhs.AI`） | 平台托管对话模型，**不需要 API key**；非流式；内测需加白；每用户每天 100 次；输入输出都过内容审核 |
| 调用约定 | 先判断客户端版本 → 判断方法存在 → 再调用；统一 `success/fail/complete` 或 Promise，统一 `errMsg`/`errCode`；“文档没列的能力就是不支持”；失败**不许偷偷回退**到浏览器存储 |
| 发布流程 | 上传页两步：①用口令让 AI 改成规范代码 ②上传 zip → 审核 → 发布；可真机预览；可“用 Agent 创作”：在创作服务平台 Builder Hub 授权第三方 Agent 帮你开发、测试、真机预览、上传、查审核状态 |
| 创作者收益/互动 | 赞赏（含关闭时挽留）、排行榜、发笔记/评论带回流量；容器右上角常驻“更多”里有关注作者 |
| 性能 | 文档专门一章：首屏分阶段启动、主包瘦身、资源外移、游戏“首关可玩”指标 |

---

## 三、AiTab 创作者中心能学什么

先对齐 AiTab 现在的设计（`CREATOR_PUBLISHING.md`、`RUNTIME_CAPABILITIES.md`、`API_SDK.md`、`examples/app-manifest.schema.json`、P8 已实现代码）：已经有 manifest（应用说明文件，含权限、设备兼容）、zip 结构校验 10 条、外链静态扫描、候选→审核→发布状态机、预览票据、系统胶囊、postMessage 桥 SDK 设计（auth/app/storage/data/sync/share/ai/payment）。**底子和小红书很像**，差的主要是“把规则讲清楚给创作者和 AI 用”以及“运行时强制执行”。MVP 里应用只有一种形态：上传 zip 包，在网页端沙箱里运行。

### 3.1 可以学（建议采纳）

| # | 学什么 | 为什么适合 AiTab | 放在哪 |
|---|---|---|---|
| 1 | **AI 改写口令 + 可下载的包规范 Skill** | 现在大多数人用 AI 写 HTML5 小游戏。给一个 SKILL.md + 本地校验脚本（直接复用 `packages/zip.mjs` + `inspect.mjs` 的规则），创作者丢给自己的 AI 就能产出合格包，平台审核退回率会大降。成本几乎为零，不用新云产品 | **MVP（P8 收尾）** |
| 2 | **把包规范写成一页清单** | 入口唯一、文件类型白名单、JS 外置、资源全部进包、大资源放 `assets/`。AiTab 已有大部分规则，只是没对外写清 | **MVP（P8）**，写进 `CREATOR_PUBLISHING.md` |
| 3 | **运行时强制沙箱，不只靠上传扫描** | 小红书是在容器层直接禁网。AiTab 对应做法：运行域返回包内文件时由 Worker 加 CSP 头（如 `default-src 'self'; connect-src 'none'` 起步，按 manifest 权限放开桥通道）。补上 1.4 里的沙箱缺口 | **MVP（P8）** |
| 4 | **每个应用独立存储** | 小红书“每个小工具存储隔离”。AiTab 运行时要 allow-same-origin（不然游戏用不了 localStorage），那就必须**每个应用一个独立子域名**（如 `<appId>.运行域`），浏览器天然按域名隔离存储 | **MVP（G07 决策时一起定）** |
| 5 | **SDK 调用约定照抄** | 能力探测 → 调用 → 统一错误码；“没列出的能力就是不支持”；失败不偷偷降级、不伪造成功。和 AiTab 的 ResolveResult 风格一致 | **MVP（P8 SDK 文档）** |
| 6 | **真机预览二维码** | AiTab 已有预览票据，只差在创作者页面上把票据链接生成二维码，手机扫码打开 | **MVP（P8 界面）** |
| 7 | **审核清单加性能指标** | 学它“首屏可交互 / 游戏首关可玩”的验收口径，写进审核自动检查和人工检查 | **MVP（P8）** |
| 8 | **平台托管的本地缓存 + 云存档** | 小红书：本地缓存 1MB/key、10MB/应用；云存储按“用户×应用”隔离。AiTab 对应 manifest 已有 `storage.app` / `data.app` / `sync.app` 权限，用 PG（经 Hyperdrive 直连配置）按 (user, app) 存，限单条大小和批量条数 | 后续（v3.1） |
| 9 | **排行榜（服务端校验）** | 方案已写“排行榜由可信服务验证”。按小红书的 board 1–5、限频、结果缓存在**客户端** 30–60 秒的做法（不在服务端缓存 API） | 后续（v3.1） |
| 10 | **平台托管 AI 文本，应用不拿 key** | 正好对应 P7 已做好的 AI 预算/额度；应用通过桥调用、平台用 Workers AI 或其他供应商、按用户每天限次。等 G09 真实模型开闸 | 后续（G09 之后） |
| 11 | **Agent 代管创作**（类似 Builder Hub“用 Agent 创作”） | 给创作者一个可撤销的上传令牌，让他的 AI Agent 直接调 `/creator/*` 接口传包、建预览、查审核状态 | 后续（G06 OIDC 之后） |
| 12 | **赞赏 / 关闭时挽留** | 对创作者收益有用 | 后续（G08 真实支付之后） |
| 13 | **大资源外移** | 包里 `assets/` 的大文件单独放 R2、长缓存（静态资源不是 API，不违反红线） | 后续 |
| 14 | **胶囊“更多”里放关注作者/作者主页** | AiTab 胶囊“更多”已有详情、收藏、分享，加一个作者主页入口即可 | 后续，小改 |

### 3.2 不适合学

| 不学什么 | 原因 |
|---|---|
| 一刀切禁止联网 | AiTab 方案里平台能力要通过桥/API 访问。只对 MVP 的 zip 网页包默认禁网，按 manifest 权限放开 |
| 禁 WebAssembly | 小红书是 WebView 限制。很多 HTML5 游戏引擎依赖 wasm，AiTab P1 也已经有 wasm 资源。用 CSP 的 `'wasm-unsafe-eval'` 放行 wasm、仍然禁 eval |
| 禁 iframe | AiTab 的运行模型本身就是宿主页面用 iframe 嵌入应用，正好相反 |
| ES2017 / Chrome 61 兼容基线 | 那是小红书 App 内旧安卓 WebView 的包袱，AiTab 跑在用户的现代浏览器里，没必要 |
| 原生硬件 API（相册、陀螺仪、振动、定位、屏幕常亮） | AiTab 没有自己的 App，标准 Web API 加浏览器权限弹窗就够了，不需要再包一层 |
| 发笔记 / 发评论 社交分发 | AiTab 没有内容社区，对应的是已有的分享链接 + 应用中心详情页 |
| 内测“进群交 uid 加白” | 纯人工运营流程，AiTab 用管理后台的开关 + 审计记录即可 |
| “模板 / 低代码” | 小红书本身**没有**做模板或低代码，它押的是“AI 帮你写代码 + 严格规范”。AiTab 也不必在 v3.0 做模板编辑器（P9 VibeSDK 已经是后续的 AI 创作方向） |

### 3.3 在 Cloudflare 上怎么落地

| 需要 | 做法 | 依据（developers.cloudflare.com） |
|---|---|---|
| 存包 | 包 zip 和解出的文件放 R2 私有桶；创作者上传走服务端签发的预签名 PUT 地址（P5 已实现）。预签名地址只能用 R2 的 S3 接口域名，不能用自定义域名；有效期 1 秒到 7 天 | https://developers.cloudflare.com/r2/api/s3/presigned-urls/ |
| 运行时安全头 | 运行域由 Worker 从 R2 读文件返回，**在 Worker 代码里加 CSP、`frame-ancestors`、`X-Content-Type-Options`**。文档明确：开了 `run_worker_first` 或由 Worker 生成的响应，`_headers` 文件不生效，要在 Worker 里自己加 | https://developers.cloudflare.com/workers/static-assets/headers/ |
| 应用隔离 | 独立运行域 + 每应用子域名 + iframe sandbox（浏览器标准机制，不依赖特定 Cloudflare 产品）；运行域与平台只走 postMessage 桥（`API_SDK.md` 1.1 已规定） | — |
| 以后有后端代码的创作者应用 | 两个选项：**Dynamic Workers**（运行时加载不受信任代码，可用 `globalOutbound: null` 完全断网、只给指定 bindings、`limits` 限 CPU 和子请求数）；或方案原定的 **Workers for Platforms**（每个客户一个隔离 Worker、可设每客户 CPU/子请求上限）。两者都是后续版本，v3.0 不开通 | https://developers.cloudflare.com/dynamic-workers/ 、https://developers.cloudflare.com/dynamic-workers/usage/egress-control/ 、https://developers.cloudflare.com/dynamic-workers/usage/limits/ 、https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/ |
| 云存档 / 排行榜 | 用现有 HD-HL PostgreSQL（Hyperdrive 直连配置）建表，按 (user, app) 隔离；不引入新产品 | 沿用方案 |
| AI 文本 | 应用经桥 → 平台 Worker → AI 供应商；额度走 P7 已实现的 AI 预算 | 沿用方案（G09 后） |

价格、额度本报告不写，需要时以 Cloudflare 控制台和官方定价页为准。

---

## 四、可以直接交给 omp 的指令

```
你在 D:\opt\aitab-Cloudflare 工作，遵守 AGENTS.md 和 docs/platform-plan-v3/OMP_RULES.md。
参考：docs/platform-plan-v3/REVIEW-NOTES.md，以及本目录 PROGRESS-AND-MINITOOL.md 的结论（下面已列要点）。
原版前端在 D:\opt\ddlitab，只读，禁止修改、禁止在那里构建或提交。

第一步：只读。不要改任何文件。输出一份修改提案，逐条写：要改的文件、改前/改后要点、影响的验收项、需要跑的检查。然后停下等我确认。

提案需覆盖以下内容，批次顺序为 A → B → C → D → E。

A. 工程卫生
 1. 初始化 Git 仓库（.gitignore 已有，确认 runtime/、artifacts/、node_modules、.dev.vars、*.pem 不入库），首个提交只包含当前状态。
 2. source/workers/wrangler.jsonc 与 runtime/workers/wrangler.local.jsonc：去掉 d1_databases，改为 HYPERDRIVE_CACHED / HYPERDRIVE_DIRECT 两个绑定（id 用占位符，本地继续用 DATABASE_URL_* 兜底）；R2 桶名改为 P1_CLOUD_AUTH.md 第 1 节的 aitab-<env>-public / aitab-<env>-private；删除源码里的 account_id（真实值只放 runtime/）；本地配置去掉 ai.remote=true。tools/deploy-imgbed-cloud.mjs 里写死的账号 ID 同样移出。
 3. source/workers/src/pg/router.mjs 的 jsonPublic()：API 响应一律 Cache-Control: no-store，删除 public/max-age/s-maxage。
 4. 列出 source/makers/ 和 source/webos/ddli-lite 里 EdgeOne Makers、Caddy、systemd、makers-config 等非 Cloudflare 部署残留，给出处理建议（删除或移到只读参考），不要自行搬动。
 5. 统一测试入口：说明 source/workers/tests 旧测试与 tools/p*-acceptance.mjs 如何合并到一个命令。

B. 前端迁移（本工程内改，不碰 D:\opt\ddlitab）
 源目录（只读）：D:\opt\ddlitab\source\
 目标目录：D:\opt\aitab-Cloudflare\source\，沿用现有布局，不要另起一套目录。

 源结构（只读盘点结论，提案里复核）：
  - 桌面：source/vendor/itab-2.3.31（iTab 2.3.31 原版静态资源）+ source/webos/ddli-lite/src/browser（普通 JS 适配模块，入口如 startup.mjs、native-bridge.mjs、app-center-*.mjs、reader-*.mjs、gallery-*.mjs）。构建走现有 tools（如 build-workers.mjs 从 vendor 组装），不是 Vue 重写。
  - 管理后台：source/admin，Vue 3 + Vite + Ant Design Vue（Vben Admin 5.x），pnpm 11 + turbo，入口 source/admin/apps/web-antd。
  - 阅读器 LightRead：source/apps/lightread，Vue 3 + Vite + TypeScript。
  - 相册 Memora：source/apps/memora，Go 后端 + Nuxt（Vue）前端（memora/web）。
  - 另有 source/apps/imgbed、source/apps/duo-photos。
  - 旧接口主要在：桌面 browser 调 /dtab/auth/*、/dtab/sync、/dtab/desktop、/dtab/app-center/*、/dtab/reader/books、/dtab/notes、/dtab/history、/dtab/gallery 等；管理后台调 /dtab/admin/* 与 /dtab/auth/*；LightRead 调 /dtab/auth/session、/dtab/reader/books、/ddli-ai/v1/*；Memora 调 /dtab/auth/session、/dtab/gallery。

 目标落点：
  - 桌面适配：source/webos/ddli-lite/src/browser（已存在）
  - 原版静态资源：source/vendor/itab-2.3.31（已存在）
  - 管理后台：source/admin（已存在）
  - 阅读器 / 相册 / 图床：source/apps/lightread、memora、imgbed（已存在）
  - 创作者门户：新建 source/creator/（方案 PROJECT_STRUCTURE.md 已预留；两边目前都没有这个目录）

 注意：P1 已按同路径拷过一遍，上述已存在树的文件数与原版一致。复制时只补缺失文件，禁止覆盖本工程已改过的文件（P1-11 文案清理、ddli-lite 027 号起的新迁移、workers 的 P2–P8 代码等）。不复制 node_modules、runtime、artifacts、密钥和数据库。

 本批再拆成小批，每小批先只读提案、等确认再改：
  B1 对齐复制：对照原版补齐缺失文件，列出将跳过（已改过）的文件清单，新建空的 source/creator/ 骨架。
  B2 接口切换：把上面列出的旧 /dtab/*、/ddli-ai/v1/* 调用切到 P2–P8 的 /api/v1 新接口；兼容层若仍需保留旧路径，写明哪些调用已切、哪些暂时走兼容，不要双写业务规则。
  B3 补齐挂着的前端验收：
     - P4：持续使用、手机全屏、胶囊避让、保存退出、原生体验（5 项）
     - P5：浏览器侧 10 项（状态分离、缓存中断、其他设备、账号保护、冲突与幂等、更新保护、空间恢复、离线启动、SW 边界；真机 P5-10 若无设备则保持 deferred 并写明）
     - P6：阅读器界面、标准相册界面
     - P8：创作者上传界面（进度、重试、包信息；无解释性文案）
  B4 按 UI 文案硬规则逐页检查：只放完成操作必需的标题、字段、按钮和真实状态；不放解释性段落、功能介绍、技术细节、开发提示或重复帮助文字。失败原因、恢复操作、影响数据/资金/权限的必要说明不得省略。

 每小批完成后运行对应前端构建和验收：
  - 桌面/装配：按 records/P1_BUILD.md 的构建命令，以及 node tools/check-layout.mjs
  - 管理后台：既有 tools/build-admin.ps1 或 source/admin 的 pnpm build / typecheck
  - LightRead：既有 tools/build-lightread.mjs 或该包 npm 构建
  - Memora：既有 tools/build-memora-web.mjs 或 memora/web 的构建
  - 相关验收：按改动范围跑 tools/p4-acceptance.mjs、p5-acceptance.mjs、p6-acceptance.mjs、p8-acceptance.mjs，以及受影响的前端测试
  - 文档：cd docs/platform-plan-v3 && python checks/validate_docs.py --schema
  - 同步更新 PROGRESS.md 与对应 P*_REPORT.md 中本批实际完成的验收项

C. 文档一致性（只改事实，不加解释性或提示性段落）
 1. PROGRESS.md：开头“八个服务端阶段全部完成”改为与表格一致；删掉过时的“本轮文档工作”段落；P1-09 状态与 records/GATES.md 的 G05 对齐；写明前端原版是 D:\opt\ddlitab（只读），在本工程内迁移。
 2. records/P8_REPORT.md 第 1 节与 PROGRESS.md、steps/P8.md 对齐（B 批完成上传界面后再改对应项状态，未完成前保持 deferred）。
 3. records/GATES.md 的 G01 更新为当前实际状态。
 4. 阶段报告里“主前端仓不在本工程内”的说法改为上述迁移口径。

D. 运行沙箱（P8 收尾）
> 已作废（2026-11-27）：以 CREATOR_PUBLISHING.md（v3.1）与 PROGRESS.md 为准，原因：运行沙箱改按 CREATOR-REWRITE-OMP.md 的 F3 执行。
 1. 运行域按“每个应用一个子域名”设计，写入 DOMAINS_ROUTING.md 和 examples/domains.json 的结构（域名本身等 G07 选定，不要编造）。
 2. 运行域返回应用文件时由 Worker 加 CSP：默认 default-src 'self'; connect-src 'none'; frame-ancestors 只允许宿主源；允许 'wasm-unsafe-eval'，不允许 'unsafe-eval' 和内联脚本；按 manifest permissions 放开桥通道。补对应验收向量。
 3. 包校验增加：文件类型白名单、禁止内联 <script> 与 on* 行内事件、assets/ 目录约定。

E. 创作者中心借鉴与应用类型（写进 CREATOR_PUBLISHING.md、API_SDK.md、DATABASE_MODEL.md、steps/P8.md 及相关 schema；后续项写进新的后续版本阶段，不进 v3.0 验收）
> 已作废（2026-11-27）：以 CREATOR_PUBLISHING.md（v3.1）与 PROGRESS.md 为准，原因：创作者中心范围和批次改按 CREATOR-REWRITE-OMP.md 的 F1–F9 执行。
 MVP 应用只有一种：上传 zip 网页包，在网页端沙箱里运行。界面和审核流程都不出现类型选择。
 数据表给应用增加 type 字段，默认值 zip，仅作为以后扩展的预留；MVP 不根据该字段分叉逻辑，也不在前端展示。
 后续版本各记一句即可，不展开设计：外链应用（填写 Vercel 等平台网址）以后再做；下载应用等有本地客户端后再做。
 MVP 借鉴：
  - 包规范清单（创作者可读的一页）；
  - 可下载的“AiTab 包规范 Skill”：SKILL.md + 本地校验脚本，校验规则直接复用 source/workers/src/packages/zip.mjs 与 inspect.mjs，保证本地与服务端一致；
  - 创作者上传页提供“复制 AI 改写口令”；
  - 预览票据生成二维码用于真机预览；
  - SDK 调用约定：能力探测、统一错误码、未列出即不支持、失败不降级不伪造成功；
  - 审核清单加入“首屏可交互”“游戏首关可玩”两项。
 后续：应用本地缓存与云存档（按 user×app 隔离，限单条大小与批量条数）、服务端校验排行榜、平台托管 AI 文本（G09 后）、Agent 上传令牌（G06 后）、赞赏（G08 后）、assets 大资源外移到 R2、含后端应用用 Dynamic Workers 或 Workers for Platforms 的评估。
 不采纳并写入决策：一刀切禁网、禁 WebAssembly、禁 iframe、Chrome 61 兼容基线、原生硬件 API 封装、模板/低代码编辑器。

规则：
- 不创建或修改任何 Cloudflare 资源、DNS、HD-HL 配置；不开通付费服务。
- 不修改 D:\opt\ddlitab 里的任何文件。
- 前端文案只保留必要的标题、字段、按钮和真实状态。
- 文档不写风险提示、合规提示类段落。
- 不把任何密钥、Token、账号 ID 写进源码、文档、样例或日志。

确认后分批执行：A → B（B1→B2→B3→B4）→ C → D → E。
每批完成后运行该批列出的检查；B 批还要跑对应前端构建。
每批汇报：改了哪些文件、检查结果、失败项。失败先修复再进入下一批。
```
