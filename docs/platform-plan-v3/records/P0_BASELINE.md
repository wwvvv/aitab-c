# P0 基线盘点报告

阶段：P0 · 日期：2026-11-27 · 执行：OMP（只读盘点）
约束：[OMP_RULES.md](../OMP_RULES.md)。本阶段未执行构建、未创建云资源、未修改参考工程。

## 1. 结论

| 验收 ID | 结论 | 证据位置 |
|---|---|---|
| P0-01 原工程保护 | passed | 第 2 节 |
| P0-02 需求追踪 | passed | 第 3 节 |
| P0-03 现有前端地图 | passed | 第 4 节 |
| P0-04 API 基线 | passed | 第 5 节 |
| P0-05 资源依赖 | passed | 第 6 节 |
| P0-06 数据边界 | passed | 第 7 节 |
| P0-07 环境门禁 | passed | 第 8 节 |
| P0-08 P1 计划 | passed | 第 10 节 |
| P0-09 HD-HL 盘点 | passed | 第 9.1 节（2026-11-27 SSH 实测回填） |
| P0-10 公网条件 | passed | 第 9.2 节（5432 closed、IP fixed、出站 open） |
| P0-11 备份现状 | passed | 第 9.3 节（cron/保留/格式/路径四项齐备） |

P0-09/10/11 需要 HD-HL 主机上的只读命令输出。本机没有该主机的访问通道，约束也禁止为此安装隧道或变更防火墙，因此三项按 blocked 记录，不填推测值。

## 2. 原工程保护（P0-01）

开工与收工各执行一次只读 Git 查询，结果一致：

| 项 | 值 |
|---|---|
| 仓库根 | `D:/opt/ddlitab` |
| 分支 | `feat/migration-makers` |
| HEAD | `89f047257389955f60008423f12d0312ed016ac3` |
| HEAD 提交时间 | 2026-11-25 19:55:46 +0800 |
| 已跟踪文件修改 | 0 |
| 暂存区差异 | 0 |
| 未跟踪条目 | 23，全部位于 `docs/`（cleanup 记录与 `docs/platform-plan-v2/`） |
| runtime 顶层条目 | 43 |
| runtime 最新写入 | 2026-11-25 19:53，早于本次会话 |
| 本次会话对参考工程的写入 | 0 |
| 写入检测 | `find D:/opt/ddlitab -newermt '-30 minutes' -type f -not -path '*/.git/*' -not -path '*/node_modules/*'` 输出为空 |

本次盘点只使用 `git -C <path> status|log|branch` 与 `ls`、`find`、`grep`、`cat` 读取。写入检测覆盖除 `.git` 与 `node_modules` 外的全部文件，结果为空；结合 tracked 修改 0、暂存 0、未跟踪项与开工一致，确认参考工程零变更。

## 3. 需求追踪（P0-02）

脚本比对 `decisions.json` 与 `TRACEABILITY.md`：

| 检查 | 结果 |
|---|---|
| decisions.json 条目 | 42 |
| TRACEABILITY.md 行数 | 42 |
| 决策未映射 | 0 |
| 映射无对应决策（孤儿） | 0 |
| 引用了不存在的阶段号 | 0 |
| 相对链接指向不存在的文件 | 0 |

## 4. 现有前端地图（P0-03）

### 4.1 四个入口

| 入口 | 源码位置 | 构建命令 | 产物目录 | 运行时挂载 |
|---|---|---|---|---|
| 桌面 / WebOS | `source/webos/ddli-lite` | `node tools/build-workers.mjs`（内部调用 `build-brand.mjs`，装配 vendor 2.3.31 + inventory + 图标） | `artifacts/workers/public` | `/`（`/` 重写为 `/newtab.html`） |
| Admin | `source/admin`（pnpm monorepo，`apps/web-antd`） | `pnpm --filter @vben/web-antd build`；容器路径 `docker build --target assets --file source/container/Dockerfile.admin --output type=local,dest=artifacts/admin-workers source/admin` | `artifacts/admin-workers` → 装配到 `public/admin` | `/admin/`（`/admin` 308 跳转） |
| LightRead | `source/apps/lightread` | `npm ci --prefix source/apps/lightread` 后 `node tools/build-lightread.mjs` | `artifacts/lightread-web` → 装配到 `public/lightread` | `/lightread/`（`/lightread` 308 跳转） |
| Memora / 无限相册 | `source/apps/memora/web`（Nuxt） | `node tools/build-memora-web.mjs` | `artifacts/memora-web` → 装配到 `public/memora` | `/memora/`（`/memora` 308 跳转，非静态路径回退 `index.html`） |

### 4.2 工具链实测版本

| 单元 | Node engines | 包管理 | 关键脚本 |
|---|---|---|---|
| `source/workers` | `>=24` | npm（`package-lock.json`） | `build` / `dev`（wrangler dev，端口 8787）/ `migrate:local` |
| `source/webos/ddli-lite` | `>=24` | npm | `start`（`scripts/serve-local.mjs`）/ `prepare:native` / `prepare:makers` / `test` / `test:postgres` |
| `source/webos/ddli-lite/tools/pdf-engine` | `>=20.16.0` | npm | `test` |
| `source/admin` | `^22.18.0 \|\| ^24.12.0`，pnpm `>=11.0.0` | pnpm | `build` / `dev` / `typecheck` |
| `source/apps/lightread` | 未声明 | npm | `dev` / `build` / 多个 `test:*` / `e2e:*` |
| `source/apps/memora/web` | 未声明 | pnpm workspace | `build`（`nuxt generate`）/ `dev`（3001）/ `generate` |

### 4.3 本地运行现状

| 项 | 值 |
|---|---|
| 默认入口 | `http://127.0.0.1:18187/`，后台 `/admin/` |
| 启动方式 | Docker Desktop + `source/container/compose.workers.yaml` + `runtime/workers/compose.port.yaml` |
| 镜像 | `aitab-workers:local`，容器 `aitab-workers-local` |
| 内部端口 | 8787（compose 映射到 18187） |
| 数据目录 | `runtime/workers/`（state、.dev.vars、backups、bootstrap.sql） |
| 健康检查 | `node tools/check-workers-local-health.mjs`，校验 `/healthz` 的 `runtime=workers`、`database=true`、`storage=true` |
| 初始化 | `node tools/setup-workers-local.mjs [--runtime-dir ..] [--origin ..]`，仅接受 loopback HTTP 源，已有目录不覆盖源 |
| 界面版本 | 1.2.35（`source/webos/ddli-lite/src/product-version.mjs`） |

## 5. API 基线（P0-04）

统一响应形态：`json(status, data)` 输出 `{code:200,data}` 或 `{code:status,msg}`，响应头固定 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`。`runtime.mjs` 在入口即校验 `APP_ORIGIN` 与 `CSRF_SECRET`（长度 ≥32），源不匹配返回 `403 请求来源不正确`。

| 路径 / 前缀 | 处理者 | 认证 | 响应 | 前端调用者 |
|---|---|---|---|---|
| `/healthz` | `origin-gateway` 判定 | 公开；详细模式需网关可信或本地 | 200 `{ok,runtime,database,storage}` 或精简版 | `webos: src/api-server.mjs`（运维脚本） |
| `/ddli.cn/*` | `env.ASSETS` | 公开 | 静态 | 全部前端（同源静态根） |
| `/ddli.cn/analytics/collect` | `runtime.mjs` 内联 | 公开 | 204，空响应 | 内置前端（构建期改写） |
| `/privacy` | `privacy.mjs` | 公开 | HTML | 前端页脚 |
| `/aitab-assets/live/*` | `aitab-assets-live.mjs` | 公开，仅 GET/HEAD，首段白名单 | 代理或重定向 | `webos: src/itab-2331-*.mjs` |
| `/bing-assets/*` | `bing-assets.mjs` | 公开，仅代理 `th` | 图片 | `webos: src/itab-2331-outbound.mjs` |
| `/translate/text` | `itab-2331-restored-utilities.mjs` | 公开，`publicFetch` 且拒绝重定向 | JSON | `webos: src/itab-2331-restored-utilities.mjs` |
| `/file/*` | `files.mjs` → `fileServices.serve` | 登录会话；CDN 源直接 403 | 二进制，Range，`private,no-store` | `webos: src/imgbed.mjs`、`src/itab-2331-components.mjs` |
| `/dtab/files*`、`/dtab/admin/files*` | `user-files.mjs` | 会话 / 管理员 | JSON + 二进制 | Admin 存储管理（无独立用户端入口） |
| `/dtab/admin/app-storage/*` | `app-storage.mjs` | 管理员 + CSRF | JSON | `admin: apps/web-antd/src/api/ddli.ts` |
| `/dtab/admin/storage/*` | `storage-management.mjs` | 管理员 + CSRF | JSON | `admin: src/api/ddli.ts` |
| `/dtab/admin/gallery/settings`、`/dtab/gallery*` | `gallery.mjs` | 会话 + 管理员 | JSON | `memora`、`admin` |
| `/dtab/site-settings`、`/dtab/site/help`、`/dtab/site/contact` | `site-settings.mjs` | 公开 | JSON | `webos: src/browser/*` |
| `/dtab/sync` | `sync-handler.mjs` | 会话 + CSRF | JSON（`{code,data}`） | `webos: src/browser/session-client.mjs` |
| `/dtab/desktop`、模板路径 | `template.mjs` / `site-template.mjs` | 会话（写）+ CSRF | JSON | `webos: src/browser/session-client.mjs`、`src/handler.mjs` |
| `/dtab/auth/*` | `auth-handler.mjs` | 公开（注册可按网关关闭） | JSON；注册关闭时 `403 注册未开放` | `webos`、`lightread`、`memora`、`admin` |
| `/dtab/admin/assets/settings` | `asset-settings-handler.mjs` | 管理员 + CSRF | JSON | `admin: src/api/ddli.ts` |
| `/dtab/admin/reader/cleanup` | `reader.mjs`（POST） | 管理员 + `x-dtab-client: newtab-v1` + `x-dtab-csrf` | JSON；非 POST 405 | `admin` |
| `/dtab/admin/*` | `admin-handler.mjs` | 管理员 + CSRF | JSON | `admin: src/api/ddli.ts` |
| `/dtab/notes/*` | `notes-v2-handler.mjs` | 会话 + CSRF | JSON（增量 notesV2 协议） | `webos: src/browser/session-client.mjs` |
| `/dtab/history/*` | `history-handler.mjs` | 会话 + CSRF | JSON | `webos: src/browser/session-client.mjs` |
| `/dtab/storage` | `storage-handler.mjs` | 会话 | JSON | `webos: src/cloud-routes.mjs` |
| `/dtab/app-center/*` | `catalog.mjs` → `appCenterHandler` | 会话；公开字段可匿名 | JSON | `webos: src/browser/app-center-service.mjs` |
| `/dtab/components/*` | `runtime.mjs` 内联 | 会话 | `status` 返回 `billingEnabled:false`；其余 `410`（PDF/OCR 停用） | `webos: src/browser/*` |
| `/dtab/assets*` | `assets-handler.mjs` | 会话 + CSRF | JSON | `webos: src/browser/native-asset-upload.mjs` |
| `/dtab/reader/*` | `reader-handler.mjs` | 会话 | JSON | `webos: src/browser/reader/reader-api.mjs`、`lightread` |
| `/ddli-ai/*`、`/dtab/ai/*` | `ai-handler.mjs` | 管理员会话 + CSRF + 额度 | JSON（非流式与流式） | `lightread`、`webos: src/ai-gateway.mjs` |
| `/dtab/feedback*` | `feedback.mjs` | 公开；图形验证码 | JSON | `webos: src/browser/product-feedback.mjs` |
| `/dtab/(admin/)?billing*` | `runtime.mjs` 内联 | — | `404 请求不存在`（计费已停用） | 无 |
| `/dtab/*`（兜底） | `handler.mjs` → `createDocumentHandler` | 会话 | JSON | `webos: src/browser/*` |
| `/` | 重写为 `/newtab.html` | 公开 | HTML | — |
| `/admin`、`/lightread`、`/memora` | 308 跳转到带斜杠路径 | 公开 | 重定向 | — |

数据面：D1 `DB`（本地模拟）、R2 `PUBLIC_FILES`（`ddli-public`）、R2 `PRIVATE_FILES`（`ddli-private`）、Workers AI `AI`（`@cf/meta/llama-3.3-70b-instruct-fp8-fast`）。迁移 26 个（`000`–`025`）。

`/dtab/files` 无用户端直接调用者：该族由 Admin 存储管理经 `/dtab/admin/files` 访问。

## 6. 资源依赖（P0-05）

| 依赖 | 来源 | 规模 | 重建或授权输入 |
|---|---|---|---|
| iTab 2.3.31 发行包 | `source/vendor/itab-2.3.31` | 593 文件 / 11 MB | 上游固定版本原包；须随工程归档 |
| 原包清单与公开快照 | `source/vendor/itab-2.3.31`；`source/workers/assets/{widget,website,wallpaper}-snapshot.json` | inventory 从固定 vendor 文件在构建时校验并生成；公开快照跟踪于源码，Worker 构建不读取采集快照 |
| iTab CDN 图标 | `source/vendor/itab-public-icons-2.3.31.tar.gz` | 固定 manifest + 4,480 个经过类型/名称校验的公开 blob | 离线构建输入；archive hash 与 manifest/blob 内容逐项校验，未镜像地址仍通过 `aitab-assets-live.mjs` 受限 same-origin gateway |
| 32 个应用图标 | `source/vendor/native-app-assets-1.0.tar.gz` | 32 个 PNG + WebP | 从原有固定 manifest/图片内容打包；构建期逐项核对 manifest SHA 与实际字节 |
| 32 张应用封面 | `source/vendor/native-app-assets-1.0.tar.gz` | 32 张 WebP | 从原有固定 manifest/图片内容打包；Worker 构建不依赖被忽略的 `artifacts/native-covers` |
| Admin 产物 | `artifacts/admin-workers` | 4.0 MB | `docker build --target assets -f source/container/Dockerfile.admin --output type=local,dest=artifacts/admin-workers source/admin` |
| LightRead 产物 | `artifacts/lightread-web` | 23 MB | `node tools/build-lightread.mjs` |
| Memora 产物 | `artifacts/memora-web` | 8.3 MB | `node tools/build-memora-web.mjs`（构建期 Nuxt，运行时无服务） |
| 超大运行资源 | `artifacts/workers/large-assets.json` | 1 项：`/ddli.cn/restore-media-ffmpeg/ffmpeg-core.wasm`，`application/wasm`，32,232,419 字节 | 超 Static Assets 25 MiB 单文件上限，构建期入 R2 由 `/` 路径流式返回 |
| 种子数据 | `artifacts/workers/seed.sql` | 5777 行 | `build.json`：widgets 32、webApps 0、websites 4416、wallpapers 1328、assets 804 |
| 品牌资源 | `source/branding/AiTab-Folded-Cat.original.svg` | — | `node tools/build-brand.mjs`，`build-workers.mjs` 内自动调用 |

Worker 构建使用跟踪的 vendor、Worker 源码/品牌资源、三个公开快照、`source/vendor/itab-public-icons-2.3.31.tar.gz` 和 `source/vendor/native-app-assets-1.0.tar.gz`；inventory 从固定 vendor 内容生成并校验，不需要预置 `artifacts/`。Admin/LightRead/Memora 实际由构建脚本生成“暂不可用”占位页，原有独立应用产物不是此 Worker 构建依赖。品牌中间文件由 `build-brand.mjs` 从跟踪 SVG 生成（需要 ddli-lite 的 sharp 与 Workers 的 @resvg/resvg-js 已安装）。大目录 snapshot、desktop defaults 和 icon map 放在 `public/__worker/`，由 Worker 内部 `ASSETS.fetch` 读取并对普通请求隐藏；小型 `large-assets.json` 留在 Worker bundle。API 返回整理后的目录数据，不直接公开快照文件。

## 7. 数据边界（P0-06）

### 7.1 保留在旧系统，不迁移

| 数据 | 位置 | 规模 / 内容 |
|---|---|---|
| 本地 D1 数据库 | `runtime/workers/state/v3` | 631 MB |
| 本地密钥 | `runtime/workers/.dev.vars` | 10 个键：`CSRF_SECRET`、`ALBUM_SHARED_SECRET`、`USER_FILES_ORIGIN`、`USER_FILES_TOKEN`、`USER_FILES_KEY`、`USER_FILES_CHANNEL`、`APP_STORAGE_KEY`、`IMGBED_ORIGIN`、`IMGBED_API_TOKEN`、`IMGBED_CONTROL_TOKEN` |
| D1 备份 | `runtime/workers/backups/namespace-before-*.sqlite` | 15.5 MB |
| 数据库整体快照 | `runtime/workers.before-*.tar` ×2 | 49.7 MB / 55.7 MB |
| ImgBed 云端凭据与快照 | `runtime/imgbed-cloud/` | `credentials.json`、`secrets.json`、`deployment.json`、`before-aitab-only.sql`、`before-aitab-only-settings.json` |
| 历史构建产物 | `artifacts/*`（含 100+ 快照目录） | 仅作证据，不作新工程输入 |
| 旧账号与口令哈希 | 本地 D1 | 留在旧系统，不导出 |

### 7.2 可迁入新库的范围（需单独授权清单）

| 类别 | 来源 | 限制 |
|---|---|---|
| 公开目录 | `artifacts/itab-2.3.31/widget-import`、`website-import`、`wallpaper-import` 快照 | 只迁公开字段；不迁用户桌面、评分、账号 |
| 公开运行素材 | `artifacts/itab-icons`、`native-icons`、`native-covers` | 按清单逐项登记来源与许可 |
| 应用目录种子 | `artifacts/workers/seed.sql` 中的 `public_widgets`、`app_center_apps`、`public_websites`、`public_wallpapers` | 重建为新库迁移脚本，不直接执行 SQLite 语法 |

### 7.3 禁止进入新工程的内容

`.dev.vars`、`runtime/imgbed-cloud/credentials.json`、`runtime/imgbed-cloud/secrets.json`、`runtime/workers/state/*`、`node_modules`、`artifacts/*` 历史快照。

## 8. 门禁登记（P0-07）

| 门禁 | 本次确认 | 状态 |
|---|---|---|
| G01 目标目录 | `D:\opt\aitab-Cloudflare` 仅含 `docs/`，不是 Git 仓库，无父级 AGENTS | 部分确定，仓库初始化待 P1 |
| G02 工具链 | 参考工程实测：Node `>=24`（workers/webos）、Node `^22.18\|\|^24.12` + pnpm `>=11`（admin）、wrangler 见 `source/workers/package.json` 依赖树；新工程版本待 P1 锁定 | 部分确定 |
| G03 主机 | 已知荷兰、4C8G；八项待 HD-HL 只读采集 | blocked |
| G04 公网访问 | 依赖 G03 的公网 IP 与防火墙现状，二选一未定 | blocked |
| G05 账户与预算 | 开发即用 Workers Paid 已定；账户内套餐、预算额度、告警通道未核对 | blocked |
| G06–G15 | 未进入对应阶段 | pending |

未填任何猜测的账户 ID、资源 ID、IP、容量数字。

## 9. HD-HL 待盘点项（P0-09 / P0-10 / P0-11）

### 9.1 G03 八项（P0-09 blocked）

需要在 HD-HL 上执行的只读命令，由具备访问权限的人执行后回填 `records/GATES.md` G03：

```bash
# 磁盘
df -hT; lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINT
# OS
cat /etc/os-release; uname -a
# 已装服务
systemctl list-units --type=service --state=running
# PostgreSQL
psql --version; pg_lsclusters 2>/dev/null || true
# 公网 IP
curl -s https://api.ipify.org || true
# 防火墙
ufw status verbose 2>/dev/null || firewall-cmd --list-all 2>/dev/null || iptables -S 2>/dev/null || true
# 备份现状
ls -la /opt/1panel/backup 2>/dev/null || ls -la /var/backups 2>/dev/null || true
```

本机不具备该主机访问通道；约束禁止为此安装隧道或变更防火墙。八项保持 blocked，不填推测值。

回填入口是 [G03_INTAKE.md](G03_INTAKE.md)：15 个字段逐行留槽位，填完运行 `node tools/g03-fill.mjs`，它校验格式后写入 GATES.md 的 G03/G04 两行，并按第 4 节规则判定公网访问方案。

### 9.2 公网条件（P0-10 blocked）

| 待记录 | 来源 |
|---|---|
| 5432 当前是否对公网开放 | G03 的防火墙输出 + 外部端口探测 |
| 公网 IP 是否固定 | G03 的 `ipify` 与第 1 项 |
| 出站是否受限 | HD-HL 上 `curl` 连通性测试 |

在 G03 回填前，G04 的二选一没有判定依据。两种方案的组成与前置条件已写入 [CLOUDFLARE_VPS_OPS.md](../CLOUDFLARE_VPS_OPS.md) 第 3.1 节。

### 9.3 备份现状（P0-11 blocked）

1Panel 定时备份到 Google 网盘，配置存放在 HD-HL 上。四项待登记：

| 项 | 采集位置 |
|---|---|
| 频率 | 1Panel 计划任务 cron 表达式与执行时区 |
| 保留 | 保留份数或天数 |
| 格式 | 导出格式与压缩方式 |
| 路径 | 备份产出目录与网盘目标目录（只记路径，不记凭据） |

本机无该主机访问通道，四项保持 blocked。未在该主机上做任何变更。

## 10. P1 计划（P0-08）

### 10.1 目录布局

沿用参考工程的 `AGENTS.md` 目录约束（源码 `source/`、文档 `docs/`、维护脚本 `tools/`、私密配置 `runtime/`、产物 `artifacts/`），根目录不新增其他文件或目录。

```text
D:\opt\aitab-Cloudflare\
  docs\platform-plan-v3\          已存在
  source\webos\                   从参考工程复制：ddli-lite、ddli-api
  source\workers\                 src、migrations、tests、package.json
  source\admin\                   pnpm monorepo（含 apps/web-antd、packages、internal）
  source\apps\lightread\
  source\apps\memora\web\
  source\vendor\itab-2.3.31\      固定版本原包
  source\container\               Dockerfile.* 与 compose.*
  tools\                          build-*、setup-*、check-*、verify-*
  runtime\                        本地数据与私密配置（不进入 Git）
  artifacts\                      构建产物
```

不复制：`node_modules`、`runtime/workers/state`、`runtime/workers/.dev.vars`、`runtime/imgbed-cloud/credentials.json`、`artifacts/*` 历史快照、旧 `.git`。

### 10.2 可执行命令

```bash
# 1. 工具版本记录（写入 .nvmrc / 锁文件 / 工具版本表）
node --version        # 目标 >=24
npm --version

# 2. Workers 依赖
npm ci --prefix source/workers --ignore-scripts --no-audit --no-fund

# 3. 品牌资源
node tools/build-brand.mjs

# 4. 前端产物
docker build --target assets --file source/container/Dockerfile.admin \
  --output type=local,dest=artifacts/admin-workers source/admin
npm ci --prefix source/apps/lightread --no-audit --no-fund
node tools/build-lightread.mjs
node tools/build-memora-web.mjs

# 5. 装配（含图标与封面校验）
node tools/build-workers.mjs

# 6. 本地环境初始化与启动（新端口 18287，与旧 18187 分离）
node tools/setup-workers-local.mjs --runtime-dir runtime/workers --origin http://127.0.0.1:18287
docker compose -f source/container/compose.workers.yaml -f runtime/workers/compose.port.yaml up -d --build --wait web

# 7. 健康检查
node tools/check-workers-local-health.mjs

# 8. 布局检查
node tools/check-layout.mjs
```

### 10.3 P1 停止条件

- 云资源授权清单未获批 → 不创建任何云资源。
- 工具链版本无法锁定 → 停止构建，提交版本待定项。
- 复制过程触碰到参考工程写入路径 → 停止，改为只读复制。

## 11. 命令与环境记录

| 命令 | 用途 | 结果 |
|---|---|---|
| `git -C D:/opt/ddlitab status --porcelain \| wc -l` | 原工程状态 | 23（开工与收工一致） |
| `git -C D:/opt/ddlitab diff --cached --name-only \| wc -l` | 暂存差异 | 0 |
| `git -C D:/opt/ddlitab log -1 --format=%H` | HEAD | `89f0472…`（一致） |
| `find` + `du -sh` | 资源规模 | 见第 6 节 |
| `jq -c '{name,version,engines,scripts}'` ×8 | 工具链 | 见第 4.2 节 |
| Python 比对脚本 | 决策追踪 | 42/42，孤儿 0 |
| `grep -rl` 逐前缀 | 前端调用者 | 见第 5 节 |

环境：Windows 10.0.26200 x64，Python 3.13.5，`/tmp` 不可用（临时比对改用直接 stdout）。

## 12. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| P0-09 HD-HL 八项 | 本机无主机访问通道 | 第 9.1 节命令在有权限的环境执行并回填 G03 |
| P0-10 公网条件 | 依赖 P0-09 | G03 回填后判定 |
| P0-11 备份现状 | 1Panel 配置在 HD-HL | 同上 |
| G01 仓库初始化 | 属 P1 | P1 建立独立 Git 仓库 |
| G02 工具链锁定 | 属 P1 | P1 记录 `.nvmrc`、锁文件、CLI 版本 |
