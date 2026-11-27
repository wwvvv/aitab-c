# 参考源码与核验基线

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 本轮观察

核验日期：2026-11-27；只读入口：WebCodex。

参考工程 `D:\opt\ddlitab`：分支 `feat/migration-makers`，HEAD `89f047257389955f60008423f12d0312ed016ac3`。启动观察显示已跟踪文件无修改、23项未跟踪入口，主要为现有开发文档。此处是本轮读到的工作区状态，不替代P0开工时刷新。

本轮执行只读文件与Git状态核查，没有构建、安装、功能测试、数据迁移、云端操作或原工程文件修改。以下文件行号对应本次读取快照，源码变化后应重新定位。

## 2. 源码地图

| 路径/行 | 已核验事实 | 新工程实施含义 |
|---|---|---|
| `tools/build-workers.mjs:1–20` | 从vendor iTab2.3.31与inventory及图标清单组装 | 复现完整构建输入，非仅复制HTML |
| `tools/build-workers.mjs:24–65` | 多处资源字符串适配，原脚本保留原manifest/hash | 新发行摘要必须在最终变换后生成并验证 |
| `tools/build-workers.mjs:87–90` | Admin/LightRead预构建产物装配 | 保留子工程构建依赖关系 |
| `source/webos/ddli-lite/src/itab-2331.mjs:1–40` | 诸多原版组件适配模块 | 前端继承沿现有模块，不强制重写 |
| `source/workers/src/runtime.mjs:51–119` | 统一路由装配，含auth/sync/files/gallery/admin/reader | 先记录并维护旧接口行为 |
| `source/workers/src/runtime.mjs:69–72` | 主业务D1认证装配，billing路径返回404 | 支付是新商业能力，不视为现成功能 |
| `source/workers/src/security.mjs:8–26` | session和事务内guard校验 | PostgreSQL迁移保持写入时授权不变量 |
| `source/workers/src/gallery-storage.mjs:10–39` | 相册依赖ImgBed、渠道校验、上游remove | 标准相册R2需要开发；辅助引用移除按新规范 |
| `source/workers/src/gallery.mjs:64–75` | multipart整体解析；普通删除调用上游 | 上传内存和删除语义单独改造测试 |
| `source/workers/src/user-files.mjs:12–60` | R2私有对象、book CAS；普通删除部分仅removed | 物理回收要检查共享引用 |
| `source/workers/tests/sync.test.mjs:1–40` | node:sqlite模拟D1的冲突/幂等/历史测试 | 复用业务案例，再增加真实PG/Workers测试 |
| `source/workers/package.json:1–22` | Node>=24、Wrangler4.161.0、现有build/local脚本 | 参考工程工具版本；新平台工具另外锁定 |
| `docs/LOCAL_RUN.md:1–14` | Docker入口18187、界面1.2.35与本地副本规则 | 保留旧环境；新工程独立端口和状态 |
| `docs/DESIGN_CONTRACT.md:1–50` | 原组件优先、局部theme/token、Vben边界 | UI提取遵循实际生效范围 |
| `docs/platform-plan-v2/records/P1_ISOLATED.md:3` | 已记录历史账号留在原系统 | 新工程新身份基线，旧数据完整保留 |

上表不是完整仓库审计，也不证明云端部署等于本地HEAD。P0需补齐API、UI、依赖、构建资源与许可清单。

## 3. 上游文件快照

以下为通过GitHub连接器重新读取的文件blob SHA，**不是仓库commit SHA**。用于识别本次参考资料；正式vendor需锁定仓库commit和lockfile。

| 来源 | 文件 | 文件blob SHA |
|---|---|---|
| cloudflare/vibesdk | README.md | `63c5fd8aaea54b2d35ff74b183ae3c2f20453488` |
| nexu-io/openmotion | deploy/README.md | `60e0e14564c96e23ebd11adc490b66b6b9446102` |
| nexu-io/opengame | docs/opengame-architecture.md | `7429a4a613968f51565c797370fb6641269dccc0` |
| nexu-io/open-design | README.md | `1784ab2392637e089964bd4607c73c018a3d82f5` |
| nexu-io/codex-slides | README.md | `d7494241b82ae34079380259e319ad3d4be4aec5` |

VibeSDK重新核对工作区、预览、版本历史和setup条件；OpenMotion核对PG/Redis/S3及容器职责；OpenGame核对本地工作区和发布语义；OpenDesign/Slides核对原生运行方式。并未执行这些仓库。

## 4. 与原工程规范的适用关系

旧工程的文件分类、数据保护、原组件复用原则继续作为参考。旧阶段延后PWA离线验收的范围不自动约束新工程；本次明确要求Web/PWA首发，所以新工程单独建立PWA/离线验收。

本包建立单品牌新产品与新后端规范；旧双品牌记录仅作为已有状态证据，不作为新功能需求。

## 5. 交付前工作区复核

交付前再次执行只读Git状态查询，HEAD仍为 `89f047257389955f60008423f12d0312ed016ac3`，分支相同，已跟踪与暂存差异均为空，未跟踪入口仍为23项。首次诊断脚本使用CommonJS语法在ESM执行器中报错，改用import后查询成功；未触及项目内容，也不是功能测试。
