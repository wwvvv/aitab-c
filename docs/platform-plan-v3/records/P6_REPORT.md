# P6 执行报告：R2 文件服务与既有应用接入

阶段：P6 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

## 1. 结论

| 范围 | 结论 |
|---|---|
| P6-01 上传确认 | passed |
| P6-02 私有隔离 | passed |
| P6-03 大媒体 | passed |
| P6-04 共享回收 | passed |
| P6-05 阅读器 | deferred，界面在主前端仓 |
| P6-06 标准相册 | deferred，界面在主前端仓 |
| P6-07 ImgBed 语义 | passed |
| P6-08 故障隔离 | passed |
| P6-09 数据恢复 | passed |

服务端闭环 7 项全部通过，`tools/p6-acceptance.mjs` 7 项断言退出码 0。两项界面接入等主前端仓。

## 2. 文件与引用

`upload_records` 回答"字节到了没有"，`files` 回答"谁能用、用多久"。两条记录之间是 `upload_id`，登记一次。

| 表 | 作用 |
|---|---|
| `files` | 一个已确认对象加元数据；`provider` 逐行记录，改默认 provider 不动历史文件 |
| `file_references` | 一个文件被哪些 app/project 引用；同一 (file, owner, app, project, purpose) 只算一次 |
| `file_gc_log` | 每次回收或核对一行，可审计"是被收掉的还是从没看过" |

对象键仍在服务端生成，登记不接受调用方给键。`files_object_once` 是 `(provider, object_key) WHERE status <> 'deleted'` 的唯一索引：重复登记解析到已有行，不会出现同一份字节的两个主人。

## 3. 回收为什么不会删掉仍在用的对象

三层，缺一层都不成立。

**第一层，两个方向都锁同一行。** `addReference` 与 `removeReference` 都对 `files` 行做 `SELECT ... FOR UPDATE`，加锁顺序一致（先引用表定位，再锁 files），所以既不互相死锁，也不存在"读到 0 就标记"与"新增引用"交错。

**第二层，标记不等于删除。** `removeReference` 在计数归零时只写 `gc_candidate` 加五分钟租约，对象还在。租约期内任何新引用都能赢。

**第三层，sweep 前重新数。** `reclaimFile` 拿行锁后重新计 live 引用，非零就**恢复成 `ready` 并写 `restored` 日志**，不是跳过。这条路径在断言里被单独验过：文件有 1 个引用时调用回收，返回 `restored`，对象仍在。

`reclaimFile` 与 `sweepFiles` 只从命令行跑，Worker 不暴露这两个能力——删除字节不该有 HTTP 入口。

## 4. 断言

`tools/p6-acceptance.mjs`，7 项，退出码 0。

| ID | 检查 | 实测 |
|---|---|---|
| P6-01 | 上传确认可核对 | 未 finalize 登记 409 `UPLOAD_NOT_READY`；重复登记 `alreadyRegistered=true` 且同一 fileId；删对象后核对 → `broken` + 日志行；补回 → `restored` |
| P6-02 | 私有隔离 | 他人元数据 404、他人内容 404、随机 UUID 猜键 404、匿名 401、过期签名 403 |
| P6-03 | 大媒体 | 8 MB 分 166 块读完，摘要与源一致；Range `bytes=1000-1999` → 206 `bytes 1000-1999/8388608` 且内容逐字节相符；suffix `-500` 相符；越界 → 416；`font/woff2`、`application/wasm` 原样；默认 `inline`，`?download=1` 转 `attachment` |
| P6-04 | 共享回收 | 重复引用 `created=false`；逐个移除 3→2→1 仍 `ready`；有引用时回收 → `restored`；并发 add/drop 两向安全且对象保留；全部归零 → `gc_candidate`；回收期内新增引用 409 `FILE_NOT_REFERENCEABLE`；租约内 sweep 不动它；租约到期 sweep → `deleted`，对象消失 |
| P6-07 | ImgBed 语义 | `removalSemantics('imgbed')` = 仅断引用、不删上游、需另行授权；实测移除后记录置 `deleted`，未触碰任何上游对象 |
| P6-08 | 故障隔离 | 辅助 provider 完全未配置下：会话 200、目录 200、应用库 200、下载 200、引用 201；核心三模块无 app-storage 依赖、无对外 imgbed 请求 |
| P6-09 | 数据恢复 | 对象被换成不同长度的字节 → `broken`「大小不符：记录 28，实际 14」；再核对仍 `broken`（不会因为"有东西在"就判恢复）；补回原字节 → `restored`/`ready`；批量核对可用；日志含 `broken` 与 `restored` |

## 5. 下载为什么走 Worker 而不是预签名

预签名 URL 有三个问题：不能按 Range 限制、把对象键暴露给浏览器、有效期由签发时的时钟决定，无法随会话失效。文件下载改为 Worker 代理：Worker 自己签一个 GET，把上游 body 直接透传。

- Range 由 Worker 转给上游，上游返回 206 与 `Content-Range`，原样透出。
- 越界 Range 是 416，不是 503：调用方从 `Content-Range` 拿到真实大小再重试。
- 对象缺失时返 503 `OBJECT_MISSING` 而不是 404——那是存储故障，不该让用户以为自己的文件不存在。
- 背压靠 `ReadableStream` 透传，8 MB 对象分 166–204 块读完全程无缓冲堆积。

## 6. 修掉的问题

| 项 | 后果 |
|---|---|
| `reconcileFile` 先判 `broken && present` 就恢复 | 对象被换成等长错误字节时会误判为已恢复；改为先比大小，再谈恢复 |
| 大小不符只写日志不改状态 | 记录留在 `ready`，下次下载仍会把错的字节发出去 |
| 416 被当成存储失败 | 播放器 seek 越界收到 503，无法得知文件真实长度 |
| 上传类型白名单缺字体与 WASM | P6-03 要的媒体类型根本传不上去 |

## 7. 环境

`s3stub` 用 `network_mode: service:web`，与 Worker 共享网络命名空间，因此 `127.0.0.1:19000` 对 Worker、浏览器、验收脚本是同一个进程。代价是**重建 web 必须同时重建 s3stub**：只重建 web 会让 stub 挂在一个已消失的命名空间上，表现为端口连不通。已按 `down` + `up --force-recreate` 固定这一流程。

## 8. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| P6-05 阅读器 | LightRead 界面在主前端仓 | 前端接 `GET /files/:id/content` 的 Range 后，本地书、进度、保存恢复按 steps 复测 |
| P6-06 标准相册 | 相册界面在主前端仓 | 前端把新相片与缩略图登记为两个 file 并各建引用，权限用 `files` 归属 |

服务端为这两项准备的部分已经可测：EPUB 可用 Range 分段读，缩略图与原件各自是独立 file，两者的引用可分别建立与回收。

## 9. 校验

```
tools/p6-acceptance.mjs    → 7/7, exit 0（二次复跑同样 7/7）
tools/p5-acceptance.mjs    → 15/15, exit 0
tools/p4-acceptance.mjs    → 6/6, exit 0
tools/p3-acceptance.mjs    → 21/21, exit 0
tools/p2-acceptance.mjs    → 22/22, exit 0
tools/p2-admin-checks.mjs  → 25/25, exit 0
node tools/check-layout.mjs → passed
```
