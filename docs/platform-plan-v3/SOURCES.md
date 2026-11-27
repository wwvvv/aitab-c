# 来源与技术依据

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 来源分级与使用规则

产品规则以本会话用户最终决定为依据，见FINAL_DECISIONS；源码事实以本轮连接器读取快照为依据，见SOURCE_BASELINE；下面的外部资料用于支持技术实现，不替用户决定产品范围。

检索/读取日期：2026-11-27。以下链接可能随上游更新变化；版本、套餐、价格、可用性和账户授权在实际部署时重验。本文不承诺任何云资源已经开通，也不依据营销文案认定完整生产能力。

<a id="cf01"></a>
## CF01 · Hyperdrive query caching

来源：[Hyperdrive query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/)

用途与边界：写入不自动使查询缓存失效；关键身份/交易使用关闭查询缓存的配置。

<a id="cf02"></a>
## CF02 · Hyperdrive private database via Workers VPC

来源：[Hyperdrive private database via Workers VPC](https://developers.cloudflare.com/hyperdrive/configuration/connect-to-private-database-vpc/)

用途与边界：私有数据库链路、VPC Service/Tunnel、TLS条件；账户实际能力另验。

<a id="cf03"></a>
## CF03 · Workers Service Bindings

来源：[Workers Service Bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)

用途与边界：内部服务绑定及调用语义；用户/Access上下文需按应用设计传递和验证。

<a id="cf04"></a>
## CF04 · Use cf with coding agents

来源：[Use cf with coding agents](https://developers.cloudflare.com/cf/agents/)

用途与边界：新工程CLI与配置选择；具体命令以当前安装版本help/schema确认。

<a id="cf05"></a>
## CF05 · Workers Static Assets HTML handling

来源：[Workers Static Assets HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/)

用途与边界：HTML导航/SPA路径处理；应用静态资源和API回退需验证。

<a id="cf06"></a>
## CF06 · Queues delivery guarantees

来源：[Queues delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/)

用途与边界：至少一次投递；消费者业务幂等。

<a id="cf07"></a>
## CF07 · Workers for Platforms

来源：[Workers for Platforms](https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/)

用途与边界：用户代码托管与隔离调度；实际计划及限制需要锁定。

<a id="cf08"></a>
## CF08 · Dynamic Workers

来源：[Dynamic Workers](https://developers.cloudflare.com/dynamic-workers/)

用途与边界：动态代码运行、绑定和隔离边界。

<a id="cf09"></a>
## CF09 · Containers

来源：[Containers](https://developers.cloudflare.com/containers/)

用途与边界：需要Linux与原生程序的计算角色；持久数据单独设计。

<a id="cf10"></a>
## CF10 · Artifacts

来源：[Artifacts](https://developers.cloudflare.com/artifacts/)

用途与边界：版本化源码/文件工程存储，按实际容量和账户条件验证。

<a id="cf11"></a>
## CF11 · AI Gateway logging

来源：[AI Gateway logging](https://developers.cloudflare.com/ai-gateway/observability/logging/)

用途与边界：日志正文收集控制；不替代其他日志与供应商策略。

<a id="cf12"></a>
## CF12 · Validate Access JWT

来源：[Validate Access JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

用途与边界：保护入口验证Access assertion签名及身份。

<a id="web01"></a>
## WEB01 · Same-origin policy

来源：[Same-origin policy](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy)

用途与边界：路径不构成浏览器Origin隔离。

<a id="web02"></a>
## WEB02 · Browser storage quotas and eviction

来源：[Browser storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

用途与边界：浏览器配额、分区、持久化与回收限制。

<a id="web03"></a>
## WEB03 · Service Worker API

来源：[Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)

用途与边界：Service Worker作用域、生命周期与离线机制。

<a id="auth01"></a>
## AUTH01 · OAuth 2.0 Security Best Current Practice (RFC 9700)

来源：[OAuth 2.0 Security Best Current Practice (RFC 9700)](https://www.rfc-editor.org/rfc/rfc9700.html)

用途与边界：授权码、PKCE、重定向与相关安全约束。

<a id="ops01"></a>
## OPS01 · pgBackRest User Guide

来源：[pgBackRest User Guide](https://pgbackrest.org/user-guide.html)

用途与边界：备份、WAL、存储与恢复机制；R2部署需实际验证。

<a id="up01"></a>
## UP01 · VibeSDK README

来源：[VibeSDK README](https://github.com/cloudflare/vibesdk/blob/main/README.md)

用途与边界：本轮读取1–175行；文件blob见SOURCE_BASELINE。

<a id="up02"></a>
## UP02 · OpenMotion deployment

来源：[OpenMotion deployment](https://github.com/nexu-io/openmotion/blob/main/deploy/README.md)

用途与边界：本轮读取1–125行；PG17、Redis7/BullMQ、S3与角色。

<a id="up03"></a>
## UP03 · OpenGame architecture

来源：[OpenGame architecture](https://github.com/nexu-io/opengame/blob/main/docs/opengame-architecture.md)

用途与边界：本轮读取1–112行；工作区、Agent、测试和本地发布边界。

<a id="up04"></a>
## UP04 · OpenDesign README

来源：[OpenDesign README](https://github.com/nexu-io/open-design/blob/main/README.md)

用途与边界：本轮读取1–155行；编辑器与原生运行适配。

<a id="up05"></a>
## UP05 · codex-slides README

来源：[codex-slides README](https://github.com/nexu-io/codex-slides/blob/master/README.md)

用途与边界：本轮读取1–70行；本地项目与生成/导出能力。
