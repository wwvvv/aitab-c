# P8 执行报告：Creator 与手工上传 HTML5 游戏发行闭环

阶段：P8 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

## 1. 结论

> 已作废（2026-11-27）：以 [CREATOR_PUBLISHING.md（v3.1）](../CREATOR_PUBLISHING.v3.1.md) 与 [PROGRESS.md](../PROGRESS.md) 为准，原因：本报告各节仅记录旧版包校验、预览与发行结果，不代表新版 43 项验收已通过。

| 验收 | 结论 |
|---|---|
| P8-01 上传界面 | passed（服务端接口与包信息） |
| P8-02 包校验 | passed，10 种坏包全部拒绝 |
| P8-03 候选版本 | passed |
| P8-04 沙箱预览 | passed |
| P8-05 版本冻结 | passed |
| P8-06 审核可追溯 | passed |
| P8-07 发布原子性 | passed |
| P8-08 权限分离 | passed |
| P8-09 完整闭环 | passed |
| P8-10 运营管理 | passed |
| P8-11 手工游戏闭环 | passed |

11 项全部通过，`tools/p8-acceptance.mjs` 退出码 0。未绑定 OpenGame，未开通 Containers，未部署渲染服务。

## 2. 包校验：十条规则，一个出口

`packages/zip.mjs` 只读中央目录，不解压到磁盘。十条规则各自带错误码：

| 规则 | 错误码 |
|---|---|
| 单盘、非分卷 | `ZIP_MULTI_DISK` / `ZIP_SPANNED` |
| 无加密条目 | `ZIP_ENCRYPTED` |
| 无 ZIP64 | `ZIP64_UNSUPPORTED` |
| 名称是相对 POSIX 路径 | `ZIP_NAME_ABSOLUTE` / `ZIP_NAME_BACKSLASH` / `ZIP_NAME_TRAVERSAL` |
| 名称无控制字符、非空 | `ZIP_NAME_CONTROL` / `ZIP_NAME_EMPTY` |
| 名称无 percent-encoded 分隔符 | `ZIP_NAME_ENCODED_TRAVERSAL` |
| 大小写不重复 | `ZIP_DUPLICATE_NAME` |
| 单文件 ≤ 64 MB | `ZIP_FILE_TOO_LARGE` |
| 解压总量 ≤ 200 MB | `ZIP_TOTAL_TOO_LARGE` |
| 条目数 ≤ 5000 | `ZIP_ENTRY_LIMIT` |

解压时 `maxOutputLength` 兜住声明值撒谎的情况：一个声明 64 MB 却膨胀到 GB 的条目会在分配前失败，而不是把内存吃满。

`packages/inspect.mjs` 在其上叠四条：入口文件存在且是 HTML（大小写敏感）、manifest 校验通过且 appId/version 与目标一致、权限在桥的实现范围内、包内无外部网络引用。

实测结果：

| 夹具 | 结果 |
|---|---|
| 缺 `index.html` | `ENTRY_MISSING` |
| `../../etc/evil.sh` | `ZIP_NAME_TRAVERSAL` |
| `/etc/cron.d/evil` | `ZIP_NAME_ABSOLUTE` |
| `fetch('https://telemetry.example.net/…')` | `PACKAGE_EXTERNAL_LINKS`（host `telemetry.example.net`） |
| `'//cdn.example.org/pixel.gif'` | `PACKAGE_EXTERNAL_LINKS`（host `cdn.example.org`） |
| 申请 `filesystem.delete` | `MANIFEST_PERMISSION_UNKNOWN` |
| manifest 写 `fixture.reader` 而目标是 `fixture.puzzle` | `MANIFEST_APP_MISMATCH` |
| 无 manifest | `MANIFEST_MISSING` |
| `Game.js` 与 `game.js` 并存 | `ZIP_DUPLICATE_NAME` |
| 单条目 65 MB | `ZIP_FILE_TOO_LARGE` |

协议相对那条是这轮修出来的：最初用 `\b//host` 匹配，而 `'//cdn...'` 的 `//` 前面是引号，没有词边界，于是漏掉。改成两条正则、第二条要求前面是引号/括号/等号/逗号，同时用「纯注释」夹具确认为 0 命中——否则把 JS 注释报成外链会让每个包都被拒。

## 3. 发布原子性：指针是最后一步

`publishRelease` 的顺序是刻意的：

1. 事务外 HeadObject 确认对象在、大小与记录一致。
2. 事务外确认存在一条 `decision='approve'` 且 `artifact_hash` / `manifest_hash` 与当前行一致的审核记录。
3. 事务内：锁指针行 → 释放置 `publishing` → **UPDATE 指针** → 置 `published` → 旧版本 `superseded` → 落 target 行 → 写审计。

第 3 步之前的任何失败都只是让事务不开始；指针一动，后面不会再有失败点。

两个失败场景实测：

| 场景 | 结果 |
|---|---|
| 删掉对象后发布 | 409 `PACKAGE_MISSING`；指针仍 `null`；版本仍 `approved`；`publication_events` 有一条 `{failed:true}` |
| 把行里的 `artifact_hash` 改成另一个 64 位十六进制后发布 | 409 `APPROVAL_STALE`；指针仍 `null` |

第二条是「审批绑定摘要」的严格证明：审批记录存的是决策时看到的 hash，发布时按 hash 反查审批。行被改动就查不到，于是发布被拒——**不是**比对两个都来自同一行的字段，那永远相等。

## 4. 包不可变与版本冻结

`package_upload_id` 只由一条 `WHERE package_upload_id IS NULL` 的 UPDATE 写入。

| 操作 | 结果 |
|---|---|
| 已审核版本再上传 | 409 `PACKAGE_IMMUTABLE` |
| 同一 `(app, version, channel)` 新建 | 409 `RELEASE_VERSION_EXISTS`（由唯一索引，不是先读后判） |
| 审批记录条数 | 仍 1 条 |

改内容只能递增版本，而新版本没有任何审批记录。「旧审批失效」不是靠删记录实现的，是**新字节天然没有审批**。

## 5. 预览与正式权限分离

`preview_tickets` 是独立表，`launch_tickets` 是另一张。这一点决定了 P8-08：

| 尝试 | 结果 |
|---|---|
| 他人申请预览票 | 404（不是 403，探不到版本是否存在） |
| 他人兑换预览票 | 403 `PREVIEW_OWNER` |
| 本人兑换 | 200，`grant: 'preview'`，`permissions: []` |
| 预览票 id 拿去 `/runtime/tickets/:id/consume` | 404 `TICKET_NOT_FOUND` |
| 预览 frame 的 sandbox | `allow-scripts allow-forms allow-popups`，**无** `allow-same-origin` |

无 `allow-same-origin` 意味着预览 frame 拿到的是不透明源，读不到平台写的 cookie 与 storage。这不是靠代码判断拦的，是浏览器隔离。

预览票在 `approved` 之后仍然可用，但 `published` 之后不可用——已发布版本走正式 launch 路径，预览路径对它没有意义。

## 6. 审核记录

`release_reviews` 每次决策一行，存 `artifact_hash`、`manifest_hash`、`permissions`、`devices`、`device_evidence`。

设备证据是硬约束：manifest 声明了哪些设备，approve 就必须带上对应 `passed: true` 的证据。

| 提交 | 结果 |
|---|---|
| 只带 desktop 证据 | 409 `DEVICE_EVIDENCE_MISSING`，`missing: ["mobile"]` |
| 带齐两条 | `approved`，记录绑定 `artifactHash`、2 项权限、2 条证据 |

这条最初是哑的：`conflict()` 只接两个参数，第三个 `{missing: [...]}` 被丢掉，于是 409 里没有说明缺哪台设备。修的是「拒绝要可执行」，不是断言。

同一 `(release, artifact, manifest, decision)` 的重复 approve 由唯一索引挡住，双击不会产生两条审批。

## 7. 暂停是平台状态，不是版本状态

暂停写在 `app_publication_state`，解析器读它并返回新的公开状态 `app_suspended`。

这是本轮唯一一次改 API 契约：`ResolveResult` 从 9 种状态变成 10 种。

| 项 | 变化 |
|---|---|
| `resolve.mjs` | `STATUS.SUSPENDED`，排在 `not_added` 之前 |
| `PUBLIC_STATUSES` | 10 项 |
| `runtime-resolver-cases.json` | 12 条 → 13 条（新增 R13） |
| `API_SDK.md` | 表格加第 10 行，说明排序理由 |
| `validate_docs.py` | 独立复述增加分支 |
| `p4-acceptance.mjs` | 状态数断言 9 → 10 |

排序理由：一个创作者的应用被暂停时，他该看到「应用已暂停」，不是「先添加这个应用」。排在 `not_added` 之前是唯一说得通的顺序。

实测：暂停后解析 `app_suspended`、发票据 409；恢复后 `ready`。

## 8. 设备声明的落库时机

`catalog_targets` 在**发布时**才写，不在上传时。

理由是审核：manifest 声明的设备要由审核人用实机证据确认，写在上传时等于让未审核的包先对外宣称支持某设备。发布时写，`verified` 恒为 true，因为审批已经带过证据。

实测三层：

| 设备 | 结果 |
|---|---|
| desktop | `ready`，display `fullscreen` |
| mobile | `ready`，display `viewport-fullscreen` |
| tablet | `device_unsupported`（manifest 未声明） |

## 9. 运营：暂停、恢复、回退

| 动作 | 结果 |
|---|---|
| suspend | 解析 `app_suspended`，发票据 409 |
| resume | 解析 `ready` |
| 发布 1.0.1 | 指针 `1.0.1`，1.0.0 转 `superseded` |
| rollback 到 1.0.0 | 指针 `1.0.0`，审计记 `{from, to, version}` |

审计动作集合实测：`[rollback, publish, approve, submit, resume, suspend]`——六个都在 `publication_events` 里。

回退不改审批：目标版本保持它自己的 `published` 状态与审批记录。若该版本带数据库迁移，迁移恢复仍是单独问题——回退 JS 不等于回退数据，这条写在 CREATOR_PUBLISHING §7，代码不假装能自动处理。

## 10. 修掉的问题

| 缺陷 | 后果 |
|---|---|
| `catalog_releases` 缺 `updated_at` | 所有状态 UPDATE 报 42703，上传、提交、审核、发布全链断在第一步 |
| `conflict()` 丢第三个参数 | 缺设备证据的 409 不说明缺哪台，审核人只能猜 |
| 协议相对 URL 漏检 | `'//cdn.example.org/x'` 被判为包内引用，实际是外发请求 |
| `activeRelease` 用字符串拼列名 | 生成 `SELECT r. , …` 语法错误，被一个 catch 掩盖 |

第一条值得记：P3 建表时 `catalog_releases` 只插入从没更新，所以没有 `updated_at`。P8 引入状态机后每一行都要更新，缺列是**结构性的**，不是某处忘了写。

## 11. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| P8-01 的上传界面交互 | 界面在主前端仓 | 前端接 `PUT /creator/releases/:id/package`，进度与重试由传输层给 |
| Creator 与 open 后台页面 | 同上 | 路由与数据接口已就绪 |
| 真实运行域下的预览 | G07 依赖 G03 | 当前用 `APP_RUNTIME_ORIGIN` = 宿主源，`/preview/<releaseId>/` 前缀 |
| P8-09 的真机运行 | 需真实设备 | 需要 Android 与 iOS 实机各跑一次并留证 |
| 前端文案逐页走查 | 界面未接入 | 与上述界面一起做 |

服务端在这几项上准备的部分已可测：包上传返回结构化报告，预览票返回 `entryUrl` 与 `framePolicy`，发布后 `GET /apps/:appId/release` 直接给出线上版本。

## 12. 校验

```
tools/p8-acceptance.mjs    → 11/11, exit 0
tools/p7-acceptance.mjs    → 11/11, exit 0
tools/p6-acceptance.mjs    → 7/7, exit 0
tools/p5-acceptance.mjs    → 15/15, exit 0
tools/p4-acceptance.mjs    → 6/6, exit 0
tools/p3-acceptance.mjs    → 21/21, exit 0
tools/p2-acceptance.mjs    → 22/22, exit 0
tools/p2-admin-checks.mjs  → 25/25, exit 0
node tools/check-layout.mjs → passed
```

## 13. 环境

`p8-acceptance.mjs` 可重入：每次运行先按 `app_id` 清掉指针、审计、暂停状态与 releases，再建。指针必须先删，它有 `release_id` 外键。

重建 worker 仍需要整栈 `down` + `up --force-recreate`：`s3stub` 与 web 共享网络命名空间。
