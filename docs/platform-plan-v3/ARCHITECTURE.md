# 架构与服务边界

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 目标结构

### 访问路径

```text
用户 → Cloudflare（大陆用户到达海外节点）
     → Worker（静态资源优先；/api/*、/auth/*、受保护预览走 Worker first）
     → Hyperdrive → HD-HL PostgreSQL（荷兰，4C8G，磁盘待 P0 实测）
```

主数据库主机 HD-HL 位于荷兰。HD-HL 只运行 PostgreSQL 与既有运维组件，不部署 OpenMotion 或其他重负载引擎。v3.0 不开通 Containers，不部署渲染服务。

```text
aitab.de                       web.aitab.de                 creator.aitab.de          open.aitab.de
独立官网与公开详情             WebOS/PWA与官方应用          创作者门户                受保护管理端
        │                             │                            │                         │
        └──────────────┬──────────────┴────────────────────────────┘                         │
                       ▼                                                                     ▼
             受控平台入口 / Service Bindings                                  Admin专用入口和管理权限
                       └──────────────────────────┬──────────────────────────────────────────┘
                                                  ▼
                                       AiTab Platform Core
                      身份 · 目录 · 邀请 · 项目 · 文件授权 · 订单 · 权益 · AI预算 · 发行
                            │                     │                      │
                      Hyperdrive                 R2              Jobs/Engine Adapters
                            │                私有与公共对象          │
                  HD-HL PostgreSQL                           动态预览
                  荷兰 · 4C8G · 磁盘待测                       隔离代码
                     核心业务事实
```

Service Bindings 提供 Worker 内部调用；它不自动传播经过认证的最终用户或 Access 上下文。入口完成身份验证并构造受控 ActorContext，业务层复核资源与操作权限。[CF03](SOURCES.md#cf03)

## 2. 部署单位与模块

首期部署 `aitab-web`、`aitab-creator`、`aitab-open` 和内部 `aitab-platform`。官网作为独立交付物接 API。身份先作为 Platform 内部模块，由 `/auth/*` 可信入口暴露；需要独立扩缩容时再拆独立 Worker。

后台任务出现时加入 `aitab-jobs`；Engine Adapter 与执行单元属于 P9–P12 后续版本，v3.0 不部署。服务名称按 `{name}-{environment}` 区分。每个部署单位可以独立构建，Worker 数量与域名数量无关。

| 业务模块 | 权威职责 | 主要状态 |
|---|---|---|
| Identity | 用户、登录、管理员会话、授权码 | PostgreSQL |
| Catalog | AppID、资料、版本、设备能力、公开目录 | PostgreSQL |
| Access | 邀请、领取、访问资格、受邀测试版本 | PostgreSQL |
| Runtime | 版本解析、启动票据、应用会话 | PostgreSQL；本地持有短期上下文 |
| Projects | 项目归属、成员、引擎与工程定位 | PostgreSQL |
| Storage | 文件索引、引用与授权 | PostgreSQL + R2 |
| Commerce | 商品、订单、退款、订阅与账本 | PostgreSQL |
| AI/Jobs | 应用额度、预留、任务与供应商用量 | PostgreSQL +执行适配器 |
| Publishing | 测试、审核、冻结版本、发布与回退 | PostgreSQL +发布产物 |

本地浏览器是交互与离线数据层；平台数据库是身份、交易、访问与同步版本的权威来源。D1、DO Facets 或引擎数据库可保留其特定运行职责，平台用户与订单通过映射关联。

## 3. 代码分层

HTTP入口 → 认证与请求上下文 → 业务服务 → Repository/Engine Adapter。

路由负责参数、响应和缓存策略；业务服务负责用户/应用/资源授权；Repository 负责数据库查询与事务；Adapter 处理 R2、ImgBed、模型及 Studio 原生协议。

既有 `/dtab/*` 等接口在兼容路由保持响应格式，新接口使用 `/api/v1/*`。两者调用同一业务服务，避免出现两套同步或权益规则。

## 4. 信任区域

可信官方同源 UI：在审核和维护边界内复用 `web.aitab.de` 路径；路径仅作组织，不提供浏览器权限隔离。[WEB01](SOURCES.md#web01)

管理端：独立 Origin、会话、Access和角色。生成内容不在管理 Origin 执行。

创作引擎：可信引擎可以获得自己的最小权限服务账号；用户生成代码、构建脚本、预览和第三方应用只获得任务/应用级能力。

动态代码预览采用 Dynamic Workers 与独立运行域。v3.0 不开通 Containers、不部署渲染服务；Workers for Platforms 与渲染适配器属于后续版本，开通前单独批准。[CF08](SOURCES.md#cf08)[CF09](SOURCES.md#cf09)[CF07](SOURCES.md#cf07)

## 5. 数据与故障边界

平台元数据与对象存储按明确状态机协调；数据库提交与外部对象写入并非一个事务。任务写 outbox 后异步执行并校验最终产物。

单个 Studio、ImgBed 或渲染器异常仅影响相应产品。用户端桌面可继续从本地打开；涉及权威数据库的登录、支付、邀请领取应明确显示暂不可用，而不是将失败显示为成功。

数据库与代码的回退分别设计。原工程继续保留，切流通过独立发布审批完成。
