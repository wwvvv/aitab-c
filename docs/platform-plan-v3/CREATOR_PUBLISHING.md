# CREATOR_PUBLISHING v3.1 · 创作者中心（zip 网页包）

版本：v3.1 草案 · 取代 v3.0 的 CREATOR_PUBLISHING.md 全文
原则：创作者中心完全照搬小红书小工具的做法：zip 网页包、本地校验脚本、AI 改写口令与 Skill、上传页、真机预览、审核发布、平台注入 SDK；应用不能联网，没有自己的后端，云存储、排行榜、AI 文本、赞赏、本地缓存都由平台通过 `window.aitab` 提供。小红书文档里没有的细节标“待定”，不引入文档之外的新机制。
应用来源：创作者自己开发，或 Aco 把开源应用用 AI 改造成符合本规范的 zip 包后上架；两种来源走同一套上传、校验、审核、发布流程，没有托管应用路线。
对照资料：`xhs-minitool-doc-20261127.txt`（小红书小工具开发者文档副本，最后更新 2026-11-25），正文用 `xhs §x.y` 指其章节。
范围：v3.0 MVP 的 P8。标注“待定”的值需 Aco 拍板，标注“现有”的值直接取自当前代码，标注“xhs”的值取自小红书文档，不新造数字。

---

## 1. 入口与边界

| 项 | 规定 |
|---|---|
| 创作者后台地址 | `https://web.aitab.de/creator`。在 `source/admin` 的 monorepo（pnpm + turbo，Vben + Ant Design Vue）里新增一个 creator 应用，与管理后台共用组件包，但单独构建；Vite `base` 为 `/creator/`；由主站 Worker 把该路径指到这份前端。沿用主站登录（host-only Cookie）。菜单里只有第 5 节那四页。不放在 `open.aitab.de`，不经过 Access，不使用管理员会话，不建独立二级域名，不另设 Worker，不另接 OIDC client |
| 应用运行地址 | `https://app.aitab.de/<appId>/<version>/<文件路径>`。G07 运行域就定这个域名和路径，不再另选 |
| 预览运行地址 | `https://app.aitab.de/preview/<previewSession>/<文件路径>`（见 7.3） |
| 运行方式 | 只在 AiTab 桌面的 iframe 窗口里运行；不提供“在新标签页打开”，不提供独立访问入口 |
| 历史 `page` 目标 | 新运行票据返回 404；已签发票据沿用原有效期与一次性兑换规则。保留发行、设备验证及票据记录，不主动吊销。 |
| 运行域与主站 | `app.aitab.de` 与 `web.aitab.de`、`open.aitab.de` 都不同源；运行页面是不透明源（没有自己的 Cookie/本地存储）。主站和管理后台的会话 Cookie 必须 host-only，不能设 `Domain=.aitab.de`；建议加 `__Host-` 前缀。从 `app.aitab.de` 发出的请求不能带上主站或管理后台的会话（见 8.5、P8-29） |
| MVP 应用类型 | 只有 zip 网页包。数据库留 `type` 字段，默认 `zip`；界面和审核不出现类型选择 |
| 创作者身份 | 普通主站用户登录后可进入创作者中心；本人签署创作者协议即可上传，无须邀请或管理员授予。审核通过后才能发布。open 后台只能封禁或撤销创作者资格；被限制的账号不得通过重复签约自行恢复。应用使用邀请不等于创作者资格。 |
| 协议草案 | 当前 `draft-0` 仅供阅读；勾选框旁“协议草案”链接打开正文，不产生签署记录或上传资格。定稿后通过协议数据启用新版本，签署的版本与正文摘要随记录保存，不必发布新代码。 |

后续版本（各一句，不进 v3.0 验收）：
- 外链应用：以后再做，登记网址并跳转，需 G06 的 OIDC 定下来。
- 下载应用：有本地客户端后再做，安装包放 R2，由客户端校验签名。
- 创作引擎、模板/低代码编辑器：不在本规范内。

### 1.1 三个不要混的字段
| 名字 | 用在哪 | 取值 |
|---|---|---|
| `catalog_apps.kind` / manifest `kind` | 应用还是游戏 | `app` / `game` |
| `catalog_apps.type` | 包的形态（库内预留） | MVP 只有 `zip`，界面不出现 |
| `resolveAppFrame()` 返回的 `kind` | 桌面用哪种方式打开窗口 | `local`（同源本地路径）、`external`（历史外链白名单）、**新增 `zip`**（第三方网页包） |

### 1.2 跟原项目怎么接上（D:\opt\ddlitab，只读）
原桌面已经有一条完整的“打开应用窗口”路径，本规范不另起一套，只在这条路径上加 `zip`。

| 原代码（`source/webos/ddli-lite`） | 现在做什么 | 本规范怎么改 |
|---|---|---|
| `src/external-iframe-components.mjs` 的 `resolveAppFrame(component, src)` | 安全本地路径 → `{kind:'local',src}`；精确命中 HTTPS 白名单 → `{kind:'external',src}`；否则 `null` | 在 `local` 与 `external` 之间新增：源是运行域且路径合法 → `{kind:'zip',src}` |
| `src/browser/restored-tool-frame.mjs` | `kind==='external'` 时加 `sandbox="allow-scripts allow-forms"` 和 `referrerpolicy=no-referrer`；`local` 只加 `referrerpolicy=same-origin`，无 sandbox | `kind==='zip'` 时 `src` 用 `https://app.aitab.de/...`，`sandbox` 只给 `allow-scripts`，`referrerpolicy=no-referrer`；**不加 `allow-same-origin`、`allow-forms`**。`external` 分支暂保持原样（后续外链应用再用） |
| `src/browser/app-login-gate.mjs`、`app-login-logic.mjs` | 需要登录的 iframe 应用，没登录先拦住；`iframeSrc` 有值即视为窗口应用，`resolveAppFrame` 失败则显示失效 | **继续沿用**。zip 应用只要带了运行地址，就会走这道门；必须让 `resolveAppFrame` 认 zip 地址，避免被误判失效 |
| `src/browser/web-compat.js` 的 `openUrl` | 桌面侧 `chrome.runtime` 兼容：只允许 `http`/`https`，然后 `window.open` | **桌面自己的兼容层，不改。** zip 应用禁止直接 `window.open`（iframe 也不给 `allow-popups`）；应用侧没有打开外链的接口（xhs §4.2 禁止跳站外），宿主不得把 zip 应用的消息转到这里的 `window.open` |

打开 zip 应用时，宿主根据目录里的已发布版本（或预览会话）**自己拼**运行地址，不要信任桌面记录里随便写的 `iframeSrc`。拼好后再交给 `resolveAppFrame` 校验。

## 2. 包规范（创作者可读的一页）

### 2.1 结构
- 一个 `.zip`，根目录直接放 `aitab.manifest.json` 与入口 HTML（不要多包一层文件夹）。
- 入口默认 `index.html`，可在 manifest 的 `entry` 改；只能是相对路径、不含 `..`、扩展名 `.html`，且必须是包内唯一的 `.html` 文件（xhs §2.6：必须有且只有一个入口文件）。
- 资源一律相对路径引用。
- 包内路径不得以 `__aitab/` 开头（平台保留）。

### 2.2 manifest（`aitab.manifest.json`）
| 字段 | 规则 |
|---|---|
| `schemaVersion` | 现有：固定 `1` |
| `appId` | 现有：`^[a-z][a-z0-9.-]{2,95}$`，必须与创作者在后台建的应用 ID 一致 |
| `name` | 现有：1–120 字 |
| `version` | 现有：`x.y.z`，必须与后台候选版本号一致 |
| `kind` | `app` 或 `game`（沿用现有列 `catalog_apps.kind`；不是新 `type`） |
| `entry` | 见 2.1 |
| `devices` | 对象，键为 `desktop`/`tablet`/`mobile`，值为 `window`、`fullscreen`、`viewport-fullscreen`。去掉现有的 `page`、`tab`（它们等于新标签页/整页，MVP 不提供） |
| `permissions` | **不再使用。** 小红书没有逐项权限声明，能力是否可用由 SDK 版本、授权和平台开通决定（见 9）。字段缺省或空数组可接受；非空数组拒绝（错误码 `PERMISSIONS_NOT_USED`）。现有的 `storage.*`、`save.*`、`clipboard.*`、`file.*`、`notification.show`、`fullscreen.*` 全部移出 |

全屏由宿主统一管理（xhs §4.1：`requestFullscreen` 禁用）；`devices` 里的 `fullscreen`、`viewport-fullscreen` 由宿主窗口按声明切换，应用不调用全屏接口。

### 2.3 大小与数量（上传包上限由共享常量定义）
| 项 | 值 | 来源 |
|---|---|---|
| 上传的 zip 本身 | 上传 ZIP 上限：32 MiB（33,554,432 字节） | `size.mjs` 的 `MAX_PACKAGE_BYTES`，本地校验与服务端共用 |
| 包内条目数 | ≤ 5000 | `zip.mjs` 的 `MAX_ENTRIES` |
| 单个文件解压后 | ≤ 64 MiB | `MAX_FILE_BYTES` |
| 解压后总量 | ≤ 200 MiB | `MAX_TOTAL_BYTES`，独立于上传 ZIP 上限 |
| 单个路径名 | ≤ 512 字节 | `MAX_NAME_BYTES` |
| 外链扫描范围 | 每个文本文件 ≤ 2 MiB，最多扫 400 个文件 | `inspect.mjs` |

上传 ZIP 上限只在 `size.mjs` 定义；展示文本从 `PACKAGE_SIZE_LABEL` 取得，不在文档、客户端或服务端另写数字。解包总量是独立限制，不因上传 ZIP 上限变更而自动改变。


### 2.4 文件类型白名单（已定，照搬 xhs §2.6）
包内只允许下列类型，外加 `aitab.manifest.json`：

| 类型 | 说明 |
|---|---|
| `.html` | 应用主体，有且只有一个（入口） |
| `.css` | 样式文件，也可以在 HTML 里内联 `<style>` 与 `style=""` |
| `.js` | 必须外置，用包内路径 `<script src="./app.js">` 引入；不允许内联脚本 |
| `.png` `.jpg` `.jpeg` `.gif` `.webp` `.svg` | 图片 |
| `.woff` `.woff2` | 字体 |
| `.json` | 静态数据 |

其他扩展名、无扩展名文件 → 拒绝（错误码 `FILE_TYPE_NOT_ALLOWED`）。音频/视频文件、`.wasm`、`.mjs`、`.map`、`.ico` 等不在白名单内。xhs §2.7 的 `assets/` 约定在 aitab 里只是普通目录，不做特殊处理（资源本来就由运行域分发）。目前代码没有白名单，这是新增项。

### 2.5 禁止项（照搬 xhs §2.6、§4.1、§4.2）
| 禁止 | 怎么拦 |
|---|---|
| 访问外网：`fetch`、`XMLHttpRequest`、外部图片/字体/媒体/脚本/样式，`http(s)://`、`//host`、`ws(s)://` 外部地址 | 上传扫描拒绝外部地址（现有 `inspect.mjs`）；运行时 CSP `connect-src 'none'`，各 `*-src` 只放行 `'self'`、`data:`、`blob:`（见 8.1）。**应用连自己包内文件也不能 `fetch`/XHR**，资源只能用标签引用 |
| WebSocket、EventSource（SSE）、WebRTC | `connect-src 'none'`；扫描出现关键字给提示 |
| 内联 `<script>`、`on*=` 行内事件、`javascript:` 链接、`data:`/`blob:` 脚本 | 上传扫描拒绝；CSP 无 `'unsafe-inline'` 脚本 |
| `eval`、`new Function` | CSP 不含 `'unsafe-eval'`；上传扫描给提示 |
| WebAssembly | CSP 不含 `'wasm-unsafe-eval'`；白名单无 `.wasm`；扫描给提示 |
| 嵌套 iframe、`object` | CSP `frame-src 'none'`、`object-src 'none'` |
| 表单跳转提交 | CSP `form-action 'none'` |
| 文件下载（`a[download]`、blob 下载） | iframe sandbox 不含 `allow-downloads` |
| `window.open`、`target="_blank"`、跳转站外或其他应用 | iframe sandbox 不含 `allow-popups`、`allow-top-navigation` |
| `window.prompt` | sandbox 不含 `allow-modals`（`alert`/`confirm` 见待定 O16） |
| 剪贴板、蓝牙/USB/HID/串口、传感器、定位、屏幕共享、屏幕常亮（Web）、电池/网络信息/媒体设备枚举、WebAuthn | `Permissions-Policy` 能禁的全禁；其余靠不透明源与 SDK 不提供；扫描给提示 |
| SharedWorker、Service Worker | 不透明源下不可用；CSP `worker-src 'none'` |
| `localStorage`、`sessionStorage`、`indexedDB`、`document.cookie`、Cache API | 运行页面是不透明源，浏览器本身抛安全异常；数据一律走 SDK（本地缓存 `setStorage` 等） |
| 长按菜单 | 宿主注入的 SDK 脚本拦截 `contextmenu` 事件 |

摄像头、麦克风、文件选择限图片/视频、Dedicated Worker 在小红书里是允许或有限制地允许的，aitab 的取舍见待定 O17、O18。

待定 O3：现有外链扫描会把 `http://www.w3.org/2000/svg` 这类命名空间字符串也当外链。验收时用一个带 SVG 的真实游戏包验证，如误报，加一份固定的命名空间白名单（只放 w3.org 的几个标准地址）。

### 2.6 版本与通道
- 版本号 `x.y.z`，同一应用内不可重复；已发布版本字节不可变。
- MVP 只用 `stable` 通道，`beta` 通道不做（表里保留）。这样运行路径里的 `<version>` 唯一对应一个包。
- 一个版本的运行地址形如 `https://app.aitab.de/<appId>/<version>/`，可无限期缓存（内容不可变）。
- 运行域上 `preview`、`__aitab` 是平台保留路径，不能当作 `appId`。

## 3. 校验

两处同一套代码：
1. **服务端**：现有 `source/workers/src/packages/zip.mjs` + `inspect.mjs`，上传时执行，不通过不入库。
2. **本地脚本** `aitab-check.mjs`：由构建步骤把 `zip.mjs`、`inspect.mjs` 打成一个零依赖单文件（只用 Node 内置模块），随 Skill 下载（对应 xhs 的校验、修复、打包流程）。

本地用法：`node aitab-check.mjs <zip 或目录>`
- 退出码 0 通过，1 不通过，2 用法错误。
- 输出 JSON：`{ok, errors:[{code,path,message}], warnings:[...], summary:{entries,totalBytes,entry,devices}}`。
- 同一个包，本地与服务端结论必须一致（验收 P8-05）。

拒绝（errors）：缺 manifest/入口、`.html` 不是恰好一个、路径非法、`__aitab/` 开头路径、扩展名不在白名单、非空 `permissions`、外部地址、内联 `<script>`、`on*=`、`javascript:`、超限（条目/单文件/总量/zip）。
提示（warnings）：出现 `fetch(`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`eval(`、`new Function`、`WebAssembly`、`window.open`、`localStorage`、`indexedDB`、`window.xhs` 等字样（静态扫描证明不了调用，运行时 CSP 才是硬边界）。

## 4. AI 改写口令与 Skill

### 4.1 Skill 包（创作者下载，一个 zip）
```
aitab-package-skill/
  SKILL.md              规范摘要、manifest 模板、禁止项、SDK 用法与降级规则
  aitab-check.mjs       本地校验脚本
  manifest.template.json
  sdk.d.ts              window.aitab 的类型声明
  examples/             最小应用、版本判断与方法探测、本地缓存、云存储、排行榜、AI 文本的调用示例
```
下载地址：`/creator/guide/skill.zip`（`web.aitab.de` 下，路径待实现时定）。Skill 内含规范版本号，与后台“规范版本”一致。口令按当前规范版本生成，不使用手工保存的旧口令（xhs §1）。

### 4.2 SKILL.md 草稿要点
1. 目标：把现有网页游戏/应用（包括开源项目）改成可上传 AiTab 的 zip 包。
2. 目录与 manifest（给模板）。
3. 禁止项表（同 2.5）。
4. 替换对照：
   - `window.xhs.miniTool.*` → `window.aitab.miniTool.*`；`window.xhs.AI` → `window.aitab.AI`（方法名一一相同，见 9.6）。
   - `localStorage`/`sessionStorage`/`indexedDB`/Cookie → `miniTool.setStorage/getStorage`（数据为 JSON 字符串）。
   - 跨设备存档/草稿 → `miniTool.addCloudStorage` 等云存储；成绩榜 → `submitScore/getRankList/getMyRank`。
   - 外部模型 API → `window.aitab.AI`（删掉包内 key 与自定义模型地址，保留 prompt、人设、消息裁剪）。
   - 外链资源、CDN 库 → 下载放进包内；`fetch`/XHR 加载本包文件 → 改用标签引用或把数据写进 JS/JSON 再用 `<script>` 引入；内联脚本 → 抽成 `.js`；`onclick=` → `addEventListener`；`window.open`/跳转/下载 → 删除。
5. 调用规则：先判断 `window.aitab && window.aitab.miniTool`，再检查具体方法是否为函数；方法存在仍要处理失败；版本未知、方法缺失、拒绝、超额、失败都不得回退浏览器存储、私有 bridge 或外部请求；未授权（1005/1006）隐藏入口并降级；云存储逐项判 `status`；写入先本地节流合并；榜单结果本地缓存 30–60 秒；批量与限频规则见 9.7。
6. 收尾：运行 `node aitab-check.mjs ./包.zip`，全部通过再上传；失败按 `errors` 逐条改。

### 4.3 “复制 AI 改写口令”（上传页按钮，复制到剪贴板）
```
请按 AiTab 包规范 {{SPEC_VERSION}} 改写我的网页应用，目标是一个可上传的 zip 包。
规范在这里：{{SKILL_URL}}（SKILL.md）。要求：
1. 根目录放 aitab.manifest.json 和唯一的入口 index.html，资源全部用相对路径放进包内，文件类型只用 SKILL.md 列出的那几种。
2. 不访问任何外部网址，也不要 fetch / XMLHttpRequest；字体、图片、库都下载到包里。
3. 不写内联 <script> 和 onclick 之类行内事件，脚本放独立 .js 文件。
4. 不用 localStorage、sessionStorage、indexedDB、cookie；保存数据用 window.aitab.miniTool 的 setStorage/getStorage，跨设备数据用云存储，排行榜用 submitScore 等；AI 文本用 window.aitab.AI，不要带任何 key。
5. 调用平台能力前先检查 window.aitab 和方法是否存在，失败时降级，核心功能保持可用。
6. 不开新窗口、不跳转页面、不嵌套 iframe、不下载文件。
7. 改完后用 aitab-check.mjs 校验并把结果贴给我，通过后再打包为 zip。
```
`{{SPEC_VERSION}}`、`{{SKILL_URL}}` 由页面按当前规范版本填入。

### 4.4 第三方 Agent 管理（后续，对应 xhs §1.1）
创作者把自己账号下的应用管理权限开放给第三方 Agent，由 Agent 完成开发、测试、真机预览、上传、查询审核状态。依赖 Agent 上传令牌（G06 之后），不进 v3.0 验收。照搬 xhs 的限制：使用内测 AI 接口（`window.aitab.AI`）的包不能通过第三方 Agent 上传。

## 5. 创作者后台（4 页，路径 `web.aitab.de/creator/…`）

实现方式：在 `source/admin` 的 monorepo（pnpm + turbo，Vben Admin + Ant Design Vue）里新增一个 creator 应用（按现有 apps 布局，建议目录 `source/admin/apps/creator`），与管理后台共用组件包，但用单独的 turbo/构建入口出包。Vite `base` 设为 `/creator/`。构建产物由主站 Worker 挂到 `https://web.aitab.de/creator/`，走主站登录，不走 `open.aitab.de`，不经过 Cloudflare Access，不使用管理员会话，不建独立二级域名。左侧（或等效）菜单只放下面四页，不出现管理后台的其它菜单。

文案硬规则：每页只放标题、字段、按钮、真实状态、失败原因与恢复操作；不放功能介绍、解释段落。

| 页 | 路径 | 内容 |
|---|---|---|
| 1 应用列表 | `/creator` | 我的应用（名称、图标、当前版本、状态）；新建应用；规范入口（下载 Skill、复制口令、规范一页） |
| 2 上传与更新 | `/creator/apps/:appId/upload` | 选 zip；上传进度；失败重试；校验结果（错误/提示逐条，带路径与错误码）；通过后显示包信息（版本、大小、入口、设备）；填资料（见 5.1） |
| 3 提交审核 | `/creator/apps/:appId/releases/:releaseId` | 候选版本摘要；预览（链接 + 二维码，见 7）；设备证据；“提交审核”按钮 |
| 4 审核状态 | `/creator/apps/:appId/status` | 版本历史、状态、审核意见（需修改/未通过的原因）、重新上传入口 |

规范入口放在页 1 顶部，页 2 同时放“复制 AI 改写口令”。

### 5.1 应用资料字段（页 2）
名称（默认取 manifest，可改）、分类 `app`/`game`、简介（≤ 400，现有）、详情（≤ 20000，现有）、图标（必填）、封面（选填）、标签、可见范围（`public`/`invitation`/`private`，现有）。图标/封面走现有文件上传（P6 文件体系）。
用户头像昵称授权（勾选，xhs §3.16）：包使用排行榜 `submitScore` 时必须勾选；未勾选时排行榜调用返回 1005。云存储、AI 文本、赞赏的开通由平台在管理后台按应用开启，创作者页不提供开关（xhs §3.10、§3.15、§3.18）。
## 6. 审核与状态

### 6.1 创作者看到的状态（只此 6 个）
| 创作者看到 | 对应库内状态 |
|---|---|
| 候选 | `candidate` |
| 审核中 | `submitted`、`in_review` |
| 需修改 | `changes_requested` |
| 未通过 | `failed`（审核结论 reject） |
| 已通过 | `approved`、`publishing` |
| 已上架 | `published` |
| （旧版本 / 已暂停） | `superseded` / `suspended` 在版本历史里灰显 |

库内状态值不改，只在创作者页做映射。

### 6.2 流转
```
候选 ──提交审核──▶ 审核中 ──通过──▶ 已通过 ──发布──▶ 已上架
                      │                              │
                      ├──需修改──▶ 需修改 ──重新上传（新版本或同候选重传）──▶ 候选
                      └──不通过──▶ 未通过（终态，新建版本重来）
已上架 ──运营暂停/恢复/回退（open 后台）
```
- 候选修改（重传）使旧审批失效（现有行为）。
- 已发布版本不可被覆盖。
- 发布是原子的：资源准备失败保留旧有效版本（现有行为）。

### 6.3 审核清单（审核人在 open 后台逐项勾选并记录，存入 `release_reviews.checklist`，共 8 项）
自动项（系统显示结果，审核人确认）：
1. 包校验通过（无 errors）。
2. 提示项（warnings）已查看。
3. 排行榜授权一致：包内出现 `submitScore` 时，上传页已勾选“用户头像昵称授权”（xhs §3.16）。
人工项：
4. **首屏可交互**：从启动到出现可操作界面，没有白屏、没有报错弹窗；每个声明的设备都测过。阈值待定 O4（不编秒数）。
5. **游戏首关可玩**（`kind=game` 必填）：能从开始界面进入第一关，输入有效，能结束或重来。
6. **平台能力降级**：`window.aitab` 缺失（普通浏览器）、方法缺失、未授权（1005/1006）、AI 或云存储失败时，页面不报错，核心功能可用（xhs §3.15、§3.18）。
7. 在声明的每种设备上留设备证据（现有 `device_evidence`）。
8. 名称、图标、简介与内容相符。

审核记录继续绑定包 hash、manifest hash、设备证据、清单勾选（现有）。

## 7. 预览

### 7.1 电脑预览
创作者在页 3 点“预览”→ 页面向主站申请预览票据（现有 `createPreviewTicket`，30 分钟有效，单次兑换，新票作废旧票）→ 页内在 iframe 里运行。仅上传者与审核人可见，不继承正式运行权限（现有）。

### 7.2 真机预览（二维码）
页 3 显示二维码，内容为 `https://web.aitab.de/creator/preview/<ticketId>#<secret>`（secret 放 `#` 后，不会发给服务器）。手机扫码→在手机浏览器登录同一账号→页面兑换票据→在页内 iframe 里运行。手机上看到的是主站页面包着应用，不会出现裸应用页。

### 7.3 预览运行地址
兑换票据成功后服务端发一个 `previewSession`（随机、30 分钟、仅绑定该版本与该用户），运行地址为 `https://app.aitab.de/preview/<previewSession>/…`。相对路径资源自然带上该段，不依赖 Cookie。过期或不匹配 → 404。

### 7.4 预览与平台能力
预览在宿主 iframe 里运行，`window.aitab` 照常注入，所以能在预览里调试 SDK（对应 xhs 的“普通浏览器里 `window.xhs` 为 undefined”只出现在脱离宿主时）。预览会话对云存储、排行榜、AI 次数的处理待定 O15。

## 8. 运行时隔离（app.aitab.de）

### 8.1 响应头（运行域所有响应）
```
Content-Security-Policy:
  sandbox allow-scripts;
  default-src 'none';
  script-src 'self';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:;
  media-src 'self' data: blob:;
  font-src 'self';
  connect-src 'none';
  worker-src 'none';
  frame-src 'none';
  object-src 'none';
  form-action 'none';
  base-uri 'self';
  frame-ancestors https://web.aitab.de
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), clipboard-read=(), clipboard-write=(), display-capture=(), fullscreen=()
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Cross-Origin-Resource-Policy: cross-origin
Access-Control-Allow-Origin: *        （仅静态文件响应；无凭证；不透明源页面加载字体等需要 CORS 的子资源）
```
- 与前一版草案不同：`connect-src` 改为 `'none'`（照搬 xhs §4.2：`fetch`/XHR 全禁，资源全部放进包里用标签引用）；`script-src` 去掉 `'wasm-unsafe-eval'`（xhs §2.6 禁 WebAssembly）；`worker-src` 暂为 `'none'`（Dedicated Worker 待定 O18）；`font-src` 去掉 `data:`；`blob:` 脚本不允许。
- `frame-ancestors` 的值取环境里的主站源（现有 `APP_ORIGIN`），开发环境用本地主站源。
- 允许 `unsafe-inline` 的只有样式；脚本一律不允许内联。
- `Permissions-Policy` 里 camera/microphone 的取舍见待定 O17。
- P2-15 的“通配 0 命中”只针对 API 路径；运行域静态文件的 `Access-Control-Allow-Origin: *` 是明确例外并在验收里写明。

### 8.2 只能在 iframe 里打开
对运行域的每个请求看 `Sec-Fetch-Dest`：
| 请求头值 | 处理 |
|---|---|
| `iframe` | 正常返回文件（入口 HTML 经 HTMLRewriter 注入 SDK） |
| `document`、`frame`、`embed`、`object`、缺失 | 返回 `302` 跳回 `https://web.aitab.de/`，`Cache-Control: no-store` |
| `script`、`style`、`image`、`font`、`audio`、`video`、`worker`、`empty` 等子资源 | 正常返回（这些是 iframe 里页面自己的请求） |
- 响应加 `Vary: Sec-Fetch-Dest`。
- 返回方式固定为 302 跳回主站（取“空页面或跳回”中的跳回），写进验收向量，不再二选一。
- 目标浏览器必须都会发 `Sec-Fetch-Dest`；上线前逐一核对（待实现时确认，列入验收 P8-15）。

### 8.3 iframe 属性（桌面窗口宿主）
`<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" src="…app.aitab.de…">`
- 固定不加：`allow-same-origin`、`allow-popups`、`allow-downloads`、`allow-top-navigation`。
- **`allow-forms` 不加**（已定，与 CSP `form-action 'none'` 一致）。`allow-modals` 待定 O16。
- 不加 `allow="fullscreen"`（全屏由宿主统一管理，见 2.2）。
- 现有 `runtime.mjs` 的 `framePolicy` 是 `allow-scripts allow-same-origin allow-forms allow-downloads allow-popups`，必须改成与上表一致；`publication.mjs` 预览的 `allow-scripts allow-forms allow-popups` 同样改。
- 改的是桌面 `restored-tool-frame.mjs` 里 **`kind==='zip'`** 这一支，以及服务端下发的 `framePolicy`。`local` 和历史 `external` 两支先不动。
- 响应头里的 CSP `sandbox` 与 iframe 属性双重生效，缺任一个另一个仍在。

### 8.4 文件来源（落地）
- 通过校验的包，解压后的文件按不可变前缀写入 R2：`apps/<appId>/<version>/<路径>`（预览同理写 `preview/<releaseId>/…`，由 previewSession 映射）；原 zip 继续保留作为审核/回退的依据。解压写入的时机（上传时 or 通过审核发布时）待定 O5，建议预览需要所以上传通过校验后就解压到预览前缀，发布时再复制到正式前缀。
- 运行域 Worker 只做：校验路径 → 校验 `Sec-Fetch-Dest` → 从 R2 读 → 加响应头 → 入口 HTML 注入 SDK。
- 固定地址 `/<appId>/<version>/` 只读取目录中当前发布的公开版本；私有、仅限邀请、暂停及已回退的版本均不从固定地址返回。每个文件请求均查可见性、发布指针和暂停状态。私有运行凭据须与预览票据分离，校验用户、应用和版本，过期或资格撤销返回 403；私有响应 `Cache-Control: private, no-store`。
- 路径规范化：拒绝 `..`、反斜杠、编码绕过，未命中一律 404。
- 参考：HTMLRewriter（developers.cloudflare.com/workers/runtime-apis/html-rewriter/）、R2 Workers API（developers.cloudflare.com/r2/api/workers/workers-api-reference/）、自定义域名与路由（developers.cloudflare.com/workers/configuration/routing/）。`app.aitab.de` 是 `aitab.de` 的一级子域，主域的 Universal SSL 证书覆盖（developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/ 说明二级以下子域不覆盖，所以不用 `<appId>.app.aitab.de`）。G07 的运行域就是 `app.aitab.de`，路径为 `/<appId>/<version>/`；门禁只验收 DNS、证书和 Worker 路由是否实际开通，不再另选域名。

### 8.5 会话 Cookie 绑定
- `web.aitab.de` 与 `open.aitab.de` 的会话 Cookie 必须是 host-only：Set-Cookie **不能**带 `Domain=.aitab.de` 或 `Domain=aitab.de`，只绑定在各自主机上。
- 建议使用 `__Host-` 前缀（同时要求 `Secure`、`Path=/`、不写 Domain）。
- `open.aitab.de` 的管理员会话与 `web.aitab.de` 的用户/创作者会话互相独立，不能共用。
- 从 `app.aitab.de` 发出的任何请求（页面、子资源、XHR）携带的主站会话 Cookie 数为 0，管理后台会话 Cookie 数也为 0。
- 运行域不写主站或管理会话 Cookie。仅私有运行可写独立短时 `__Secure-aitab_run`：host-only（无 Domain）、Path 限定该次启动的应用与版本，`Secure; HttpOnly; SameSite=None; Partitioned`。主站认证后的单次表单交接换取运行凭据；每个私有文件请求须同时出示独立路径凭据与匹配 Cookie，重新核对原登录会话及使用资格。预览不使用此 Cookie；不放宽 sandbox。

桌面当前只开放公开发布。Chrome、Edge 中上述私有 Cookie 能随 iframe 文档导航发送，却未随其子资源请求发送；私有和受邀启动保持 403，固定资源仍为 404。不提供可转发的 URL 单凭据后备。主站桌面 `frame-src` 只在原有来源之外增加经校验的确切运行源，不用通配；运行域仍为 `frame-src 'none'`。

## 9. `window.aitab` SDK（与小红书 `window.xhs` 一一对应）

命名规则：`window.xhs.miniTool.<方法>` ↔ `window.aitab.miniTool.<方法>`；`window.xhs.AI` ↔ `window.aitab.AI`。方法名、参数名、返回字段、错误码、配额全部沿用 xhs；有差异的地方在表里单列。小红书的“客户端最低版本”（如 9460、9510）在 aitab 里换成宿主版本号，数值待定 O9；MVP 阶段所有已开放接口同一个起始版本。

### 9.1 注入
入口 HTML 的 `<head>` 最前由 HTMLRewriter 插入 `<script src="/__aitab/sdk.v1.js"></script>`（经典脚本，不用 module）。该文件由 Worker 动态生成，里面写死主站源 `https://web.aitab.de`（来自环境配置）。脚本定义 `window.aitab = { ready, launchOptions, miniTool, AI }`，并拦截 `contextmenu`（见 2.5）。**只定义当前阶段已开放的方法**：未开放的接口不存在（`typeof` 不是 `function`），与 xhs“方法缺失时降级”一致。

### 9.2 通信
- 应用 → 宿主：`parent.postMessage(msg, "https://web.aitab.de")`。
- 宿主 → 应用：`iframe.contentWindow.postMessage(msg, "*")`（不透明源只能用 `*`，所以 `msg` 里不放敏感内容，只放 `frameToken`、`appId`、`launchOptions`）。
- 信封：`{aitab:1, id, method, args, frameToken}`；成功回复：`{aitab:1, id, ok:true, data}`；失败回复：`{aitab:1, id, ok:false, err:{errMsg, errCode?}}`。
- 本地能做的参数校验在 SDK 内先做（失败直接 reject，`errCode` 10001，不发消息）。宿主再校验一遍。

### 9.3 宿主校验（每条消息，缺一丢弃）
1. `event.source` 等于该应用 iframe 的 `contentWindow`；
2. `event.origin === "null"`；
3. `frameToken` 与该窗口启动时发出的一致（每次启动随机，不重用）；
4. 消息版本 `aitab === 1`；
5. `method` 在白名单内。
**appId 从宿主记录里取（iframe → 会话），绝不读消息里的 appId。** 多窗口同时运行时，宿主用 `iframe → {appId, releaseId, mode, previewSession?, frameToken}` 映射。需要服务端的接口（云存储、排行榜、AI）由宿主页携带用户会话调用 `web.aitab.de/api/v1/runtime/*`（见 12），应用页自己没有会话也联不了网。

### 9.4 握手
1. SDK 加载后向宿主发 `aitab.hello`。
2. 宿主确认来源后回 `aitab.init`：`{sdkVersion, appId, version, launchOptions, frameToken}`，其中 `launchOptions = {miniToolEnv:{buildVersion, windowInfo}}`。
3. `await window.aitab.ready` 得到同样内容；握手完成前 `window.aitab.launchOptions` 可能缺失（xhs §3.6 要求逐级判空）；握手完成前的方法调用失败，`errMsg` 为 `"<api>:fail not ready"`，不带 `errCode`（等同 xhs 的网关层失败）。

### 9.5 调用约定（xhs §3.1）
| 项 | 规则 |
|---|---|
| 唯一入口 | 平台能力只能通过 `window.aitab.miniTool.*` 与 `window.aitab.AI` 调用；未列出的能力不受支持 |
| 一次性异步调用 | `<apiName>(options)`；传入 `success`/`fail`/`complete` 任一回调时返回 `undefined`，都不传返回 Promise |
| 成功 | resolve / `success` 收到结果对象，含 `errMsg:"<api>:ok"` 与该 API 的业务字段 |
| 失败 | reject / `fail` 收到 `{errMsg:"<api>:fail ...", errCode?}`；参数不合法在本地直接失败，不上行 |
| 事件监听 | 陀螺仪一类（后续阶段）：`onXxx(cb)`/`offXxx(cb?)` 同步返回 `undefined`，非法回调同步抛 `TypeError` |
| 参数校验 | 按各接口声明传入字段、类型和枚举值，未声明的字段不要传 |
| 可用性判断 | 先 `window.aitab && window.aitab.miniTool`，核对宿主版本，再检查方法是否为函数；方法存在时仍要处理失败 |
| 媒体字段 | 只接受 `data:` base64 或本地文件路径，不接受网络地址（后续阶段 API 适用） |

### 9.6 能力对照表

阶段：**MVP** = v3.0 实现；**后续** = 接口先在此定义，v3.0 不实现、方法不存在；“xhs” 列给出对应的小红书章节。

#### 9.6.1 基础与本地
| xhs API（§） | aitab 名 | 参数 | 返回 | 错误码 / 配额 | 阶段 |
|---|---|---|---|---|---|
| getLaunchOptions（§3.2、§3.6） | `miniTool.getLaunchOptions()` | 无 | `{miniToolEnv:{buildVersion, windowInfo}}`；同步值 `aitab.launchOptions` 握手后可用 | — | MVP |
| setStorage（§3.7） | `miniTool.setStorage` | `key:string`、`data:string`（必须是 JSON 字符串）、`encrypt?:boolean` | `{errMsg}` | 单 key ≤ 1 MB，本应用全部缓存 ≤ 10 MB（xhs；MB 与字节的换算待定）；超额的 `errCode` 文档未写，待定 O21 | MVP |
| getStorage | `miniTool.getStorage` | `key`、`encrypt?` | `{data}`：有缓存为 JSON 字符串；key 不存在时**成功**且 `data:""`；`encrypt` 须与写入一致 | — | MVP |
| getStorageInfo | `miniTool.getStorageInfo` | 无 | `{keys, usedBytes, limitBytes}`（字节） | — | MVP |
| removeStorage | `miniTool.removeStorage` | `key` | `{errMsg}` | — | MVP |
| clearStorage | `miniTool.clearStorage` | 无 | `{errMsg}`，只清当前应用 | — | MVP |
| getWindowInfo（§3.11） | `miniTool.getWindowInfo` | 无 | `pixelRatio、screenWidth、screenHeight、windowWidth、windowHeight、statusBarHeight、screenTop、safeArea、gestureArea、menuButtons{back,me,share,capsule?}`（字段与 xhs 相同，逻辑像素，矩形含 left/top/right/bottom/width/height）；桌面窗口的取值草案：`statusBarHeight` 为 0，`gestureArea` 全 0，`menuButtons` 的 back/me/share/capsule 均为 `null`，`safeArea` 取窗口可视区 | — | MVP |

本地缓存（`setStorage` 等）由宿主保存在宿主页的 IndexedDB，命名空间 `用户 ID × 应用 ID`，应用之间互不可见（xhs §1“独立隔离”）。存储失败不得触发浏览器存储回退（xhs §3.7）；`encrypt` 的含义待定 O20。

#### 9.6.2 云存储（xhs §3.15，内测）
| xhs API | aitab 名 | 参数 | 返回 | 错误码 / 配额 | 阶段 |
|---|---|---|---|---|---|
| addCloudStorage | `miniTool.addCloudStorage` | `collection:string`、`items:{content}[]`（非空；每项 `content` 必须是对象，传字符串本地报错） | `{data:[{id,status}]}`，`id` 为服务端生成的 24 位十六进制；逐项结果按位置与输入一一对应；`UNKNOWN` 且无 id 时该项 `id` 为 `""` | 单批 ≤ 100 条（超限 1002）；单条 `content` JSON 序列化（UTF-8）≤ 65536 字节（超限 1003） | MVP |
| updateCloudStorage | `miniTool.updateCloudStorage` | `collection`、`items:{id,content}[]`（非空，同批不允许重复 id） | 逐项 `{id,status}`（后端未返回 id 时回退输入 id）；**整行覆盖**，未提交字段不保留；无版本校验，多端并发时后生效的写入为准 | 同上 1002、1003 | MVP |
| queryCloudStorage | `miniTool.queryCloudStorage` | `collection?`、`ids?`、`limit?`、`cursor?` | `{items:[{id,collection,content}], nextCursor?, hasMore?}`；传 `ids`（非空、不重复）为点查，此时 `collection` 必填，只返回命中记录、不返回分页字段；只传 `collection` 为分类分页；都不传为跨全部分类分页；末页不返回 `nextCursor` | `limit` 为正整数，默认 20；读取失败整次 reject，`items:[]` 才代表确实没有；游标版本变更后旧游标失效；`limit` 上限待定 O12 | MVP |
| removeCloudStorage | `miniTool.removeCloudStorage` | `collection`、`ids:string[]`（非空、不重复） | 逐项 `{id,status}`；按 id 硬删，幂等（目标不存在也成功） | 重复 id 在 SDK 本地直接拒绝（10001，不发请求）；批量 ≤ 100（1002） | MVP |

规则（xhs §3.15）：`collection` 是业务分类；`content` 是完整业务 JSON 对象。批量写非事务，应用须逐项判 `SUCCESS` / `FAILED` / `UNKNOWN`；`FAILED` 可重试，`UNKNOWN` 用 `queryCloudStorage` 对账，不重发。翻页不保证跨页快照一致。删除不可恢复，迟到的更新不得复活已删除的 ID；只存必要字段，大存档分条拆分。

数据按 **用户 × 应用** 隔离，同账号换设备可恢复；创作者、管理后台的任何创作者接口都读不到用户的云存储内容（P8-33）。

#### 9.6.3 排行榜（xhs §3.16，内测）
| xhs API | aitab 名 | 参数 | 返回 | 错误码 / 配额 | 阶段 |
|---|---|---|---|---|---|
| submitScore | `miniTool.submitScore` | `board?`（整数 1–5，默认 1）、`score:number`（绝对分数，原值不缩放、不取整） | `{score}`：总榜历史最高分（已合并本次提交） | 须为有限数值且在 -1,000,000 ~ 1,000,000（超出 1004）；各周期只保留最好成绩，更低分提交也算成功；同分先写入者靠前，名次唯一不并列 | MVP |
| getRankList | `miniTool.getRankList` | `board?`、`period?`（`"all"`/`"month"`/`"week"`/`"day"`，默认 `"all"`） | `{data:[{rank,score,nickname}]}`：前 100 名，按分数降序；`limit` 不开放，固定 100 条；`nickname` 资料暂缺时为 `null` | 非法 `board`/`period` 在本地失败（10001，不发请求）；榜单未就绪 2002；未授权 1005 | MVP |
| getMyRank | `miniTool.getMyRank` | `board?`、`period?` | `{status, rank, score}`，先判 `status`：`EXACT`（前 500 名内，rank 1–500，score 为本人最好成绩）/ `OVER_LIMIT`（有成绩但在 500 名外，rank、score 为 null，建议显示“500+”）/ `NO_SCORE`（已参与但本期无成绩，均 null）/ `NOT_PARTICIPATING`（未参与，均 null）。四个 status 都是查询成功，不是错误 | 同上 | MVP |

规则：一次提交在服务端事务内拆成 总/月/周/日 四榜；周期按**北京时间 0 点**重置（每周一、每月 1 日）；新一期不沿用上期成绩；不提供历史榜单查询；昵称由平台填充，仅出现在返回值里，应用不得自行采集或存储用户资料；`getRankList` 返回 `2002` 时不能当空榜或榜外渲染，显示加载态并做有限次退避（如 500ms / 1s / 2s / 4s），`data:[]` 才是真实空榜。

#### 9.6.4 AI 文本（xhs §3.10，内测）
| xhs API | aitab 名 | 参数 | 返回 | 错误码 / 配额 | 阶段 |
|---|---|---|---|---|---|
| `AI.createModel(name)` | `window.aitab.AI.createModel(name)` | `name`：模型名；可用模型名待定 O10（xhs 为 `deepseek-v4-flash`、`dots-3-note-prev`，是小红书自己的名字，不照搬） | 返回模型对象 | — | MVP |
| `model.generateText(...)` | `model.generateText({messages, max_output_tokens?, temperature?})` | `messages`：最多 40 条、总计最多 12000 字符，`role` 为 `system`/`user`/`assistant`；`max_output_tokens` 最大 2048，超出自动收敛；`temperature` 0–1.5 | `{choices:[{message:{role,content}}], request_id}`；`choices` 可能为空，必须处理；非流式，整段一次返回 | 每个用户每天最多 100 次（xhs 内测期），用完 `AI_QUOTA_EXCEEDED`；未加白 `AI_NOT_ALLOWED`；system prompt、用户输入、模型输出都过内容审核，命中 `AI_CONTENT_BLOCKED`；成功带 `request_id` | MVP |

规则：平台代调模型，**应用包内没有 API key、没有模型地址、没有 token 费用**（也不做 AI token 计费中转）；平台不保存会话上下文，应用自己维护 `messages` 并全量传入，需要续聊就用 `setStorage` 保存裁剪后的历史；模型输出按纯文本渲染。内测期需平台为对应 `appId` 加白（xhs），aitab 是否保留加白待定 O10。

#### 9.6.5 赞赏（xhs §3.18、§3.19，内测；涉及支付，后续阶段，接口先定义）
| xhs API | aitab 名 | 参数 | 返回 | 错误码 | 阶段 |
|---|---|---|---|---|---|
| rewardAuthor | `miniTool.rewardAuthor` | 无（可只传 `success`/`fail`/`complete`） | `{errMsg:"rewardAuthor:ok"}`；不含金额与是否支付 | 其余客户端错误按 `errCode`/`errMsg` 返回；赞赏对象由宿主按当前应用上下文确定 | 后续 |
| setCloseRetentionEnabled | `miniTool.setCloseRetentionEnabled` | `enabled:boolean`（必须是布尔，不接受数字或字符串） | `{errMsg:"setCloseRetentionEnabled:ok"}`；开关默认 `false`，只属于当前容器，不跨容器或跨次打开保留；必须配合赞赏使用 | 10001 缺少 `enabled` 或类型不是布尔；10002 当前上下文没有可用的应用容器 | 后续 |

支付渠道、赞赏对象、金额与频控、入口开关的查询方式全部待定 O19。v3.0 不启用真实支付；既有测试订单、账本和历史回调记录保留，测试渠道不能产生真实交易。创作者 SDK 与运行域不提供支付方法或路由，来自应用运行域的支付回调请求必须拒绝，正式环境不得配置真实支付密钥。低于对应宿主版本时隐藏赞赏入口，保证核心功能可用。

#### 9.6.6 其余能力（后续，接口先定义）
这些是 xhs 里依赖手机端原生能力的接口。aitab 的桌面窗口里对应能力怎么做、哪些根本没有对应产品面，v3.0 不展开；接口形态先沿用 xhs，实现时再定。

| xhs API（§） | aitab 名 | 参数（xhs） | 返回 / 限制（xhs） | 备注 |
|---|---|---|---|---|
| postNote（§3.3） | `miniTool.postNote` | `title`≤20 字、`content`≤1000 字、`pageType`、`mediaInfo`（图片 1–18、视频 1、实况 1–18 组） | 成功只代表发布页被唤起 | AiTab 没有笔记，是否提供待定 |
| saveImageToPhotosAlbum（§3.4） | `miniTool.saveImageToPhotosAlbum` | `filePath`（data: base64 或临时路径） | `{errMsg}`；需用户主动操作触发 | 桌面端对应“保存图片到本机”，待定 |
| writeTempFile（§3.5） | `miniTool.writeTempFile` | `data`（base64 / data URI） | `{filePath}`；仅 png、jpeg、webp、gif、mp4；临时文件即用即弃 | |
| saveFile / writeFile / appendFile / readFile / readDir / statFile / unlink / mkdir / getFileStorageInfo（§3.8） | 同名 | 见 xhs §3.8（`filePath`、`data`、`encoding:"utf8"\|"base64"`、`position?`、`length?` 等） | `readFile` 返回 `{data,bytesRead,eof}`；`getFileStorageInfo` 返回 `{usedBytes,limitBytes,fileCount,tmpUsedBytes,writeChunkMaxBytes,readChunkMaxBytes}`；持久目录根路径来自 `launchOptions.miniToolEnv.userDataPath` | 容量与分片大小数值 xhs 未写，待定 |
| interactionOpenApi（§3.9） | `miniTool.interactionOpenApi` | `payload{action,content,media_bean,miniToolSnapshotInfo≤2KB}`、`saveToAlbum` | `{routed,savedToAlbum,albumFailReason?}` | AiTab 没有评论区，是否提供待定 |
| getLocation（§3.12） | `miniTool.getLocation` | `type?`（`wgs84`/`gcj02`） | 经纬度等字段均可选，不补 0 | |
| vibrateShort / vibrateLong（§3.13） | 同名 | `vibrateShort({type:"heavy"\|"medium"\|"light"})`、`vibrateLong()` | `{errMsg}` | |
| startGyroscope / stopGyroscope / onGyroscopeChange / offGyroscopeChange（§3.14） | 同名 | `interval`：`"ui"`（60 ms）/`"normal"`（200 ms，默认） | 数据帧 `{x,y,z}`（rad/s） | 不支持时开始采集失败 `errCode` 10002 |
| share（§3.17） | `miniTool.share` | `type:"card"\|"image"`、`image_resource?` | `{errMsg}`；仅全屏容器可用 | 错误码 10001、15501、15502、15503；每天每位用户一个应用最多拉起 10 次 |
| setKeepScreenOn（§3.20） | `miniTool.setKeepScreenOn` | `keepScreenOn:boolean` | `{errMsg}` | 错误码 10001、10002、10102、90001 |

### 9.7 配额、限频与批量规则汇总
| 项 | 值 | 来源 |
|---|---|---|
| 本地缓存 | 单 key ≤ 1 MB；本应用合计 ≤ 10 MB | xhs §3.7 |
| 云存储单批条数 | ≤ 100（`items` / `ids`），超限 1002 | xhs §3.15 |
| 云存储单条内容 | JSON 序列化（UTF-8）≤ 65536 字节，超限 1003 | xhs §3.15 |
| 云存储 / 排行榜限频 | 按“应用 × 接口”，默认每个应用每个接口 **150 QPS**；一次调用消耗一次额度，批量条数不额外拆分；超限 **2009**，且发生在鉴权之前 | xhs §3.15 |
| 排行榜分数范围 | -1,000,000 ~ 1,000,000，超出 1004 | xhs §3.16 |
| 排行榜榜位 | `board` 整数 1–5，默认 1 | xhs §3.16 |
| 榜单返回 | 前 100 名，固定；`getMyRank` 精确名次到 500 名 | xhs §3.16 |
| AI 文本 | messages ≤ 40 条且 ≤ 12000 字符；`max_output_tokens` ≤ 2048；`temperature` 0–1.5；每用户每天 100 次 | xhs §3.10 |
| 分享（后续） | 每天每位用户一个应用最多 10 次 | xhs §3.17 |
| 应用端节流 | 云存储写入先在本地节流合并（如分钟级落一次）；榜单结果在应用端本地缓存 30–60 秒再展示；不要在游戏循环或高频定时器里直接调用 | xhs §3.15、§3.16 |
| 云存储单用户总量、单应用总量、`collection` 名长度、`limit` 上限 | 文档未写，待定 O12 | — |

### 9.8 错误码
失败对象为 `{errMsg, errCode?}`，判码用 `errCode` 整数。后端业务失败为后端整数码原值透传；10001 为本地参数错；10003 为宿主白名单拒绝；网关层失败（含握手前调用、宿主无回复）不带 `errCode`。

| errCode | 含义 | 处理 |
|---|---|---|
| 1001 / 10001 | 参数不合法（后端 / 本地） | 修正参数，重试无意义 |
| 1002 | 批量条数超限 | 拆批后重试 |
| 1003 | 单条内容过大（`content` 超过 64KB） | 精简 `content` |
| 1004 | 分数超出 ±1,000,000 / 非有限值 | 修计分逻辑或换算单位 |
| 1005 / 1006 | 排行榜 / 云存储未授权 | 隐藏入口，降级 |
| 2001 | 存储读写失败 | 常规错误处理，勿伪装成“无数据” |
| 2002 | 榜单未就绪 | 有限次退避，勿当空榜 |
| 2003 | 批量部分成功 | 走成功路径，逐项判 `status` |
| 2004 | 写入结果未知 | 标记待确认，`query` 对账，**禁止重发** |
| 2005 | 存储记录唯一键冲突 | 核对冲突来源后再决定重试策略 |
| 2008 | 授权服务不可用 | 稍后重试一次，仍失败则降级 |
| 2009 | 该应用调用此接口过于频繁 | 降低调用频率，勿密集轮询 |
| 2999 | 内部错误 | 可重试一次并控制频率 |
| 10002 | 当前上下文不支持 / 无应用容器（赞赏挽留、陀螺仪、屏幕常亮用到） | 按各接口说明 |
| 10003 | 宿主白名单拒绝 | 反馈平台开通 |
| `AI_NOT_ALLOWED` / `AI_QUOTA_EXCEEDED` / `AI_CONTENT_BLOCKED` | AI 未加白 / 当日次数用完 / 内容审核命中 | 提示用户；不重试；放在哪个字段待定 O11 |
| 15501 / 15502 / 15503 | 分享相关（后续阶段，含义见 xhs §3.17） | — |
| 10102 / 90001 | 屏幕常亮相关（后续阶段，见 xhs §3.20） | — |

`errMsg` 给开发者看，不保证可展示给用户。

### 9.9 版本与降级（xhs §2.4、§3.6、§3.7）
- 宿主版本号（`buildVersion`）与 xhs 一样可能缺失；取不到有效版本时状态为“版本未知”：不得按低版本进入任何浏览器存储兼容路径。
- 正常业务统一读写 `miniTool` 的存储；版本未知、方法缺失、权限拒绝、超额、调用失败都不得回退到 `localStorage`/`sessionStorage`/`IndexedDB`/Cookie/Cache API，不得走私有 bridge 或外部请求。
- 读取失败或 JSON 解析失败不代表没有历史数据，不得直接用默认值覆盖；存储接口调用失败也不等于写入一定未发生。
- 云存储 / 排行榜未授权（1006 / 1005）时隐藏入口并降级；赞赏入口在低于对应宿主版本时隐藏。
- 包规范不单独规定“更新已有应用的数据迁移”（xhs §3.7 的迁移条款写进 Skill 的改写要点，不进校验）。

## 10. 平台后端（Cloudflare Workers + Hyperdrive + HD-HL PostgreSQL）

应用没有自己的后端；云存储、排行榜、AI 文本都是平台服务，由主站 Worker 提供，数据库是 HD-HL（荷兰）上的 PostgreSQL，经 Hyperdrive 连接（沿用既有决定）。

### 10.1 调用链
```
应用页（app.aitab.de，不透明源，connect-src 'none'）
   │ window.aitab.miniTool.xxx() → postMessage
   ▼
桌面宿主页（web.aitab.de）：校验来源 → 从宿主记录取 appId/mode/previewSession（不信消息里的 appId）
   │ fetch POST /api/v1/runtime/<接口>   （同源，主站会话 Cookie，沿用 CSRF/Origin 规则）
   ▼
主站 Worker：限频 → 登录态 → 应用状态/授权 → Hyperdrive → PostgreSQL
```
- 本地缓存（`setStorage` 等）与 `getWindowInfo` 只在宿主页内完成，不走服务端。
- 所有 `/api/v1/runtime/*` 响应 `Cache-Control: no-store`，**服务端不缓存用户数据和 API 响应**：不写 KV、不用 Cache API、不用 Worker 内存缓存；榜单的 30–60 秒缓存只允许在应用端本地（xhs 要求应用端做，服务端不做）。
- 每个请求体带 `{appId, mode, previewSession?}`：`mode` 为 `published` 时服务端要求该应用有已发布且未暂停的版本；`preview` 时要求 `previewSession` 有效且属于当前用户。应用被暂停/回退后下一次调用即失败（`errMsg` 为 `...:fail session invalid`，不带 `errCode`）。

### 10.2 限频（每应用每接口 150 QPS，超限 2009，先于鉴权）
- 限频键：`<appId>:<接口名>`（接口名如 `cloud.add`、`rank.submit`、`ai.generate`）；不含用户 ID（xhs 是“小工具 × 接口”维度）。
- 顺序：**先限频，再登录态，再授权/加白，再查库**（xhs：2009 发生在鉴权之前）。被限频的请求返回 HTTP 429 与 `{ok:false, errCode:2009}`，不查库。
- 一次调用消耗一次额度，批量条数不拆分。
- 实现思路（草案，待定 O13）：
  1. **Workers Rate Limiting 绑定**：`ratelimits` 里一个 `simple` 配置，`period` 只能取 10 或 60 秒，所以 150 QPS 配成 `period: 10`、`limit: 1500`；Cloudflare 文档说明该计数是各 Cloudflare 机房各自近似计数，可能略超限。它是 Worker 绑定，不是数据库缓存，不缓存任何用户数据。
  2. 若验收要求严格的全局 150 QPS，改用 Durable Objects 做按 `<appId>:<接口名>` 分片的计数器（Cloudflare 文档给出的严格限频做法）。**启用前先核对 Durable Objects 的计费，列清单给 Aco 确认，不自行开通。**
  3. 不用 PostgreSQL 做每次调用一次写入的计数（会放大数据库写入）。
- 限频阈值写成常量 `RUNTIME_RATE_LIMIT_QPS = 150`，按应用覆盖的机制待定。

### 10.3 授权与加白
| 能力 | 条件 | 不满足时 |
|---|---|---|
| 排行榜 | 该版本上传页勾选了“用户头像昵称授权”（`catalog_releases.nickname_auth`） | 1005 |
| 云存储 | `app_capability_grants` 里有 `cloud_storage`（内测加白，xhs §3.15；是否保留待定 O12） | 1006 |
| AI 文本 | `app_capability_grants` 里有 `ai_text`（内测加白，xhs §3.10；是否保留待定 O10） | `AI_NOT_ALLOWED` |
| 赞赏（后续） | `app_capability_grants` 里有 `reward` | 待定 O19 |
授权查询失败（数据库不可用等）→ 2008。加白由 open 管理后台按应用开关（路由见 12），不在创作者页出现。

### 10.4 云存储
- 隔离：所有 SQL 都带 `app_id = <宿主给的 appId> AND user_id = <会话用户>`；没有任何创作者接口、管理后台页面读这张表（P8-33 用代码检索 + 越权用例验证）。
- `add`：对每一项独立执行 `INSERT … ON CONFLICT DO NOTHING`，id 由服务端生成（24 位十六进制 = 4 字节秒级时间戳 + 8 字节随机，使按 id 排序约等于创建顺序）；主键冲突 → 该项 `FAILED`，响应码 2005。
- 批量非事务：一个批次内逐条自动提交，不包事务；单条失败不影响其它条。数据库连接中断或超时、无法判断某条是否已落库 → 该条 `UNKNOWN`（不返回 id 则为 `""`），响应码 2004；整批都有结果但部分 `FAILED` → 响应码 2003；两者同时出现按 2004。线格式草案：HTTP 200，`{ok:true, code, data:[{id,status}]}`，SDK 把 2003/2004 当成功 resolve，由应用逐项判 `status`；宿主到服务端整体没有响应（超时）时 SDK reject `errCode 2004`。
- `update`：按当前用户、应用、分类及 ID 整行覆盖 `content`，不做版本校验。ID 不存在或分类不一致，该项 `FAILED`，不插入、不迁移；其他项继续。迟到的更新不能复活用户已经删除的记录，只有 `add` 可以创建。
- `query`：`ids` 点查（要求 `collection`，最多 100 个，不返回分页字段）；`collection` 分页；都不传跨 collection 分页。游标是不透明字符串，内含游标版本号（版本变更后旧游标失效，需从首页重查）与上一条的 `(collection,id)`；排序草案按 `(collection, id)` 升序（文档未写排序，待定 O12）。读取失败整次返回错误（2001），不返回空数组冒充无数据。
- `remove`：`DELETE … WHERE id = ANY($ids)`，不存在也成功。
- 大小：Worker 用 `JSON.stringify(content)` 的 UTF-8 字节数判断 ≤ 65536（超 → 该请求 1003）；`items`/`ids` > 100 → 1002，两者都在写库前判断。

### 10.5 排行榜
- 提交：一个数据库事务内写四条（总、月、周、日），每条 `INSERT … ON CONFLICT (app_id, board, period, period_start, user_id) DO UPDATE SET score = GREATEST(old, new), reached_at = CASE WHEN new > old THEN now() ELSE reached_at END`。只保留各周期最好成绩，低分提交也成功；返回总榜历史最高分。同分先达到者靠前（`reached_at` 升序），再以 `user_id` 保证名次唯一。
- `getRankList`：`ORDER BY score DESC, reached_at ASC, user_id ASC LIMIT 100`，名次用 `row_number()`；昵称在读取时从用户资料取，没有则 `null`；不开放 `limit`。
- `getMyRank`：先查该周期自己的行。没有行：若总榜（`all`）也没有 → `NOT_PARTICIPATING`，否则 `NO_SCORE`。有行：数“比我靠前”的行数（`LIMIT 500` 的子查询），小于 500 → `EXACT`，`rank = 数量 + 1`；达到 500 → `OVER_LIMIT`（rank、score 为 null）。
- 榜单不缓存：每次读库，所以正常路径不会产生 2002；错误码和 SDK 的退避逻辑照 xhs 保留，仅在服务端明确声明榜单不可读时返回。
- 旧周期的行不删除、不提供查询；是否定期清理待定 O14。

### 10.6 按北京时间重置
- 周期键完全由查询时间算出，**不需要定时任务重置**：新的一天/周/月自然落到新的 `period_start`，旧行不再被查到（“新一期不沿用上期成绩”“无历史榜”）。
- 北京时间固定 UTC+8（无夏令时）：`bj = now + 8h`，取 UTC 字段：
  - `day`：`bj` 的日期；
  - `week`：该日期回退到周一（`(getUTCDay()+6) % 7` 天）；
  - `month`：该月 1 日；
  - `all`：固定哨兵日期 `1970-01-01`。
- Worker 把 `now` 作为参数传入函数（测试可注入时钟），SQL 里不用 `now()` 取周期（`reached_at` 除外）。
- AI 每日次数的“天”同样用北京时间日期；重置时点文档未写，待定 O10。

### 10.7 AI 文本
- 入口 `POST /api/v1/runtime/ai/generate`：先限频，再登录、再加白（`AI_NOT_ALLOWED`），再校验 `messages`（≤ 40 条且 ≤ 12000 字符）、`max_output_tokens`（> 2048 收敛为 2048）、`temperature`（0–1.5），再扣次数，再调模型。
- 次数：`rt_ai_usage (user_id, day_bj)` 计数，`INSERT … ON CONFLICT DO UPDATE SET n = n + 1 WHERE rt_ai_usage.n < 100 RETURNING n`，无返回行 → `AI_QUOTA_EXCEEDED`。计数口径（按用户还是用户×应用、失败是否计数）待定 O10。常量 `AI_DAILY_LIMIT = 100`。
- 内容审核：system prompt、用户输入、模型输出都要审核，命中 `AI_CONTENT_BLOCKED`；审核实现待定 O10。
- 模型提供方与模型名待定 O10；调用模型用的凭证只放 Worker secret，不进包、不进文档、不进日志。不做计费中转，不向创作者或用户计费。
- `request_id`：平台生成的 UUID，写入 Workers 日志（不写 prompt 与输出内容），成功响应带回。
- 不保存会话内容。

### 10.8 赞赏（后续阶段）
接口见 9.6.5。v3.0 不创建支付表、不接支付渠道。需要的时候在 `app_capability_grants` 的 `reward` 之上增加赞赏记录表，字段与渠道全部待定 O19。

## 11. 数据库

沿用现有表（`catalog_apps`、`catalog_releases`、`release_reviews`、`preview_tickets`、`publication_events` 等），改动如下：

| 表 | 变更 |
|---|---|
| `catalog_apps` | 新增 `type text NOT NULL DEFAULT 'zip' CHECK (type IN ('zip'))`；MVP 不据此分叉逻辑，前端不展示 |
| `catalog_releases` | `channel` 保留列，MVP 只写 `stable`；新增 `extracted_prefix text`（R2 解压前缀，见 8.4）；新增 `nickname_auth boolean NOT NULL DEFAULT false`（上传页“用户头像昵称授权”勾选） |
| `catalog_targets` | `display` 约束去掉 `page`、`tab`（迁移里先只读检查现有行；有行则报告，不删除或改写历史证据） |
| `release_reviews` | 新增 `checklist jsonb NOT NULL DEFAULT '{}'`（6.3 的 8 项勾选结果） |
| `preview_tickets` | 新增 `preview_session_hash`、`preview_session_expires_at`（7.3；只存哈希） |
| `creator_projects` | `engine` 约束仍含 `opengame`/`openmotion`；MVP 不再写入该表，是否清理待定 O7 |

新增表（草案；迁移用新的编号文件，不改已有迁移；`user_id` 的类型与外键以现有用户表为准）：

```sql
-- 云存储：用户 × 应用隔离
CREATE TABLE rt_cloud_records (
  app_id        text        NOT NULL,
  user_id       <同用户表主键类型> NOT NULL,
  id            char(24)    NOT NULL CHECK (id ~ '^[0-9a-f]{24}$'),
  collection    text        NOT NULL CHECK (length(collection) > 0),  -- 长度上限待定 O12
  content       jsonb       NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  content_bytes integer     NOT NULL CHECK (content_bytes <= 65536),  -- Worker 按 UTF-8 JSON 计算
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, user_id, id)
);
CREATE INDEX rt_cloud_records_coll ON rt_cloud_records (app_id, user_id, collection, id);

-- 排行榜：每个周期一行，周期键由北京时间算出（见 10.6）
CREATE TABLE rt_leaderboard_scores (
  app_id       text             NOT NULL,
  board        smallint         NOT NULL CHECK (board BETWEEN 1 AND 5),
  period       text             NOT NULL CHECK (period IN ('all','month','week','day')),
  period_start date             NOT NULL,           -- all 用 1970-01-01
  user_id      <同用户表主键类型> NOT NULL,
  score        double precision NOT NULL CHECK (score BETWEEN -1000000 AND 1000000),
  reached_at   timestamptz      NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, board, period, period_start, user_id)
);
CREATE INDEX rt_leaderboard_rank ON rt_leaderboard_scores
  (app_id, board, period, period_start, score DESC, reached_at ASC, user_id);

-- AI 文本：每用户每天次数（北京时间日期）
CREATE TABLE rt_ai_usage (
  user_id <同用户表主键类型> NOT NULL,
  day_bj  date    NOT NULL,
  n       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_bj)                      -- 口径待定 O10
);

-- 平台开通：云存储、AI 文本、（后续）赞赏
CREATE TABLE app_capability_grants (
  app_id     text        NOT NULL,
  capability text        NOT NULL CHECK (capability IN ('cloud_storage','ai_text','reward')),
  granted_by <同用户表主键类型> NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, capability)
);
```
- 这些表只被 `/api/v1/runtime/*` 与 open 后台加白接口访问；创作者接口不读 `rt_*`。
- 数据库访问走 Hyperdrive；迁移的执行方式沿用现有迁移流程，不在本规范里新增。

## 12. API

基础前缀 `web.aitab.de/api/v1`，同源调用，沿用主站 CSRF/Origin 规则；API 响应一律 `Cache-Control: no-store`。

已有（P8）：创建候选、上传包、提交审核、查审核记录、创建预览票据、兑换预览票据、公开发布信息；open 后台的审核/发布/暂停/回退。

创作者（新增）：
| 路径 | 作用 |
|---|---|
| `GET /creator/apps` | 我的应用列表 |
| `POST /creator/apps` | 新建应用（appId、名称、kind） |
| `GET/PUT /creator/apps/:appId` | 读/改应用资料 |
| `GET /creator/apps/:appId/releases` | 版本历史与创作者可见状态 |
| `GET /creator/releases/:releaseId` | 版本详情、校验报告 |
| `PUT /creator/releases/:releaseId` | 改候选版本资料，含 `nicknameAuth` |
| `GET /creator/guide` | 规范版本、Skill 下载地址、口令文本 |
| `POST /creator/preview/redeem` | 兑换二维码里的票据，返回 `previewSession` 与运行地址 |

运行时服务（新增，由桌面宿主页调用，请求体都带 `{appId, mode, previewSession?}`）：
| 路径 | 对应 SDK | 限频键 |
|---|---|---|
| `POST /runtime/cloud/add` | `addCloudStorage` | `<appId>:cloud.add` |
| `POST /runtime/cloud/update` | `updateCloudStorage` | `<appId>:cloud.update` |
| `POST /runtime/cloud/query` | `queryCloudStorage` | `<appId>:cloud.query` |
| `POST /runtime/cloud/remove` | `removeCloudStorage` | `<appId>:cloud.remove` |
| `POST /runtime/rank/submit` | `submitScore` | `<appId>:rank.submit` |
| `POST /runtime/rank/list` | `getRankList` | `<appId>:rank.list` |
| `POST /runtime/rank/me` | `getMyRank` | `<appId>:rank.me` |
| `POST /runtime/ai/generate` | `model.generateText` | `<appId>:ai.generate` |

响应：成功 `{ok:true, data}`（批量写另带 `code`，见 10.4）；业务失败 `{ok:false, errCode, errMsg}`；限频 HTTP 429 且 `errCode` 2009；网关层失败不带 `errCode`。

open 后台（新增）：
| 路径 | 作用 |
|---|---|
| `GET/PUT /admin/apps/:appId/capabilities` | 读/开关 `cloud_storage`、`ai_text`（后续 `reward`） |

运行域（Worker 入口，不属于 API）：
`GET app.aitab.de/:appId/:version/*`、`GET app.aitab.de/preview/:previewSession/*`、`GET app.aitab.de/__aitab/sdk.v1.js`。

CORS：用户 API 白名单去掉 旧独立创作者域，仅 `https://web.aitab.de`；管理 API 仅 `https://open.aitab.de`。运行域不在 API 白名单里。

## 13. P8 验收（取代现有 P8-01 … P8-11，共 43 项）

“沿用”表示语义不变、旧证据可作参考，但改动后必须重跑再标 passed；初始状态全部 `pending`（除另有说明）。

| ID | 检查 | 通过条件 | 与旧项 |
|---|---|---|---|
| P8-01 | 创作者四页 | `source/admin` monorepo 里单独构建的 creator 应用，`base` 为 `/creator/`，由主站 Worker 挂到 `web.aitab.de/creator`；4 页可用，菜单只有这四页；用主站登录，无独立 Cookie，不在 `open.aitab.de`、不经过 Access、不用管理员会话；无解释性文案；没有 旧独立创作者域 引用；页 2 有“用户头像昵称授权”勾选 | 改写 P8-01 |
| P8-02 | 包校验 | 拒缺失 manifest/入口、HTML 数量不为一、非法路径、`__aitab/` 保留路径、越权外链、hash 不匹配。上传 ZIP 上限：32 MiB（33,554,432 字节）；恰好上限可通过，超一字节返回 413。声明超限不读请求体；无声明按实际字节中断。本地检查器结论一致。条目数、单文件和解包总量上限另验。 | 沿用 P8-02 |
| P8-03 | 类型与禁止项 | 白名单（`.html .css .js .png .jpg .jpeg .gif .webp .svg .woff .woff2 .json`）外扩展名、内联 `<script>`、`on*=`、`javascript:`、外部地址被拒；`fetch(`、`XMLHttpRequest`、`eval`、`WebAssembly`、`localStorage`、`window.xhs` 等字样出提示不拒；带 SVG 命名空间的真实包不误报 | 新增 |
| P8-04 | manifest | 非空 `permissions` 被拒（`PERMISSIONS_NOT_USED`），缺省或空数组通过；`display` 不接受 `page`/`tab`；`appId`/`version` 与后台一致 | 改写 |
| P8-05 | 本地校验一致 | 同一批好包/坏包，`aitab-check.mjs` 与服务端结论逐项一致，退出码与 JSON 结构符合 3 | 新增 |
| P8-06 | Skill 与口令 | 下载包内文件齐全（含 `examples/`）、规范版本号一致；口令按钮复制出的文本含当前版本与下载地址；SKILL.md 含 4.2 的替换对照与调用规则 | 新增 |
| P8-07 | 候选与类型字段 | 上传生成候选，未审核候选不进公开目录；`catalog_apps.type` 默认 `zip`，UI 无类型选择 | 沿用 P8-03 + 新增 |
| P8-08 | 版本冻结 | 候选修改使旧审批失效；已发布版本不被新上传覆盖 | 沿用 P8-05 |
| P8-09 | 审核可追溯 | 审核记录绑定包 hash、manifest hash、设备证据、清单勾选 | 沿用 P8-06 + 清单 |
| P8-10 | 审核清单 | 清单 8 项可勾选并落库；`kind=game` 缺“首关可玩”不能通过；包内有 `submitScore` 而未勾选昵称授权，自动项 3 不通过 | 新增 |
| P8-11 | 发布原子性 | 资源准备失败保留旧有效版本，目录不指向坏包 | 沿用 P8-07 |
| P8-12 | 预览与二维码 | 预览票据 30 分钟、单次兑换；二维码内容含 `#` 后密钥；手机扫码在页内 iframe 运行 | 改写 P8-04 |
| P8-13 | 预览权限分离 | 仅上传者与审核人可见；他人、过期、已兑换、旧票均被拒；预览不继承正式运行权限 | 沿用 P8-08 |
| P8-14 | 运行响应头 | 运行域任一响应含 8.1 的 CSP（`sandbox allow-scripts`、`connect-src 'none'`、无 `unsafe-eval`、无 `wasm-unsafe-eval`、`frame-ancestors` 仅主站）、Permissions-Policy 等；静态文件带 `ACAO: *`，API 路径 0 命中 `*` | 新增 |
| P8-15 | 只能在 iframe 里打开 | 直接访问（`Sec-Fetch-Dest: document`、缺失）→ 302 到 `web.aitab.de`；`iframe` 值正常；子资源值正常；`Vary` 存在；目标浏览器都发该头；宿主 iframe 属性只有 `allow-scripts`，无 `allow-same-origin`、无 `allow-forms`、无 `allow="fullscreen"` | 新增 |
| P8-16 | 读不到主站数据 | 应用内读 `document.cookie` 为空、访问 `localStorage`/`indexedDB` 抛安全异常；运行域请求携带的主站 Cookie 数 0 | 新增 |
| P8-17 | 应用间隔离 | 应用 A 读不到应用 B 的本地缓存与云存储；伪造消息里的 appId 无效 | 新增 |
| P8-18 | 外网请求被拦 | 包内页面 `fetch`/XHR（含请求本包文件）、WebSocket、EventSource、外部 img/script/font 全部失败；包内 `<img>`/`<script>`/`<link>` 引用本包文件成功 | 新增 |
| P8-19 | SDK 握手与来源 | 握手前调用失败且 `errMsg` 为 `...:fail not ready`、无 `errCode`；来源不是该 iframe、origin 不是 `null`、token 错、版本错、方法不在白名单的消息都被丢弃；`window.aitab` 只含已开放方法 | 新增 |
| P8-20 | 本地缓存 | `setStorage/getStorage/getStorageInfo/removeStorage/clearStorage`：数据必须是 JSON 字符串；单 key 1 MB、合计 10 MB 边界；key 不存在时成功且 `data:""`；`encrypt` 与写入不一致时不返回明文（O20 定后补断言）；按用户×应用隔离，`clearStorage` 只清本应用；不使用浏览器存储回退 | 改写（原 SDK 存储与存档） |
| P8-21 | 调用约定、可用性与版本 | Promise 与 `success/fail/complete` 两种形态（有回调返回 `undefined`）；成功 `errMsg:"<api>:ok"`；失败 `{errMsg:"<api>:fail …", errCode?}`；本地参数错误 10001 且不发请求；`getLaunchOptions` 与 `launchOptions` 一致；版本缺失时状态为“版本未知”，不走浏览器存储；方法缺失时示例包能降级 | 改写（原能力探测与错误码） |
| P8-22 | 运营管理 | 暂停/恢复/回退在 open 后台可审计，运行域即时生效；暂停后 `/runtime/*` 调用失败 | 沿用 P8-10 |
| P8-23 | 创作者页文案 | 4 页 + 审核页逐页检查，只有必要文案 | 新增 |
| P8-24 | 无独立创作者部署 | 创作者前端只存在于 `source/admin` monorepo 的单独应用中；仓库内无 `aitab-creator` Worker、无 Creator 单独 OIDC client、CORS 无 旧独立创作者域；不部署到 `open.aitab.de`，不经过 Access，不使用管理员会话，无独立二级域名 | 新增 |
| P8-25 | 完整闭环 | 一个真实 zip 游戏（含本地缓存、云存储、排行榜调用）：上传→校验→预览→审核→发布→应用中心添加→桌面 iframe 窗口运行；电脑与已验证手机留证；篡改与越权资源被拒 | 合并 P8-09、P8-11（初始 deferred：需真机） |
| P8-26 | zip 走原窗口路径 | `resolveAppFrame` 对合法运行域地址返回 `{kind:'zip',src}`，非法地址返回 `null`；宿主按目录指针或预览会话拼地址，不采用桌面记录里未经校验的 `iframeSrc`；`restored-tool-frame.mjs` 对 `zip` 使用运行域地址、`sandbox` 恰为 `allow-scripts`、`referrerpolicy=no-referrer`；`external` 分支行为不变 | 新增（连续原项目） |
| P8-27 | 登录门沿用 | 需要登录的 zip 应用未登录时被 `app-login-gate` 拦住；登录后可打开；`resolveAppFrame` 能识别 zip 地址，不会被门误判为“应用失效” | 新增（连续原项目） |
| P8-28 | 无打开外链入口 | zip 应用内 `window.open` 无效（无 `allow-popups`）；SDK 没有打开外链的方法；宿主不得把 zip 消息转到 `web-compat.js` 的 `window.open`；`web-compat.js` 的 `openUrl` 行为不变 | 新增（连续原项目） |
| P8-29 | 主站、管理和私有运行凭证隔离 | 主站及管理会话 Cookie 均为 host-only，运行域不得收到二者。公开与预览响应不设会话 Cookie。仅私有运行交换可按 §8.5 写独立短期运行 Cookie；缺少或错配时无文件响应。 | 新增 |
| P8-30 | 云存储：新增与查询 | `addCloudStorage` 返回按位置对应的 `{id,status}`，id 为 24 位十六进制；`queryCloudStorage` 三种模式（`ids` 点查要求 `collection` 且无分页字段 / 单 collection 分页 / 跨 collection 分页）；`limit` 默认 20；末页无 `nextCursor`；游标版本变更后旧游标失效；读取失败整次 reject | 新增 |
| P8-31 | 云存储：更新与删除 | `updateCloudStorage` 整行覆盖（未提交字段不保留）、无版本校验后写覆盖；同批重复 id 被拒；`removeCloudStorage` 幂等（不存在也成功）；重复 id 在 SDK 本地 10001 且未发请求 | 新增 |
| P8-32 | 云存储：批量、配额与逐项状态 | 100 条通过、101 条 1002；`content` 65536 字节通过、65537 字节 1003；`content` 传字符串本地报错；批量不包事务，注入一条失败后其余条目仍写入且响应码 2003；注入连接中断得到 `UNKNOWN` 与 2004 | 新增 |
| P8-33 | 云存储：隔离与创作者不可见 | 用户 A 读不到用户 B 的数据；应用 A 读不到应用 B 的数据；换设备同账号可读回；创作者接口、管理后台接口、代码检索中无读取 `rt_cloud_records` 的路径（除 `/runtime/cloud/*`） | 新增 |
| P8-34 | 排行榜：提交 | 分数 ±1,000,000 通过、超出与非有限值 1004；低分提交成功并返回总榜历史最高分；高分提交更新各周期；总/月/周/日四行同一事务写入（注入失败则四行都不变）；同分先到者靠前、名次不并列 | 新增 |
| P8-35 | 排行榜：查询与名次 | `getRankList` 固定 100 条、降序、`nickname` 缺失为 `null`；`board` 1–5、`period` 四个枚举，非法值本地 10001 且未发请求；`getMyRank` 四个 status 各有用例，500 名边界（第 500 名为 `EXACT`、第 501 名为 `OVER_LIMIT`） | 新增 |
| P8-36 | 排行榜：北京时间重置 | 注入时钟：北京时间周日 23:59:59 → 周一 00:00:00，日榜与周榜切换；月末 → 次月 1 日 0 点，月榜切换；总榜不重置；新一期不含上期成绩；API 里没有历史榜单查询；服务器时区不同（UTC）结果一致 | 新增 |
| P8-37 | 授权与降级 | 未勾选昵称授权的版本调用排行榜 1005；未加白应用调用云存储 1006；加白后可用；授权查询失败 2008；示例包在 1005/1006 下隐藏入口且不报错 | 新增 |
| P8-38 | 限频 | 每应用每接口 150 QPS：超限 429 + `errCode 2009`，且发生在鉴权之前（未登录请求超限也得到 2009）；不同应用、不同接口互不影响；批量调用按一次计；实现方式按 O13 | 新增 |
| P8-39 | AI 文本 | `createModel().generateText()` 返回 `choices` 与 `request_id`；`messages` 40 条/12000 字符边界；`max_output_tokens` 超 2048 收敛；`temperature` 越界本地 10001；第 101 次当日调用 `AI_QUOTA_EXCEEDED`；未加白 `AI_NOT_ALLOWED`；审核命中 `AI_CONTENT_BLOCKED`；`choices` 为空时示例包不报错；包内、日志、响应中无模型 key | 新增 |
| P8-40 | 服务端不缓存 | 所有 `/api/v1/runtime/*` 响应 `Cache-Control: no-store`；代码检索无对用户数据、榜单、API 响应的 KV / Cache API / 内存缓存写入；同一榜单连续两次读取都发生数据库查询；榜单缓存只出现在示例包的应用端代码里 | 新增 |
| P8-41 | 其余 API 的阶段与占位 | 9.6.6 与 9.6.5 里标“后续”的方法在 `window.aitab.miniTool` 上不存在（`typeof` 不是 `function`），示例包能降级；`getWindowInfo` 返回 9.6.1 的字段且 `menuButtons.back/me/share/capsule` 为 `null` | 新增 |
| P8-42 | 赞赏接口定义 | `sdk.d.ts` 保留后续接口与错误码 10001、10002；创作者 SDK 和运行域无支付方法或路由，运行域来源的支付回调被拒；正式环境无真实支付密钥，测试渠道不能产生真实交易。保留既有测试订单、账本及历史记录 | 新增 |
| P8-43 | 数据库迁移 | 新迁移文件创建 `rt_cloud_records`、`rt_leaderboard_scores`、`rt_ai_usage`、`app_capability_grants` 及 `catalog_apps.type`、`catalog_releases.nickname_auth`、`release_reviews.checklist` 等；约束（id 格式、`content_bytes ≤ 65536`、`board 1–5`、分数范围）可用违规插入验证；不改已有迁移；可在测试库重复执行 | 新增 |

总验收项数：144 − 11 + 43 = **176**。

## 14. 后续版本清单（不进 v3.0）
外链应用、下载应用；赞赏与支付（9.6.5、10.8）；9.6.6 里的原生能力接口（笔记、相册、临时文件、文件系统、评论区、定位、振动、陀螺仪、分享、屏幕常亮）；Dedicated Worker（O18）；第三方 Agent 管理与上传令牌（4.4，G06 后）；服务端校验排行榜；含后端应用（Dynamic Workers 或 Workers for Platforms 评估）；beta 通道；模板/低代码不做。

## 15. 待定清单（Aco 拍板）
| 编号 | 问题 | 我的建议 / 状态 |
|---|---|---|
| O1 | 上传包体积上限与解包总量上限 | 上传限制只使用 `source/workers/src/packages/size.mjs` 的 `MAX_PACKAGE_BYTES`（文案 `PACKAGE_SIZE_LABEL` 自动生成）；解包总量独立使用 `zip.mjs` 的 `MAX_TOTAL_BYTES`。调上传限制只改前者，不复制或另设上传数字。 |
| O2 | 文件类型白名单 | **已定**：照搬 xhs §2.6 的 12 种（2.4） |
| O3 | SVG 命名空间等误报处理 | 验收时看是否误报，再决定加白名单 |
| O4 | “首屏可交互”的时限 | 只记录实测，不设秒数线 |
| O5 | 包解压写 R2 的时机 | 上传通过校验后就解压到预览前缀，发布时复制到正式前缀 |
| O6 | 本地缓存限额 | **已定**：单 key 1 MB、合计 10 MB（xhs §3.7）；MB 换算待实现时定 |
| O7 | 停用 `creator_projects` | MVP 不写入，保留表，后续迁移再清理 |
| O8 | zip 的 iframe 是否加 `allow-forms` | **已定：不加** |
| O9 | 宿主版本号体系；各 API 的最低版本数值（xhs 为 9460、9510 等客户端版本） | 实现时定一个整数版本；MVP 所有已开放接口同一起点 |
| O10 | AI 文本：模型提供方与可用模型名；内容审核实现；每日 100 次按“用户”还是“用户×应用”、重置时点、失败是否计数；是否保留“内测加白” | xhs 文档未写这些细节；先按 10.7 草案实现，模型与审核服务开通前列清单给 Aco 确认 |
| O11 | AI 错误标识（`AI_NOT_ALLOWED` 等）放在失败对象哪个字段 | 草案：放 `errCode`（字符串） |
| O12 | 云存储：加白、命名/长度、总量、分页与批量格式 | 按 10.4 草案。已定：update 不存在的 ID 或分类不匹配逐项 FAILED，不新建、不迁移；只允许 add 创建。 |
| O13 | 限频实现：近似（Workers Rate Limiting 绑定）还是严格（Durable Objects） | 先用绑定；要严格再评估 Durable Objects 计费，Aco 确认后才开通 |
| O14 | 排行榜旧周期数据的清理时机 | v3.0 不清理 |
| O15 | 预览会话对云存储、排行榜、AI 次数的处理 | 草案：预览不写排行榜，不扣 AI 次数；云存储写独立预览命名空间并随预览过期清理 |
| O16 | `alert`/`confirm`：xhs 里可用，但 sandbox 没有 `allow-modals` 时不可用 | 先不加 `allow-modals`；示例包与 Skill 提示不要依赖原生弹窗 |
| O17 | 摄像头、麦克风（xhs 允许，需系统授权）；`<input type=file>` 仅图片/视频的限制 | v3.0 先关（`Permissions-Policy` 禁用），要开再改 iframe `allow` 与响应头 |
| O18 | Dedicated Worker（xhs §2.8，客户端 9.53+）：不透明源 iframe 里能否从包内加载 classic Worker 需实测 | v3.0 先关（`worker-src 'none'`） |
| O19 | 赞赏：支付渠道、赞赏对象、金额与频控、入口开关 | 后续阶段，全部待定 |
| O20 | `encrypt` 参数的含义与实现方式 | xhs 未写；先接受参数并要求读写一致 |
| O21 | 本地缓存超额时的 `errCode` | xhs 未写，待定 |
