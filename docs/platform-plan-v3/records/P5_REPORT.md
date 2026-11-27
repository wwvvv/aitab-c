# P5 执行报告：Local-First、缓存、PWA 与对象上传确认

阶段：P5 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

## 1. 结论

| 范围 | 结论 |
|---|---|
| P5-11 对象上传确认闭环 | passed，服务端完整实现，15 项断言 |
| P5-01 ～ P5-10 | deferred，浏览器侧实现，主前端仓不在本工程内 |
| 门禁 | 无新增；G07 仍等 G03 |

## 2. 预签名规则落地

[STORAGE.md](../STORAGE.md) 4.1 的每一行都在代码里有一个位置，不是文档承诺。

| 规则 | 落点 | 行为 |
|---|---|---|
| 只用 S3 接口域名 | `src/storage/sigv4.mjs` `s3Host()` | 生产形态为 `<32位account>.r2.cloudflarestorage.com`；公开访问域名与任意非回环地址在签名前就被拒 |
| 只签 GET 与 PUT | `presign()` 方法白名单 | POST 抛 `PRESIGN_METHOD`；代码里没有生成 POST Policy 的路径 |
| 上传 15 分钟、下载 5 分钟 | `UPLOAD_TTL_SECONDS` / `DOWNLOAD_TTL_SECONDS` | 过期签名被对象存储拒绝（实测 403） |
| `Content-Type` 纳入签名 | `presign({headers:{'content-type'}})` | 客户端发的值与签名值不一致时存储端验签失败 |
| 对象键服务端生成 | `objectKey()` + `assertObjectKey()` | 形如 `u/<owner>/<app>/<uploadId>`；拒绝 `..`、前导 `/`、`public/` 前缀 |
| 单次 PUT 上限 100 MB | `SINGLE_PUT_MAX` | 100 MB 整走单次；100 MB + 1 字节自动转分片 |
| >100 MB 分片 | `presignParts()` / `completeMultipart()` | 片大小 8 MB，片数上限 10000；片清单从存储端 ListParts 读回，不采信调用方 |
| finalize 复核大小/类型/摘要 | `finalizeUpload()` → `headObject()` | 三项任一不符即 `failed` 并返 409 |
| 幂等确认 | 条件 UPDATE + `alreadyFinalized` | 重复调用返同一结果；并发只有一个能进入校验 |
| 孤儿按 uploadId 核对 | `gcSweep()` | 从记录出发，逐条 Abort / Head / Delete；不做前缀批量删除 |

## 3. 断言

`tools/p5-acceptance.mjs`，15 项，退出码 0。

| ID | 检查 | 实测 |
|---|---|---|
| P5-11a | 预签名只走 S3 接口域名 | 生产形态 host 匹配；`pub-*.r2.dev` 被拒；非回环部署用桩地址被拒 |
| P5-11b | 不支持 POST 形式 | `PRESIGN_METHOD` |
| P5-11c | 入口需登录与 CSRF | 未登录 401；缺 CSRF 403 |
| P5-11d | 签名 host 与归属 | host 为 S3 端点；签 `content-type` 与 `x-amz-checksum-sha256`；他人 finalize 404 |
| P5-11e | 存储端拒绝摘要不符的传输 | 发错内容 → 400，对象未落盘 |
| P5-11f | finalize 校验并幂等 | 首次 `ready`（大小/摘要一致），重复 200 `alreadyFinalized=true`，etag 相同 |
| P5-11g | 拒绝伪造大小 | 409「大小不符：声明 2048，实际 1056」，库内 `failed` |
| P5-11h | 拒绝伪造摘要 | 409「摘要不符」 |
| P5-11i | 拒绝类型不符 | 409「类型不符：声明 text/plain，实际 text/html」 |
| P5-11j | 超过 100 MB 走分片 | 101 MB → `multipart`，8 MB × 13 片，不发放单次 PUT |
| P5-11k | 拒绝超上限声明 | 6 GB → 400 |
| P5-11l | 分片合并后 finalize | 13 片合并，`ready`，104857601 字节，etag 带 `-13` |
| P5-11m | 拒绝分片整体摘要伪造 | 合并 502；finalize 409 `UPLOAD_NOT_COMPLETED` |
| P5-11n | 孤儿按 uploadId 回收 | 已上传未确认 `aborted`、已开分片 `aborted`、从未上传 `absent`；`ready` 记录与对象保留；`gc_log` 3 行 |
| P5-11o | 过期签名被拒 | 签发 1 小时后使用 → 403 |

## 4. 本地对象存储桩

`tools/p5-s3-stub.mjs` 是 R2 S3 端点的替身，只实现上传路径用到的动作：单次 PUT、HEAD、分片创建/上传/列举/合并/中止、DELETE。

验签是**独立实现**的，没有 import `sigv4.mjs`。共用一份编码器会让错误的规范请求自我验证通过，那样整套断言只证明代码和自己一致。桩按 RFC 3986 重新拼规范请求、重算签名、检查 `X-Amz-Date + X-Amz-Expires` 是否过期。

单次 PUT 会按收到的字节算 sha256，与 `x-amz-checksum-sha256` 不符就 400 —— 所以「声明与实际不一致」在存储层就被拦住，finalize 的比对是针对「对象被替换」这类情况的第二道。分片路径按片序累积整对象摘要，合并时与 `x-amz-checksum-sha256` 比对，不符即拒绝。

`/__test/put` 是无签名的注入端点，只用于构造上传路径自己拒绝产生的情形：记录与实际对象不符。

桩跑在 `network_mode: service:web`，与 worker 共享网络命名空间，因此 `127.0.0.1:19000` 对 worker、浏览器、验收脚本是同一个进程。`sigv4.mjs` 只在 `APP_ORIGIN` 也是回环时才接受这个地址。

## 5. 修掉的问题

| 项 | 后果 |
|---|---|
| `fail()` 返回错误对象而非抛出 | finalize 三类不符全部返 200 空体，但库里已标 `failed`；调用方读到成功 |
| 分片预签名签了 `content-length` | 运行时自行设定该头，签名值与实际值不一致时会被存储端拒 |
| 宿主侧 sweep 直连容器内主机名 | `aitab-v3-pg:5432` 在宿主不可解析，sweep 恒报 `DB_UNAVAILABLE` |
| `.dev.vars` 的值带引号未剥离 | 连接串以引号开头，pg 解析出主机名 `base` |
| 孤儿夹具用了假摘要 | PUT 被存储端拒，sweep 找不到对象，断言方向与实际相反 |

## 6. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| P5-01 状态分离 | 浏览器状态机，主前端仓不在本工程内 | 前端接 `resolve` 与包状态后逐项触发 |
| P5-02 缓存中断 | 同上 | 前端实现断点续传后复测 |
| P5-03 其他设备 | 同上；服务端设备图标过滤已在 P3-03 通过 | 前端接图标同步 |
| P5-04 账号保护 | 同上 | 前端实现本地隔离后三身份切换 |
| P5-05 冲突与幂等 | 同上；应用自身数据层不在本阶段迁移范围 | 前端 outbox 落地 |
| P5-06 更新保护 | 同上 | 前端 SW 更新策略落地 |
| P5-07 空间恢复 | 同上 | 前端 quota/persist 处理落地 |
| P5-08 离线启动 | 同上 | 前端离线入口落地 |
| P5-09 SW 边界 | 同上 | 前端 SW scope 与 fallback 落地 |
| P5-10 移动实机 | 需真机 | Android 与 iOS 实机留证 |

P5-10 缺真机这一点按阶段停止条件标注为未验证，不计入通过。

## 7. 校验

```
tools/p5-acceptance.mjs    → 15/15, exit 0（二次复跑同样 15/15）
tools/p4-acceptance.mjs    → 6/6, exit 0
tools/p3-acceptance.mjs    → 21/21, exit 0
tools/p2-acceptance.mjs    → 22/22, exit 0
tools/p2-admin-checks.mjs  → 25/25, exit 0
node tools/check-layout.mjs → passed
```
