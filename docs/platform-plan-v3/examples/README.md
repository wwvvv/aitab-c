# 配置与测试样例

本目录为开发契约样例，尚未成为实际源码实现或生产配置。

- `app-manifest.schema.json`：draft2020-12契约；校验权限声明格式，不授予权限。条件规则：`compatibility.mobile=true` 时 `runtime.mobile.display` 必填且固定 `viewport-fullscreen`；`mobile=false` 时不得出现 `runtime.mobile`；`localization.strategy=lazy` 时 `preloadOnAdd` 必须为 false；`strategy=online` 时 `preloadOnAdd` 与 `offlineSupport` 必须为 false。
- `app-manifest.web-app.json`、`app-manifest.web-game.json`：虚构应用测试样例，设备值不代表实际应用已适配。
- `domains.json`：官网、WebOS、管理后台与创作者后台路径，以及已选定的运行域主机名；不代表 DNS/TLS 已开通。
- `client-registry.json`：所有客户端初始planned；实际发布后才能标为可下载/可用。
- `runtime-resolver-cases.json`：授权完成后的能力解析测试向量。
- `invitation-cases.json`：并发、来源权益与可见性测试场景。
- `wrangler.static.jsonc`：静态资源部署单元样例，只服务静态资源、不连接数据库。
- `wrangler.api.jsonc`：业务部署单元样例，含双 Hyperdrive 绑定、`placement.host` 占位符与 `run_worker_first` 路径清单。
- `wrangler.admin.jsonc`：管理部署单元样例，注明 Access 前置校验与备用入口关闭。
- `hyperdrive.binding.jsonc`：两个 Hyperdrive 配置样例，含缓存开关、`origin_connection_limit` 与超时参数。

正式发行artifact需另有releaseId、清单摘要、可信签名、资源大小和审核证据。示例不含真实账号 ID、资源 ID、连接串、密钥或可下载部署包；所有 `<...>` 均为部署前替换的占位符。
