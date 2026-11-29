# 平台API、SDK与接口兼容

版本：v3.1 · 编制日期：2026-11-28 · 状态：开发规范，工程实施待验收

## 1. 契约原则

新增平台API为 `/api/v1`，历史前端接口由兼容适配层维护原有方法、路径、字段、Cookie/CSRF和错误语义。兼容层调用新业务服务；业务规则不在两个接口体系分别实现。

所有endpoint都声明认证主体、授权资源、幂等键、缓存、请求大小、速率限制和错误。对公众响应输出安全信息，错误细节留审计与requestId日志。DTO用Zod或等效模式验证，服务端为权威。

建议响应：`{ data, requestId }`；错误：`{ error: { code, message, retryable }, requestId }`。旧接口仍返回其原契约，不为形式统一破坏前端。

`PUT /api/v1/creator/releases/:id/package` 接收原始 ZIP。上传 ZIP 上限：32 MiB（33,554,432 字节）。声明长度或实际读取字节数超限时返回 `413 PACKAGE_TOO_LARGE`；不支持分段上传。

### 1.1 CORS 白名单

| 入口 | 允许的 Origin |
|---|---|
| 用户 API（`web.aitab.de/api/*`、`/auth/*`、`/creator/*`、`/runtime/*`） | 仅 `https://web.aitab.de` |
| 管理 API（`open.aitab.de/api/*`） | 仅 `https://open.aitab.de` |

- 用户和管理名单分别读取 `CORS_USER_ORIGINS`、`CORS_ADMIN_ORIGINS`；未配置即拒绝。与规范形式的 Origin 完整字符串比对，不接受大小写别名、末尾斜杠、通配或 `null`。
- `Access-Control-Allow-Origin` 只回显上述精确值；不反射请求头里的 Origin。
- 未知 Origin 不输出 CORS 响应头，由浏览器侧阻断。
- `Access-Control-Allow-Credentials: true` 仅对白名单内 Origin 输出，且必须配合精确 Origin 值。
- 预检缓存 `Access-Control-Max-Age` 不超过 600 秒。
- 运行域（`APP_RUNTIME_DOMAIN`）不属于业务 API 的 CORS 白名单。运行域静态文件响应允许 `Access-Control-Allow-Origin: *`，且不带凭证；这是不透明源加载字体等静态子资源的明确例外，不计入业务 API 的通配命中。

### 1.2 CSRF

- 会话 Cookie：`Secure`、`HttpOnly`、`SameSite=Lax`（登录回调链路实测后固定），可信 Origin 使用 host-only 域。
- 所有非 GET/HEAD 请求校验两项：`Origin` 头必须命中白名单；`Sec-Fetch-Site` 为 `same-origin` 或 `same-site`。
- `__Host-aitab_session` 是 HTTPS 下唯一的用户会话 Cookie；本地 HTTP 使用 `aitab_session`。服务端只读取当前环境对应的名称，不接受另一名称。服务端按会话派生 CSRF token，经会话响应下发，客户端仅在同源写请求的 `X-CSRF-Token` 中回传；登录、注册尚无会话，仅免此 token，不免来源校验。
- 管理 API 额外要求 Access JWT，CSRF 检查同样适用。
- 请求体为 `application/json`，不接受 `text/plain` 或表单跨站提交；`application/x-www-form-urlencoded` 仅用于支付回调（签名校验路径）。
- GET 请求不产生任何状态变更；邀请预览、分享落地页保持 GET 无副作用。

### 1.3 桌面公开小组件代理

- 桌面从主站同源读取小组件与 `/aitab-assets/live/` 媒体。浏览器须发送 `Sec-Fetch-Site: same-origin`，且 `Origin` 或 `Referer` 来自配置的主站。直接打开代理地址不等同于从桌面发起请求。
- 两类请求共用按客户端 IP 计数的限流：每 10 秒 60 次，超限返回 `429`。来源校验和限流不因命中缓存而跳过。
- 仅允许显式列出的匿名公开数据短时缓存（60–300 秒）。带 Cookie、身份凭据或访问 `/api/v1/` 的请求不进入公共缓存；定位按当前请求计算，不共享。

## 2. 首期API清单（设计契约）

| 方法/路径 | 能力 | 认证/幂等 |
|---|---|---|
| GET `/catalog/apps`、`/catalog/apps/{appId}` | 按资格输出目录和详情 | 公开字段可匿名；受邀字段按会话 |
| GET `/me/apps` | 我的应用 | 用户；no-store |
| POST `/me/apps/{appId}` | 获取/添加账号应用记录 | 用户；Idempotency-Key |
| POST `/runtime/resolve` | 发行与能力匹配 | 用户/访客按所请求动作 |
| POST `/runtime/launches` | 创建启动授权 | 用户；Idempotency-Key |
| POST `/runtime/exchange` | 原子消费启动票据 | 绑定目标/请求；单次 |
| GET `/invitations/preview` | 最少邀请信息 | 令牌/限流；GET无领取副作用 |
| POST `/invitations/redeem` | 链接或邀请码兑换 | 用户、CSRF、幂等 |
| POST `/creator/invitations` | 创建授权范围 | 创作者owner权限 |
| POST `/creator/invitations/{id}/disable` | 停用新领取 | owner；审计 |
| POST `/creator/grants/{id}/revoke` | 撤销具体来源资格 | owner/admin；审计 |
| POST `/sync/push`、GET `/sync/pull` | 增量同步 | 用户/app；operationId |
| POST `/files/uploads` | 注册上传及发凭据 | 用户/app/project；幂等 |
| POST `/files/uploads/{id}/complete` | 校验并确认对象 | owner；幂等 |
| GET `/files/{id}` | 资源元信息/授权读取 | 权限按用途；私有no-store |
| POST `/projects`、GET `/projects/{id}` | 创作工程 | owner/member |
| POST `/jobs`、GET `/jobs/{id}` | AI/构建/渲染任务 | app/project权益；幂等 |
| POST `/jobs/{id}/cancel` | 请求取消 | owner；结果区分requested/confirmed |
| POST `/commerce/checkouts` | 创建应用商品结算 | 用户；价格服务端快照 |
| POST `/commerce/webhooks/{provider}` | 支付回调 | 原文签名；provider事件唯一 |
| GET `/me/entitlements` | 应用权益 | 用户；no-store |
| POST `/creator/submissions` | 版本审核提交 | owner；artifact冻结 |
| POST `/share/links` | canonical/受控分享地址 | 公开或私有资源授权 |

以上路径位于用户/Creator适当同源入口后。管理端独立 `open.aitab.de/api/*`，内部服务绑定拥有明确的管理Actor授权。

## 3. S4 接口切换（契约，不代表已上线）

新平台从零启用。新身份只从 PostgreSQL 解析，不导入旧账号或 D1，不按用户名关联，不接受旧 Cookie。旧 Cookie 在 `/` 和 `/dtab` 仅过期清除。浏览器旧桌面、笔记和待同步操作不归入新身份。用户响应均为 `no-store`；下表用户路径前缀 `/api/v1`。

| S4-b 方法与路径 | 请求 | 成功响应 `data`／异常 |
|---|---|---|
| `GET /auth/registration` | 匿名 | `{registrationOpen:boolean}`；数据库不可用返回 503，不默认开放 |
| `POST /auth/register`、`POST /auth/login` | JSON `{username,password}` | `{user,csrfToken}`，设置 host-only 会话；注册关闭 403、重名 409；登录失败 401 |
| `GET /auth/session` | 当前 Cookie | `{user,csrfToken}`；无有效会话 401 |
| `POST /auth/password` | `{current,next}`，会话和 CSRF | `{ok:true,csrfToken}`，替换当前会话、撤销其他会话；不创建恢复点 |
| `POST /auth/logout` | 当前会话和 CSRF | `{ok:true}`，服务端撤销会话并过期 Cookie |
| `GET/PATCH /me/profile` | 读当前资料；写入 `nickname` 或 `avatar`（PNG，最多 32 KiB），写入须 CSRF | `{user}`，含 `id,username,nickname,avatar,email,roles`；字段非法 400，不接受客户端指定目标用户 |
| `DELETE /me/account` | `{currentPassword}`，当前会话和 CSRF | `{ok:true}`，原子注销并撤销所有会话；口令错误 401，有受保护资源 409，不部分删除 |
| 管理 `GET/PUT /open/api/v1/settings/registration` | Access、管理角色；写入 `{registrationOpen:boolean}`，需管理 CSRF | `{registrationOpen:boolean}`；注册入口在数据库写入时强制执行，不依赖按钮或缓存 |

- 管理 `GET /open/api/v1/releases/{releaseId}` 与 `POST /open/api/v1/releases/{releaseId}/preview` 均须 Access 管理身份及 `admin.app.review` 权限。详情返回审核候选版本及上传检查报告；受控预览签发仅一次使用的 reviewer 票据，兑换返回专用运行 entryUrl，不携带主站凭据、不复用创作者会话；预览不产生审批或发布效果。
- open 页面、脚本和 API 位于独立管理来源；页面要求验证 Access 及数据库内启用的审核或发布角色。`aitab_session` 不是管理凭据。详情返回 `data.release`；预览由后端完成一次性兑换，返回 `data.{appId,version,entryUrl,expiresAt}`，不向浏览器返回签署用的票据秘密。仅审核会话对应的包允许精确 `OPEN_REVIEW_ORIGIN` 作为 iframe 祖先；未配置时关闭，不扩大主站普通运行的祖先名单。审核与发布分别检查 `admin.app.review`、`admin.publish.control`，所有管理写入检查 CSRF。
- `GET /open/api/v1/publications` 仅供有发布权限的人员，返回最近 200 个已批准、已发布或已被替代版本的 `releaseId,appId,version,channel,status`。运营可从此选择发布或同应用、同渠道的历史版本回退目标，不授予候选预览、审核或读取审核意见权限。
后续批次单独验收，接前端前先补齐各自契约：

- S4-c：公开发现读取 `GET /catalog/apps`，详情 `GET /catalog/apps/{appId}`；以平台 `appId` 为唯一业务键。账号操作均使用同源会话，写请求携带 `X-CSRF-Token`。匿名用户可浏览，不写个人数据。
  - `GET /me/apps` 返回 `{items}`，仅含当前账号已获取且仍可见的应用；条目包含 `appId,name,kind,iconUrl,source,addedAt,favorited,myRating`。未评分为 `null`。收藏与评分控件在获取后启用。应用库不代表桌面布局或可运行目标。
  - `POST /me/apps/{appId}` 幂等获取，返回 `{appId,name,created}`，重复请求不产生第二条记录，不创建或修改桌面布局。
  - `POST /me/apps/{appId}/favorite` 接受 `{value:boolean}`，返回 `{appId,favorited}`；`POST /me/apps/{appId}/rating` 接受 `{rating:1..5}`，`DELETE` 同路径撤销自己的评分，返回 `{appId,rating,ratingCount,ratingAverage}`。
  - 原生组件目录及预览来自随构建交付的可信组件清单。放置组件只操作当前桌面，不调用账号获取或评分接口；无可信启动目标时不展示打开操作。失败显示错误，不以空列表或成功状态代替。
- S4-d：仅布局保存的 `expectedRevision` 与 `/sync/pull`、`/sync/push` 同步冲突；版本过时返回 409，不覆盖、不自动重放其他账号的写入。
  - `GET /me/desktop`、`GET /sync/pull` 读取同一账号当前布局，返回 `data:{revision,desktop}`。首次为 `{revision:0,desktop:null}`，由客户端加载随产品提供的默认布局；读取不创建记录。`desktop` 只含布局（`schemaVersion:1,baseConfig,navConfig` 及可选 `unionConfig`），不含笔记、待办、账号资料或恢复点。
  - `PUT /me/desktop`、`POST /sync/push` 使用同一写入协议，JSON `{expectedRevision,operationId,desktop}`。版本为非负安全整数，操作 ID 为 UUID。按会话账号原子比较版本；匹配时保存并返回 `data:{revision}`，版本加一。相同账号、相同操作 ID 和相同内容重试返回原回执；复用 ID 提交不同内容返回 `409 OPERATION_ID_REUSED`。
  - 版本落后返回 `409 REVISION_CONFLICT`，不改服务端也不覆盖本地草稿；客户端停止继续推送，提示重新加载云端布局，须用户主动确认才放弃本地修改。所有上述响应为 `no-store`，写入校验 Origin、CSRF。切换账号后不得使用前一个账号的版本、操作 ID 或待保存内容。
- S4 最后一批停止旧 `/dtab/*`、`/ddli-ai/v1/*` 路由及 D1 绑定，不删除 D1 数据库。反馈挑战统一用 Turnstile，服务端验证，不保留另一套挑战。
- **后续排期，不作为 S4 放行条件：** 相册、阅读器完整接口、其余管理能力、历史恢复点。旧路由下线时相关模块显示「暂不可用」，不得回退 D1 或显示保存成功。
- **S4-e 下线契约：** `/dtab/*`、`/ddli-ai/v1/*` 不再提供服务，直接访问返回 404，不重定向到新 API，不读取旧 Cookie 或 D1。新端尚无接口的相册、完整阅读器、管理端余项显示「暂不可用」；不发送旧请求。取消 D1 运行绑定，不迁移或删除数据库。
- 本批经确认关闭反馈提交及旧图形验证码，入口显示「暂不可用」。Turnstile 服务端验证和 PostgreSQL 反馈写入单列后续，本批不新增反馈接口或云资源。

## 4. zip 应用 SDK

`GET /api/v1/creator/agreement` 返回当前协议原文、版本、摘要及本账号签约状态。普通登录用户携带 CSRF，以 `{version,sha256}` 提交到同路径的 `POST` 签署所见文本；旧版本或不匹配的摘要不生效。无已启用协议时不开放签署，不用示例文本替代。签署后可新建本人私有草稿、上传并送审，不取得直接发布权。应用邀请码和使用授权不改变创作者资格。封禁或撤销后重新签署不恢复资格。

草案版本以 `draft-` 开头。`draft-0` 可阅读，GET 返回 `signingOpen:false`；POST 返回 403 `CREATOR_AGREEMENT_DRAFT`，不写签署记录、不开通上传。正式版本返回 `signingOpen:true`。替换协议属于数据发布：在同一事务中停用旧版本、插入新的版本号与正文并设为当前版本；数据库计算正文摘要，不修改历史版本。用户必须对新版本另行勾选签署。

`POST /api/v1/runtime/tickets` 对实际目录中 `display=page` 的目标返回 404，不新签票、不吊销已有票据；同应用改为请求其他可用目标，也不得使历史 `page` 票据提前失效。旧票保留原到期时间和一次兑换限制。

主站 `POST /api/v1/runtime/private-launch`：登录会话及 CSRF 必须有效，输入 `{appId,version}`；响应 `data` 含 `launchId,bootstrapSecret,bootstrapUrl,expiresAt`。父页面把两项凭据以表单 POST 交接到独立运行域 `/run/bootstrap`，目标为沙箱 iframe。交换只能使用一次，返回 303；后续文件必须同时匹配该次启动的路径和运行 Cookie。授权不匹配、注销、过期或撤销后文件读取均拒绝；私有文件响应 `Cache-Control: private, no-store`。禁止把交换密钥放进链接、日志或浏览器存储。

第三方 zip 应用使用 `window.aitab`，不使用通用平台 SDK 的其他能力。其方法、参数、返回字段、错误码和配额与 CREATOR_PUBLISHING.md 第 9 节逐项对应 `window.xhs`；桌面宿主页桥接调用平台 API，应用自身无网络请求能力。

| SDK 能力 | 平台路径 | 说明 |
|---|---|---|
| 本地缓存、启动参数、窗口信息 | 宿主页完成 | `miniTool.getLaunchOptions/getWindowInfo` 与 `setStorage/getStorage/getStorageInfo/removeStorage/clearStorage`；本地缓存按用户×应用隔离 |
| 云存储 | `/api/v1/runtime/cloud/{add,update,query,remove}` | 逐项状态与限制见规范 §9.6.2 |
| 排行榜 | `/api/v1/runtime/rank/{submit,list,me}` | 昵称授权、榜单与周期规则见规范 §9.6.3 |
| AI 文本 | `/api/v1/runtime/ai/generate` | `window.aitab.AI.createModel(name).generateText(...)`；阶段额度与待定项见规范 §9.6.4 |

宿主每条消息校验 iframe 来源、`origin === "null"`、frameToken、协议版本及方法白名单；appId 从宿主记录取得。`/api/v1/runtime/*` 与创作者 API 响应均为 `Cache-Control: no-store`。除上述能力外不暴露 SDK 方法；完整调用约定及错误码以 CREATOR_PUBLISHING.md §9、§12 为准。

## 5. 重要DTO示例

```typescript
// 设计类型；实际请求/响应还需运行时校验。
// 9 种状态，穷举覆盖；新增状态须同时更新 SDK 与 manifest schemaVersion。
type ResolveResult =
  | { status: 'ready'; appId: string; releaseId: string; targetId: string;
      display: 'window'|'fullscreen'|'viewport-fullscreen' }
  | { status: 'not_added'; appId: string; detailUrl: string }
  | { status: 'access_required'; appId: string; detailUrl: string }
  | { status: 'trial_expired'; appId: string; productId: string; detailUrl: string }
  | { status: 'purchase_required'; appId: string; productId: string; detailUrl: string }
  | { status: 'client_required'; appId: string; clientReleaseId: string; downloadUrl: string }
  | { status: 'client_not_released'; appId: string; deviceClass: 'desktop'|'tablet'|'mobile' }
  | { status: 'device_unsupported'; appId: string; message: string }
  | { status: 'service_unavailable'; appId: string; retryable: true }
  | { status: 'app_suspended'; appId: string; message: string };

interface JobRequest {
  projectId: string;
  operation: string;
  idempotencyKey: string;
  input: Record<string, unknown>;
  budgetConfirmationId?: string;
}
```

