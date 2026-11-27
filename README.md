# AiTab Cloudflare v3.0

平台入口、应用与游戏分发、创作者门户、管理后台。后端为 Cloudflare Workers + HD-HL PostgreSQL（经 Hyperdrive）。

## 目录

| 目录 | 内容 |
|---|---|
| `docs/platform-plan-v3/` | 开发规范、决策、阶段任务、验收清单 |
| `source/` | 源码：`webos/`、`workers/`、`admin/`、`apps/`、`vendor/`、`container/` |
| `tools/` | 构建、初始化、校验脚本 |
| `runtime/` | 本地数据与私密配置（不进 Git） |
| `artifacts/` | 构建产物（不进 Git） |

## 从哪开始

1. 读 [最终决策](docs/platform-plan-v3/FINAL_DECISIONS.md)
2. 读 [阶段路线](docs/platform-plan-v3/ROADMAP.md) 与 [执行禁令](docs/platform-plan-v3/OMP_RULES.md)
3. 看 [当前进度](docs/platform-plan-v3/PROGRESS.md)
4. P1 构建与本地启动见 [records/P1_BUILD.md](docs/platform-plan-v3/records/P1_BUILD.md)

## 校验

```bash
node tools/check-layout.mjs
cd docs/platform-plan-v3 && python checks/validate_docs.py --schema
```

## 环境变量

部署与云端验收脚本只从环境变量读取凭据，不写入仓库：`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN`（`tools/deploy-imgbed-cloud.mjs`），`CLOUD_TEST_DB_PASSWORD`、`CLOUD_TEST_ADMIN_PASSWORD`（`tools/test-cloud-browser.mjs`、`tools/test-cloud-readiness.mjs`），图床遥测 DSN 用 `SENTRY_DSN`（缺失即不上报）。缺失上述必填项时脚本在产生任何副作用前即报出变量名并以非 0 退出。

## 工具链

Node `>=24`（实测 v24.19.0）、npm 11.17.0、pnpm 11.16.0、Docker 29.8.2。各单元 engines 见各自 `package.json`。
