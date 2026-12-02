# MT05-LOCAL-RELEASE-R4-RETRY · 实际回执

**`blocked`：停机前第 2 节第 1 项未通过，候选切换 0 次，无新正式性能样本。** 现行仍为固定 1.4.9，本轮未放行 1.4.12；桌面完整就绪五次中位数 **≤500 ms** 的门禁不变。

## 实际阻塞

Ego 的真实任务空间列表中，原获准的 TaskSpace 18 已不存在；未找到属于本任务的新空间。剩余空间不是已知获准测试空间，未接管、查看标签或导航。可用的既有正常登录、同身份和六分组/相同布局均未能验证；未取得浏览器会话 HTTP 状态，而不是测得 `401`。没有新建页面、登录、清缓存或用匿名、合成样本替代正常基线。[实际 Ego 准入][browser]

本工程未见其他 OMP 实例或旧的 R4-RETRY 实施检查点；这不等于确认 WebCodex 实时无任务。此次请求要求核对原条件授权后才能执行；在可见操作记录中未找到本任务独立的停机/切换授权和单一放行操作者确认。现有审查仅认可条件方案，未授予切换。未借用上次 R4 的已消费授权，也未授予或重置次数。[授权与接续核对][authority] · [此前独立状态][independent]

## 已完成的实际只读检查

- Docker 中正常项目只有原四容器，身份、启动/结束时刻、重启计数、镜像与完整配置匹配上次回退；原三卷及三个网络锚点匹配。实际读取两处静态绑定均为固定 1.4.9，健康请求 `200`，数据库和存储均就绪。
- 现行 3,724 个源码/工具文件，候选 3,882 个冻结源、6,013 个构建文件，旧版 5,996 个构建文件及上次 R4 的 154 份封存证据均逐项匹配。未改任何产品路径、冻结物或历史证据。
- 实际只读核对 87 张表全部行和定义、49 条迁移账本及全部对应 SQL、11 个存储对象与引用均匹配上次一致性备份；049/050 原时刻不变，五个稳定发行指针无断链，三张 Agent 表及四张 Registry 表为空。
- 本任务实际候选切换 **0 次**。原四容器身份和生命周期未变，也未找到 R4-RETRY 的启动或备份记录。Docker 返回的 254 条保留事件只覆盖请求窗口末段，未见相关启停或更换；这是辅助证据，不是整窗审计。与此前已回退的 R4 一次切换分开记账。[实际运行及数据][runtime] · [次数依据][attempt] · [事件覆盖限制][event-limit]

因首项准入阻塞，未启动同窗测量、共同驱动和同步遥测的实际准入校准，未重跑后续 HTTP/SDK、下载或 Ego 放行门禁。未停任何业务容器、创建本次备份/恢复、同步 28 路径、运行候选、执行迁移/DDL/seed、重新构建、部署、提交 Git 或进入 MT06。

## 性能样本

本次 R4-RETRY 没有预热或正式导航：**1.4.9 同窗旧基线 0，1.4.12 候选 0**，因此无新中位数，也没有新的性能通过或失败。下列是上次 R4 正常业务原始记录，不能用作本次准入或放行。

| 上次 R4 正常业务 | 全部五个正式样本（ms，原顺序） | 中位数（ms） |
| --- | --- | ---: |
| 1.4.9 | 413.5 / 356.2 / 350.9 / 387.0 / 339.4 | 356.2 |
| 1.4.12 | 481.2 / 666.7 / 624.5 / 581.2 / 732.9 | 624.5（未通过） |

[本次空样本及历史对照记录][samples] · [上次 R4 旧版原始样本][old] · [上次 R4 候选原始样本][new]

交付 [机器回执][receipt] 和 [证据清单][manifest]，待 ChatGPT + WebCodex 独立审查。继续原任务前需指定可合法观察、已存在且可证明同身份/同布局的正常登录测试页，核对原有条件授权及唯一实施者，再按原任务通过全部停机前门禁；此次回执不是再次切换许可。

[browser]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/browser-admission.json
[authority]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/admission-authority.json
[independent]: ../../../artifacts/mt05-independent-review/local-release-r4-retry-pending-1796211925243/review.json
[runtime]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/actual-runtime.json
[attempt]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/attempt-accounting.json
[samples]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/formal-samples.json
[old]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-1796206992150/browser-baseline-performance.json
[event-limit]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/event-window-qualification.json
[new]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-1796206992150/browser-release-performance.json
[receipt]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/receipt.json
[manifest]: ../../../artifacts/mt05-local-release/mt05-1.4.12-local-r4-retry-1796212042688/evidence-manifest.json
