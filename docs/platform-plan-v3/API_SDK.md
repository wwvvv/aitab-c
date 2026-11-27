# 平台API、SDK与接口兼容

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 契约原则

新增平台API为 `/api/v1`，历史前端接口由兼容适配层维护原有方法、路径、字段、Cookie/CSRF和错误语义。兼容层调用新业务服务；业务规则不在两个接口体系分别实现。

所有endpoint都声明认证主体、授权资源、幂等键、缓存、请求大小、速率限制和错误。对公众响应输出安全信息，错误细节留审计与requestId日志。DTO用Zod或等效模式验证，服务端为权威。

建议响应：`{ data, requestId }`；错误：`{ error: { code, message, retryable }, requestId }`。旧接口仍返回其原契约，不为形式统一破坏前端。

### 1.1 CORS 白名单

| 入口 | 允许的 Origin |
|---|---|
| 用户 API（`web.aitab.de/api/*`、`/auth/*`） | `https://aitab.de`、`https://web.aitab.de`、`https://creator.aitab.de` |
| 管理 API（`open.aitab.de/api/*`） | 仅 `https://open.aitab.de` |

- 完整字符串比对，大小写与末尾斜杠归一化后比较。
- `Access-Control-Allow-Origin` 只回显上述精确值；不使用 `*`，不反射请求头里的 Origin。
- 未知 Origin 不输出 CORS 响应头，由浏览器侧阻断。
- `Access-Control-Allow-Credentials: true` 仅对白名单内 Origin 输出，且必须配合精确 Origin 值。
- 预检缓存 `Access-Control-Max-Age` 不超过 600 秒。
- 运行域（`APP_RUNTIME_DOMAIN`）不属于业务 API 的 CORS 白名单；运行域与平台之间只经 postMessage 通道通信。

### 1.2 CSRF

- 会话 Cookie：`Secure`、`HttpOnly`、`SameSite=Lax`（登录回调链路实测后固定），可信 Origin 使用 host-only 域。
- 所有非 GET/HEAD 请求校验两项：`Origin` 头必须命中白名单；`Sec-Fetch-Site` 为 `same-origin` 或 `same-site`。
- 双提交 token：会话建立时下发随机 CSRF token，写入请求在 `X-CSRF-Token` 头回传，服务端与 Cookie 内值比对。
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

## 3. 旧接口兼容地图

| 原接口族 | 新业务所有者 | 必须保留 |
|---|---|---|
| `/dtab/auth/*` | Identity | 登录会话、CSRF、错误及刷新 |
| `/dtab/sync`、`/dtab/desktop` | Sync/Desktop | 幂等、revision、历史与冲突 |
| `/dtab/notes/*`、`/dtab/history/*` | Personal/History | CRUD、备份与恢复 |
| `/dtab/app-center/*` | Catalog | 目录、获取、评分及原生启动 |
| `/dtab/files/*`、`/file/*` | Storage | 鉴权、Range、文件引用 |
| `/dtab/reader/*` | Reader Adapter | 书籍、进度、同步 |
| `/dtab/gallery/*` | Gallery Adapter | 原有相册操作与新provider策略 |
| `/dtab/admin/*` | Admin Adapter | 从管理端安全入口承接 |
| `/ddli-ai/v1/*` | AI Adapter | 根据启用状态接平台模型服务 |

P0/P1用真实前端网络请求补齐精确契约，示例表不代替逐route盘点。原项目未启用的商业能力作为新开发，不宣称已继承完成。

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
