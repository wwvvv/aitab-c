# AiTab 本地人工预览

从仓库根目录运行。需要本机 Docker Desktop、Node 24、按锁文件安装好的 `source/workers` 和 `source/admin` 工作区依赖，以及本地镜像 `aitab-v3-workers:local`、`postgres:18.6-alpine` 和 `node:24-bookworm-slim`。启动不拉镜像，不执行云端命令。PG 只接内部网络；业务 Node 另接出站网络供公开小组件取数；无凭据的入口容器只发布宿主回环端口。

| 操作 | 命令 |
|---|---|
| 构建桌面、Creator、open 并启动，等待服务就绪 | `node tools/local-preview.mjs up` |
| 停止，保留所有预览数据 | `node tools/local-preview.mjs stop` |
| **停止并清空本套预览的数据** | `node tools/local-preview.mjs clean` |

`clean` 只删除 Compose 项目 `aitab-local-preview` 的容器、网络和专用卷（含 PG、模拟 R2、本地登录状态）。下次 `up` 重建种子。`runtime/local-preview/.env.local` 和本地截图不随清库删除。不要清理其他 Docker 卷。

| 页面 | 地址与入口 |
|---|---|
| 桌面、应用中心 | <http://localhost:19442/>；在「用户中心」登录，点「添加图标」，找到计数器并添加，回桌面点图标 |
| 创作者中心 | <http://localhost:19442/creator/>。未登录时进入桌面登录表单，登录后返回原页面。「我的应用」中选择应用即可上传、查看状态或打开候选详情。示例上传入口为 <http://localhost:19442/creator/#/apps/example.counter/upload>。 |
| 审核与发布后台 | <http://open.localhost:19444/local-login> 登录后进入 <http://open.localhost:19444/dashboard/>。菜单按审核员的实际角色显示。 |
| API（与桌面同源） | <http://localhost:19442/healthz>、<http://localhost:19442/api/v1/catalog/apps> |
| 应用运行域 | `http://127.0.0.1:19443/example.counter/1.0.1/`；只在桌面 iframe 内运行，直接打开不是启动方式 |

测试账号与口令不在仓库。首次启动在 `runtime/local-preview/.env.local` 生成以下字段；请用本机编辑器查看，不要粘贴到工单、日志或截图：

| 角色 | 用户名／邮箱 | 密码字段 |
|---|---|---|
| 浏览、添加应用 | `preview_user` | `PREVIEW_USER_PASSWORD` |
| 创作者 | `preview_creator` | `PREVIEW_CREATOR_PASSWORD` |
| open 审核员 | `AITAB_LOCAL_REVIEWER_EMAIL` 字段 | `AITAB_LOCAL_REVIEWER_PASSWORD` |
| open 平台管理员 | `AITAB_LOCAL_ADMIN_EMAIL` 字段 | `AITAB_LOCAL_ADMIN_PASSWORD` |

桌面和 Creator 共用登录会话，切换角色先退出，或使用两个浏览器配置文件。open 使用独立的本地登录与签名验证。不要将 `localhost` 和 `127.0.0.1` 互换。PG、JWKS 均不对宿主发布端口，没有 D1 或真实 AI 绑定。阅读器、相册和图床目前已下线；天气、热搜等公开小组件需要 Worker 出网，上游故障时可能暂不可用。

配置：`source/container/local-preview/docker-compose.yml`。截图目录：`runtime/local-preview-shots/`（仅本地）。

Creator 的 HTML（含 `/creator/index.html` 和 `/creator/preview/:id`）使用 `private, no-store`。Worker 构建在引用改写后对最终文件字节计算完整 SHA-256，只有 `/creator/assets/sha256-<64 个小写十六进制字符>` 下匹配的 JS、CSS、SVG、WOFF 或 WOFF2 文件名才使用 `public, max-age=31536000, immutable`。循环依赖及依赖它们的分块保留 Vite 短文件名，使用 `no-cache` 重新验证。身份与票据 API 继续使用 `no-store`。

壁纸上游 `t.alcy.cc` 的取舍待 Aco 决定。

### Creator 会话隔离复验

在桌面使用 `preview_creator` 登录，从当前浏览器上下文取得 `localhost:19442` 的 `aitab_session` Cookie。先仅带此 Cookie 请求桌面 `/api/v1/auth/session`，核对 `200` 和用户名。再使用同一 Cookie 分别向 `open.localhost:19444` 请求 `GET /dashboard/` 和 `GET /open/api/v1/session`，关闭重定向并且不附带 Access JWT 或管理会话。也可通过 `127.0.0.1:19444` 请求，显式设置 `Host: open.localhost:19444`。只记录状态码，避免打印或保存 Cookie。

6c 本地实测桌面会话 `200`，`/dashboard/` 和 `/open/api/v1/session` 均为 `403`。两次请求携带的是通过桌面表单登录后签发的同一 Cookie。
