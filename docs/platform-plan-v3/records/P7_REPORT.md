# P7 执行报告：应用支付、AI 额度与可靠作业

阶段：P7 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

## 1. 结论

| 验收 | 结论 |
|---|---|
| P7-01 订单权威 | passed |
| P7-02 支付回调 | passed |
| P7-03 退款账本 | passed |
| P7-04 应用额度 | passed |
| P7-05 AI 预算 | passed |
| P7-06 未知结果 | passed |
| P7-07 任务幂等 | passed |
| P7-08 结果可靠 | passed |
| P7-09 隐私日志 | passed |
| P7-10 商业门禁 | passed |
| P7-11 测试通道闭环 | passed |

11 项全部通过，`tools/p7-acceptance.mjs` 退出码 0。真实商户、真实模型、提现三条通道保持关闭。

## 2. 订单是快照，不是计算式

`createOrder` 只读四个字段：`appId`、`sku`、`quantity`、`idempotencyKey`。价格、币种、价格版本、权益类型全部来自 `commerce_prices` 中 `published` 的那一行，并写进 `snapshot`。

实测：请求里带 `amountMinor: 1`、`currency: 'USD'`、`priceVersion: 999`，落库订单是 `1980 CNY v1`，`snapshot.unitAmountMinor = 990`（990 × 2 件）。这三个伪造字段在代码里没有被读过一次。

同一 `idempotencyKey` 再次下单返回原订单，`reused: true`，库内仍 1 条。唯一索引 `(owner_id, idempotency_key)` 是这条性质的实现，不是应用层判断。

## 3. 回调：先验签，再去重，最后才动订单

顺序是刻意的：

1. **验签针对原始字节。** `request.text()` 拿到的字符串直接送进 HMAC；先 `JSON.parse` 再 `JSON.stringify` 会改变空白与键序，签名就对不上。签名错的事件照样入库，`signature_ok = false`，`outcome = 'signature_invalid'`，订单不动，权益不建。保留这一行是为了让运维看见有人试过。
2. **`(provider, event_id)` 唯一。** 重复投递插入 0 行，直接返回 `duplicate`，后面的订单逻辑一次都不执行。
3. **状态机只前进。** `created → pending → paid → refunded → chargeback`，外加只在付钱前生效的 `cancelled` / `failed`。`event_sequence` 记下已应用的最大序号，比它小的直接 `stale`。

实测四条：

| 场景 | 结果 |
|---|---|
| 错签名 | 403，事件记录 `false\|signature_invalid`，订单仍 `created`，权益 0 条 |
| 正确 `order.paid` | `applied`，权益 1 条 `active`，账本 1 行 |
| 重发同一 eventId | `duplicate`，权益仍 1 条，账本仍 1 行 |
| `order.paid` 之后发 `order.created`(seq 1) | `stale`，状态保持 `paid` |

## 4. 账本：只追加，冲正是新行

`commerce_ledger` 没有 UPDATE 也没有 DELETE。退款写一行 -1980，`balance_minor` 是同一 (owner, currency) 的累计余额，由 `pg_advisory_xact_lock(hashtext('ledger:owner:currency'))` 串行化——锁是事务级的，崩了不会留会话锁。

实测退一笔 1980 的订单：账本 `[payment:1980, refund:-1980]`，末笔余额 `0`，权益 `revoked`（不是删除，行还在，记着买过什么）。

`(order_id, kind, currency)` 唯一索引是第二道保险：即使事件去重被绕过，同一订单的第二次 `payment` 也插不进去。

`ledgerIntegrity()` 逐币种核对 `sum(delta) == 最后一行的 balance`，11 项断言里出现了两次，都是 `balanced: true`。

## 5. 额度按应用隔离

`ai_budgets` 主键是 `(owner_id, app_id)`。`ai.pack` 支付后 `grantFromOrder` 只给订单自己的 `app_id` 加额度。

实测：买 5 元 reader 额度包 → `fixture.reader` 有 5 000 000 micro，`fixture.puzzle` **没有行**。紧接着用 puzzle 发起预占 → 402 `BUDGET_EXHAUSTED`。没有全局余额可花，也就不存在"A 应用的钱被 B 应用用掉"。

## 6. AI 预算的三条性质

**并发预占不超额。** 一条条件 UPDATE：

```sql
UPDATE aitab_lite.ai_budgets
   SET reserved_micro = reserved_micro + $3
 WHERE owner_id = $1 AND app_id = $2
   AND reserved_micro + used_micro + $3 <= granted_micro
```

判定与递增是同一条语句，行锁由数据库持有。`granted = 1_000_000`、每次预占 800_000、并发两次：成功 1，失败 1（`BUDGET_EXHAUSTED`），预算停 `reserved=800000 used=0`。

**结算与释放只执行一次。** 两者都是 `status IN ('reserved','uncertain')` 的条件 UPDATE。同一 charge 第二次结算返回 `alreadyFinal: true` 且 `settled: false`；已结算后再释放返回 `released: false`。

**价格版本固定。** charge 在预占时记下 `price_id` 与 `price_version`，结算按主键读回单价。实测中途把 v1 下线、发布 v2（单价 10 倍），已预占的 charge 仍按 v1 结算 80 000 micro；按 v2 应为 800 000。

额度是硬上限：结算用量超出剩余额度时，记入账的部分截到剩余额度，charge 上留 `reason = 'usage_capped'`，预算行不会变成负数。

## 7. 未知结果进核对，不重新提交

供应商收了请求但响应丢了，charge 进 `uncertain`，带着 `provider_task_id`。

- 查询还没结果 → 返回 `outcome: 'pending'`，charge 保持 `uncertain`，预算继续被占着。这里不猜。
- 查到成功 → 按查到的用量结算，`alreadyFinal` 保护第二次进入。
- 查到失败 → 释放预占，预算归零。

实测 `provider_task_id` 全程是 `up_task_777`，一次都没被改写——这正是"不重复提交"的可观测证据。

## 8. 作业：fence 决定谁的话算数

`claim` 每次成功都 `fencing_token + 1` 并续租。之后任何写入都带这个 token：

```sql
UPDATE aitab_lite.jobs SET status = 'succeeded', ...
 WHERE id = $1 AND fencing_token = $2 AND status = 'running'
```

实测：worker A 拿到 fence 1 → 租约过期 → worker B 拿到 fence 2 → A 提交返回 `applied: false, stale: true` → B 提交成功。最终 `succeeded`、结果是 B 的、`fencing_token = 2`。

事件侧是 `(job_id, event_id)` 唯一。同一个 `job.cancel` 投两次：第一次 `cancelled`，第二次 `duplicate`，状态不变。

`requeue` 现在接受 `cancel_requested`——这是修掉的一个缺陷，见第 10 节。

## 9. 结果保存不触发重新生成

`job_outputs` 唯一键 `(job_id, kind)`。第二次保存同一个 kind 返回 `created: false` 和**已存在的引用**，调用方拿到的是"已经存好了"，没有理由再跑一遍模型。

实测：保存两次，`created` 依次为 `true` / `false`，引用相同，作业的 `ai_charges` 条数前后都是 2（没有新增计费行）。

## 10. 修掉的缺陷

| 缺陷 | 后果 |
|---|---|
| `grantFromOrder` 的 SQL 里 `e.quantity` 覆盖了 `o.quantity` | 5 000 000 micro 的额度包被授予 25 万亿——订单数量被权益数量顶替 |
| `settleCharge` / `releaseCharge` 只认 `reserved` | 进入核对（`uncertain`）的 charge 再也结算不了，预算永久被占 |
| `requeue` 不认 `cancel_requested` | 取消了作业就再也跑不起来，即使只是"请求取消"还没执行 |
| `claimJob` 拒绝时返回 `fence`，成功时返回 `fencingToken` | 调用方按同一字段读，取到 `undefined`，租约模型的断言读不出东西 |

第一条最危险：它不报错、不违反任何约束，只是把钱放大了一千万倍。

## 11. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| 真实支付通道 | 商业门禁关闭 | 商户开通获批后接入，`COMMERCIAL_GATE.realProvider` 置真 |
| 真实模型调用 | 商业门禁关闭 | 模型账户获批后接入，`COMMERCIAL_GATE.realModels` 置真 |
| 提现与创作者结算 | 商业门禁关闭 | 收款方式与结算周期签收后开启 |
| 用户订单页与 Admin 对账视图 | 界面在主前端仓 | 前端接 `/commerce/orders`、`/me/entitlements`、`/jobs` |
| Queues 与 Workflows 实际绑定 | 本工程未开通云资源 | G05 批准后配置消费者；当前用同一套幂等逻辑在命令行验证 |

## 12. 校验

```
tools/p7-acceptance.mjs    → 11/11, exit 0（二次复跑同样 11/11）
tools/p6-acceptance.mjs    → 7/7, exit 0
tools/p5-acceptance.mjs    → 15/15, exit 0
tools/p4-acceptance.mjs    → 6/6, exit 0
tools/p3-acceptance.mjs    → 21/21, exit 0
tools/p2-acceptance.mjs    → 22/22, exit 0
tools/p2-admin-checks.mjs  → 25/25, exit 0
```

## 13. 环境

作业与核对的入口在命令行（`tools/p7-acceptance.mjs` 直接调模块），因为领取租约和写入结果属于执行方，浏览器不是执行方。这与 P6 的 `sweep` / `reclaim` 同一处理。

重新部署 worker 必须整栈重建：`s3stub` 用 `network_mode: service:web`，单独重建 web 会让它挂在已消失的命名空间上，表现为 19000 端口连上即断。
