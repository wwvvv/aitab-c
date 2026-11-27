# 工程组织与参考项目保护

版本：v3.0 · 编制日期：2026-11-27 · 状态：开发规范，工程实施待验收

## 1. 项目位置

实施目录：`D:\opt\aitab-Cloudflare`。参考目录：`D:\opt\ddlitab`。本包推荐新工程文档位置：`docs/platform-plan-v3/`。

新工程初始化前读取该目录及父级适用规范；已有文件先盘点再整合。原工程只读，旧运行环境、数据库、未提交文档和素材保留。新工程采用独立Git与环境。

## 2. 目录约定

为便于继承原工程的分类习惯，新工程以如下结构实施；根目录必要Git文件与规范由P1登记，包管理工作区可置于source内，避免无意义搬移旧工程。

```text
aitab-Cloudflare/
├─ source/
│  ├─ package.json / pnpm-workspace.yaml   # 新平台工作区，具体路径P1确认
│  ├─ webos/                              # 原桌面与适配模块
│  ├─ admin/                              # Vben前端
│  ├─ creator/                            # 新增创作者门户
│  ├─ apps/                               # LightRead、Memora等
│  ├─ studios/                            # 五个独立上游集成
│  ├─ vendor/                             # 经来源清单确认的前端依赖
│  ├─ services/                           # web/creator/open/platform/jobs
│  ├─ packages/                           # contracts/sdk/ui/runtime/sync等
│  ├─ infrastructure/                     # 无密钥配置与IaC
│  └─ tests/                              # 跨服务与真实运行时测试
├─ docs/platform-plan-v3/                  # 本开发包
├─ tools/                                 # 构建、校验、运维脚本
├─ runtime/                               # 私密配置、本地持久数据，Git忽略
└─ artifacts/                             # 构建与测试证据，按策略归档
```

官网由用户另外设计，本工程只维护对接契约；官网仓库/框架和最终输出路径不由本包替用户决定。

## 3. 上游集成方式

优先选固定commit的vendor目录、subtree或独立包引用之一，并在UPSTREAM_LOCK登记。避免混合包管理器锁文件被根工作区覆盖。VibeSDK的Bun、其他项目npm/pnpm按上游保留，平台公共包通过明确构建产物/版本链接。

只复制已批准的源码、许可和需要的公共素材。旧 `node_modules`、个人账号、DB、密钥和运行卷不复制。旧构建所需inventory、图标镜像、字体/WASM清单须逐项识别：优先在新工程从授权输入重新生成；确需带入的只读输入单独登记来源与摘要，不整目录拷贝artifacts。

## 4. 执行纪律

每阶段读相关规范和源码 → 检查Git状态 → 小范围实现 → 测试 → 更新证据与进度 → 汇报。原项目只读审查不运行有副作用的检查；新项目建立自己的布局检查并在相关变更后执行。

阶段内已授权的本地开发连续完成；涉及范围、云资源、资金、生产数据和安全边界的变化提交审批。不得自动修改用户已有其他工程或同步全部Cloudflare资源。

## 5. 文档维护

FINAL_DECISIONS为产品基准，专题规范为实施设计，GATES保存待定参数。源码发现与计划冲突写入阶段报告并给出最小修正方案，不以开发者个人偏好改产品。

新增测试从pending推进到passed需要命令、环境、版本和证据；blocked/deferred不算通过。每次修改决策同步影响文档、样例、验收与CHANGELOG。
