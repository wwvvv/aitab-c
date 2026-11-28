# 平台API、SDK与接口兼容

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 契约原则

新增平台API为 `/api/v1`，历史前端接口由兼容适配层维护原有方法、路径、字段、Cookie/CSRF和错误语义。兼容层调用新业务服务；业务规则不在两个接口体系分别实现。

所有endpoint都声明认证主体、授权资源、幂等键、缓存、请求大小、速率限制和错误。对公众响应输出安全信息，错误细节留审计与requestId日志。DTO用Zod或等效模式验证，服务端为权威。

建议响应：`{ data, requestId }`；错误：`{ error: { code, message, retryable }, requestId }`。旧接口仍返回其原契约，不为形式统一破坏前端。

### 1.1 CORS 白名单

| 入口 | 允许的 Origin |
|---|---|
| 用户 API（`web.aitab.de/api/*`、`/auth/*`） | 仅 `https://web.aitab.de` |
| 管理 API（`open.aitab.de/api/*`） | 仅 `https://open.aitab.de` |

- 用户和管理名单分别读取 `CORS_USER_ORIGINS`、`CORS_ADMIN_ORIGINS`；未配置即拒绝。与规范形式的 Origin 完整字符串比对，不接受大小写别名、末尾斜杠、通配或 `null`。
- `Access-Control-Allow-Origin` 只回显上述精确值；不使用 `*`，不反射请求头里的 Origin。
- 未知 Origin 不输出 CORS 响应头，由浏览器侧阻断。
- `Access-Control-Allow-Credentials: true` 仅对白名单内 Origin 输出，且必须配合精确 Origin 值。
- 预检缓存 `Access-Control-Max-Age` 不超过 600 秒。
- 运行域（`APP_RUNTIME_DOMAIN`）不属于业务 API 的 CORS 白名单；运行域与平台之间只经 postMessage 通道通信。

### 1.2 CSRF

- 会话 Cookie：`Secure`、`HttpOnly`、`SameSite=Lax`（登录回调链路实测后固定），可信 Origin 使用 host-only 域。
- 所有非 GET/HEAD 请求校验两项：`Origin` 头必须命中白名单；`Sec-Fetch-Site` 为 `same-origin` 或 `same-site`。
- `__Host-aitab_session` 是 HTTPS 下唯一的用户会话 Cookie；本地 HTTP 使用 `aitab_session`。服务端只读取当前环境对应的名称，不接受另一名称。服务端按会话派生 CSRF token，经会话响应下发，客户端仅在同源写请求的 `X-CSRF-Token` 中回传；登录、注册尚无会话，仅免此 token，不免来源校验。
- 管理 API 额外要求 Access JWT，CSRF 检查同样适用。
- 请求体为 `application/json`，不接受 `text/plain` 或表单跨站提交；`application/x-www-form-urlencoded` 仅用于支付回调（签名校验路径）。
- GET 请求不产生任何状态变更；邀请预览、分享落地页保持 GET 无副作用。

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

## 4. SDK结构

首期共享 `auth`、`app`、`runtime`、`system`、`storage`、`data`、`sync`、`share`；商业阶段加入 `payment`、`entitlements`、`ai`、`jobs`；Creator使用独立受授权 `publishing`。游戏存档先复用data/sync，成就和排行榜按真实游戏需要增加。

SDK通过Web适配器、未来extension/native适配器隔离系统能力。只抽象已使用的接口；不为尚未发布终端创建大量空实现。现有应用存储库经adapter接入。

## 5. 重要DTO示例

```typescript
// 设计类型；实际请求/响应还需运行时校验。
// 9 种状态，穷举覆盖；新增状态须同时更新 SDK 与 manifest schemaVersion。
type ResolveResult =
  | { status: 'ready'; appId: string; releaseId: string; targetId: string;
      display: 'window'|'page'|'tab'|'viewport-fullscreen' }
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

| # | status | 触发条件 | 前端动作 |
|---|---|---|---|
| 1 | `ready` | 全部检查通过 | 打开应用，带一次性票据 |
| 2 | `not_added` | 账号未获取该应用 | 跳应用详情 |
| 3 | `access_required` | 邀请/私有发行，账号无有效 grant | 跳应用详情，显示固定提示 |
| 4 | `trial_expired` | 试用 grant 过期且未购买 | 跳详情，展示商品 |
| 5 | `purchase_required` | 付费功能未购买 | 跳详情，展示商品 |
| 6 | `client_required` | 当前设备有已发布兼容客户端 | 展示下载或唤起 |
| 7 | `client_not_released` | 该设备类别的客户端尚未发布 | 中性提示，无下载按钮 |
| 8 | `device_unsupported` | 手机访问仅桌面应用 | 固定文案「设备未适配，请用电脑访问」 |
| 9 | `service_unavailable` | 数据库或依赖不可达 | 固定文案「服务暂不可用」，`retryable: true` |
| 10 | `app_suspended` | 平台暂停了该应用的新启动 | 固定文案「应用已暂停」，无重试按钮 |

`examples/runtime-resolver-cases.json` 的 13 条向量覆盖全部 10 种状态。`app_suspended` 排在 `not_added` 之前：应用被暂停时，用户该看到暂停，而不是「先添加这个应用」。

设备能力不足（缺少 release 声明的某项能力）在内部单列为 `capability_missing`，对外折叠为 `device_unsupported`，文案同为「设备未适配，请用电脑访问」：两者对用户的可行动作相同，都是换设备。

服务器根据验证后的会话和应用能力解析appId与ownerId，不使用调用方自行声明的对象归属。下载URL从管理员审核的客户端注册表取值。

## 6. 兼容与版本

SDK与manifest均有schemaVersion及最低宿主版本，服务端明确拒绝未知危险字段/超出权限的能力。发布记录冻结使用的SDK契约；破坏性修改提供迁移窗口，旧在线编辑会话保留其资源和兼容接口。

协议样例、manifest schema和解析测试向量位于 `examples/`。它们是本包设计示例，功能实现和运行证明由阶段测试提供。
