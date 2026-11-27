# P3 执行报告：应用中心、应用库、分享与邀请

阶段：P3 · 日期：2026-11-27 · 约束：[OMP_RULES.md](../OMP_RULES.md)

## 1. 结论

| 验收 | 结论 | 证据 |
|---|---|---|
| P3-01 统一目录 | passed | 第 2 节 |
| P3-02 可见性 | passed | 第 3 节 |
| P3-03 设备图标 | passed | 第 4 节 |
| P3-04 添加幂等 | passed | 第 5 节 |
| P3-05 领取安全 | passed | 第 6 节 |
| P3-06 并发名额 | passed | 第 7 节 |
| P3-07 作者范围 | passed | 第 8 节 |
| P3-08 权限分离 | passed | 第 9 节 |
| P3-09 分享落地 | passed | 第 10 节 |
| P3-10 官网契约 | passed | 第 10 节 |
| P3-11 运行域门禁 | deferred | 第 11 节 |

10 项 passed、1 项 deferred（P3-11 依赖 G07）。阶段状态 `blocked`。

本阶段只在本地隔离 PostgreSQL 与本地 worker 上验证。没有创建云资源、没有改动 DNS、没有配置运行域、没有接触参考工程。

## 2. 统一目录（P3-01）

表：`catalog_apps`（`kind` 为 `app`/`game`）、`catalog_releases`、`catalog_targets`、`catalog_products`。

一个模型承载两类产品，不按 kind 分支：

| 字段 | 应用与游戏共用 |
|---|---|
| `appId` `kind` `name` `summary` `description` | 是 |
| `iconUrl` `coverUrl` `tags` | 是 |
| `visibility` `developerId` `status` `sortOrder` | 是 |
| `devices` `shareUrl` `ratingCount` `ratingAverage` | 是 |

实测：列表同时返回 `kind={app,game}`，2 条记录共用 10 个字段，无按类型分叉的响应分支。

实物：`fixture.reader`（app）、`fixture.puzzle`（game）、`fixture.beta`（game，invitation）。

## 3. 可见性（P3-02）

可见性判定写在 SQL 谓词里，不是响应映射里。三种读者三套结果：

| 读者 | 可见条件 |
|---|---|
| 匿名 | `status='published' AND visibility='public'` |
| 登录 | 上述 + 自己持有未撤销未过期的 `access_grants` 行 |
| 作者 | 上述 + `developer_id` 等于自己 |

目录列表、详情、分享元数据共用同一谓词，所以私有或受邀记录无法从侧门（如 OG 载荷）漏出。

实测（`fixture.beta` 为 `visibility='invitation'`）：

| 入口 | 结果 |
|---|---|
| `GET /catalog/apps` 匿名 | 不含 `fixture.beta` |
| `GET /catalog/apps/fixture.beta` 匿名 | 403 `ACCESS_REQUIRED` |
| `GET /share/fixture.beta` 匿名 | 403 |
| `GET /catalog/apps?q=Fixture Beta` 匿名 | 命中 0 条 |
| 兑换邀请后 `GET /catalog/apps/fixture.beta` | 200 |

不存在与不可见被分开处理：行存在但当前读者无权时返回 403，不是 404。这样作者能区分「应用不存在」和「还没给我权限」。

公开列表带 `Cache-Control: public, max-age=30, s-maxage=30`；任何带会话的响应是 `no-store`。

> 上述缓存头是 P3 当时的记录。S2-a 起，公开列表、详情和分享均走不缓存查询的连接，响应为 `Cache-Control: no-store`。

## 4. 设备图标（P3-03）

设备图标只来自最新已发布版本里 `verified = true` 的 `catalog_targets` 行。未验证的声明不渲染。

实物数据：`fixture.puzzle` 声明了 mobile 但 `verified = false`。

| 应用 | 数据库中的目标 | 接口返回 |
|---|---|---|
| `fixture.reader` | desktop / tablet / mobile 全部 verified | `[desktop, mobile, tablet]` |
| `fixture.puzzle` | desktop verified、mobile **未验证** | `[desktop]` |

未验证目标 1 条，未出现在任何设备图标里。响应只给 `device` 与 `display`，无技术说明字段，符合 P1-11 的文案规则。

## 5. 添加幂等（P3-04）

`POST /api/v1/me/apps/{appId}` 在一个事务里做三件事：`user_apps` 与 `desktop_intents` 各自 `INSERT ... ON CONFLICT DO NOTHING`，再读回结果。

实测重复提交两次同一应用：

| 项 | 值 |
|---|---|
| 首次 `created` | `true` |
| 二次 `created` | `false` |
| `user_apps` 行数 | 1 |
| `desktop_intents` 行数 | 1 |
| `GET /me/apps` 条数 | 1 |

评价同理：同一账号两次提交 4 分与 5 分，`app_ratings` 仍为 1 行，值为 5。

非公开应用在添加时校验 grant：无有效 grant 返回 403，不会因为直接调接口就进库。

## 6. 领取安全（P3-05）

邀请码：32 字符集（`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`），10 位，熵 50 bit，CSPRNG 逐位取样并做拒绝采样，避免取模偏置。库内只存 SHA-256 摘要与末 4 位，明文只在创建响应里出现一次。

| 用例 | 结果 |
|---|---|
| 创建邀请 | 200，返回 `XXXXX-XXXXX`，熵 50 bit |
| GET 预览 ×5 | 200 ×5，`redeemed_count` 保持 0 |
| 预览响应字段 | `id`、`apps`、`remaining`、`trialDays`、`canRedeem`（无 creatorId、无价格、无测试者） |
| 兑换缺 CSRF | 403 |
| 未登录兑换 | 401 |
| 无效码 7 次 | 404 ×5，429 ×2（第 6 次起限流） |

限流计数写在独立事务里先提交，再进业务事务。若与业务共用事务，失败兑换的回滚会把计数一并撤销，限流永远不触发——这是本轮修复的真实缺陷。

## 7. 并发名额（P3-06）

名额判定与递增是同一条条件 `UPDATE`：

```sql
UPDATE invitations SET redeemed_count = redeemed_count + 1
 WHERE id = $1 AND NOT disabled AND redeemed_count < quota
 RETURNING redeemed_count, quota
```

没有「先读 count 再判断再写」的窗口。两个账号同时对 `quota=1` 的邀请兑换：

| 项 | 值 |
|---|---|
| 并发请求 | 2 |
| 成功 | 1 |
| `redeemed_count` | 1 |

同一账号重复兑换返回 `alreadyRedeemed: true`，`redeemed_count` 不变。

## 8. 作者范围（P3-07）

三种 scope：

| scope | 覆盖范围 |
|---|---|
| `app` | 指定一个应用 |
| `release` | 指定版本所属的应用 |
| `creator` | 作者名下、非 private、tags 匹配 `tag_filter` 的应用；`include_future` 决定是否包含创建后新发布的 |

创建时校验 `developer_id` 必须是调用者，否则 403 `NOT_OWNER`。

实测 `scope=creator, tagFilter=puzzle`：

| 项 | 值 |
|---|---|
| 命中应用 | `[fixture.puzzle]` |
| 是否包含 `fixture.reader` | 否 |
| 是否包含 private 应用 | 否 |

私有应用只能通过 `scope=app` 显式邀请，兑换后详情才可见。

## 9. 权限分离（P3-08）

`access_grants` 每行带 `source`：`invitation`、`trial`、`purchase`。撤销只作用于一行。

| 用例 | 结果 |
|---|---|
| 撤销 invitation 授权（同时存在 purchase） | 200；撤销后生效来源 `[purchase, trial]`，`invitation` 已消失 |
| 停用邀请 | 200；停用后预览 404；已发权益仍生效 2 条 |
| 试用到期 | 过期试用 1 条；purchase 来源仍有效 |

停用只挡住后续领取，不回滚已发出的资格——符合「停用链接不自动撤销全部已领取资格」。

本轮修复的第二处真实缺陷：`access_grants` 原唯一索引为 `(owner_id, app_id, invitation_id)`，带试用的邀请会写 invitation 与 trial 两行，第二行被 `DO NOTHING` 静默吞掉，试用从未存在。索引加入 `source` 后两行共存。迁移 `029-p3-grant-source.sql`。

## 10. 分享（P3-09 / P3-10）

`GET /api/v1/share/{appId}` 只接受公开应用，返回 public 子集：

```json
{
  "appId": "fixture.reader",
  "name": "Fixture Reader",
  "summary": "本地优先的阅读器",
  "iconUrl": "...",
  "coverUrl": "...",
  "kind": "app",
  "canonical": "https://aitab.de/store/fixture.reader"
}
```

| 用例 | 结果 |
|---|---|
| 公开应用 share | 200，`canonical` 与详情 `shareUrl` 完全一致 |
| 响应是否含 session / ticket | 否 |
| 私有应用 share | 403 |
| 最终列表是否含 `fixture.beta` | 否 |

`shareUrl` 由 `SHARE_BASE` 常量生成，详情与分享共用同一函数，不存在两处拼接漂移。

## 11. P3-11 为何 deferred

P3-11 要求「G07 在 P3 结束前满足：运行域已选定并登记，DNS 与证书就绪」。G07 依赖 HD-HL 盘点结果（G03），本机无该主机访问通道，运行域也未选定。

本轮没有编造域名，`examples/domains.json` 中 `runtimeDomain` 仍为 `null`。本项记 deferred，G03/G07 回填后执行。

## 12. 本轮修复的缺陷

| 缺陷 | 影响 | 修复 |
|---|---|---|
| 邀请码字符集为 31 字符（`0/O/1/I/L` 五剔除） | 熵 49.5 bit，低于设计的 50 | 改为 32 字符（剔除 `0/O/1/I`），熵 50 bit；`CATALOG_INVITATIONS.md` 4.1 同步 |
| 失败计数与业务共用事务 | 兑换失败回滚时计数一并撤销，限流永不触发 | 计数改独立事务先提交；实测第 6 次起 429 |
| `access_grants` 唯一索引缺 `source` | 带试用的邀请只留一行，试用 grant 被静默丢弃 | 新索引 `(owner_id, app_id, invitation_id, source)` |
| 无 body 的 POST 被 `Content-Type` 检查拦下 | `POST /me/apps/{id}`、`POST /creator/grants/{id}/revoke` 返回 403 | 仅在存在 body 时要求 `application/json` |
| 注册路由被「需登录」判断拦截 | 新库首次注册返回 401 | 会话前路由与匿名路由同等放行 |

## 13. 可复跑

| 脚本 | 覆盖 |
|---|---|
| `tools/pg-migrate.mjs` | 迁移应用、幂等、drift |
| `tools/p3-seed.mjs` | 三个目录样本 + 已验证/未验证设备目标 |
| `tools/p3-acceptance.mjs` | 21 项断言，退出码 0 |

`tools/p3-acceptance.mjs` 结束时清理自己创建的账号、邀请、授权、评价与会话，并把 `developer_id` 复位到 fixture 账号。

## 14. 未完成项

| 项 | 原因 | 解除条件 |
|---|---|---|
| P3-11 运行域门禁 | G07 依赖 G03 | HD-HL 盘点结果回填后选定运行域 |
| 应用中心 UI 接入 | P3 只落 API 与数据模型 | 前端接入属 P4/P5 的运行与缓存范围 |
| 商品与付费 | `catalog_products` 已建表，未接支付 | P7 |
