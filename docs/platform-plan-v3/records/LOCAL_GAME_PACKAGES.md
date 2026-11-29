# 本地游戏包验收

13 个入口来自固定桌面发行包的小游戏目录。以下字节数是本机取得的静态文件总量，包含网页附件；下载完整性不足的条目不能由该数字推断完整包大小。`2020game.io` 的独立目录项及已保存的应用 ID 保留。

|游戏|静态字节|本地结果|
|---|---:|---|
|2048|583181|`game.2048` 1.0.0 已发布，ZIP 35,385 B。保留原版键盘操作和棋盘；使用系统字体及原版内存存储回退。|
|切积木 cut|68177|`game.cut` 1.0.0 已发布，ZIP 36,332 B。沙箱内单次游戏会话保留最高分。|
|圣诞老人过悬崖 tangguo|17098|`game.tangguo` 1.0.0 已发布，ZIP 14,087 B。Canvas 渲染初始场景和操作提示。|
|dino|216673|发行 JS 注册 Service Worker；打包检查还报 JS 事件及 SVG 命名空间引用。未验证普通包内模式。|
|cube|635179|入口、样式、Three.js 和游戏脚本已取得。包检查报告外部地址和事件赋值，含作者链接及 SVG 命名空间；没有证明游戏依赖外部服务，未通过现行包检查。|
|3d-aircraft|637688|入口和 Three.js、TweenMax、游戏脚本已取得。检查报告外部地址、事件赋值，含库作者链接；待适配后复验。|
|minesweeper|29406|代码向 `up4.php` 上报结果并请求 `bug.php`；包含页面内联事件。|
|flattenFlappybird|725990|封面 `src/wav/fbthumb.jpg` 404；包还含现行格式清单不接收的 WAV 音效。|
|resolvemath|148118|入口包含远程 Playtouch 服务和统计脚本，图标亦有 404；未取得独立可运行包。|
|shudu|15283369|Arkadium SDK 引用了远程身份和用户数据接口，原始包超过单文件扫描范围。|
|trim-frvr|592344|FRVR 渠道 SDK 使用远程存储，入口另有广告脚本。|
|car-backwheel|8180790|Construct 运行时引用数据及音频。根目录 `data.json` 以及多项音频请求 404，资源遍历未闭合。|
|surf|2713389|入口依赖浏览器内部兼容模块，静态分析发现三条 `.m.js` 路径返回 404；尚无完整离线运行证据。|

3 个发布包的可再构建源码在 `source/vendor/preview-games/`。仅本地预览构建生成 ZIP，种子使用已有上传、包检查、送审、审核、发布服务。原始 2048 出自 Gabriele Cirulli，切积木为 Menja，圣诞小游戏为 Santa’s Helper。运行应用从 `/api/v1/catalog/apps?kind=game` 读取，使用独立运行域和 `sandbox="allow-scripts"`。

本地浏览器从游戏分类获取、添加并逐个从桌面打开。截图 `runtime/local-preview-shots/games-catalog.png`、`game-2048.png`、`game-cut.png`、`game-tangguo.png`。构建扫描 5,344 个文件，上游域名匹配 0。全量测试 892 项、883 通过，同名 9 项历史失败。

本轮从桌面「添加图标」进入应用中心，在「游戏」分类看到了三个已发布的 ZIP 游戏和「令人发疯的2020」外链。点击「打开 切积木」后，在游戏内选择「开始游戏」，用鼠标拖动切块，界面显示「得分: 20」「粉碎积木数量: 2」。截图在 `runtime/local-preview-shots/game-2020-category.png` 和 `runtime/local-preview-shots/game-cut-score.png`。