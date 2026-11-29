# 工程验收清单

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 使用方式

以下是工程功能验收清单，机器可读版本为 [acceptance.json](acceptance.json)。初始全部pending；项目实际执行后以该JSON和阶段证据为准。文档结构检查单独写入DOCUMENT_CHECK.json，不自动改变功能验收。

v3.0 MVP 验收范围：P0–P8。P9–P12 为后续版本，状态 `deferred`，本版本不出验收结论。含前端改动阶段的验收同时适用 P1-11 的前端文案硬规则。

## P0 · 基线盘点与新工程准备

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P0-01 | 原工程保护 | 比较开始/结束Git和runtime范围，确认未修改参考工程。 | passed |
| P0-02 | 需求追踪 | 42项决策均有对应专题或阶段，最新管理域名为open.aitab.de。 | passed |
| P0-03 | 现有前端地图 | 记录桌面适配、LightRead、Memora、Admin构建与运行入口，来源可定位。 | passed |
| P0-04 | API基线 | 逐模块登记路径、响应、认证、状态码和前端调用者；缺项明确标注。 | passed |
| P0-05 | 资源依赖 | inventory、图标、WASM、字体、预构建依赖有来源和重建/授权输入方案。 | passed |
| P0-06 | 数据边界 | 旧账号/文件/数据库完整保留；新库和公开资源导入范围分开。 | passed |
| P0-07 | 环境门禁 | VPS、账户、域名、支付、模型、上游依赖均登记验证条件，不填猜测ID。 | passed |
| P0-08 | P1计划 | 提交最小复制/构建计划、风险、真实可用命令与独立目录布局。 | passed |
| P0-09 | HD-HL 盘点 | G03 八项字段（磁盘、OS、已装服务、PG 版本、公网 IP、防火墙、备份现状、地区）全部回填；磁盘容量为实测值，无编造数字。 | deferred |
| P0-10 | 公网条件 | 记录公网可达性、防火墙现状与两种访问方式的判定依据，供 G04 二选一；本项不产生任何变更。 | deferred |
| P0-11 | 备份现状 | 频率、保留、格式、路径四项齐全，与 1Panel → Google 网盘实际配置一致，记录可核对。 | deferred |

## P1 · 独立工程与原前端可复现构建

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P1-01 | 独立构建 | 清洁依赖安装后从授权输入生成用户端/Admin/应用前端，缺失输入明确失败。 | passed |
| P1-02 | 引用自洽 | 构建和运行不依赖旧工程的绝对路径或业务服务器。 | passed |
| P1-03 | 视觉继承 | 现有桌面/设置/分组/窗口关键截图与交互基线保持，不重画原组件。 | passed |
| P1-04 | 资源摘要 | 最终发布资源经所有适配后计算hash，引用和实际文件匹配。 | passed |
| P1-05 | 子路径 | 官方应用路径、深链、刷新、字体、WASM及missing JS正确返回。 | passed |
| P1-06 | 工具锁定 | 确切Node/包管理/CLI/配置schema记录在案，新旧部署单元工具所有者明确。 | passed |
| P1-07 | 环境隔离 | 新本地端口/数据库卷/密钥来源与旧18187运行环境独立。 | passed |
| P1-08 | 基础检查 | 新工程构建、类型与运行时smoke实际执行，命令及日志留存。 | passed |
| P1-09 | 授权清单 | 交付开发环境云资源授权清单（资源名、用途、预估费用、责任人），并留获批记录；未获批时 P2 不创建云资源。 | pending |
| P1-10 | 消费告警 | Workers Paid 消费告警已配置，并有一次真实触发验证记录（阈值、通知通道、触发时间）。 | deferred |
| P1-11 | 前端文案 | 逐页检查所有前端页面，非操作性说明文字计数为 0：无解释性段落、功能介绍、技术细节、开发提示、重复帮助文字。 | passed |

## P2 · 数据库、统一身份与管理安全

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P2-01 | 迁移重放 | 空库创建及重复迁移无破坏，版本和索引符合schema。 | passed |
| P2-02 | 登录与刷新 | 用户注册/登录/退出/刷新/改密按新身份和旧前端契约工作。 | passed |
| P2-03 | 跨Origin认证 | 授权码PKCE/state/nonce/redirect验证，Cookie按Origin隔离。 | pending |
| P2-04 | 后台隔离 | 普通用户和creator无法调用管理API；Access失败、错误audience、备用入口均被拒绝。 | passed |
| P2-05 | 管理员权限 | 不同角色只能执行授权操作，敏感操作审计可追溯。 | passed |
| P2-06 | 事务授权 | 并发撤销/写入遵循服务端事务权限约束，不仅入口中间件验证。 | passed |
| P2-07 | 连接池隔离 | 重复请求和角色/RLS上下文不串用户，超时后client正确释放。 | passed |
| P2-08 | 权威新鲜读 | auth/grant/commerce主连接关闭Hyperdrive缓存，撤销后在线请求按策略失效。 | passed |
| P2-09 | 数据库恢复 | 隔离库完成实际备份还原，记录检查结果而非仅备份成功。 | passed |
| P2-10 | 实测恢复指标 | 隔离库完成实际备份还原并记录实测指标；HD-HL 网盘备份的还原由账号所有者自行执行，本工程不采集该 RPO/RTO，未演练数字不作为承诺。 | passed |
| P2-11 | 连接上限 | 两个 Hyperdrive 配置的 origin_connection_limit 之和加 5 个运维预留后低于 max_connections；数值与调整依据记录在案。 | passed |
| P2-12 | 数据库不可达 | 断开 HD-HL 后登录、支付、邀请领取均返回「服务暂不可用」，无任何成功响应；只读目录按缓存标注或无缓存降级。 | passed |
| P2-13 | 健康检查四层 | Worker 存活、Hyperdrive 连通、PostgreSQL 可查询、隧道存活（若启用）四层分别注入故障，每层失败均被检出并标记整体不可用。 | passed |
| P2-14 | 事务与超时规则 | 代码扫描确认无会话级 advisory lock、无事务内外部调用、SET LOCAL 仅在事务内；六项超时参数与文档一致并在库中可查。 | passed |
| P2-15 | CORS 与 CSRF | 按环境与接口精确授权；正式用户仅 web.aitab.de，管理仅 open.aitab.de；未配置、跨角色、通配、null 不返回来源或凭据头；写请求校验 Origin 和适用的 CSRF 令牌。 | passed |

## P3 · 应用中心、应用库、分享与邀请

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P3-01 | 统一目录 | 应用游戏共用详情/获取/评价模型，公开设备目录保持一致。 | passed |
| P3-02 | 可见性 | 匿名目录/搜索/作者页/OG/缓存不能泄露邀请或私有记录。 | passed |
| P3-03 | 设备图标 | 仅展示审核通过的支持图标，可访问名称存在，无额外常驻技术文案。 | passed |
| P3-04 | 添加幂等 | 重试添加不重复获取记录或桌面意图，接口结果可恢复。 | passed |
| P3-05 | 领取安全 | GET和社交预览不扣名额；POST绑定登录与CSRF；无效代码限流。 | passed |
| P3-06 | 并发名额 | 多并发账号在限额附近兑换，实际成功人数不超额；重复用户不再计数。 | passed |
| P3-07 | 作者范围 | 只覆盖显式合格应用，未来覆盖开关/转让/私有应用边界正确。 | passed |
| P3-08 | 权限分离 | 停用链接、撤销grant、试用过期、已有购买分别生效。 | passed |
| P3-09 | 分享落地 | 普通分享进入公开详情；私有资源、房间、作品使用独立授权。 | passed |
| P3-10 | 官网契约 | canonical与WebOS回退/打开意图联调，未交付官网标记发布门禁。 | passed |
| P3-11 | 运行域门禁 | G07 在 P3 结束前满足：运行域已选定并登记，DNS 与证书就绪记录可查，未编造域名。 | deferred |

## P4 · 运行授权、设备解析与系统胶囊

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P4-01 | 票据防重放 | 重复、过期、错误app/origin/user/nonce的兑换失败，单次消费事务正确。 | passed |
| P4-02 | 持续使用 | 正常刷新/深链/恢复不反复要求桌面点击；关闭宿主不关闭独立编辑器。 | deferred |
| P4-03 | 手机全屏 | 应用占满可用视口，宿主窗口框架和桌面导航隐藏，退出恢复原状态。 | deferred |
| P4-04 | 未适配提示 | 手机访问电脑专用应用显示固定中文，下载和资源初始化未执行。 | passed |
| P4-05 | 客户端引导 | 仅推荐当前设备兼容且已发布客户端，planned版本没有下载按钮。 | passed |
| P4-06 | 胶囊避让 | 横屏、安全区、触控热区、键盘焦点、全屏canvas与关键工具栏不冲突。 | deferred |
| P4-07 | 保存退出 | 未保存/保存失败/取消退出保留内容，任务继续可查询。 | deferred |
| P4-08 | 桥授权 | 错误origin/source/nonce及越界permission消息被拒绝。 | passed |
| P4-09 | 能力向量 | examples解析案例全部满足预期，未知设备不误判为已支持。 | passed |
| P4-10 | 原生体验 | 拖拽、快捷键、导出、路由、视频、游戏输入与旧基线复测。 | deferred |
| P4-11 | 本地隔离 | 运行域未就绪时用本地不同端口模拟隔离 Origin，跨 Origin 访问、Cookie 与桥消息边界验证通过；真实域名验收标注为 G07 之后。 | passed |

## P5 · Local-First、自动缓存、同步、PWA 与对象上传确认

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P5-01 | 状态分离 | 已获取/桌面添加/local_ready/offline_ready分别可观测，失败不冒充完成。 | deferred |
| P5-02 | 缓存中断 | 下载中断/关闭再开继续，校验完成后才切换active版本。 | deferred |
| P5-03 | 其他设备 | 同步图标不下载全包，未适配设备跳过包缓存。 | deferred |
| P5-04 | 账号保护 | 游客/账号A/账号B的本地数据隔离，旧缓存不串号上传。 | deferred |
| P5-05 | 冲突与幂等 | 重复operation、并发编辑、过期revision和删除tombstone正确处理。 | deferred |
| P5-06 | 更新保护 | 编辑中不强制reload，旧页面chunk仍可用，用户文件不被清缓存误删。 | deferred |
| P5-07 | 空间恢复 | quota不足/persist拒绝/浏览器清理给出真实状态和重建/导出路径。 | deferred |
| P5-08 | 离线启动 | 明确支持离线的应用通过断网与重开测试；在线业务不伪装离线成功。 | deferred |
| P5-09 | SW边界 | scope冲突/私有API缓存/跨Origin缓存分别验证，fallback仅用于合法导航。 | deferred |
| P5-10 | 移动实机 | Android及iOS普通浏览器/安装PWA的安全区、软键盘、返回和后台恢复留证。 | deferred |
| P5-11 | 对象上传确认 | 预签名仅走 S3 接口域名；finalize 拒绝伪造大小/hash 与重复提交；>100MB 走分片；孤儿对象可回收核对。 | passed |

## P6 · R2文件服务与既有应用接入

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P6-01 | 上传确认 | 伪造大小/hash、重复finalize、部分上传、超时与孤儿对象可核对。 | passed |
| P6-02 | 私有隔离 | 跨user/app/project下载、签名过期、猜key均无法越权。 | passed |
| P6-03 | 大媒体 | Range、seek、字体/WASM、Content-Disposition和背压正确。 | passed |
| P6-04 | 共享回收 | 并发新引用/移除不会删除仍被引用CAS对象。 | passed |
| P6-05 | 阅读器 | 本地书籍、进度、保存恢复及云文件下载按实际适配通过。 | deferred |
| P6-06 | 标准相册 | 新相片/缩略图走R2，元数据和权限完整。 | deferred |
| P6-07 | ImgBed语义 | 辅助应用普通移除仅断引用，特殊实际删除另有授权路径。 | passed |
| P6-08 | 故障隔离 | 关闭ImgBed不影响登录、桌面、目录及核心R2应用。 | passed |
| P6-09 | 数据恢复 | metadata/object写入部分失败能重试或修复，数据错误可识别。 | passed |

## P7 · 应用支付、AI额度与可靠作业

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P7-01 | 订单权威 | 伪造价格/商户/币种不能改变服务端订单快照。 | passed |
| P7-02 | 支付回调 | 签名错误/重复/乱序/延迟事件不误发或重复权益。 | passed |
| P7-03 | 退款账本 | 退款/拒付/订阅变化有冲正和授权影响，币种余额平衡。 | passed |
| P7-04 | 应用额度 | appA购买不成为appB全局余额，访问邀请不隐式变免费商品。 | passed |
| P7-05 | AI预算 | 并发预留不超额，结算/释放只执行一次并使用固定价格版本。 | passed |
| P7-06 | 未知结果 | 供应商已接受但响应丢失进入核对，不重复付费提交。 | passed |
| P7-07 | 任务幂等 | 重复消息/lease过期/worker重启不重复有效副作用。 | passed |
| P7-08 | 结果可靠 | 结果入库失败可恢复，保存重试不重复模型生成。 | passed |
| P7-09 | 隐私日志 | 模型密钥/私人正文/token不出现在默认日志与前端。 | passed |
| P7-10 | 商业门禁 | 真实商户/模型/提现在批准前关闭，测试证据与真实验证分开。 | passed |
| P7-11 | 测试通道闭环 | 测试通道支付成功与失败两条路径均留证；AI 额度扣减、结算与失败回滚各执行一次且账本平衡。 | passed |

## P8 · Creator 与手工上传 HTML5 游戏发行闭环

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P8-01 | 创作者四页 | `source/admin` monorepo 里单独构建的 creator 应用，`base` 为 `/creator/`，由主站 Worker 挂到 `web.aitab.de/creator`；4 页可用，菜单只有这四页；用主站登录，无独立 Cookie，不在 `open.aitab.de`、不经过 Access、不用管理员会话；无解释性文案；没有 旧独立创作者域 引用；页 2 有“用户头像昵称授权”勾选 | passed |
| P8-02 | 包校验 | 拒缺失 manifest/入口、HTML 数量不为一、非法路径、`__aitab/` 保留路径、越权外链、hash 不匹配。上传 ZIP 上限：32 MiB（33,554,432 字节）；恰好上限可通过，超一字节返回 413。声明超限不读请求体；无声明按实际字节中断。本地检查器结论一致。条目数、单文件和解包总量上限另验。 | passed |
| P8-03 | 类型与禁止项 | 白名单（`.html .css .js .png .jpg .jpeg .gif .webp .svg .woff .woff2 .json`）外扩展名、内联 `<script>`、`on*=`、`javascript:`、外部地址被拒；`fetch(`、`XMLHttpRequest`、`eval`、`WebAssembly`、`localStorage`、`window.xhs` 等字样出提示不拒；带 SVG 命名空间的真实包不误报 | passed |
| P8-04 | manifest | 非空 `permissions` 被拒（`PERMISSIONS_NOT_USED`），缺省或空数组通过；`display` 不接受 `page`/`tab`；`appId`/`version` 与后台一致 | passed |
| P8-05 | 本地校验一致 | 同一批好包/坏包，`aitab-check.mjs` 与服务端结论逐项一致，退出码与 JSON 结构符合 3 | passed |
| P8-06 | Skill 与口令 | 下载包内文件齐全（含 `examples/`）、规范版本号一致；口令按钮复制出的文本含当前版本与下载地址；SKILL.md 含 4.2 的替换对照与调用规则 | passed |
| P8-07 | 候选与类型字段 | 上传生成候选，未审核候选不进公开目录；`catalog_apps.type` 默认 `zip`，UI 无类型选择 | passed |
| P8-08 | 版本冻结 | 候选修改使旧审批失效；已发布版本不被新上传覆盖 | passed |
| P8-09 | 审核可追溯 | 审核记录绑定包 hash、manifest hash、设备证据、清单勾选 | passed |
| P8-10 | 审核清单 | 清单 8 项可勾选并落库；`kind=game` 缺“首关可玩”不能通过；包内有 `submitScore` 而未勾选昵称授权，自动项 3 不通过 | passed |
| P8-11 | 发布原子性 | 资源准备失败保留旧有效版本，目录不指向坏包 | passed |
| P8-12 | 预览与二维码 | 预览票据 30 分钟、单次兑换；二维码内容含 `#` 后密钥；手机扫码在页内 iframe 运行 | deferred |
| P8-13 | 预览权限分离 | 仅上传者与审核人可见；他人、过期、已兑换、旧票均被拒；预览不继承正式运行权限 | passed |
| P8-14 | 运行响应头 | 运行域任一响应含 8.1 的 CSP（`sandbox allow-scripts`、`connect-src 'none'`、无 `unsafe-eval`、无 `wasm-unsafe-eval`、`frame-ancestors` 仅主站）、Permissions-Policy 等；静态文件带 `ACAO: *`，API 路径 0 命中 `*` | deferred |
| P8-15 | 只能在 iframe 里打开 | 直接访问（`Sec-Fetch-Dest: document`、缺失）→ 302 到 `web.aitab.de`；`iframe` 值正常；子资源值正常；`Vary` 存在；目标浏览器都发该头；宿主 iframe 属性只有 `allow-scripts`，无 `allow-same-origin`、无 `allow-forms`、无 `allow="fullscreen"` | deferred |
| P8-16 | 读不到主站数据 | 应用内读 `document.cookie` 为空、访问 `localStorage`/`indexedDB` 抛安全异常；运行域请求携带的主站 Cookie 数 0 | passed |
| P8-17 | 应用间隔离 | 应用 A 读不到应用 B 的本地缓存与云存储；伪造消息里的 appId 无效 | passed |
| P8-18 | 外网请求被拦 | 包内页面 `fetch`/XHR（含请求本包文件）、WebSocket、EventSource、外部 img/script/font 全部失败；包内 `<img>`/`<script>`/`<link>` 引用本包文件成功 | passed |
| P8-19 | SDK 握手与来源 | 握手前调用失败且 `errMsg` 为 `...:fail not ready`、无 `errCode`；来源不是该 iframe、origin 不是 `null`、token 错、版本错、方法不在白名单的消息都被丢弃；`window.aitab` 只含已开放方法 | passed |
| P8-20 | 本地缓存 | `setStorage/getStorage/getStorageInfo/removeStorage/clearStorage`：数据必须是 JSON 字符串；单 key 1 MB、合计 10 MB 边界；key 不存在时成功且 `data:""`；`encrypt` 与写入不一致时不返回明文（O20 定后补断言）；按用户×应用隔离，`clearStorage` 只清本应用；不使用浏览器存储回退 | passed |
| P8-21 | 调用约定、可用性与版本 | Promise 与 `success/fail/complete` 两种形态（有回调返回 `undefined`）；成功 `errMsg:"<api>:ok"`；失败 `{errMsg:"<api>:fail …", errCode?}`；本地参数错误 10001 且不发请求；`getLaunchOptions` 与 `launchOptions` 一致；版本缺失时状态为“版本未知”，不走浏览器存储；方法缺失时示例包能降级 | passed |
| P8-22 | 运营管理 | 暂停/恢复/回退在 open 后台可审计，运行域即时生效；暂停后 `/runtime/*` 调用失败 | passed |
| P8-23 | 创作者页文案 | 4 页 + 审核页逐页检查，只有必要文案 | passed |
| P8-24 | 无独立创作者部署 | 创作者前端只存在于 `source/admin` monorepo 的单独应用中；仓库内无 `aitab-creator` Worker、无 Creator 单独 OIDC client、CORS 无 旧独立创作者域；不部署到 `open.aitab.de`，不经过 Access，不使用管理员会话，无独立二级域名 | passed |
| P8-25 | 完整闭环 | 一个真实 zip 游戏（含本地缓存、云存储、排行榜调用）：上传→校验→预览→审核→发布→应用中心添加→桌面 iframe 窗口运行；电脑与已验证手机留证；篡改与越权资源被拒 | deferred |
| P8-26 | zip 走原窗口路径 | `resolveAppFrame` 对合法运行域地址返回 `{kind:'zip',src}`，非法地址返回 `null`；宿主按目录指针或预览会话拼地址，不采用桌面记录里未经校验的 `iframeSrc`；`restored-tool-frame.mjs` 对 `zip` 使用运行域地址、`sandbox` 恰为 `allow-scripts`、`referrerpolicy=no-referrer`；`external` 分支行为不变 | passed |
| P8-27 | 登录门沿用 | 需要登录的 zip 应用未登录时被 `app-login-gate` 拦住；登录后可打开；`resolveAppFrame` 能识别 zip 地址，不会被门误判为“应用失效” | passed |
| P8-28 | 无打开外链入口 | zip 应用内 `window.open` 无效（无 `allow-popups`）；SDK 没有打开外链的方法；宿主不得把 zip 消息转到 `web-compat.js` 的 `window.open`；`web-compat.js` 的 `openUrl` 行为不变 | passed |
| P8-29 | 会话 Cookie 只绑自己的主机 | `web.aitab.de` 与 `open.aitab.de` 下发的会话 Cookie 均为 host-only，响应头 Set-Cookie 不出现 `Domain=.aitab.de` 或 `Domain=aitab.de`；建议带 `__Host-` 前缀。从 `app.aitab.de` 发出的请求携带的主站会话数为 0、管理后台会话数为 0；运行域响应不设置会话 Cookie | deferred |
| P8-30 | 云存储：新增与查询 | `addCloudStorage` 返回按位置对应的 `{id,status}`，id 为 24 位十六进制；`queryCloudStorage` 三种模式（`ids` 点查要求 `collection` 且无分页字段 / 单 collection 分页 / 跨 collection 分页）；`limit` 默认 20；末页无 `nextCursor`；游标版本变更后旧游标失效；读取失败整次 reject | passed |
| P8-31 | 云存储：更新与删除 | `updateCloudStorage` 整行覆盖（未提交字段不保留）、无版本校验后写覆盖；同批重复 id 被拒；`removeCloudStorage` 幂等（不存在也成功）；重复 id 在 SDK 本地 10001 且未发请求 | passed |
| P8-32 | 云存储：批量、配额与逐项状态 | 100 条通过、101 条 1002；`content` 65536 字节通过、65537 字节 1003；`content` 传字符串本地报错；批量不包事务，注入一条失败后其余条目仍写入且响应码 2003；注入连接中断得到 `UNKNOWN` 与 2004 | passed |
| P8-33 | 云存储：隔离与创作者不可见 | 用户 A 读不到用户 B 的数据；应用 A 读不到应用 B 的数据；换设备同账号可读回；创作者接口、管理后台接口、代码检索中无读取 `rt_cloud_records` 的路径（除 `/runtime/cloud/*`） | passed |
| P8-34 | 排行榜：提交 | 分数 ±1,000,000 通过、超出与非有限值 1004；低分提交成功并返回总榜历史最高分；高分提交更新各周期；总/月/周/日四行同一事务写入（注入失败则四行都不变）；同分先到者靠前、名次不并列 | passed |
| P8-35 | 排行榜：查询与名次 | `getRankList` 固定 100 条、降序、`nickname` 缺失为 `null`；`board` 1–5、`period` 四个枚举，非法值本地 10001 且未发请求；`getMyRank` 四个 status 各有用例，500 名边界（第 500 名为 `EXACT`、第 501 名为 `OVER_LIMIT`） | passed |
| P8-36 | 排行榜：北京时间重置 | 注入时钟：北京时间周日 23:59:59 → 周一 00:00:00，日榜与周榜切换；月末 → 次月 1 日 0 点，月榜切换；总榜不重置；新一期不含上期成绩；API 里没有历史榜单查询；服务器时区不同（UTC）结果一致 | passed |
| P8-37 | 授权与降级 | 未勾选昵称授权的版本调用排行榜 1005；未加白应用调用云存储 1006；加白后可用；授权查询失败 2008；示例包在 1005/1006 下隐藏入口且不报错 | passed |
| P8-38 | 限频 | 每应用每接口 150 QPS：超限 429 + `errCode 2009`，且发生在鉴权之前（未登录请求超限也得到 2009）；不同应用、不同接口互不影响；批量调用按一次计；实现方式按 O13 | deferred |
| P8-39 | AI 文本 | `createModel().generateText()` 返回 `choices` 与 `request_id`；`messages` 40 条/12000 字符边界；`max_output_tokens` 超 2048 收敛；`temperature` 越界本地 10001；第 101 次当日调用 `AI_QUOTA_EXCEEDED`；未加白 `AI_NOT_ALLOWED`；审核命中 `AI_CONTENT_BLOCKED`；`choices` 为空时示例包不报错；包内、日志、响应中无模型 key | passed |
| P8-40 | 服务端不缓存 | 所有 `/api/v1/runtime/*` 响应 `Cache-Control: no-store`；代码检索无对用户数据、榜单、API 响应的 KV / Cache API / 内存缓存写入；同一榜单连续两次读取都发生数据库查询；榜单缓存只出现在示例包的应用端代码里 | passed |
| P8-41 | 其余 API 的阶段与占位 | 9.6.6 与 9.6.5 里标“后续”的方法在 `window.aitab.miniTool` 上不存在（`typeof` 不是 `function`），示例包能降级；`getWindowInfo` 返回 9.6.1 的字段且 `menuButtons.back/me/share/capsule` 为 `null` | passed |
| P8-42 | 赞赏接口定义 | `sdk.d.ts` 保留后续接口与错误码 10001、10002；创作者 SDK 和运行域无支付方法或路由，运行域来源的支付回调被拒；正式环境无真实支付密钥，测试渠道不能产生真实交易。保留既有测试订单、账本及历史记录 | passed |
| P8-43 | 数据库迁移 | 新迁移文件创建 `rt_cloud_records`、`rt_leaderboard_scores`、`rt_ai_usage`、`app_capability_grants` 及 `catalog_apps.type`、`catalog_releases.nickname_auth`、`release_reviews.checklist` 等；约束（id 格式、`content_bytes ≤ 65536`、`board 1–5`、分数范围）可用违规插入验证；不改已有迁移；可在测试库重复执行 | passed |

## P9 · VibeSDK应用创作接入（后续版本，v3.0不验收）

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P9-01 | 功能准入 | 实际绑定、DO/Artifacts/Dynamic/WFP等依赖经验证，不以README代替。 | deferred |
| P9-02 | 主体映射 | 引擎用户/project与平台关联唯一，平台权益单一权威。 | deferred |
| P9-03 | 工作区恢复 | 编辑/检查点/重开/版本回退保持原生格式与可用内容。 | deferred |
| P9-04 | 预览隔离 | 生成脚本不能获取主站Cookie、主PG/R2/模型管理凭据。 | deferred |
| P9-05 | 应用数据 | 每应用数据空间独立，预览重置不清除平台账号订单。 | deferred |
| P9-06 | 生成循环 | 错误检查/修复/取消/模型失败按真实任务和费用追踪。 | deferred |
| P9-07 | 发布契约 | 生成结果适配SDK/manifest/权限，再走AiTab审核发布。 | deferred |
| P9-08 | 商业使用 | 发布应用能够通过平台测试商品/AI权限工作，越权被拒绝。 | deferred |

## P10 · Video与OpenMotion接入（后续版本，v3.0不验收）

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P10-01 | 原生依赖 | 四角色和Redis/BullMQ真实启动，队列调度所有者唯一。 | deferred |
| P10-02 | 账号项目 | 多用户/成员权限及平台项目映射正确。 | deferred |
| P10-03 | 路径运行 | 前端资源/API/SSE/深链/预览/导出在批准路径策略下正常。 | deferred |
| P10-04 | 字体一致 | 编辑预览和渲染字体/素材一致，缺少字体明确报告。 | deferred |
| P10-05 | 安全渲染 | 用户HTML在剥离密钥的隔离环境运行，网络和资源受控。 | deferred |
| P10-06 | 真实导出 | 输出MP4有实际画面/时长/音轨/可播放性检查，不只验证下载200。 | deferred |
| P10-07 | 任务恢复 | 断开前端/重启worker后结果可恢复，重复消息不重复收费。 | deferred |
| P10-08 | 费用取消 | 取消与provider费用/渲染状态区分，预算核对完整。 | deferred |
| P10-09 | 设备声明 | 未验证mobile不开放其图标和包下载，桌面原生体验通过。 | deferred |

## P11 · Design与OpenDesign接入（后续版本，v3.0不验收）

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P11-01 | 原生UI | 设计系统/工程/素材/原型操作保持。 | deferred |
| P11-02 | 云端主体 | 本机Agent状态不被误当多用户身份；平台账号独立授权。 | deferred |
| P11-03 | 模型来源 | 模型调用使用批准服务端凭据和应用预算。 | deferred |
| P11-04 | 工程恢复 | 保存/刷新/任务失败/恢复点可恢复原生项目。 | deferred |
| P11-05 | 素材交接 | 跨Video/Game导入经过用户授权并固定文件版本。 | deferred |
| P11-06 | 原型安全 | 用户HTML/JS隔离且无平台管理能力。 | deferred |
| P11-07 | 分享权限 | 公开作品与私有项目使用不同访问规则。 | deferred |
| P11-08 | 适配证据 | 桌面/手机/平板声明与真实验证一致。 | deferred |

## P12 · Slides与演示文稿应用接入（后续版本，v3.0不验收）

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P12-01 | 前端继承 | 结构规划、编辑、预览与导出界面保持。 | deferred |
| P12-02 | 服务授权 | 个人CLI登录不充当全平台商业凭据，使用批准adapter。 | deferred |
| P12-03 | 并发计量 | 多页生成重试/取消有独立可核对任务，不重复计费。 | deferred |
| P12-04 | 文件恢复 | 项目跨刷新/任务中断恢复，附件归属正确。 | deferred |
| P12-05 | PPTX交付 | 打开导出的PPTX验证页数、图片、备注及实际可编辑程度。 | deferred |
| P12-06 | PDF交付 | 渲染PDF检查文字/图像/字体/裁切/页数，不能仅文件非空。 | deferred |
| P12-07 | 隔离与下载 | 跨用户项目/导出URL不可访问，过期凭据失效。 | deferred |
| P12-08 | 设备体验 | 支持设备图标根据实测发布，手机未适配用既定提示。 | deferred |

## P13 · MVP 验证、恢复演练与正式发布

| ID | 检查 | 通过条件 | 状态 |
|---|---|---|---|
| P13-01 | MVP范围 | P0–P8 所有对外开放能力有真实验收证据；子集发布准确标明范围；P9–P12 不出结论。 | pending |
| P13-02 | 三入口 | 官网、WebOS（含 `/creator`）、open 后台的实际 TLS/认证/路由通过；运行域 `app.aitab.de` 的 TLS 可单列或并入此项，Creator 不单独计为入口。 | pending |
| P13-03 | 手机实机 | 安装/打开/全屏/退出/缓存更新/离线/恢复/链接真实设备通过。 | pending |
| P13-04 | 安全总回归 | 邀请、应用、文件、预览、管理、任务与供应商权限边界通过。 | pending |
| P13-05 | 购买与账本 | 应用商品→付款→权益→AI消耗→退款/对账全链路可追溯。 | pending |
| P13-06 | 故障隔离 | 单Studio/ImgBed故障不会拖垮桌面与不相关业务，DB故障真实提示。 | pending |
| P13-07 | 备份恢复 | 在独立环境恢复实际数据和文件索引，达成或明确记录RPO/RTO差距。 | pending |
| P13-08 | 升级回退 | 老页面资源、工程格式和数据库兼容，失败发布可恢复旧有效版本。 | pending |
| P13-09 | 预算与告警 | 并发/速率/费用上限和真实告警路由配置验证。 | pending |
| P13-10 | 生产签收 | 账户、域名、费用、数据风险和切流批准留档，发布后实际探测。 | pending |
