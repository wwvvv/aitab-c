# S6 创作者中心实施方案（只读）

状态：实施前方案，不代表代码已改、环境已验证或任何 P8 项已通过。依据 `CREATOR-REWRITE-OMP.md`、`CREATOR_PUBLISHING.v3.1.md`、`OMP-EXECUTION-ORDER.md` 与当前仓库路由/PG 实现整理。执行仍须逐批确认：每批先对照当时源码列本批改动和检查，等 Aco 确认，再实施、验证、报告；不得把本方案视为改代码授权。

## 目标与边界

按 v3.1 将 zip 网页包上传、校验、预览、审核、发布并在桌面 iframe 运行；平台能力由宿主 `window.aitab` 提供。创作者后台是 `https://web.aitab.de/creator`，`source/admin` monorepo 独立构建、`base=/creator/`，复用主站用户会话；非 `open.aitab.de` 管理界面，无独立域名、Worker、OIDC client 或管理员会话。运行域为 `https://app.aitab.de`，只在桌面 iframe 中运行，sandbox 仅 `allow-scripts`，不授予同源、表单、弹窗或下载能力。应用无自有后端、不得自行联网；本地校验与服务端结论一致。开源应用由 Aco 改造成规范 zip 后走同一路径，不设托管应用路线。

不做：修改 `D:\opt\ddlitab`；开 Cloudflare 资源、DNS、HD-HL 配置或付费服务；第三方 Agent 上传、引擎/Studio、赞赏支付、外链/下载应用、独立标签页运行。不得新增未经规范支持的数值或能力；O10/O12/O14/O15/O20/O21 等未决项按 v3.1 草案与 `CREATOR-REWRITE-OMP.md` 规定处理并在该批提案标明。任何真实模型提供方接入、DO、云端发布等需另行明确批准。

## 当前代码与接入基线（只读观察）

- `source/workers/src/pg/router.mjs` 已有 `/api/v1/creator/invitations*`、`/creator/grants*`，运行时 resolve/tickets/sessions/bridge，以及发布相关 creator releases 的创建、包上传、提交审核、审核读取、preview tickets、公开 release 查询路由。`source/workers/src/pg/publication.mjs` 已实现包上传与校验入口、状态转换、审核记录、原子发布/回退、预览票据创建与兑换；F2 应先核对现状与测试，避免重复实现。
- `source/workers/src/pg/runtime.mjs` 已有目录运行授权、ticket/session/bridge 基础；当前存在的 runtime API 不等同于 v3.1 的云存储、排行榜、AI 能力。
- S6 顺序及前置：S1 文档标注 → F1；S3 数据库 → F2；S2-b 本地双源 → F3；S4 新 API 前端迁移 → F4；F2 → F5；F3+F4 → F6；S3+F2 → F7；F7 → F8；全部批次 → F9。未满足前置时只读盘点并记录阻塞，不越批实现。
- `D:\opt\ddlitab` 是只读参考。桌面改动仅落本仓 `source/webos/ddli-lite` 的现有打开窗口路径；若 B 批迁移未就绪，F4 的代码工作延后，仅保留只读提案。

## 分批实施契约

### F1｜规范与验收文档

**前置：** S1 文档标注完成。**范围：** `CREATOR-REWRITE-OMP.md` §2.1/2.2 所列规范与决策文档、路由/域名样例、验收三处（`acceptance.json`、`ACCEPTANCE.md`、`steps/P8.md`）、P13-02、P2-15、文档校验器/检查产物及仍残留旧说法的文件；以该清单逐项核实。旧 `CREATOR_PUBLISHING.md` 与 v3.1 的替换按仓库确认的保留/归档习惯操作。**契约：** P8 统一为 P8-01–P8-43，计数 176；P13-02 三入口；P2-15 白名单移除 creator 域；固定三入口，运行域 `https://app.aitab.de`，旧 creator 域文档引用清零。文档/代码校验产物只在获准实施阶段按实际生成更新。**验收：** `python checks/validate_docs.py --schema`；核对三处 P8 一致、旧域名/旧 P8 引用为 0。**回滚：** 本批仅文档；失败时恢复本批改动，保留原始文件，不改变业务代码或验收状态。

### F2｜包规范、PG/API 与发布服务

**前置：** S3 数据库已具备，F1 规范基线确认。**范围：** `source/workers/src/packages/{inspect,zip}.mjs`、PG publication/router/CORS、仅新增迁移（不改已有迁移）、必要测试及本地零依赖 `aitab-check.mjs`。包白名单、唯一 HTML、保留路径、权限和 display 限制、禁止项、警告项、现有包体上限以 v3.1 §2–3 为准；发布 API 与预览兑换按 §7/§12 补齐，`nicknameAuth`、review checklist、预览票据哈希等按既有清单核实。API `no-store`，CORS 移除旧 creator origin。sandbox policy 仅 `allow-scripts`。**验收：** P8-02/03/04/05/07/08/11/13（服务端部分）；同一好/坏包由本地与服务端得到一致结果。**回滚：** 保留新增迁移文件，不擅自回滚已执行数据库迁移；若测试库已迁移，依迁移兼容/前向修复方案处理，先暂停写入并记录，不删除数据；代码回退到上个可用版本，不能覆盖既有发布包。

### F3｜运行域 Worker

**前置：** S2-b 本地双源；与 F2 合并需接口契约确认。**范围：** 本地运行域 Worker 与本地 wrangler 占位配置；路由 `/:appId/:version/*`、`/preview/:previewSession/*`、`/__aitab/sdk.v1.js`，R2读取逻辑按仓库现有绑定抽象；CSP/安全头依 v3.1 §8.1，iframe 以外文档导航 302 到 web 并正确 `Vary`，HTMLRewriter 注入握手和 SDK 骨架。仅本地模拟，不配真实资源。**验收：** 本地可测 P8-14/15/16/18/29；Cookie host-only 与 app origin 不携带主站/管理会话须由本地隔离源向量验证，不能以静态配置代替。**回滚：** 仅撤销本批本地路由/配置/代码；不触碰 DNS、线上路由、Worker 资源或数据。

### F4｜桌面 zip iframe 路径

**前置：** S4 前端已迁新 API，B 批桌面源已迁入本仓。**范围：** `source/webos/ddli-lite/src/external-iframe-components.mjs` 的 `resolveAppFrame`、`src/browser/restored-tool-frame.mjs`、现有 login gate 相关必要改动、测试与组装补丁；只在现有路径插入 `kind:'zip'`，宿主按发布指针/预览会话构造地址再校验。zip sandbox 恰为 `allow-scripts`、`no-referrer`；external 原样。不得改 `web-compat.js` 的 `openUrl`，不得把 zip 消息转成 `window.open`。**验收：** P8-26/27/28；覆盖合法运行 URL、非法 URL、iframe 属性、登录门和装配。**回滚：** 只回退本批桌面分支/测试；恢复旧窗口路径，保留本地/外链行为。

### F5｜Creator 四页

**前置：** F2；可见部署路径依赖主站 Worker 已有挂载能力，但不在本批开资源。**范围：** `source/admin` workspace/turbo 与新增独立 creator app（建议 `apps/creator`），共享现有组件、单独构建、`base=/creator/`；四页严格按 v3.1 §5：应用列表、上传更新、提交审核、审核状态。主站会话及权限；Skill/口令、校验结果路径与错误码、版本资料与头像昵称授权、预览链接/二维码、审核意见与恢复入口。管理审核清单仍留 open 后台。文案只含操作必要内容和真实状态。**验收：** P8-01/06/09/10/12/13/22/23/24；更新 `PROGRESS.md` 事实状态，不预标。**回滚：** 移除/回退新 app 的 workspace 注册与主站本地挂载改动；不得改变管理后台包或会话边界。

### F6｜SDK 与宿主本地缓存

**前置：** F3、F4。**范围：** SDK 完成 `window.aitab={ready,launchOptions,miniTool,AI}` 骨架与已开放方法、Promise/callback 约定、错误格式、参数本地校验；宿主 postMessage 对 `source`、`origin==='null'`、frameToken、版本、白名单逐项校验，appId 取宿主记录；本地缓存放宿主 IndexedDB，用户×应用隔离，1 MiB/key、10 MiB 总量；同步 `sdk.d.ts`、Skill examples。严格遵循 v3.1，不实现未定义额外行为。**验收：** P8-17/19/20/21/41（限定 getWindowInfo/方法占位）/42；云存储隔离部分留 F7。**回滚：** 停用新增 SDK bridge 并保留原窗口功能；IndexedDB 新命名空间可停用但不清除用户数据。

### F7｜云存储、排行榜、授权与限频

**前置：** S3、F2；仅允许测试库连通与测试库迁移，且不可创建/修改 Cloudflare 或 HD-HL 配置。**范围：** 新迁移四张运行时/授权表；`source/workers/src/pg` 服务及路由、限频本地绑定占位与测试。接口与逐项状态、批量/字节上限、排行榜周期/排序、授权错误码和 O10/O12/O14/O15 草案严格依 v3.1 §10–12。用户数据不得进入 KV、Cache API、内存缓存或 API 响应缓存；创作者/管理接口不得读取云存储用户记录。DO 不启用。**验收：** P8-30–38、P8-40、P8-43，以及 P8-17 云存储隔离；注入时钟测试北京时间周期边界、授权失败及限频 429。**回滚：** 代码可回退；测试库只前向修复，不删表/数据；停用路由前先确认无测试调用者。绝不触碰生产库/资源。

### F8｜AI 文本

**前置：** F7；真实服务提供方尚未批准/配置时，只实现可替换接口及测试桩，不接付费服务、不写密钥、不记录敏感消息原文。**范围：** `/api/v1/runtime/ai/generate` 与 SDK `AI.createModel(name).generateText(...)`；输入、输出 token 收敛、频次、request_id、错误代码按 v3.1 §10 与 O10/O11 草案，不自造界限。使用 AI 的包不得经第三方 Agent 上传（该通道不属于本阶段）。**验收：** P8-39；覆盖成功、参数拒绝、额度/内容错误与无密钥行为。**回滚：** 关闭新增 AI 路由/SDK 方法，不抹除用量记录或日志证据；测试桩不得被误认为生产提供方。

### F9｜端到端闭环与事实收尾

**前置：** F1–F8 均完成且各批验收结论有证据。**范围：** 用真实 zip 游戏执行上传→校验→预览→审核→发布→应用中心添加→桌面 iframe 运行；不要求外部部署。重跑 P8-01–43 与 P2-15，PROGRESS/records 记录实际状态及证据；无真机则 P8-25 保持 `deferred` 并说明缺少真机证据。**回滚：** 通过应用既有发布回退将目录指针切回已发布版本；确认旧包仍可读、preview 票据不被当作 launch 凭据；不删除发布物、审核记录或用户数据。失败则停止闭环，记录失败项，不以模拟结果冒充真机或线上验证。

## 全阶段验收与停止条件

每批都要有：改动文件清单、对应 P8 ID、可重复的本地检查命令/结果、失败与未覆盖项、回退点。只在证据满足后更新状态；未运行或环境不具备写 `pending`/`deferred`，不得预标 `passed`。跨源、安全边界、迁移、发布指针任一检查失败即停止后续依赖批次。运行域 G07 的 DNS/TLS/Worker 实际开通属于独立门禁；本方案和本地验证不声称其已开通。