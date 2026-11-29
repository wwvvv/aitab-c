# 生产配置待填项

`source/workers/wrangler.production.jsonc` 对应 `web.aitab.de`、`open.aitab.de` 和 `app.aitab.de` 三个路由。Aco 在私密的发布环境中填写下表，实际值不进入仓库。

|占位符|所需值|
|---|---|
|`<CLOUDFLARE_ACCOUNT_ID>`|承载 Worker 的账户 ID|
|`<HYPERDRIVE_CONFIG_ID>`|连接主 PostgreSQL 的无查询缓存 Hyperdrive 配置 ID|
|`<PUBLIC_FILES_BUCKET>`|公开资源 R2 桶名|
|`<PRIVATE_FILES_BUCKET>`|私有上传和发布包 R2 桶名|
|`<ACCESS_TEAM_DOMAIN>`|审核后台的团队域名，仅主机名，后缀为 `.cloudflareaccess.com`|
|`<ACCESS_AUD_TAG>`|该团队中审核后台 Access 应用的 AUD|

从仓库根目录运行 `node tools/check-production-config.mjs` 检查生产模板，或传入已填好的私密配置路径。保留占位、回环地址或显式 JWKS URL 会退出失败；检查不访问网络。`RUNTIME_RATE_LIMITER` 和 `PUBLIC_PROXY_LIMITER` 采用独立命名空间，沿用已有本地验证参数。
