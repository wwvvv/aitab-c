# 上游版本与改动登记

本表区分“本轮文档快照”与“待实施固定源码”。文档blob不是仓库commit。工程阶段补齐实际值，不使用猜测SHA。

| 引擎 | 仓库 | commit | 锁文件摘要 | 构建命令/镜像 | AiTab补丁 | 状态 |
|---|---|---|---|---|---|---|
| WebOS/应用/Admin | 参考 D:\opt\ddlitab | 89f047257389955f60008423f12d0312ed016ac3（本轮观察） | 待盘点 | 待P0确认完整输入 | 待登记 | pending |
| App Studio | cloudflare/vibesdk | 待锁定 | 待锁定 | 保留上游工具链 | 待登记 | pending |
| Game Studio | nexu-io/opengame | 待锁定 | 待锁定 | 保留上游工具链 | 待登记 | pending |
| Video | nexu-io/openmotion | 待锁定 | 待锁定 | 各角色镜像digest | 待登记 | pending |
| Design | nexu-io/open-design | 待锁定 | 待锁定 | 原生构建 | 待登记 | pending |
| Slides | nexu-io/codex-slides | 待锁定 | 待锁定 | 原生构建 | 待登记 | pending |

每项附：可复现构建输入、来源/授权清单、外网依赖、资源预算、平台adapter版本、测试结果。上游更新先候选验证再替换当前锁定。
