# P4 执行报告：运行授权、设备解析与系统胶囊

阶段：P4 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

## 1. 票据与解析（P4-01、P4-09）

解析是一条纯函数：`source/workers/src/runtime/resolve.mjs` 收一组布尔事实，按固定顺序返回状态，不碰数据库。取事实的 SQL 在 `pg/runtime.mjs`，一条语句查完可见性、库内条目、授权来源、试用过期、商品存在、设备目标。决策与取数分开，`examples/runtime-resolver-cases.json` 才能当验收数据直接跑。

| 项 | 结果 |
|---|---|
| 向量覆盖 | 12 条，覆盖 9 种公开状态 |
| 执行结果 | 12/12 符合预期 |
| 状态顺序 | service_unavailable → not_added → access_required → trial_expired → purchase_required → device_unsupported → client_not_released → client_required → ready |
| 内部/对外 | 内部 10 个，`capability_missing` 对外折叠为 `device_unsupported` |

票据消费是一条条件 UPDATE：

```sql
UPDATE aitab_lite.launch_tickets SET consumed_at = now()
 WHERE id = $1 AND ticket_hash = $2 AND owner_id = $3
   AND origin = $4 AND consumed_at IS NULL AND expires_at > now()
```

没有读-判-写窗口。并发两次兑换只有一次返回行。

| 场景 | 结果 |
|---|---|
| 正常兑换 | 200，建会话 |
| 重复兑换 | 403 `TICKET_CONSUMED` |
| 错误凭据 | 403 `TICKET_REJECTED` |
| 错误运行域 | 403 `TICKET_ORIGIN` |
| 他人票据 | 403 `TICKET_OWNER` |
| 已过期 | 403 `TICKET_EXPIRED` |
| 并发两次 | 成功 1 次 |

发票据时会先重算一遍解析结果，只有 `ready` 才发。调用方上报的状态不参与判定。

## 2. 设备与客户端（P4-04、P4-05）

`fixture.puzzle` 声明了 mobile 目标但 `verified=false`，服务端取目标时要求已验证，因此手机访问得到 `device_unsupported`：

| 检查 | 结果 |
|---|---|
| status | `device_unsupported` |
| 文案 | 固定「设备未适配，请用电脑访问」 |
| `entryUrl` / `releaseId` | 均不返回 |
| 发票据 | 409 `NOT_LAUNCHABLE` |

客户端注册表 8 项全部 `planned`，`status` 是唯一开关：

| 设备 | 返回 | 下载 |
|---|---|---|
| mobile | pwa, android, ios | 全部 `downloadable=false`、`downloadUrl=null` |
| desktop | web, pwa, chrome-extension, edge-extension, windows, macos | 同上，且不含 android/ios |

注册表按设备过滤，不接受调用方自报设备来扩大候选集。

## 3. 桥边界（P4-08）

iframe 内的能力调用经宿主代理到 `POST /api/v1/runtime/sessions/:id/bridge`，带 `X-Bridge-Origin` 与 `X-Bridge-Nonce`。三项全部在服务端校验：

| 伪造项 | 结果 |
|---|---|
| 正确来源 + 正确凭据 + 白名单能力 | 200，返回 `nextNonce` |
| 复用旧凭据 | 403 `BRIDGE_NONCE` |
| 伪造来源 `http://evil.example` | 403 `BRIDGE_ORIGIN` |
| 越界能力 `filesystem.delete` | 403 `BRIDGE_PERMISSION` |
| 他人会话 | 403 `SESSION_OWNER` |

凭据在每次成功后轮换，UPDATE 带 `nonce = $3` 条件，并发两次只有一次拿到新值。失败的调用不轮换，猜错不消耗。

## 4. 隔离（P4-11）

运行域未就绪，用第二端口 `http://127.0.0.1:18288` 做替身（`tools/p4-run-origin.mjs`），宿主仍是 `:18287`。

| 检查 | 结果 |
|---|---|
| 跨源请求 `:18288` → API | 无 `Access-Control-Allow-Origin` |
| 同源请求 `:18287` → API | 回显 `http://127.0.0.1:18287`，非 `*` |
| 运行域响应 CSP | `frame-ancestors http://127.0.0.1:18287`，不含 `:18288` |
| 运行域响应 Set-Cookie | 无 |
| 会话 Cookie | 无 `Domain`，`SameSite=Lax` |
| 票据 `runtimeOrigin` | `http://127.0.0.1:18288` |

跨源无 CORS 头意味着浏览器会拦下响应体，即使请求已发出。运行域页面也拿不到会话 Cookie，因为它由 `:18287` 以 host-only 方式写入。

真实域名的隔离验收在 G07 完成后重跑同一组断言，替身端口换成实际运行域。

## 5. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| P4-02 持续使用 | 主前端仓不在本工程内 | 前端接 resolve 与会话恢复后走查 |
| P4-03 手机全屏 | 同上 | 前端实现 viewport-fullscreen 后截图对比 |
| P4-06 胶囊避让 | 同上 | 前端按安全区与热区落位后测点 |
| P4-07 保存退出 | 同上 | 前端实现退出拦截后三路径复测 |
| P4-10 原生体验 | 同上 | 前端接桥后与旧基线逐项复测 |
| G07 真实域名隔离 | 依赖 G03 盘点结果 | HD-HL 盘点回填后选定运行域 |

服务端在这五项上提供的数据已就位：`resolve` 返回 `display`、`framePolicy`；`consume` 返回 `entryUrl`、`bridgeNonce`；桥网关接受白名单能力。前端接入后不需要改服务端契约。

## 6. 校验

```
tools/p4-acceptance.mjs    → 6/6, exit 0
tools/p3-acceptance.mjs    → 21/21, exit 0
tools/p2-acceptance.mjs    → 22/22, exit 0
tools/p2-admin-checks.mjs  → 25/25, exit 0
node tools/check-layout.mjs → passed
```

## 7. 本轮修正

| 项 | 影响 |
|---|---|
| 解析向量只有 7 条，覆盖 5 种状态 | API_SDK 声明 9 种却无对应向量，补齐到 12 条 |
| `resolve` 返回体里 `products` 分支为空数组死代码 | 删除，避免前端读到空商品列表 |
| `isStale`、`devices` 导出无人引用 | 删除 |
| 验收脚本 GET 请求不带 `Origin` | CORS 断言读到 `null` 得以通过，等同没测；改为全部请求带 Origin |
