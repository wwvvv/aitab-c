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
|`<RUNTIME_NAMESPACE_ID>`|应用运行服务的独立限流命名空间，十进制 ID|
|`<PUBLIC_PROXY_NAMESPACE_ID>`|公开组件代理的独立限流命名空间，十进制 ID|

从仓库根目录运行 `node tools/check-production-config.mjs` 检查生产模板，或传入已填好的私密配置路径。保留占位、回环地址或显式 JWKS URL 会退出失败；检查不访问网络。`RUNTIME_RATE_LIMITER` 和 `PUBLIC_PROXY_LIMITER` 采用独立命名空间，沿用已有本地验证参数。

## 私密绑定

|适用范围|名称|
|---|---|
|主站会话和请求校验|`CSRF_SECRET`|
|启用应用存储、旧用户文件服务|`APP_STORAGE_KEY`、`USER_FILES_KEY`、`USER_FILES_TOKEN`|
|启用图床读写和管理|`IMGBED_API_TOKEN`、`IMGBED_CONTROL_TOKEN`|
|启用 R2 签名上传|`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`|
|仅测试支付或显式数据库探针|`PAYMENT_TEST_SECRET`、`PG_SMOKE_TOKEN`|
|旧 ESA 网关，当前工程停用|`ESA_ORIGIN_SECRET_CURRENT`、`ESA_ORIGIN_SECRET_PREVIOUS`|
|本地预览与测试库|`POSTGRES_PASSWORD`、`PREVIEW_USER_PASSWORD`、`PREVIEW_CREATOR_PASSWORD`、`AITAB_LOCAL_REVIEWER_PASSWORD`、`AITAB_LOCAL_ADMIN_PASSWORD`、`AITAB_DRAFT_TEST_DATABASE_URL`|

## 代码读取的非私密变量

`R2_ACCOUNT_ID`、`R2_S3_ENDPOINT`、`R2_UPLOAD_BUCKET`、`IMGBED_ORIGIN`、`USER_FILES_ORIGIN`、`PUBLIC_ASSET_ORIGIN`、`APP_ORIGIN`、`APP_RUNTIME_DOMAIN`、`OPEN_REVIEW_ORIGIN`、`BACKEND_ORIGIN`、`CORS_USER_ORIGINS`、`CORS_ADMIN_ORIGINS`、`PUBLIC_PROXY`、`PUBLIC_PROXY_CACHE_TTL`、`TUNNEL_HEALTH_URL`

### 诊断、隔离环境与显式拒绝项

`PG_SMOKE_ENABLED`、`P1_ISOLATED`、`ACCESS_JWKS_URL`

## PUBLIC_PROXY 待决事项

当前模板仍指向原有公开组件上游。上线前由负责人决定是否继续使用该上游，以及不可用时哪些组件暂停服务。本批保留现有上游、参数和限流阈值。
