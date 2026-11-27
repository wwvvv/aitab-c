# 创作者中心改写：受影响文件清单 + 交给 omp 的指令

版本：与 CREATOR_PUBLISHING.v3.1.md 配套 · 2026-11-27（新加坡时间，UTC+8）
原则：创作者中心完全照搬小红书小工具的做法（规范见 `CREATOR_PUBLISHING.v3.1.md`，小红书原文副本见 `xhs-minitool-doc-20261127.txt`）。应用没有自己的后端，云存储、排行榜、AI 文本、本地缓存、赞赏接口都由平台通过 `window.aitab` 提供，与 `window.xhs` 一一对应。开源应用由 Aco 自己用 AI 改造成符合规范的 zip 包，走同一套上架流程，没有托管应用路线。
这份文件**替代** `PROGRESS-AND-MINITOOL.md` 第四节里原来的 **E 批**（以及与运行域重叠的 **D 批**）。A 批工程卫生、B 批前端迁移、C 批文档事实校对仍按原报告执行；D/E 的内容改由下面的批次完成。执行顺序见 `OMP-EXECUTION-ORDER.md`（本文件的 F 批对应其中的 S6）。

规范正文：`CREATOR_PUBLISHING.v3.1.md`（确认后改名为 `CREATOR_PUBLISHING.md` 覆盖旧文）。

---

## 一、跟原项目怎么接上（改造切入点，写进实施提案）

原版前端在 `D:\opt\ddlitab`（只读）。本工程对应文件在 `D:\opt\aitab-Cloudflare\source\webos\ddli-lite\`（P1 已按同路径拷过；B 批迁移时只补缺失、不覆盖已改文件）。不要新写一套“打开应用窗口”的逻辑，只在现有路径上加 `kind:'zip'`。

| 切入点 | 文件 | 现状（只读核对过） | 要做的改动 |
|---|---|---|---|
| 判定如何打开 | `src/external-iframe-components.mjs` 的 `resolveAppFrame`（约 23–28 行）：本地安全路径 → `kind:'local'`；精确命中 HTTPS 白名单 → `kind:'external'` | 没有 zip | 在 `local` 与 `external` 之间加：源是 `https://app.aitab.de` 且路径为 `/<appId>/<version>/…` 或 `/preview/<previewSession>/…` → `{kind:'zip',src}`。其它地址仍按原逻辑。同步改同等 SQL 谓词（若仍使用）和测试 `tests/external-iframe-components.test.mjs` |
| 画出窗口 | `src/browser/restored-tool-frame.mjs` 第 9–14 行：`external` 才加 `sandbox="allow-scripts allow-forms"` 和 `referrerpolicy=no-referrer`；`local` 无 sandbox | 没有 zip 分支 | `kind==='zip'`：`sandbox` 恰为 `allow-scripts`、`referrerpolicy=no-referrer`，不加 `allow`，**不加 `allow-same-origin`、`allow-forms`**。`external` 分支先不动。相关断言在 `tests/app-center.test.mjs`（现约第 35 行只测了 external） |
| 登录门 | `src/browser/app-login-gate.mjs`、`app-login-logic.mjs`：有 `iframeSrc` 就视为窗口应用；`resolveAppFrame` 失败则失效；需要登录的先拦住 | 已能拦 iframe 应用 | **继续沿用**。务必让 `resolveAppFrame` 认得 zip 地址，免得被判“应用失效”。`readCookieSession` 里的 `/dtab/auth/session` 随 B 批切到新接口。测试：`tests/app-login-gate.test.mjs` |
| 打开链接 | `src/browser/web-compat.js` 第 20 行：`openUrl` 只允许 http/https，然后 `window.open` | 这是桌面自己的兼容层，不是给 zip 应用用的 | **不改。** zip 应用没有打开外链的 SDK 方法（xhs §4.2 禁止跳站外）；宿主不得把 zip 的 postMessage 转到这里的 `window.open` |
| 装配补丁 | `src/itab-2331-restored-tool-frames.mjs` 等把上述组件打进 iTab 原版包 | 已接 login gate 与 iframeSrc | 改完后重跑相关装配测试，确认 zip 窗口仍走同一条宿主路径 |

补充约定：
- 宿主根据目录已发布指针或预览会话**自己拼**运行地址，再交给 `resolveAppFrame` 校验；不要信任桌面记录里未经校验的 `iframeSrc`。
- `catalog_apps.kind`（app/game）、`catalog_apps.type`（zip）、`resolveAppFrame().kind`（local/external/zip）是三套字段，文档和代码都不要混用。
## 二、受影响文件清单（确认后由 omp 改，本清单本身先只读对照）

路径均相对 `docs/platform-plan-v3/`，除非写明仓库其它位置。行号按 2026-11-27 方案副本，实施时以当时文件为准，按标题定位。

### 2.1 规范与决策（必须改）

| 文件 | 位置 | 改什么 |
|---|---|---|
| `CREATOR_PUBLISHING.md` | 全文 | 用 `CREATOR_PUBLISHING.v3.1.md` 覆盖。旧文以 `creator.aitab.de`、Engine Adapter、商品/收益、Workers for Platforms 为主，与 v3.1 不符 |
| `decisions.json` | D08（约 56–58 行） | 改为：创作者后台在 `web.aitab.de/creator`，沿用主站登录，不单独域名、不单独 Worker、不单独 OIDC client |
| `decisions.json` | D35（约 247 行） | 改为：第三方 zip 在 `https://app.aitab.de/<appId>/<version>/` 运行，只在桌面 iframe 窗口打开；可新增一条决策：MVP 应用类型只启用 zip，`type` 字段预留；不提供“在新标签页打开” |
| `FINAL_DECISIONS.md` | §D08 第 47–49 行；域名表第 188–196 行；D35 第 157 行 | 与上同步。域名表删除 `creator.aitab.de` 一行，改为 `web.aitab.de/creator` 路径；`APP_RUNTIME_DOMAIN` 填入 `https://app.aitab.de`（G07 运行域就定这个；DNS/TLS 实际开通仍走 G07，不在文档里假装已经解析） |
| `DOMAINS_ROUTING.md` | 路由表第 9–17 行；第 39 行“网站/Creator作为独立client”；第 47–53 行入口说明 | 删 `creator.aitab.de` 两行，在 `web.aitab.de` 增加 `/creator/*`（创作者后台，主站会话）。运行域改为固定 `app.aitab.de`，路径 `/<appId>/<version>/*`、`/preview/<previewSession>/*`、`/__aitab/sdk.v1.js`。第 39 行改为 Creator 不是独立 client。官网路径 `/creator/{creatorId}`（公开创作者页）保留，注意不要和后台路径混淆：公开页在 `aitab.de`，后台在 `web.aitab.de/creator` |
| `examples/domains.json` | `origins.creator`（第 7 行）；`runtimeDomain`（第 13–14 行） | `origins` 只保留 website/web/admin 三个；可另加 `creatorPath: "https://web.aitab.de/creator"`。`runtimeDomain` 改为 `"https://app.aitab.de"`，配置键可保留或改为说明“已选定主机名” |
| `checks/validate_docs.py` | 第 128、150 行验收项数 144；第 179–182 行固定域名；第 190–192 行“运行域必须仍为空”；第 185–188 行过时域名列表 | 项数改为 **176**（144 − 11 个旧 P8 + 43 个新 P8）。固定域名去掉 `creator.aitab.de`。运行域检查改为：必须等于 `https://app.aitab.de`。把 `creator.aitab.de` 加进过时域名列表（旧方案引用必须清零）。改完重跑并更新 `DOCUMENT_CHECK.json`、`CHECKSUMS.sha256` |
| `ARCHITECTURE.md` | 第 16–22 行示意图（含 `creator.aitab.de`）；第 31 行首期部署 `aitab-creator`；第 74 行 Dynamic Workers | 示意图改为三入口 + `app.aitab.de`。首期部署去掉 `aitab-creator`，创作者页由主站 Worker 提供（`source/admin` monorepo 里单独构建的 creator 应用）。Dynamic Workers / Workers for Platforms 明确为后续，不在 v3.0 开通 |
| `README.md` | 域名表第 15–36 行附近 | 同上：Creator 改为路径；运行域写 `app.aitab.de` |
| `OMP_START.md` | 第 19、25 行 | Creator 改为 `web.aitab.de/creator`；运行域写已选定的 `app.aitab.de`，G07 表示该域的证书与路由实际开通（域名与路径不再另选） |
| `IDENTITY_SECURITY.md` | 第 7、11 行（WebOS、Creator 与各应用）；第 49–51 行运行隔离；第 103–108 行 §8.4 Cookie 隔离验收 | Creator 不再是独立 Origin / 独立 client，而是 `web.aitab.de/creator` 的权限位（主站会话，不是管理员会话）。§8.4 与新验收 P8-30：`web.aitab.de`、`open.aitab.de` 会话 Cookie 必须 host-only，禁止 `Domain=.aitab.de`，建议 `__Host-` 前缀；从 `app.aitab.de` 发出的请求不能带上主站或管理后台会话。另补：直接访问运行地址（`Sec-Fetch-Dest` 不是 `iframe`）须 302 到 `web.aitab.de`；iframe `sandbox` 不含 `allow-same-origin`；不透明源；跨域消息校验 `event.source` + `event.origin==="null"` + `frameToken`。 |
| `API_SDK.md` | 第 17 行 CORS 白名单含 `creator.aitab.de`；第 25 行运行域；§SDK 相关段落 | 用户 API 白名单只留 `aitab.de`、`web.aitab.de`。写明运行域静态文件允许 `Access-Control-Allow-Origin: *`（无凭证）是例外，不计入 P2-15 的“通配 0 命中”。补 `/api/v1/creator/*`、`/api/v1/runtime/*` 与 `window.aitab` 能力表（与 xhs `window.xhs` 一一对应），对上 v3.1 第 9、10、12 节 |
| `DATABASE_MODEL.md` | `catalog_apps`、`catalog_releases`、projects/engine | 增加 `catalog_apps.type` 默认 `zip`；`catalog_releases.nickname_auth`；新表 `rt_cloud_records`、`rt_leaderboard_scores`、`rt_ai_usage`、`app_capability_grants`（v3.1 第 11 节）；`release_reviews.checklist`；预览会话哈希字段；`display` 去掉 `page`/`tab`（先查现有行）。`creator_projects.engine` 保留但 MVP 不写入（O7） |
| `acceptance.json` / `ACCEPTANCE.md` / `steps/P8.md` | P8-01–P8-11（及 P8-11）；P8 阶段标题与交付物 | 按 v3.1 第 13 节换成 P8-01–P8-43，文案三处必须一致。旧 11 项删除或改号，不要两套并存。P8-25 初始 `deferred`（需真机），其余新项初始 `pending`（已有服务端证据的项等重跑后再标 passed） |
| `acceptance.json` 等 | **P13-02**（acceptance.json 约 1120 行，ACCEPTANCE.md 第 215 行，steps/P13.md 第 36、67 行） | “四入口”改为“三入口”：官网、WebOS（含 `/creator`）、open 后台；运行域 `app.aitab.de` 的 TLS 可单列或并入此项，但 Creator 不再单独算一个入口 |
| `acceptance.json` 等 | **P2-15**（ACCEPTANCE.md 第 61 行，steps/P2.md 第 49 行） | CORS 白名单去掉 `creator.aitab.de`。该项此前已 passed，改文案后必须重跑 `tools/p2-acceptance.mjs`（或等价），通过再保持 passed 并更新 `records/P2_REPORT.md` 第 273 行附近的用例 |
| `stages.json` | P8（约 196–215 行） | 标题和 deliverables 改为：`web.aitab.de/creator` 四页、zip 包规范/校验、审核发布、桌面 `kind:'zip'` 窗口运行。停止条件仍含 G07（证书与路由未开通则运行域验收推迟） |
| `TRACEABILITY.md` | D08/D13/D15/D26/D35/D42 行 | 映射改到新 CREATOR_PUBLISHING 与 `app.aitab.de` / `/creator` |
| `PRODUCT_SCOPE.md` | 第 9 行创作者路径 | 去掉独立创作者域名；MVP 路径改为上传 zip → 预览 → 审核 → 上架 → 桌面窗口运行 |
| `RUNTIME_CAPABILITIES.md` | 第 41 行 window/page/tab/fullscreen；第 57 行 SDK | MVP zip 的 display 只保留 `window`/`fullscreen`/`viewport-fullscreen`，去掉 `page`/`tab`。SDK 改为 `window.aitab` + postMessage，能力以 v3.1 第 9 节对照表为准；CSP 以第 8.1 节为准（`connect-src 'none'`） |
| `TEST_RELEASE.md` | 第 34 行的运行方式列表（含“独立tab”） | 去掉“独立 tab”作为 zip 应用的运行方式；保留多 tab 浏览测试（第 19 行的“多tab”是浏览器测试维度，可留） |
| `records/GATES.md` | G07 | 门禁含义改为：`app.aitab.de` 的 DNS、Universal SSL、Worker 路由实际开通。G07 运行域就定 `app.aitab.de`，路径 `/<appId>/<version>/`，不再另选域名 |
| `CHANGELOG.md` | 增一条 | 记录本次方案修订（v3.1 创作者中心、三入口、运行域路径） |

### 2.2 建议同步（避免残留旧说法）

| 文件 | 位置 | 改什么 |
|---|---|---|
| `CLOUDFLARE_VPS_OPS.md` | 第 12–13 行 | 保持“v3.0 不开通 Containers / Workers for Platforms”；补一句运行域是路径路由、不是每应用一个子域 |
| `UI_FRONTEND_REUSE.md` | 创作者门户、Studio 表述 | 创作者四页按 v3.1 第 5 节；Studio/VibeSDK/OpenGame 仍标后续。文案硬规则不变 |
| `PROJECT_STRUCTURE.md` | 第 21 行 `source/creator/` 及 `source/admin` 布局 | 不要单独建顶层 `source/creator/`。创作者前端是 `source/admin` monorepo（pnpm + turbo，Vben + Ant Design Vue）里新增的 creator 应用（建议 `source/admin/apps/creator`），与管理后台共用组件包、单独构建，`base` 为 `/creator/`，由主站 Worker 挂到 `web.aitab.de/creator` |
| `source/admin` 的 workspace 配置（`pnpm-workspace.yaml`、turbo、现有 `apps/web-antd`） | 随 F5 改代码时处理 | 登记新 app、共享包依赖和单独构建命令；不要把 creator 打进管理后台那份包，也不要挂到 `open.aitab.de` |
| `INTEGRATIONS.md` | Engine Adapter / 导入 | 标明 P9+ ；P8 不依赖引擎 |
| `CATALOG_INVITATIONS.md` | 若出现运行方式/域名 | 对齐“只在 iframe 窗口打开” |
| `examples/app-manifest.web-app.json`、`app-manifest.web-game.json`、`app-manifest.schema.json` | permissions、devices.display | 与 v3.1 第 2.2 节对齐：`permissions` 不再使用（缺省或空数组）；display 去掉 page/tab |
| `examples/wrangler.*.jsonc`、`examples/runtime-resolver-cases.json` | 若仍假设独立 creator 域或每应用子域 | 改成 `app.aitab.de/<appId>/<version>/` 路径 |
| `steps/P2.md`、`records/P2_REPORT.md` | P2-15 用例 | 见上，去掉 creator 域 |
| `PROGRESS.md`、`records/P8_REPORT.md` | P8 表述、上传界面、运行域 | 与 C 批一起改事实，不预标 passed |
| `DOCUMENT_CHECK.json`、`CHECKSUMS.sha256` | 全部相关校验与哈希 | 改文档后重跑 `python checks/validate_docs.py --schema` 再生成 |

### 2.3 代码与测试（确认方案后改；此处只列，不先改）

| 文件 | 改什么 |
|---|---|
| `source/workers/src/pg/runtime.mjs` 约 85 行 `framePolicy` | 去掉 `allow-same-origin`、`allow-forms`、`allow-downloads`、`allow-popups`，只剩 `allow-scripts`，与 v3.1 §8.3 一致 |
| `source/workers/src/pg/publication.mjs` 约 804–805 行预览 `sandbox` | 改为 `allow-scripts`（不加 forms/popups） |
| `source/workers/src/packages/inspect.mjs` | `DISPLAYS` 去掉 `page`/`tab`；`permissions` 非空拒绝（`PERMISSIONS_NOT_USED`）；新增 12 种文件类型白名单与“恰好一个 `.html`”、内联脚本/`on*`/`javascript:` 扫描、`__aitab/` 路径拒绝；`fetch(` 等字样出提示；外链扫描的 SVG 命名空间误报按 O3 |
| `source/workers/src/packages/zip.mjs` | 上限沿用（O1）；可导出给本地 `aitab-check.mjs` 打包 |
| `source/workers/src/pg/router.mjs`、`src/security/cors.mjs` | CORS 去掉 `creator.aitab.de`；新增 `/api/v1/creator/*`；API 一律 `Cache-Control: no-store` |
| 新迁移（不改已有 028/035） | `catalog_apps.type`、`checklist`、预览会话哈希、`display` 约束 |
| 运行域 Worker（可与主 Worker 同仓分路由） | `app.aitab.de` 读 R2、强制 v3.1 §8.1 CSP（`connect-src 'none'`）、`Sec-Fetch-Dest` 判断、HTMLRewriter 注入 SDK |
| 宿主侧 SDK 桥（桌面窗口宿主页，本工程 `source/webos/ddli-lite` 内） | `postMessage` 校验、本地缓存（宿主 IndexedDB，用户×应用）、`getLaunchOptions`、`getWindowInfo`、把云存储/排行榜/AI 调用转到 `/api/v1/runtime/*` |
| `source/workers/src/pg/` 新增运行时服务模块 | `/api/v1/runtime/cloud/*`、`rank/*`、`ai/generate`；限频、授权/加白、北京时间周期工具、内容大小与批量校验 |
| `source/workers/src/pg/router.mjs` 增路由 | `/api/v1/admin/apps/:appId/capabilities`（open 后台加白）、`PUT /creator/releases/:releaseId` 的 `nicknameAuth` |
| 新迁移（运行时表） | `rt_cloud_records`、`rt_leaderboard_scores`、`rt_ai_usage`、`app_capability_grants`、`catalog_releases.nickname_auth`（v3.1 第 11 节） |
| `wrangler` 本地配置 | `ratelimits` 绑定占位（只写配置，不创建资源）；Durable Objects 不开（O13） |
| 桌面切入点（第一节那些文件） | `resolveAppFrame` / `restored-tool-frame` / 登录门 / 测试 |
| `tools/p4-run-origin.mjs`、`tools/p8-acceptance.mjs` 及新建 P8-14–P8-43 向量 | 按新验收重写/补齐 |
| `source/workers/tests/` | 随 A 批统一入口时一并纳入 |

不改：Cloudflare 资源、DNS、HD-HL、付费开通、`D:\opt\ddlitab`。
---

## 三、可以直接交给 omp 的指令

```
你在 D:\opt\aitab-Cloudflare 工作，遵守 AGENTS.md 和 docs/platform-plan-v3/OMP_RULES.md。
参考：docs/platform-plan-v3/CREATOR_PUBLISHING.v3.1.md、docs/platform-plan-v3/CREATOR-REWRITE-OMP.md、docs/platform-plan-v3/xhs-minitool-doc-20261127.txt（小红书原文，数值以它为准；文档里没有的值标待定，不要自己编）。
原版前端在 D:\opt\ddlitab，只读，禁止修改、禁止在那里构建或提交。

本指令替代 PROGRESS-AND-MINITOOL.md 里原来的 D 批和 E 批。
A 批（工程卫生）、B 批（前端迁移）、C 批（文档事实校对）仍按 PROGRESS-AND-MINITOOL.md 第四节执行，并且建议先做完 A、再做 B 的桌面相关小批（至少 B1/B2 里会碰到下面这些文件），再进入本指令的批次。
若 B 批还没把桌面文件接到本工程，本指令涉及的桌面改动一律先只读提案，等 B 批就绪再改代码。

第一步：只读。不要改任何文件。输出一份修改提案，逐条写：要改的文件、改前/改后要点、影响的验收项、需要跑的检查。然后停下等我确认。
提案必须先对照 CREATOR-REWRITE-OMP.md 第一节的原项目切入点，列出将改和明确不改的桌面文件。

确认后按 F1 → F2 → F3 → F4 → F5 → F6 → F7 → F8 → F9 分批执行（不要一次改完）。每批都是：先只读出本批方案等确认 → 再改 → 跑本批的构建和测试 → 汇报“改了哪些文件、检查结果、失败项、本批验收项状态”。失败先修复再进入下一批。

F1. 方案文档（只改事实，不加解释性或提示性段落）
 1. 将 CREATOR_PUBLISHING.v3.1.md 覆盖为 CREATOR_PUBLISHING.md（保留 v3.1 文件作对照或按仓库习惯归档）。
 2. 按 CREATOR-REWRITE-OMP.md 第二节清单，改 decisions.json、FINAL_DECISIONS.md、DOMAINS_ROUTING.md、examples/domains.json、ARCHITECTURE.md、README.md、OMP_START.md、IDENTITY_SECURITY.md、API_SDK.md、DATABASE_MODEL.md、PRODUCT_SCOPE.md、RUNTIME_CAPABILITIES.md、TEST_RELEASE.md、TRACEABILITY.md、stages.json、GATES.md（G07）、CHANGELOG.md，以及清单 2.2 中仍出现旧域名或旧运行方式的文件。
 3. 验收项：acceptance.json、ACCEPTANCE.md、steps/P8.md 换成 v3.1 第 13 节的 P8-01–P8-43，三处文案一致；P13-02 改为三入口；P2-15 白名单去掉 creator.aitab.de。
 4. 同步 checks/validate_docs.py：验收项数 176；固定域名三入口；运行域必须是 https://app.aitab.de；creator.aitab.de 列入过时域名并清零文档引用。
 5. 跑：cd docs/platform-plan-v3 && python checks/validate_docs.py --schema
    通过后更新 DOCUMENT_CHECK.json 与 CHECKSUMS.sha256。
 6. 文档以新规范为准：PROGRESS.md 作为唯一进度文档；records/P8_REPORT.md、GATES.md 以及其它与新规范不符的过时内容标“已作废”并指向新文档。
 本批不要改业务代码。
 本批验收：validate_docs 通过；P8 三处文案一致；旧域名与旧 P8 项引用为 0。

F2. 包规范、库表、发布 API（服务端）
 1. inspect.mjs / zip.mjs：按 v3.1 第 2、3 节：12 种文件类型白名单、恰好一个 .html、permissions 非空拒绝（PERMISSIONS_NOT_USED）、display 去掉 page/tab、禁内联脚本与 on* / javascript:、禁 __aitab/ 路径、fetch( 等字样提示；打出零依赖的 aitab-check.mjs。
 2. 新迁移（不改已有迁移文件）：catalog_apps.type 默认 zip；catalog_releases.nickname_auth；release_reviews.checklist；预览会话哈希；display 约束去掉 page/tab（先查出现有行）。
 3. 创作者 API 与预览兑换按 v3.1 第 7、12 节补齐（含 PUT /creator/releases/:releaseId 的 nicknameAuth）；CORS 去掉 creator.aitab.de；API 响应 no-store。
 4. publication.mjs / runtime.mjs 的 framePolicy 只剩 allow-scripts，与 §8.3 对齐。
 5. 跑包校验与发布相关验收（tools/p8-acceptance.mjs 中已有服务端项，按新 ID 更新断言）。同一批好包/坏包比对 aitab-check.mjs 与服务端结论。
 本批验收：P8-02、P8-03、P8-04、P8-05、P8-07、P8-08、P8-11、P8-13（服务端部分）。

F3. 运行域 Worker（只写代码和本地配置，不创建云资源、不改 DNS）
 1. 实现 app.aitab.de 路径路由：/:appId/:version/*、/preview/:previewSession/*、/__aitab/sdk.v1.js。
 2. 强制 v3.1 §8.1 响应头（connect-src 'none'、无 unsafe-eval、无 wasm-unsafe-eval、worker-src 'none'）；Sec-Fetch-Dest 不是 iframe 的文档请求 302 到 web.aitab.de，并带 Vary。
 3. HTMLRewriter 注入 SDK 占位（只含握手与 window.aitab 骨架，能力在 F6 填）。
 4. wrangler 本地路由与占位绑定可写，但不要执行会创建 Cloudflare 资源、DNS 或付费服务的命令。
 5. 跑 P8-14、P8-15、P8-16、P8-18、P8-29 里能在本地完成的向量（可用 tools/p4-run-origin.mjs 一类本地源改造）。P8-29 还要检查 web.aitab.de 与 open.aitab.de 下发的会话 Cookie 是 host-only（无 Domain=.aitab.de），并从 app.aitab.de 发起请求确认带不上主站或管理后台会话。建议会话 Cookie 使用 __Host- 前缀。
 本批验收：P8-14、P8-15、P8-16、P8-18、P8-29。

F4. 桌面窗口路径（本工程内改，不碰 D:\opt\ddlitab）
 改造切入点就是 CREATOR-REWRITE-OMP.md 第一节，不要另起窗口实现：
  - 扩展 resolveAppFrame，新增 kind:'zip'；非法运行域地址返回 null。
  - restored-tool-frame.mjs 为 zip 分支设置 sandbox 恰为 allow-scripts、referrerpolicy=no-referrer，不加 allow、allow-forms、allow-same-origin；external 分支保持原样。
  - 登录门继续沿用；zip 地址必须能通过 resolveAppFrame。
  - 宿主自己按目录指针或预览会话拼运行地址。
  - 不要把 zip 消息转到 web-compat.js 的 window.open；web-compat.js 本身不改。
  - 补 tests/external-iframe-components.test.mjs、tests/app-center.test.mjs、tests/app-login-gate.test.mjs。
 跑桌面相关构建（records/P1_BUILD.md、node tools/check-layout.mjs）和上述测试。
 本批验收：P8-26、P8-27、P8-28。

F5. 创作者四页
 1. 在本工程 source/admin monorepo（pnpm + turbo，Vben + Ant Design Vue）里新增一个 creator 应用（建议 source/admin/apps/creator），与管理后台共用组件包，单独构建；Vite base 设为 /creator/。由主站 Worker 把 https://web.aitab.de/creator/ 指到这份前端。沿用主站登录。菜单只有 v3.1 第 5 节那四页。
    不要新建顶层 source/creator/；不要部署到 open.aitab.de；不经过 Access；不使用管理员会话；不建独立二级域名。
 2. Skill 包（含 examples/）、复制 AI 改写口令、预览二维码、页 2 的“用户头像昵称授权”勾选。
 3. open 后台审核清单（8 项，含“首屏可交互”“游戏首关可玩”“平台能力降级”）仍在管理后台，与创作者四页分开。
 4. UI 只放完成操作必需的标题、字段、按钮和真实状态。
 5. 跑 P8-01、P8-06、P8-09、P8-10、P8-12、P8-13、P8-22、P8-23、P8-24。
 6. 更新 PROGRESS.md 的事实状态。
 本批验收：P8-01、P8-06、P8-09、P8-10、P8-12、P8-13、P8-22、P8-23、P8-24。

F6. 宿主侧 SDK（window.aitab 与本地缓存）
 1. /__aitab/sdk.v1.js 填完整：window.aitab = { ready, launchOptions, miniTool, AI }；调用约定（Promise 与 success/fail/complete）、errMsg 格式、本地参数校验（10001 不发请求）、只定义已开放方法；拦截 contextmenu。
 2. 桌面窗口宿主页的 postMessage 桥：来源、origin==="null"、frameToken、版本、方法白名单五项校验；appId 取自宿主记录；握手；握手前调用失败且无 errCode。
 3. 本地缓存：setStorage/getStorage/getStorageInfo/removeStorage/clearStorage，存宿主页 IndexedDB，命名空间 用户×应用；单 key 1 MB、合计 10 MB；key 不存在时 data 为 ""；clearStorage 只清本应用。encrypt 与超额 errCode 按 O20、O21 未定则不实现多余行为，写进提案。
 4. getLaunchOptions、getWindowInfo（取值按 v3.1 §9.6.1 草案）。
 5. 示例包：覆盖版本判断、方法探测、降级的最小应用，供后续批次复用。
 6. sdk.d.ts 与 Skill examples/ 同步。
 本批验收：P8-17、P8-19、P8-20、P8-21、P8-41（getWindowInfo 部分与方法占位）、P8-42（类型与文档）。

F7. 云存储、排行榜与平台服务（Workers + Hyperdrive + HD-HL PostgreSQL）
 前提：测试库连通用的是测试环境；不创建或修改 Cloudflare 资源与 HD-HL 配置；迁移文件只写、在测试库执行。
 1. 新迁移：rt_cloud_records、rt_leaderboard_scores、rt_ai_usage、app_capability_grants（v3.1 第 11 节草案）。
 2. 运行时服务模块与路由：POST /api/v1/runtime/cloud/{add,update,query,remove}、rank/{submit,list,me}，及 /api/v1/admin/apps/:appId/capabilities。响应 no-store；不使用 KV、Cache API、内存缓存存放用户数据、榜单或 API 响应。
 3. 限频：按 <appId>:<接口名> 每接口 150 QPS，超限 429 + errCode 2009，位于鉴权之前；实现先用 Workers Rate Limiting 绑定（只写配置占位）；Durable Objects 不开通，改严格限频前先列清单等确认（O13）。
 4. 授权与加白：排行榜看 catalog_releases.nickname_auth（1005），云存储看 cloud_storage 加白（1006），授权查询失败 2008。
 5. 云存储：批量上限 100（1002）、content ≤ 65536 字节（1003）、逐项 SUCCESS/FAILED/UNKNOWN、非事务、整行覆盖无版本校验、remove 幂等、query 三种模式与游标；用户×应用隔离；创作者与后台接口没有读 rt_cloud_records 的路径。
 6. 排行榜：四榜同事务写入、各周期最高分、同分先到靠前、前 100、getMyRank 四种 status 与 500 名边界、北京时间周期键（Worker 传入 now，可注入时钟）。
 7. 预览会话的处理按 O15 草案；未拍板的值（O10、O12、O14）按草案写成常量并在提案里列出。
 本批验收：P8-30、P8-31、P8-32、P8-33、P8-34、P8-35、P8-36、P8-37、P8-38、P8-40、P8-43，以及 P8-17 中云存储隔离部分。

F8. AI 文本
 1. POST /api/v1/runtime/ai/generate；SDK 的 window.aitab.AI.createModel(name).generateText(...)。
 2. 校验 messages（≤40 条、≤12000 字符）、max_output_tokens（超 2048 收敛）、temperature（0–1.5）；每用户每天 100 次（北京时间日期，按 O10 草案）；request_id；AI_NOT_ALLOWED、AI_QUOTA_EXCEEDED、AI_CONTENT_BLOCKED。
 3. 模型提供方、模型名、内容审核实现未拍板：先用可替换的接口加测试桩实现，不开通付费服务，不把任何密钥写进源码、文档、样例或日志；真实提供方接入前列清单等确认。
 4. 使用 AI 的包不能通过第三方 Agent 上传（该上传通道本身属于后续阶段）。
 本批验收：P8-39。

F9. 闭环与收尾
 1. 一个真实 zip 游戏（含本地缓存、云存储、排行榜调用，可选 AI）：上传→校验→预览→审核→发布→应用中心添加→桌面 iframe 窗口运行；P8-25 无真机则保持 deferred 并写明。
 2. 重跑全部 P8-01–P8-43 与 P2-15，更新 PROGRESS.md 与 records 里的事实状态；已过时的文档标“已作废”。

规则：
- 不创建或修改任何 Cloudflare 资源、DNS、HD-HL 配置；不开通付费服务（含 Durable Objects、模型提供方）；需要时先列清单给 Aco 确认。
- 不修改 D:\opt\ddlitab 里的任何文件。
- 前端文案只保留必要的标题、字段、按钮和真实状态。
- 文档不写风险提示、合规提示类段落。
- 不把任何密钥、Token、账号 ID 写进源码、文档、样例或日志。
- 不开 CORS *（运行域静态文件的 ACAO: * 是规范里写明的例外）；不关 CSRF；不缓存 API 响应与用户数据。
- allow-forms 不加。
- 待定项未拍板前按规范里的草案/建议值实现，并在提案里写明；不要擅自改数字上限；文档里没有的数值不要编。

每批完成后运行该批列出的检查。
每批汇报：改了哪些文件、检查结果、失败项。失败先修复再进入下一批。
```

---

## 四、待 Aco 拍板（规范第 15 节，实施按建议值可先写进提案）

| 编号 | 问题 | 建议 / 状态 |
|---|---|---|
| O1 | 包体积/条目上限是否沿用现值 | 先沿用；要收紧只改 `zip.mjs` 常量 |
| O2 | 文件类型白名单 | **已定**：照搬 xhs 12 种 |
| O3 | SVG 命名空间等误报 | 验收时看是否误报再加白名单 |
| O4 | “首屏可交互”时限 | 只记录实测，不设秒数线 |
| O5 | 包解压写 R2 的时机 | 上传通过校验后解压到预览前缀，发布时复制到正式前缀 |
| O6 | 本地缓存限额 | **已定**：1 MB/key、10 MB 合计 |
| O7 | 停用 `creator_projects` | MVP 不写入，保留表 |
| O8 | zip 的 sandbox 是否保留 `allow-forms` | **已定：不加** |
| O9 | 宿主版本号体系与各 API 最低版本数值 | 实现时定一个整数版本 |
| O10 | AI：模型提供方/模型名、内容审核、每日 100 次口径与重置时点、是否保留加白 | 按草案实现，真实提供方接入前确认 |
| O11 | AI 错误标识放哪个字段 | 草案：`errCode` 字符串 |
| O12 | 云存储细节（加白、collection 限制、总量、limit 上限、排序、update 边界、批量线格式） | 按 v3.1 10.4 草案，写成常量 |
| O13 | 限频：近似还是严格 | 先用 Workers Rate Limiting 绑定；严格要 Durable Objects，确认后才开通 |
| O14 | 排行榜旧周期数据清理 | v3.0 不清理 |
| O15 | 预览会话对云存储/排行榜/AI 次数的处理 | 草案见规范 |
| O16 | alert/confirm 与 `allow-modals` | 先不加 |
| O17 | 摄像头、麦克风、文件选择限制 | v3.0 先关 |
| O18 | Dedicated Worker | v3.0 先关，需实测 |
| O19 | 赞赏与支付 | 后续，全部待定 |
| O20 | `encrypt` 含义 | 先接受参数并要求读写一致 |
| O21 | 本地缓存超额 `errCode` | 待定 |
