# 域名、路由与共享认证入口

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 路由表

| Origin | 路径 | 服务 |
|---|---|---|
| `aitab.de` | `/`、`/download`、`/store/{appId}`、`/creator/{creatorId}` | 独立官网及公开内容 |
| `web.aitab.de` | `/`、`/store/*`、`/me/*` | 用户端与PWA |
| `web.aitab.de` | `/apps/{appId}/*` | 可信官方应用路由；既有路径可保留别名 |
| `web.aitab.de` | `/api/v1/*`、`/auth/*`、兼容 `/dtab/*` | 用户 API、登录与兼容服务 |
| `web.aitab.de` | `/invite/{token}` | 邀请预览与领取流程 |
| `web.aitab.de` | `/creator/*` | 创作者后台，使用主站用户会话与权限 |
| `open.aitab.de` | `/`、`/api/*` | 受保护后台页面与管理API |
| `app.aitab.de` | `/<appId>/<version>/*` | zip 应用正式运行资源 |
| `app.aitab.de` | `/preview/<previewSession>/*` | zip 应用预览资源 |
| `app.aitab.de` | `/__aitab/sdk.v1.js` | 运行时 SDK |

`www.aitab.de` → `aitab.de` 使用永久规范化跳转。登录/邀请/token 类 URL 不应用长期重定向缓存。

## 2. 子路径兼容

每个官方应用验收 base path、路由basename、相对资源、API、WebSocket/SSE、上传下载、worker脚本、WASM、字体、Service Worker、内部深链和刷新。

代理同时处理方法、请求体、Range、重定向 Location、Cookie scope、CSP与流式响应；不使用针对全部HTML/JS的全局字符串替换来隐式修补未知行为。沿既有构建适配点实施并测试。

SPA回退仅作用于明确导航请求。丢失JS、WASM、图片及API返回正确状态，不能以HTML 200冒充资源成功。[CF05](SOURCES.md#cf05)

受保护预览及私有应用入口在静态资源自动响应前执行授权；公共图标、公开说明与带内容摘要的无敏感代码资源按显式策略缓存。`run_worker_first` 或等效配置需通过锁定CLI schema核验。

## 3. 域名与账户

同一产品的Worker优先放入确定的Cloudflare Account，逐环境记录zone与resource绑定。绑定API不按账号名称猜测资源，实际配置须由资源清单确认。

产品域名、预览域名与不可信运行域均需验证TLS、DNS、路径路由、备用入口。正式服务关闭未受保护的公开备用部署入口，预发布使用明确访问控制。

## 4. 跨Origin登录

统一身份服务逻辑先部署在Platform中，公开issuer建议 `https://web.aitab.de/auth`。Creator 不是独立 client，沿用主站用户会话；Admin 另有管理员 realm 与 Access 前置验证。[AUTH01](SOURCES.md#auth01)

身份服务保持一次用户身份；仅在真正需要登录时发起导航，不依赖第三方Cookie静默iframe。上游需要OIDC配置时，由受控适配器注入issuer/client，不交给浏览器填写供应商密钥。

网站设计交付未完成时，通过联调适配器验证公开应用详情契约；正式分享URL以官网页面验收为发布条件。

## 5. 访问路径与主机

```text
用户 → Cloudflare（大陆用户到达海外节点）
     → Worker（静态资源优先；/api/*、/auth/*、受保护预览及 app.aitab.de 路径运行由 Worker first 处理）
     → Hyperdrive → HD-HL PostgreSQL（荷兰，4C8G，磁盘待 P0 实测）
```

产品入口仅 `aitab.de` 及本文件已列子域；不使用 `ddli.cn`、阿里云 OSS、ESA 与短链。
`run_worker_first` 与 Placement 分开配置：静态资源优先，`/api/*`、`/auth/*`、受保护预览、`web.aitab.de/creator/*` 与 `app.aitab.de` 运行路由由 Worker 处理。
主数据库主机 HD-HL 位于荷兰；5432 不对整个公网开放；v3.0 不开通 Containers。
