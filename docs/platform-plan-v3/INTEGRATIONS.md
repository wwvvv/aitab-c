# 上游项目接入与原生引擎边界

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 接入矩阵


引擎适配与工作区导入属于 P9 及以后；P8 的输入是符合发行规范的 zip，不依赖任何引擎。

| 模块 | 来源 | 当前资料支持的实现 | 目标适配 |
|---|---|---|---|
| WebOS | ddlitab | 发行资源适配＋Workers业务接口 | 复现构建、原API兼容、新平台会话 |
| LightRead | ddlitab内应用源码 | 前端/解析/阅读及既有同步 | 文件、账号、进度和本地数据适配 |
| Memora | ddlitab内应用源码 | 前端相册＋现有ImgBed调用 | 标准R2文件适配、旧provider兼容按导入授权 |
| Admin | Vben Admin现有工程 | Vue/Vben/Ant Design Vue | `open.aitab.de`管理API/Access/RBAC |
| App Studio | cloudflare/vibesdk | Think/SpaceDO、Dynamic Worker、DO Facet、Artifacts；setup涉及D1 | 账号映射、应用额度、发布平台、账户功能验证 |
| Game Studio | nexu-io/opengame | 本地文件工作区、Agent、MCP、浏览器测试及导出 | 云端隔离工作区、任务、共享身份、AiTab发行 |
| Video | nexu-io/openmotion | PG17、Redis7/BullMQ、S3/R2、API/媒体/渲染/同步角色 | OIDC、原生任务适配、受控R2、应用商业 |
| Design | nexu-io/open-design | 设计/原型/素材、Agent运行适配及代理 | 项目隔离、受控模型与文件、原生编辑器 |
| Slides | nexu-io/codex-slides | 本地Agent、项目文件、演示编辑与PPTX/PDF | 云任务与平台AI、项目恢复、真实导出 |

上表来自本轮只读资料，不是本环境构建验收。[UP01](SOURCES.md#up01)[UP02](SOURCES.md#up02)[UP03](SOURCES.md#up03)[UP04](SOURCES.md#up04)[UP05](SOURCES.md#up05)

## 2. 每个引擎统一交付清单

固定仓库提交与依赖锁摘要；读取适用项目规范；按原生工具链成功构建；记录最小启动条件、CPU/内存/磁盘、收费依赖、数据位置、外网目标、许可证和授权记录。

接入结果需证明：用户A/B项目互不可见；保存后重启能恢复；模型失败和重复提交行为正确；下载/导出字节真实可用；引擎故障隔离；运行过程中没有回调旧ddlitab业务服务。

只有文档blob SHA不等于仓库锁定。仓库commit和构建镜像digest由P0及各引擎阶段补齐，见 `records/UPSTREAM_LOCK.md`。

## 3. VibeSDK

保留其原生前端和工作区/版本/生成预览结构。读取固定提交的setup，审查其云端创建、数据库迁移和权限请求后再执行。平台账号映射到引擎账号；不得产生第二份独立购买/付费余额。

平台PG保存身份/商业权威数据；引擎D1/DO Facets/Artifacts继续承载其专用应用数据，不因“平台统一PG”强制重写生成器。发布到AiTab需要adapter冻结manifest、产物、权限和审核，不等同于生成一个预览URL。[UP01](SOURCES.md#up01)

## 4. OpenGame

按用户已取得完整授权的前提接入，保存授权证明引用，不要求再次重复询问该前提。技术上区分草稿创建、Agent实际开发、验证、导出和AiTab正式发行。

隔离workspace以项目或作业为粒度；目录变更、命令、网络和模型权限受控。Node、Chrome、FFmpeg使用适合的Linux执行环境。浏览器试玩证据、规则模拟、截图和用户手工体验分别记录，不能将ready字段等同质量通过。[UP03](SOURCES.md#up03)

## 5. OpenMotion

当前部署资料明确四角色：API、media worker、render worker、catalog-sync；PG17、Redis7 noeviction/BullMQ及S3兼容存储。保留该架构验证基本闭环，R2对接要验证预签名、CORS、Range、字体和对象回收。[UP02](SOURCES.md#up02)

API/可信媒体服务按需持最小权限；渲染器对用户HTML/JS运行隔离，剥离平台密钥，控制网络。Redis保持引擎专用，不作为所有平台模块的强制依赖。消费者可持续运行与容器休眠/冷启动的关系必须压测和设置生命周期。

Cloudflare Queues迁移是可选独立任务，不承诺直接兼容BullMQ。若Containers尚不能满足完整服务约束，先登记阻塞与受控计算候选方案，经批准再启用，不擅自在数据库VPS启动重渲染服务。

## 6. OpenDesign / Slides

保留编辑器和原工程格式；新平台建立真实多用户所有权、持久文件和任务计量。模型或Agent调用通过获准商业API/适配器；本地个人登录会话与云平台商业授权分开管理。

Slides验收PPTX/PDF真实字节、字体、图片、页数和演讲者备注；生成图片页面不自动代表可编辑矢量图形。OpenDesign原型HTML使用独立预览Origin。产品宣称的生成时长、模板数量、模型名不作为本项目性能承诺。[UP04](SOURCES.md#up04)[UP05](SOURCES.md#up05)

## 7. 素材与来源

OpenGame授权前提已确认；其他项目记录实际版本、license、素材来源和模型服务约定。保留适用署名，置于合适的来源/政策页面，不把开发说明塞进常驻编辑界面。

前端继承不代表所有上游自托管服务已具备生产多租户安全。每个产品按独立兼容和安全证据开放，不以“属于同一组织”推定共享后端已实现。
