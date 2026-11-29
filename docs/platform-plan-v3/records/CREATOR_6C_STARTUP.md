# Creator 登录后首屏

使用 ego Chromium 的已登录本地创作者会话，关闭浏览器 HTTP 缓存，从 `/creator/` 加载到「我的应用」出现应用行。统计这段导航实际请求的唯一 JS/CSS URL。未压缩值来自最终 Worker 静态文件并与浏览器 `decodedBodySize` 逐个核对。gzip 为同一文件用 level 6 离线压缩后的字节数。

|阶段|JS/CSS 请求|未压缩字节|gzip 字节|
|---|---:|---:|---:|
|改前|77|2,410,333|752,051|
|6c 最终构建|53|1,769,539|566,792|

登录后首屏闭包总量由 2,410,333 B / gzip 752,051 B 降至 1,769,539 B / gzip 566,792 B，分别减少 26.6% 和 24.6%。HTML 的 `modulepreload` 从 15 个减到 4 个。

逐文件明细见本机 `artifacts/creator-6c-home-closure.csv`。`Table` 随实际呈现应用列表加载。`Upload` 和 `Progress` 随上传页加载；表单适配随新建弹窗、上传页与候选详情加载。可选布局工具在对应入口渲染时加载。
