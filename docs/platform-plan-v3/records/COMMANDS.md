# 命令登记

## 已观察的参考工程命令

`source/workers/package.json` 中存在 `build`、Wrangler本地dev和D1迁移脚本；原工程默认Docker Desktop运行路径在 `docs/LOCAL_RUN.md`。本轮未执行。

## 新工程预期命令分类

| 类别 | 实际脚本/工作目录 | 是否写入远端 | 证据 |
|---|---|---|---|
| 文档校验 | 本包 `checks/validate_docs.py` | 否 | 交付时运行 |
| 构建/类型/单元 | P1后登记 | 本地 | pending |
| Workers运行时测试 | P1后按锁定官方工具登记 | 按配置核验 | pending |
| PostgreSQL测试/迁移 | P2后登记 | 区分local/staging/prod | pending |
| 浏览器与PWA | P4/P5后登记 | 隔离测试 | pending |
| 引擎构建/执行 | 各引擎阶段登记 | 可能模型收费，需标注 | pending |
| 云部署/数据库生产迁移 | 发布阶段登记 | 是 | 需批准 |

将实际命令从锁定项目scripts/help/schema取得。不存在的脚本不可写为已执行或通过；上游setup/deploy脚本先核查资源创建、权限与迁移副作用。
