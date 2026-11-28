# P1 构建与本地环境记录

阶段：P1 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

本文件锁定工具链版本、构建命令、端口与容器命名，作为 P1-01 / P1-06 / P1-07 的证据载体。

## 1. 工具链锁定（P1-06）

| 工具 | 实测版本 | 约束来源 |
|---|---|---|
| Node.js | v24.19.0 | workers / webos `package.json` engines 要求 `>=24`；本文件为版本记录（根目录不放 `.nvmrc`，布局约束只允许固定根级文件） |
| npm | 11.17.0 | 各单元 `package-lock.json` |
| pnpm | 11.16.0 | admin `>=11.0.0`；容器内 `npm i -g pnpm@11.16.0` |
| Wrangler | 4.161.0 | `source/workers/package-lock.json` |
| Docker Engine | 29.8.2 | 本地容器运行 |
| Docker Compose | v5.6.0 | 覆写语法差异见第 5 节 |
| Git | 2.40.1.windows.1 | 版本管理 |
| Python | 3.13.5 | `checks/validate_docs.py` |

### 1.1 各单元 engines

| 单元 | Node engines | 包管理 | 权威配置 |
|---|---|---|---|
| `source/workers` | `>=24` | npm | `package-lock.json` |
| `source/webos/ddli-lite` | `>=24` | npm | `package-lock.json` |
| `source/webos/ddli-lite/tools/pdf-engine` | `>=20.16.0` | npm | `package-lock.json` |
| `source/admin` | `^22.18.0 \|\| ^24.12.0` | pnpm | `pnpm-lock.yaml` |
| `source/apps/lightread` | 未声明 | npm | `package-lock.json` |
| `source/apps/memora/web` | 未声明 | pnpm workspace | `pnpm-lock.yaml` |
| `source/apps/imgbed` | 未声明 | npm | `package-lock.json` |

同一部署单元只有一个权威锁文件；不混用 npm 与 pnpm 安装同一单元。

## 2. 端口与容器命名（P1-07）

| 项 | 参考工程 `D:\opt\ddlitab` | 本工程 `D:\opt\aitab-Cloudflare` |
|---|---|---|
| 入口端口 | 18187 | **18287** |
| 容器名 | `aitab-workers-local` | **`aitab-v3-workers-local`** |
| 镜像名 | `aitab-workers:local` | **`aitab-v3-workers:local`** |
| compose 项目名 | `aitabworkers` | **`aitab-v3`** |
| 数据目录 | `runtime/workers/`（631 MB state） | `runtime/workers/`（新建，独立） |
| 密钥文件 | `runtime/workers/.dev.vars`（10 键） | `runtime/workers/.dev.vars`（仅 `CSRF_SECRET`，新生成） |
| ImgBed 端口 | 18189 | 未启用 |

两套环境的数据库卷、密钥、产物目录无交集。本工程 `.dev.vars` 由 `tools/setup-workers-local.mjs` 新生成，未复制参考工程任何密钥。

### 2.1 容器命名冲突事件与处置

首次启动使用参考工程 `compose.workers.yaml` 的默认 `container_name: aitab-workers-local`，把参考工程容器顶替，18187 中断。处置：

1. `docker rm -f aitab-workers-local`（数据在 `runtime/` 绑定挂载，不在容器层，无数据损失）。
2. 在 `runtime/workers/compose.port.yaml` 覆写 `name: aitab-v3`、`container_name: aitab-v3-workers-local`、`image: aitab-v3-workers:local`。
3. 重建后 18287 正常。
4. 回到参考工程目录执行 `docker compose ... up -d --build --wait web`，18187 恢复。

复核：两端口同时返回 `{"code":200,"data":{"ok":true,"runtime":"workers","database":true,"storage":true}}`。

本工程的 `compose.port.yaml` 必须保留 `name` / `container_name` / `image` 三项覆写，否则会再次冲突。

## 3. 构建命令（P1-01）

以下为 P1 原始构建记录。**S4-e 起**，本地 Worker 装配只需要步骤 0 和 4；不再复制旧管理端、阅读器、相册的预编译客户端。这三处入口显示「暂不可用」，不需要重建或删除旧产物。下列步骤 1–3 仅供查阅 P1。

```bash
# 0. Workers 依赖（含 wrangler）
npm ci --prefix source/workers --ignore-scripts --no-audit --no-fund

# 1. Admin（容器内 pnpm 冻结安装 + vite build）
#    --output type=local 不清空目标目录，必须先删，否则旧 chunk 残留
rm -rf artifacts/admin-workers
docker build --target assets --file source/container/Dockerfile.admin \
  --output type=local,dest=artifacts/admin-workers source/admin

# 2. LightRead（vue-tsc + vite build）
npm ci --prefix source/apps/lightread --no-audit --no-fund
node tools/build-lightread.mjs

# 3. Memora / 无限相册（Nuxt generate）
node tools/build-memora-web.mjs

# 4. 装配：图标/封面校验 + vendor 原包装配 + 品牌资源
node tools/build-workers.mjs
```

### 3.0 清洁性要求

| 步骤 | 行为 | 处理 |
|---|---|---|
| `docker build --output type=local,dest=` | **不清空** dest，旧文件与旧 hash 文件并存 | 构建前 `rm -rf artifacts/admin-workers` |
| `tools/build-lightread.mjs` | 直接写入 `artifacts/lightread-web`，不清理 | 构建前 `rm -rf artifacts/lightread-web` |
| `tools/build-memora-web.mjs` | 生成新 stage 后 `rename` 覆盖，旧目录改名为 `-previous-<ts>` | 天然清洁 |
| `tools/build-workers.mjs` | 同上，输出目录整体改名替换 | 天然清洁 |

产物目录替换后，Docker bind mount 仍指向旧 inode，必须 `--force-recreate` 重新挂载。

### 3.1 装配的输入契约

`build-workers.mjs` 在下列输入缺失或校验失败时明确报错，不以临时资源代替：

| 输入 | 路径 | 校验 |
|---|---|---|
| iTab 2.3.31 原包 | `source/vendor/itab-2.3.31` | 593 文件 |
| 原包清单 | `artifacts/itab-2.3.31/original-inventory.json` | 快照路径正则 |
| 图标镜像 | `artifacts/itab-icons` + `manifest.json` | 4481 文件 + 摘要 |
| 应用图标 | `artifacts/native-icons` | 清单、尺寸、sha256 |
| 应用封面 | `artifacts/native-covers` | 清单、768×432、sha256 |
| 三端产物（仅 P1 历史） | `artifacts/{admin-workers,lightread-web,memora-web}` | S4-e 起不读取 |

### 3.2 装配输出

```json
{"built":true,"output":"artifacts/workers","widgets":32,"webApps":0,"websites":4416,"wallpapers":1328}
```

`artifacts/workers/build.json` 记录 `sourceVersion: 2.3.31`、`product: AiTab`、`version: 1.2.35`、`assets: 804`。与参考工程同版本产物计数一致（32 / 0 / 4416 / 1328）。

## 4. 本地启动与健康检查

```bash
# 初始化（仅首次；已有目录不覆盖）
node tools/setup-workers-local.mjs --runtime-dir runtime/workers --origin http://127.0.0.1:18287

# 构建并启动
docker compose -f source/container/compose.workers.yaml \
  -f runtime/workers/compose.port.yaml up -d --build --wait web

# 健康检查（容器 healthcheck 同逻辑）
node tools/check-workers-local-health.mjs

# 停止（保留数据）
docker compose -f source/container/compose.workers.yaml -f runtime/workers/compose.port.yaml stop web

# 重载静态资源（产物更新后必须 force-recreate 重新挂载）
docker compose -f source/container/compose.workers.yaml \
  -f runtime/workers/compose.port.yaml up -d --force-recreate --wait web
```

健康检查断言三项：`runtime === 'workers'`、`database === true`、`storage === true`。任一项不满足即失败。

## 5. Compose 覆写语法注意

Docker Compose v5.6.0 下：

| 写法 | 结果 |
|---|---|
| `ports:` 普通列表 | 与基础配置**合并**，基础 `8787:8787` 保留 |
| `ports: !override` + 单一映射 | 替换整个 ports，只保留覆写项 |

首次写覆写时同时加了 `volumes` 条目，导致 `ports` 被清空、容器无端口发布（容器内 `/healthz` 正常但宿主 18287 不通）。判定方法：`docker compose ... config` 看合并结果里是否还有 `ports` 段。

现行 `runtime/workers/compose.port.yaml` 不含 `volumes`（基础配置已挂载），只用 `!override` 替换端口。

## 6. 子路径与资源响应实测（P1-05）

端口 18287，`curl` 直取：

| 路径 | 状态 | Content-Type | 实际字节 |
|---|---|---|---|
| `/` | 200 | `text/html` | 重写为 `newtab.html`，2938 B |
| `/newtab.html` | 200 | `text/html` | 2938 B |
| `/app.html` | 200 | `text/html` | 有内容 |
| `/admin/` | 200 | `text/html` | 有内容 |
| `/lightread/` | 200 | `text/html` | 有内容 |
| `/memora/` | 200 | `text/html` | 有内容 |
| `/ddli.cn/app-icons.mjs` | 200 | `text/javascript` | 有内容 |
| `/ddli.cn/bundled-default-desktop.json` | 200 | `application/json` | 30161 B |
| `/privacy` | 200 | `text/html` | 有内容 |
| `/favicon.svg` | 200 | `image/svg+xml` | 有内容 |
| `/js/__missing__.js` | 404 | — | 不回退 HTML 200 |
| `/missing-font.woff2` | 404 | — | 不回退 HTML 200 |
| `/ddli.cn/restore-media-ffmpeg/ffmpeg-core.wasm`（Range 0-1023） | 206 | `application/wasm` | 1024 B |

超大资源走 R2 绑定（32,232,419 字节，超 Static Assets 25 MiB 单文件上限），Range 请求返回 206。

## 7. 资源引用完整性（P1-04）

对 `artifacts/workers/public` 下的 `index.html`、`newtab.html`、`app.html` 抽取 `src=` / `href=` 的本地绝对路径，排除 API 与同源网关前缀（`/dtable`、`/api/`、`/file/`、`/ddli.cn/`、`/aitab-assets/`、`/bing-assets/`、`/memora/`、`/lightread/`、`/admin/`）：

| 项 | 值 |
|---|---|
| 检查的本地引用 | 49 |
| 缺失 | 0 |

## 8. 引用自洽（P1-02）

对 `source/` 与 `tools/` 全量 grep 旧工程绝对路径 `D:\opt\ddlitab`、`/d/opt/ddlitab`：

| 命中位置 | 判定 |
|---|---|
| `source/container/entry.mjs` 的 `/run/ddlitab/*` | 容器内挂载点命名，非宿主路径；不构成对旧工程的依赖 |
| `source/webos/ddli-lite/deploy/*.example.json` 的 `/opt/ddlitab/*` | 部署样例，非本工程运行路径；P2 落地时替换 |
| `source/webos/ddli-lite/src/config.mjs` 的容器名校验 | 历史 PG 容器名，属旧运行时的隔离校验，新工程不启用该分支 |
| 测试夹具中的 `ddlitab-*` 容器名与连接串 | 单元测试字符串，不含真实凭据 |

构建与运行不读取参考工程目录。`tools/` 中无硬编码旧工程路径。

## 9. 构建与验收结果

### 9.1 三端清洁构建

| 单元 | 结果 | 产物 | 证据 |
|---|---|---|---|
| Admin | 成功 | `artifacts/admin-workers`，241 文件 / 3.9 MB | 容器内 `pnpm install --frozen-lockfile` + `vite build` |
| LightRead | 成功 | `artifacts/lightread-web`，`UPSTREAM.json` = v2.7.1 / commit `3f47e05`，`sw.js` 生成 | `vue-tsc -b` + `vite build`，PWA 203 entries |
| Memora | 成功 | `artifacts/memora-web`，24 路由预渲染 + `provenance.json` | `pnpm install --frozen-lockfile` + `build:deps` + `nuxt generate` |
| 装配 | 成功 | `artifacts/workers/public`，5848 文件 / 161 MB | widgets 32、webApps 0、websites 4416、wallpapers 1328 |

三端均为清空产物目录后从零生成，不依赖参考工程产物。

### 9.2 视觉继承（P1-03）

headless Chrome 1440×900 截图，参考环境 18187 与本工程 18287 对照：

| 页面 | baseline | v3 | 判定 |
|---|---|---|---|
| `/` | 1440×900 / 5854 B | 1440×900 / 5854 B | 字节一致 |
| `/admin/` | 1440×900 / 145384 B | 1440×900 / 134541 B | 尺寸一致；差异来自本节 9.4 的文案删除 |
| `/lightread/` | 1440×900 / 47308 B | 1440×900 / 59244 B | 布局一致（侧栏四项、顶栏、12 张骨架卡），字节差异来自字体栅格化时机 |
| `/memora/` | 1440×900 / 8658 B | 1440×900 / 8658 B | 字节一致 |

桌面页在两环境的 headless 下 `#app` 均未挂载，无法用截图比对；改用资源字节比对（9.3）。这不是本次构建引入的差异。

### 9.2.1 LightRead 空藏书的骨架卡

参考环境与本工程的 `/lightread/` 截图逐像素对照，两图可见元素完全一致：左栏四项（藏书 / 论文 / 书源 / 阅读记录）、顶栏「今日 0/30 分钟」计时、搜索框、「添加书籍」按钮、`全部藏书 0` 标签，以及主区 12 张骨架卡。

骨架由 `source/apps/lightread/src/views/LibraryView.vue:1147` 的 `v-for="i in 12"` 无条件渲染，与是否有书无关；`全部藏书 0` 表明数据请求已完成并返回 0 条。这是零藏书状态的既有设计，不是加载未完成，也不是本次构建引入。

要看到真实书卡需登录后上传书籍，属 P3/P5 验收范围。

### 9.3 桌面资源字节比对

参考工程 `artifacts/workers/public` 与本工程同名文件：

| 路径 | 结果 |
|---|---|
| `newtab.html` | 一致 |
| `index.html` | 一致 |
| `app.html` | 一致 |
| `js/init.js` | 一致 |
| `ddli.cn/start/web-newtab.mjs`（startup.mjs） | **不一致**，见 9.5 |
| `ddli.cn/web-compat.js` | 一致 |
| `ddli.cn/desktop-sidebar.css` | 一致 |
| `ddli.cn/app-icons.mjs` | 一致 |
| `ddli.cn/` 全目录 204 文件 | 仅 1 个不同 |
| `js/` 2 文件 | 全部一致 |
| `assets/` 118 文件 | 全部一致 |
| `chunks/` 354 文件 | 仅 1 个不同，见 9.5 |

### 9.4 界面文案（P1-11）

逐页走查并修正：

| 位置 | 原文案 | 处理 |
|---|---|---|
| Admin 登录页 | `page-description="管理用户、注册设置和新用户默认桌面"` | 删除该 prop |
| Admin 字典 `loginSubtitle` | `请输入您的账户信息以开始管理您的项目` | 置空 |
| Admin 字典 `pageTitle` | `开箱即用的大型中后台管理系统` | 改为 `AiTab 管理` |
| Admin 字典 `pageDesc` | `工程化、高性能、跨组件库的前端模版` | 置空 |
| Admin 字典 `signUpSubtitle` / `forgetPasswordSubtitle` / `qrcodeSubtitle` / `qrcodePrompt` / `codeSubtitle` | 各为功能介绍或重复帮助 | 置空 |

修正后登录页 DOM 文本：`登录 - AiTab 管理 欢迎回来 👋🏻 记住账号 登录`，无说明性段落。

LightRead 页面文本为操作性标签（藏书/论文/书源/阅读记录/设置/添加书籍），Memora 为状态提示（`请先登录 AiTab 账号`，属必要状态），均无违规文案。

### 9.5 两处字节差异的定性

两处差异均为**本工程包含、参考工程产物缺失**的代码：

| 文件 | 差异内容 | 结论 |
|---|---|---|
| `ddli.cn/startup.mjs` | 本工程多 `aitab-brand === 'dtab'` 分支，标题取值改为 `basics.title \|\| ...` | 参考工程 `artifacts` 构建于 2026-11-20，其源码 HEAD（2026-11-25 `feat: 在隔离环境实现 AiTab 与 DTab 双品牌入口`）晚于产物；本工程按当前源码构建，故包含该分支 |
| `chunks/backup-BCGNMKgB.js` | 同上双品牌相关改动 | 同上 |

该分支仅在网关注入 `meta[name="aitab-brand"][content="dtab"]` 时激活；`aitab.de` 及本工程子域不注入该 meta，运行时走 AiTab 分支。

判定：本工程产物与参考工程**源码**一致，与参考工程**旧产物**存在上述预期差异。不为此回退源码。

### 9.6 未通过项

| 验收 | 状态 | 原因 |
|---|---|---|
| P1-09 授权清单 | 待批准 | 清单已交付 [P1_CLOUD_AUTH.md](P1_CLOUD_AUTH.md)，批准记录未取得 |
| P1-10 消费告警 | 待账户侧 | 需 Cloudflare 账户配置，属 G05；G05 补齐节点为 P1 结束前 |
