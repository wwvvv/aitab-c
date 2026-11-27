-- One-time import of the dalios catalogue; IDs and order are preserved.
BEGIN;
CREATE TABLE aitab_lite.app_center_apps (
 id text PRIMARY KEY CHECK (id ~ '^web-[a-f0-9]{24}$'),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
 description text NOT NULL CHECK (length(description)<=20000),
 url text NOT NULL CHECK (url ~* '^https?://[^[:space:]]+$' AND length(url)<=2048),
 allow_iframe boolean NOT NULL, show_cursor boolean NOT NULL, featured boolean NOT NULL,
 tags text[] NOT NULL CHECK (cardinality(tags)<=50 AND array_position(tags,NULL) IS NULL AND array_position(tags,'') IS NULL AND array_to_string(tags,'') !~ '[[:cntrl:]]'),
 icon_url text NOT NULL CHECK (icon_url='' OR (icon_url ~* '^https?://[^[:space:]]+$' AND length(icon_url)<=2048)),
 cover_image text NOT NULL CHECK (cover_image='' OR (cover_image ~* '^https?://[^[:space:]]+$' AND length(cover_image)<=2048)),
 media text[] NOT NULL CHECK (cardinality(media)<=50 AND array_position(media,NULL) IS NULL AND array_to_string(media,' ') ~* '^(https?://[^[:space:]]+( https?://[^[:space:]]+)*)?$'),
 is_live boolean NOT NULL, source text, published boolean NOT NULL DEFAULT true,
 sort_order integer NOT NULL CHECK (sort_order BETWEEN 0 AND 1000000),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO aitab_lite.app_center_apps (id,name,description,url,allow_iframe,show_cursor,featured,tags,icon_url,cover_image,media,is_live,source,published,sort_order) VALUES
('web-23615c6f29476d47574d844b','Subway Surfers NYC','**无尽跑酷：穿梭纽约街头，躲避火车与障碍。**

全速冲刺！
躲开迎面驶来的火车！
帮助 Jake、Tricky 和 Fresh 逃离暴躁的督察及其爱犬的追捕。

- 与酷炫的伙伴一起沿着火车滑行！
- 色彩鲜明、生动细腻的高清画面！
- 脚踏悬浮滑板冲浪！
- 使用涂料动力喷气背包！
- 通过飞快滑动施展特技！
- 挑战好友，也助他们一臂之力！','https://ubg77.github.io/updatefaqs/subway-surfers-nyc/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/m8NWZxS.jpeg','https://i.imgur.com/YQidt9D.jpeg',ARRAY['https://www.youtube.com/watch?v=fGy-x3H-nxU','https://media.rawg.io/media/resize/420/-/screenshots/408/408f22b45b2b628a68da934a3916fabc.jpg','https://media.rawg.io/media/resize/420/-/screenshots/ae3/ae353a43b78c13d7919602e28a89b18b.jpg']::text[],true,NULL,true,0),
('web-8c789af63f5b504fbdb31605','Earth Wind Map','通过交互式**地球风场地图**，实时查看全球天气形态。

在动态、沉浸式的体验中探索风的流动、大气状况和环境数据。

## ✨ 主要功能
- 实时呈现全球风场分布  
- 交互式地图搭配流畅动画  
- 探索天气图层与环境数据  
- 轻松缩放、浏览全球各地  
- 界面简洁，视觉表现生动  

## 🚀 推荐理由
*适合探索气象数据、理解全球天气规律。*  

以震撼的视觉效果，让看不见的自然力量呈现在眼前。','https://earth.nullschool.net/',true,true,false,ARRAY['education']::text[],'https://www.google.com/s2/favicons?domain=earth.nullschool.net&sz=128','https://i.imgur.com/G18AqP3.jpeg',ARRAY['https://i.imgur.com/BIE4v5w.jpeg']::text[],true,NULL,true,1),
('web-08438a7a04bd49dc07566b08','100,000 Stars','通过沉浸式**三维恒星可视化**，探索距离太阳最近的恒星，感受前所未有的宇宙之旅。

进入由 `WebGL` 驱动、精美渲染的宇宙空间，自由穿行探索。

## ✨ 主要功能
- 可交互的邻近恒星三维地图  
- 在太空中流畅导航  
- 真实呈现恒星位置  
- 采用高性能 `WebGL` 构建  
- 兼具知识性与趣味性  

## 🚀 推荐理由
*适合太空爱好者和充满好奇心的人。*  

在屏幕前穿越群星，感受浩瀚宇宙。','https://stars.chromeexperiments.com/',true,true,false,ARRAY['education']::text[],'https://www.google.com/s2/favicons?domain=stars.chromeexperiments.com&sz=128','https://i.imgur.com/i9pXziL.jpeg',ARRAY['https://i.imgur.com/qc0Vj6h.jpeg']::text[],true,NULL,true,2),
('web-3011f73ae8fb25c5f3921746','Desmos Calculator','全球最精美的**免费图形计算器**，深受学生、教师和数学工作者喜爱。

## 功能
- 实时绘制*函数、参数曲线*及极坐标图像
- 将**导数、积分和不等式**可视化
- 创建交互式滑块，让参数动态变化
- 通过永久链接分享任意图像
- 支持超过 25 种语言','https://www.desmos.com/calculator',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/z5e1sXf.jpeg','https://i.imgur.com/96FeaX2.jpeg',ARRAY['https://i.imgur.com/yahhDw0.jpeg']::text[],true,NULL,true,3),
('web-fba0b7d59eeabc5d0e81defc','Music Lab','在充满动手实验的创意**音乐实验室**中，以趣味互动的方式探索音乐。

借助为学习和创作设计的多种工具演奏、作曲，并尝试不同声音。

## ✨ 主要功能
- 通过共享钢琴一起演奏  
- 使用歌曲制作器创作旋律  
- 实验节奏与时序  
- 使用人声旋转器改变声音  
- 交互式探索和声与和弦  

## 🚀 推荐理由
*适合学习、实验和欣赏音乐。*  

在玩乐中发现音乐，释放创作潜能。','https://musiclab.chromeexperiments.com/',true,true,false,ARRAY['media']::text[],'https://www.google.com/s2/favicons?domain=musiclab.chromeexperiments.com&sz=128','https://i.imgur.com/qD38O78.jpeg',ARRAY['https://i.imgur.com/SPrZkSb.jpeg','https://i.imgur.com/hikciFG.jpeg','https://i.imgur.com/lcOL5kv.jpeg']::text[],true,NULL,true,4),
('web-85794320b9feb680be86cb4f','Excalidraw','**Excalidraw** 是一款开源虚拟白板，具有迷人的手绘风格，适合快速绘图、制作线框图和头脑风暴。

## 推荐理由
- *无限画布*，绘图空间永不耗尽
- **实时协作**，分享链接即可共同绘制
- 导出为 PNG、SVG 或可分享的 .excalidraw 文件
- 内置适用于线框图和流程图的**图形库**
- 采用端到端加密，保障会话私密性','https://excalidraw.com/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/8ewo0mw.jpeg','https://i.imgur.com/f5Pnq8t.jpeg',ARRAY['https://i.imgur.com/Y8wgM3p.jpeg']::text[],true,NULL,true,5),
('web-48b5d8aa79163370e2f0cf86','tldraw','一块**简约、好用的无限画布**，适合勾勒想法、标注截图和快速制作原型。

- *多人模式*，通过分享链接实时协作
- **智能图形**搭配自动吸附连接线
- 导出为 PNG 或 SVG
- 操作*即时响应*，大型复杂白板也流畅无延迟
- 免费开源','https://www.tldraw.com/',true,true,false,ARRAY['design']::text[],'https://www.google.com/s2/favicons?domain=tldraw.com&sz=128','https://i.imgur.com/Lb2a86D.jpeg',ARRAY['https://i.imgur.com/PeSOymj.jpeg','https://i.imgur.com/DLCKj46.jpeg']::text[],true,NULL,true,6),
('web-46a584906bc4d8a96e923633','Photopea','**Photopea** 是一款强大的浏览器端图像编辑器，支持 PSD、XCF 和 Sketch 文件，无需安装。

## 主要功能
- 原生打开和保存 **Photoshop PSD** 文件
- 完整图层支持：*混合模式、蒙版、调整图层*
- 高级工具：钢笔、仿制图章、修复画笔
- 加载后可完全**离线**使用
- 导出为 PNG、JPG、SVG、PDF 等格式','https://www.photopea.com#%7B%22files%22%3A%5B%22https%3A%2F%2Fwww.photopea.com%2Fapi%2Fimg2%2Fpug.png%22%5D%2C%22environment%22%3A%7B%7D%7D',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/Og6oUU4.jpeg','https://i.imgur.com/Yxp9bcj.jpeg',ARRAY['https://www.youtube.com/watch?v=rrSQErgkI6g','https://i.imgur.com/7k6UpSZ.jpeg']::text[],true,NULL,true,7),
('web-adaf59b880ddbb9ee63b7a36','AutoDraw','借助 Google 智能绘图技术驱动的 **AutoDraw AI**，即刻将粗略草图变成整洁图案。

随手涂画，几秒内即可得到精致插图。

## ✨ 主要功能
- 将粗略草图转为精细绘图  
- 绘制时提供人工智能建议  
- 提供丰富的图标和插图  
- 轻量快速的绘图体验  
- 界面易用，适合各种熟练程度  

## 🚀 推荐理由
*无需设计技能，动手画，剩下的交给人工智能。*  

轻松用几秒创作整洁、专业的视觉内容。','https://www.autodraw.com/',true,true,false,ARRAY['design']::text[],'https://www.google.com/s2/favicons?domain=www.autodraw.com&sz=128','https://i.imgur.com/KNmId20.jpeg',ARRAY['https://www.youtube.com/watch?v=VwRbvVrUXTc','https://i.imgur.com/MWjDY11.jpeg']::text[],true,NULL,true,8),
('web-9f328f32915887536a78fe61','JS Paint','这款经典**画图应用**秉承老式软件的简洁风格，兼具怀旧感与实用功能。

在熟悉、有趣又易用的界面中创作、编辑和处理图像。

## ✨ 主要功能
- 使用基础工具绘制和编辑图像  
- 提供画笔、形状、文字和填充选项  
- 轻松打开和保存图像文件  
- 支持撤销、重做及简便的编辑操作  
- 界面轻量，响应迅速  

## 🚀 推荐理由
*简单快捷，适合快速编辑和趣味创作。*  

用轻松好用的工具将想法变成画面。','https://jspaint.app/',true,true,false,ARRAY['design']::text[],'https://www.google.com/s2/favicons?domain=jspaint.app&sz=128','https://i.imgur.com/x8yoj7G.jpeg',ARRAY['https://i.imgur.com/T1cxPYZ.jpeg']::text[],true,NULL,true,9),
('web-59e95f4c62f018f43b2cbbd2','Squoosh','使用 Google 推出的强大工具 **Squoosh**，轻松压缩和优化图像，快速高效地完成处理。

在保持画质的同时减小文件体积，让图像更适合网页使用和分享。

## ✨ 主要功能
- 采用先进优化技术压缩图像  
- 实时对比原图与压缩结果  
- 支持 JPEG、PNG、WebP 等多种格式  
- 调整质量、分辨率和编码设置  
- 直接在浏览器中快速处理  

## 🚀 推荐理由
*适合开发者、设计师及所有需要处理图像的人。*  

几秒内让图像更小、加载更快，随时用于网页。','https://squoosh.app/',true,true,false,ARRAY['design']::text[],'https://www.google.com/s2/favicons?domain=squoosh.app&sz=128','https://i.imgur.com/uzgvuON.jpeg',ARRAY['https://i.imgur.com/rtOMPP2.jpeg']::text[],true,NULL,true,10),
('web-546795e38db3b986c969c503','CSS Gradient','使用强大的 **CSS 渐变生成器**，轻松创建出色的颜色过渡。

以可视化方式设计漂亮的渐变，并立即获取可用于项目的代码。

## ✨ 主要功能
- 生成线性渐变和径向渐变  
- 自定义颜色、角度和位置  
- 实时预览渐变变化  
- 即刻复制可直接使用的 `CSS` 代码  
- 界面简洁，支持交互操作  

## 🚀 推荐理由
*适合希望快速制作精美渐变的开发者和设计师。*  

几秒内将想法变成平滑、现代的背景。','https://cssgradient.io/',true,true,false,ARRAY['design']::text[],'https://www.google.com/s2/favicons?domain=cssgradient.io&sz=128','https://i.imgur.com/nvGGdih.jpeg',ARRAY['https://i.imgur.com/lpQbeeo.jpeg']::text[],true,NULL,true,11),
('web-b2aeb96d5fed1ee7551865c0','Color Hunt','通过为创作者打造的精选**配色灵感工具**，发现精美、时尚的调色板。

无论是视觉设计、用户界面还是品牌项目，都能找到理想的色彩搭配。

## ✨ 主要功能
- 探索精心挑选的调色板  
- 浏览热门和流行的配色组合  
- 即刻复制颜色代码  
- 收藏喜欢的调色板，方便日后使用  
- 界面简洁美观  

## 🚀 推荐理由
*适合寻找配色灵感的设计师和开发者。*  

更快找到合适的颜色，让设计轻松脱颖而出。','https://colorhunt.co/',true,true,false,ARRAY['design']::text[],'https://www.google.com/s2/favicons?domain=colorhunt.co&sz=128','https://i.imgur.com/TTyHZoE.jpeg',ARRAY['https://i.imgur.com/oMGqHBB.jpeg']::text[],true,NULL,true,12),
('web-8b3b6dc451a1b5db22f996a6','JSON Crack','将复杂的 **JSON、YAML、TOML、XML 和 CSV** 转换为精美的交互式节点图，适合调试嵌套结构。

- 粘贴数据，即刻以**可缩放图形**查看
- 点击节点以*折叠或展开*分支
- 在树形视图与图视图之间切换
- 支持**深色模式**和多种主题','https://jsoncrack.com/editor',true,true,false,ARRAY['developer']::text[],'https://www.google.com/s2/favicons?domain=jsoncrack.com&sz=128','https://i.imgur.com/J5y55KZ.jpeg',ARRAY['https://i.imgur.com/SfD65cx.jpeg']::text[],true,NULL,true,13),
('web-e772dc082af3cfb46a29be1f','Multi Testing Tool','使用为开发者和问题解决者打造的强大**综合测试工具**，测试和验证程序逻辑。

在同一处清晰、快速地完成模式匹配、转换和比较。

## ✨ 主要功能
- 即时测试和验证 `regex` 正则表达式  
- 执行正则替换并实时查看结果  
- 通过内置差异检查器比较文本  
- 高亮显示差异，便于分析  
- 界面快速响应，对开发者友好  

## 🚀 推荐理由
*适合调试、测试和完善文本处理逻辑。*  

节省时间、减少错误，更有把握地开发。','https://rextester.com/tester',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/B7xEu5J.jpeg','https://i.imgur.com/fCpghv6.jpeg',ARRAY['https://i.imgur.com/ZW1ixTB.jpeg','https://i.imgur.com/Vbhz4yq.jpeg','https://i.imgur.com/Qs7uhBq.jpeg']::text[],true,NULL,true,14),
('web-b77db4109951f646a5425949','Crontab Guru','使用准确、简洁的 **cron 表达式助手**，轻松掌握任务调度。

借助清晰易懂的说明，理解、创建和测试 cron 计划，摆脱语法困扰。

## ✨ 主要功能
- 即时生成和验证 cron 表达式  
- 以易读文字说明调度计划  
- 测试、微调执行时间并获取实时反馈  
- 支持复杂的调度模式  
- 界面简洁，专注任务本身  

## 🚀 推荐理由
*适合从事任务调度和自动化的开发者。*  

不必再猜测 cron 语法，更有把握地设置调度计划。','https://crontab.guru/',true,true,false,ARRAY['developer']::text[],'https://www.google.com/s2/favicons?domain=crontab.guru&sz=128','https://i.imgur.com/riZ8fCI.jpeg',ARRAY['https://i.imgur.com/Sgbmvx9.jpeg']::text[],true,NULL,true,15),
('web-6964e6f8237aeea40e324949','Flems Playground','通过直接在浏览器中运行的强大**网页代码实验场**，即时实验、构建和分享前端代码。

无需配置，即可编写并实时预览 `HTML`、`CSS` 和 `JS`。

## ✨ 主要功能
- 免安装的编程环境  
- 即时自动重载，实时预览效果  
- 同时编写和测试 `HTML`、`CSS` 与 `JS`  
- 通过一个链接分享作品  
- 界面快速、无干扰  

## 🚀 推荐理由
*适合快速实验、演示和学习。*  

编写、预览、分享，体验连贯流畅。','https://flems.io/',true,true,false,ARRAY['developer']::text[],'https://www.google.com/s2/favicons?domain=flems.io&sz=128','https://i.imgur.com/55nng7H.jpeg',ARRAY['https://i.imgur.com/dsBPGVP.jpeg']::text[],true,NULL,true,16),
('web-1433a6a74ff8b0ba9203afa9','Markdown Preview','使用快速直观的 **Markdown 预览工具**，流畅地编写和预览内容。

输入时实时查看排版效果，确保内容呈现符合预期。

## ✨ 主要功能
- 编写 `Markdown` 时实时预览  
- 简洁的并排编辑体验  
- 支持标准格式元素  
- 即时渲染，无需等待  
- 界面简约、无干扰  

## 🚀 推荐理由
*适合写作者、开发者及文档编写工作。*  

专注文字创作，排版效果即时呈现。','https://markdownlivepreview.com/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/k6qOSuV.jpeg','https://i.imgur.com/x0d2NyE.jpeg',ARRAY['https://i.imgur.com/NdcKoIG.jpeg']::text[],true,NULL,true,17),
('web-0e6da67bfed1ac0f47a66db6','CodeBeautify','使用注重可读性与精确性的强大**代码美化工具**，轻松格式化和整理代码。

几秒内将杂乱代码变得结构清晰、易于理解。

## ✨ 主要功能
- 即时美化和格式化代码  
- 支持 `JSON`、`HTML`、`CSS`、`JS` 等多种语言  
- 改善代码可读性和结构  
- 按需压缩或美化代码  
- 界面快速、易用  

## 🚀 推荐理由
*适合重视代码整洁与可维护性的开发者。*  

让代码更美观、整洁，也更便于处理。','https://formatter.org/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/HfA1dvp.jpeg','https://i.imgur.com/Y3qYT4l.jpeg',ARRAY['https://i.imgur.com/uUM5xwk.jpeg']::text[],true,NULL,true,18),
('web-23c854e9d3ff46ece958dc19','JWT Debugger','使用专为开发者打造的强大 **JWT 调试器**，轻松检查和验证令牌。

在简洁、安全的环境中解码、分析和校验 `JWT` 令牌。

## ✨ 主要功能
- 即时解码 `JWT` 令牌  
- 清晰查看头部、载荷和签名  
- 验证令牌的完整性与有效性  
- 检查声明和过期信息  
- 界面简洁，对开发者友好  

## 🚀 推荐理由
*适合调试身份认证与权限授予流程。*  

深入了解令牌，更有把握地排查问题。','https://jwt.is/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/xc9doVV.jpeg','https://i.imgur.com/qxbUpOb.jpeg',ARRAY['https://i.imgur.com/tAvqYd1.jpeg']::text[],true,NULL,true,19),
('web-3c542371dae61a8aff1e856e','StackBlitz IDE','使用完全运行在浏览器中的强大**在线集成开发环境**，即时构建、运行和分享全栈应用。

无需配置，即可在实时预览中开发项目，享受连贯的编程体验。

## ✨ 主要功能
- 免安装，即时创建项目  
- 实时预览和热重载  
- 支持现代框架与工具  
- 直接在浏览器中运行和编辑代码  
- 通过简单链接分享项目  

## 🚀 推荐理由
*适合快速开发、测试和协作。*  

在浏览器中更快地编写、运行代码并部署创意。','https://stackblitz.com/edit/react?embed=1',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/n5GLw3q.jpeg','https://i.imgur.com/YOhhyLi.jpeg',ARRAY['https://i.imgur.com/9fjR2yG.jpeg']::text[],true,NULL,true,20),
('web-9a9d50ec8631eafde241ce5b','Wikipedia','通过全球社区共同创建和维护的强大**在线百科全书**，走进广阔的知识世界。

探索涵盖历史、科学、技术、文化等无数主题的文章。

## ✨ 主要功能
- 搜索和阅读数百万个主题的文章  
- 信息结构清晰，内容详尽  
- 由世界各地的贡献者持续更新  
- 内容相互链接，便于深入探索  
- 界面简洁，易于阅读  

## 🚀 推荐理由
*适合学习、研究和快速查阅信息。*  

不断发现、学习和探索知识。','https://www.wikipedia.org/',true,true,false,ARRAY['education']::text[],'https://www.google.com/s2/favicons?domain=www.wikipedia.org&sz=128','https://i.imgur.com/CYUNOrh.jpeg',ARRAY['https://i.imgur.com/lDXnXPj.jpeg','https://i.imgur.com/y7S9u1a.jpeg']::text[],true,NULL,true,21),
('web-48cb140ac9e99bfaddd8d396','Geometry Dash','**在这款节奏动作平台游戏中跳跃、飞行，穿越重重险境！**

准备好迎接 Geometry Dash 世界里近乎不可能的挑战。不断突破技巧极限，以跳跃、飞行和翻转穿过危险通道，避开尖刺障碍！','https://geometry-dash-lite.1games.io/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/J8W3CD1.jpeg','https://i.imgur.com/ZEy7NOd.jpeg',ARRAY['https://www.youtube.com/watch?v=k90y6PIzIaE','https://media.rawg.io/media/resize/420/-/screenshots/37f/37ff55af1148244d0443548834fb7731.jpg','https://media.rawg.io/media/resize/420/-/screenshots/da3/da358164d282213116278ad0dbc69882.jpg','https://media.rawg.io/media/resize/420/-/screenshots/515/515315577b287261aeb2aaf5d1e38e93.jpg']::text[],true,NULL,true,22),
('web-cf38e38c68db81f811f9ea54','Online Office','**ZIZIYI Office** 是一款功能强大的网页应用，可直接在浏览器中流畅查看和编辑 Office 文档 **（Word、Excel、PowerPoint）**。它秉承"本地优先"理念，在保障文档私密与安全的同时，提供桌面级编辑体验。','https://office.ziziyi.com/',true,true,true,ARRAY['productivity']::text[],'https://i.imgur.com/vJoxjBs.jpeg','https://i.imgur.com/vPyaifJ.jpeg',ARRAY['https://i.imgur.com/kglpUj2.jpeg','https://i.imgur.com/NnFpehu.jpeg']::text[],true,NULL,true,23),
('web-334605e7e0f00b55ad4150c7','CodingBlocks IDE','**Coding Blocks Online IDE** 是由 Coding Blocks 开发的网页代码编译器与编辑器，为算法竞赛和编程学习提供顺畅便捷的环境。','https://ide.codingblocks.com/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/o7x15p0.jpeg','https://i.imgur.com/HuN8pxR.jpeg',ARRAY['https://i.imgur.com/qRSL1xv.jpeg']::text[],true,NULL,true,24),
('web-1f670af5182356235378982e','TODO List','让 **TODO List App** 成为你的个人效率伙伴，有条理地安排一天，保持专注、掌握进度。

无论管理日常任务还是长期目标，都能集中记录，不遗漏重要事项。

## ✨ 主要功能
- 轻松创建、编辑和删除任务  
- 按优先级和类别整理任务  
- 设置截止时间与提醒，按计划推进  
- 打勾 ✔️ 标记已完成的任务  
- 界面简洁、无干扰  

## 🚀 推荐理由
*既适合快速记事，也能胜任细致规划。*  

将繁杂事务理清，逐项完成任务，提高效率。','https://todomvc.5apps.com/labs/architecture-examples/remotestorage/',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/YLs8DF9.jpeg','https://i.imgur.com/tJpf63I.jpeg',ARRAY['https://i.imgur.com/QBzGsYh.jpeg']::text[],true,NULL,true,25),
('web-f2c0e84d510221b89ff64316','Web Spreadsheet','通过强大、直观的**电子表格**，专业地管理数据，兼顾速度、灵活性和精确性。

从简单列表到复杂计算，在有序的工作区中流畅处理。

## ✨ 主要功能
- 轻松创建和编辑工作表  
- 使用内置公式进行计算  
- 通过行、列和筛选器整理数据  
- 高效排序和分析数据  
- 网格界面简洁，响应迅速  

## 🚀 推荐理由
*适合日常记录与高级数据处理。*  

更快、更高效地将原始数据转化为有价值的见解。','https://ethercalc.net/_new',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/2gkhbCs.jpeg','https://i.imgur.com/GcGZR8E.jpeg',ARRAY['https://i.imgur.com/TqfuVYQ.jpeg']::text[],true,NULL,true,26),
('web-5801641f2bbbc99509f233e7','SQLite Viewer','使用轻量高效的 **SQLite Viewer**，轻松浏览和管理数据库。

在简洁易用的环境中检查、分析和操作 SQLite 数据库，适合开发者与数据爱好者。

## ✨ 主要功能
- 即时打开和浏览 SQLite 数据库文件  
- 以结构化形式查看表、模式与数据  
- 执行自定义 SQL 查询并实时获取结果  
- 轻松搜索、筛选和排序记录  
- 界面简约、响应快速，操作流畅  

## 🚀 推荐理由
*设计简洁，也足以支持深入的数据库检查。*  

告别复杂操作，全面掌握 SQLite 数据。','https://www.litespread.com/files',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/hAtV07W.jpeg','https://i.imgur.com/N2MWryd.jpeg',ARRAY['https://i.imgur.com/uo9W4o0.jpeg']::text[],true,NULL,true,27),
('web-6bdfb621c9adbe3cff7492cf','Asset Portfolio Manager','使用智能、精简的**资产组合管理器**，跟踪、分析投资，助力资产增长。

集中管理多种资产并监控表现，清楚掌握投资状况。

## ✨ 主要功能
- 添加和管理股票、加密货币及其他资产  
- 跟踪实时或手动更新的价格  
- 查看组合总价值与盈亏  
- 通过简明分析了解投资表现  
- 简洁仪表盘，快速总览  

## 🚀 推荐理由
*投资管理所需功能集中呈现，去除繁杂干扰。*  

清晰了解资产组合，做出更好的财务决策。','https://roadtofire.iliviu.me/portfolio/home',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/8TLTG3p.jpeg','https://i.imgur.com/Ba4vrjX.jpeg',ARRAY['https://i.imgur.com/0dRPx5z.jpeg']::text[],true,NULL,true,28),
('web-0fa9897e2dfd367327102176','Team Toolbox','借助强大的**团队工具箱**，轻松组织协作，简化团队组建与任务管理。

从组队到分派工作，高效协调所需的工具都集中在此。

## ✨ 主要功能
- 轻松组建和管理团队  
- 查找下一位可承担任务的成员  
- 智能配对，促进协作  
- 跨团队分派和跟踪任务  
- 界面简单有序，工作流程顺畅  

## 🚀 推荐理由
*适合集中管理人员、任务和团队协作。*  

理清协调工作，让团队持续向前。','https://lduboeuf.github.io/team-tool-box/',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/h8qNE8R.jpeg','https://i.imgur.com/7MZfruk.jpeg',ARRAY['https://i.imgur.com/vvfIXzF.jpeg']::text[],true,NULL,true,29),
('web-bde71677c1ccf948973dd08c','Super Task Planner','使用集时间追踪、笔记和智能规划于一体的强大**任务规划器**，掌控每天的安排。

从随手灵感到详细日程，都能轻松管理，保持专注、有序和高效。

## ✨ 主要功能
- 轻松规划和整理任务  
- 记录任务耗时，改善工作效率  
- 添加笔记，记录想法与重要细节  
- 管理每日安排和优先级  
- 界面简洁、无干扰  

## 🚀 推荐理由
*规划、跟踪和组织工作的一站式方案。*  

掌握时间与任务，以更少压力完成更多工作。','https://app.super-productivity.com/',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/uxiKN5v.jpeg','https://i.imgur.com/mgbS8n7.jpeg',ARRAY['https://i.imgur.com/wBLkavK.jpeg']::text[],true,NULL,true,30),
('web-0c6a5703ddc68e412bfb39f8','Focus App','这款强大的**专注应用**结合成熟方法与流畅的音乐集成，帮助你进入状态、提高效率。

通过有序的工作时段、合理休息和合适的音乐，更高效地持续工作。

## ✨ 主要功能
- 使用番茄钟安排专注工作时段  
- 管理短休息与长休息  
- 流畅集成 Spotify，边工作边听音乐  
- 自定义各时段时长  
- 界面简约、无干扰  

## 🚀 推荐理由
*帮助你深度专注，并有效恢复精力。*  

找到自己的节奏，保持习惯，让每段时间都发挥价值。','https://studywithme.io/aesthetic-pomodoro-timer/',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/s35xfa0.jpeg','https://i.imgur.com/s9vFGBp.jpeg',ARRAY['https://i.imgur.com/Au8YYxd.jpeg']::text[],true,NULL,true,31),
('web-e0b13d1e767ca487a83e88f2','Group Expense Tracker','使用专为群体支出与出资记录打造的智能**费用追踪器**，轻松管理共同开销。

无论分摊账单、旅行费用还是其他共同支出，都能保持透明、公平。

## ✨ 主要功能
- 添加群体支出并跟踪各人出资  
- 平均分摊或自定义分摊比例  
- 记录谁已付款、谁仍欠款  
- 查看成员间的应收应付余额  
- 界面简单清晰，便于管理  

## 🚀 推荐理由
*适合旅行、室友和团队费用管理。*  

理清账目，快速结算，公平分担。','https://grouptabs.5apps.com/',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/DzimFbQ.jpeg','https://i.imgur.com/pOSRih9.jpeg',ARRAY['https://i.imgur.com/5cEet6j.jpeg']::text[],true,NULL,true,32),
('web-ec446129a0e0606cb9d85e6b','PDF Editor','使用操作简便、易于掌控的强大 **PDF 编辑器**，轻松编辑和管理文档。

无论快速修改还是细致编辑，都能在简洁高效的工作区中处理 PDF。

## ✨ 主要功能
- 编辑 PDF 文件中的文字与内容  
- 添加、删除或重新排列页面  
- 高亮、批注和添加笔记  
- 合并与拆分 PDF 文档  
- 界面直观，响应快速  

## 🚀 推荐理由
*集中提供处理 PDF 所需的功能。*  

让文档编辑简单、快捷、轻松。','https://app.embedpdf.com/',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/10tfFYM.jpeg','https://i.imgur.com/vM46ZFh.jpeg',ARRAY['https://i.imgur.com/zen05RI.jpeg']::text[],true,NULL,true,33),
('web-ab90c0a4a1b2116f3382c03e','Emojify Text','使用创意**文字转表情工具**，为消息增添趣味。

几秒内将普通文字变成富有表现力、充满趣味表情的内容。

## ✨ 主要功能
- 将文字转换为有趣、贴切的表情符号  
- 用生动符号增强消息表现力  
- 快速即时转换  
- 界面简洁，支持交互操作  
- 轻松复制和分享结果  

## 🚀 推荐理由
*让对话更生动、更有吸引力。*  

将平淡文字变得有趣、传神、富有个性。','https://madelinemiller.dev/apps/emojify/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/S6Xn3pI.jpeg','https://i.imgur.com/hRX9dmQ.jpeg',ARRAY['https://i.imgur.com/8F4XHTs.jpeg']::text[],true,NULL,true,34),
('web-c08ea8a4fbe9728a66471380','PixelCraft','使用兼顾精确操作与创意表达的强大**像素画编辑器**，创作出色的复古风格图像。

借助面向艺术家、设计师和爱好者的工具，逐像素实现想法。

## ✨ 主要功能
- 使用精确工具绘制和编辑像素画  
- 自定义网格及画布尺寸  
- 管理调色板，保持设计配色一致  
- 缩放画面，专注细节编辑  
- 轻松导出作品  

## 🚀 推荐理由
*适合制作精灵图、图标和复古风格作品。*  

精细掌控每一步，将简单像素变成细致作品。','https://pixelcraft.web.app/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/8LitPkm.jpeg','https://i.imgur.com/JS60dL8.jpeg',ARRAY['https://i.imgur.com/KdJ5VrJ.jpeg']::text[],true,NULL,true,35),
('web-a68bb0e7e35d269fe009be5a','3D Designer','使用注重创意与精度的强大**三维设计工具**，进行三维设计与可视化。

借助直观工具轻松创建模型、形状和场景，让三维设计易于上手、充满乐趣。

## ✨ 主要功能
- 轻松创建和编辑三维模型  
- 使用形状、纹理与变换工具  
- 自由旋转、缩放和定位对象  
- 实时预览设计效果  
- 导出模型，供后续使用  

## 🚀 推荐理由
*适合探索三维设计的初学者和创作者。*  

让想法走进三维空间，自由设计。','https://chili3d.com/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/8F3mXXI.jpeg','https://i.imgur.com/uOckT2m.jpeg',ARRAY['https://i.imgur.com/mLGci1T.jpeg']::text[],true,NULL,true,36),
('web-fe24bd8c003ad95428d96a1c','Text to Handwriting','借助智能**文字转手写工具**，将电子文本变成逼真的手写笔记。

把键入文字转换成自然的手写风格，为内容增添个人特色。

## ✨ 主要功能
- 将文字转换成逼真的手写样式  
- 选择多种字体和书写格式  
- 自定义间距、大小和对齐方式  
- 生成作业或个人用途的笔记  
- 导出为图像或文档  

## 🚀 推荐理由
*无需亲笔书写，也能制作手写笔记。*  

让文字更具个性、更加自然美观。','https://saurabhdaware.github.io/text-to-handwriting/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/ckM0YK5.jpeg','https://i.imgur.com/PE8DUt4.jpeg',ARRAY['https://i.imgur.com/b4y7zPn.jpeg']::text[],true,NULL,true,37),
('web-fe855adda26280d2e6a51e50','Meme Generator','通过有趣易用的**梗图生成器**，即时制作令人捧腹、便于分享的内容。

使用热门模板或自己的图片，几秒内将想法变成梗图。

## ✨ 主要功能
- 从丰富的梗图模板中选择  
- 添加自定义文字，灵活调整位置  
- 上传自己的图片，制作独特梗图  
- 快速编辑并即时预览  
- 轻松下载和分享梗图  

## 🚀 推荐理由
*适合制作笑话、反应图和热门传播内容。*  

用引人注目的梗图表达幽默与创意。','https://georapbox.github.io/meme-generator/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/ryOD2lu.jpeg','https://i.imgur.com/MUWHnuI.jpeg',ARRAY['https://i.imgur.com/izCEyjt.jpeg']::text[],true,NULL,true,38),
('web-05f443ba8620b4d1ac1b60f8','AI Image Generator','使用强大的**人工智能图像生成器**，将想法转化为精美画面。

只需描述需求，几秒内即可生成独特、高质量的图像。

## ✨ 主要功能
- 根据文字提示生成图像  
- 即时创作独特、富有艺术感的画面  
- 提供多种风格和变体供选择  
- 高质量输出，便于下载和分享  
- 界面直观，响应快速  

## 🚀 推荐理由
*无需设计技能，尽情想象和创作。*  

借助人工智能图像生成，将创意变成现实。','https://ai-image-studio-app.vercel.app/generate',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/5DLIzx4.jpeg','https://i.imgur.com/FVNqNNJ.jpeg',ARRAY['https://i.imgur.com/a25fvBE.jpeg','https://i.imgur.com/vRH1Ffw.jpeg']::text[],true,NULL,true,39),
('web-75cd7f1344cf34afeccada9c','Bubbl','使用专为头脑风暴与创意规划打造的强大**思维导图工具**，整理思路、激发灵感。

在交互式工作区中清晰展示想法，轻松连接概念。

## ✨ 主要功能
- 轻松创建和扩展思维导图  
- 通过灵活节点添加和连接想法  
- 以可视化方式整理思路，使内容更清晰  
- 高效规划项目和开展头脑风暴  
- 界面简洁，支持交互操作  

## 🚀 推荐理由
*适合头脑风暴、规划和创造性思考。*  

将零散想法变成有结构、有意义的图示。','https://bubbl.us/start',true,true,false,ARRAY['productivity']::text[],'https://i.imgur.com/tAk4fx2.jpeg','https://i.imgur.com/zK4oSuw.jpeg',ARRAY['https://i.imgur.com/5vVcMQ5.jpeg']::text[],true,NULL,true,40),
('web-39e8c7ed1d9fbb3ae92536a9','Sketchpad','使用灵活多用的**绘图板**，自由创作精美的数字艺术作品。

绘画、设计，并将作品导出为多种格式，在各处使用。

## ✨ 主要功能
- 使用多种工具绘图和上色  
- 提供形状、画笔和文字选项  
- 轻松自定义颜色与笔触  
- 将作品导出为 `JPEG`、`PNG`、`SVG` 和 `PDF` 格式  
- 绘图流畅，响应迅速  

## 🚀 推荐理由
*适合艺术家、设计师和创作爱好者。*  

实现你的想法，并按所需格式导出作品。','https://sketch.io/sketchpad/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/l6xftN1.jpeg','https://i.imgur.com/Pd3jOIw.jpeg',ARRAY['https://i.imgur.com/1LnuQ4O.jpeg']::text[],true,NULL,true,41),
('web-7dddbe4d2ebe8afb790e0876','SVG Editor','使用精确、灵活的强大 **SVG 编辑器与查看器**，创建和编辑可缩放图形。

轻松处理矢量绘图，制作在任何尺寸下都清晰锐利的图像。

## ✨ 主要功能
- 创建和编辑 SVG 矢量图形  
- 详细查看和检查 SVG 文件  
- 绘制形状、路径及自定义图案  
- 修改颜色、描边和属性  
- 导出 SVG 文件并用于不同项目  

## 🚀 推荐理由
*适合处理矢量图形的设计师和开发者。*  

一次设计，自由缩放，画质始终如一。','https://editor.method.ac/',true,true,false,ARRAY['design']::text[],'https://i.imgur.com/saREbIc.jpeg','https://i.imgur.com/h2pOrNB.jpeg',ARRAY['https://i.imgur.com/S4IkKK2.jpeg']::text[],true,NULL,true,42),
('web-d2a5e98146a30d1921fa5d62','Minifier','使用注重性能与准确性的一体化**代码压缩工具**，轻松优化和校验代码。

集中处理多种格式，减小文件体积，保持代码整洁。

## ✨ 主要功能
- 即时压缩 `HTML`、`CSS` 和 `JS`  
- 检查代码错误及是否遵循最佳实践  
- 缩小文件，加快加载速度  
- 改善性能与效率  
- 界面简单，操作快速  

## 🚀 推荐理由
*适合优化网页性能的开发者。*  

几秒内让代码更精简、运行更快，做好生产使用准备。','https://www.minifier.org/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/FZGGz3L.jpeg','https://i.imgur.com/aG86JgM.jpeg',ARRAY['https://i.imgur.com/HSstBhx.jpeg']::text[],true,NULL,true,43),
('web-703bfa0e5d2c51f24d03a1e3','UUID Generator','使用支持 Base64 的强大 **UUID/GUID 生成器**，生成唯一标识符并安全地进行编码。

创建可靠的标识符，将其转为编码形式，便于安全、高效地使用。

## ✨ 主要功能
- 即时生成 `UUID` 和 `GUID`  
- 将标识符转换为 Base64 编码  
- 生成过程快速、安全  
- 一键复制结果  
- 界面简洁、精简  

## 🚀 推荐理由
*适合处理唯一标识符和编码的开发者。*  

在工作流程中轻松创建、编码和使用标识符。','https://guidgenerator.com/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/P22a99O.jpeg','https://i.imgur.com/ZPNZsHa.jpeg',ARRAY['https://i.imgur.com/C4nPNPp.jpeg']::text[],true,NULL,true,44),
('web-cdc43c7e9089a41897b101de','Hash and Encrypt','使用可靠易用的强大**哈希与加密工具**，保护数据。

支持多种算法，快速计算哈希值并加密敏感信息。

## ✨ 主要功能
- 使用 `MD5`、`SHA-1`、`SHA-256` 等算法计算哈希值  
- 安全地加密和解密数据  
- 比较哈希值，验证数据完整性  
- 处理快速，结果准确  
- 界面简洁，对开发者友好  

## 🚀 推荐理由
*适合保护数据和验证完整性。*  

保护信息，更安心地开展工作。','https://emn178.github.io/online-tools/sha256.html',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/pfJhGEC.jpeg','https://i.imgur.com/ZPhCU95.jpeg',ARRAY['https://i.imgur.com/jKSJCbg.jpeg']::text[],true,NULL,true,45),
('web-748374f0d45a266a56c5dd6e','AI Code Generator','使用强大的**人工智能代码生成器**，更快、更高效地编写代码，即时将想法变为可运行的方案。

描述需求，即可获得多种语言的整洁、可直接使用的代码。

## ✨ 主要功能
- 根据简单提示生成代码  
- 支持多种编程语言  
- 创建函数、脚本和完整组件  
- 输出整洁、优化后的代码  
- 界面直观，响应快速  

## 🚀 推荐理由
*适合加快开发，减少重复工作。*  

几秒内把想法转成代码，提高工作效率。','https://zzzcode.ai/code-generator',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/fOMWogy.jpeg','https://i.imgur.com/lVTUFds.jpeg',ARRAY['https://i.imgur.com/G98aFpr.jpeg']::text[],true,NULL,true,46),
('web-4fd10255da2f6c70b192f08b','URL Encoder/Decoder','使用简单可靠的 **URL 编码与解码工具**，轻松处理网址编码。

妥善处理特殊字符，确保网址格式适合网页使用。

## ✨ 主要功能
- 对 URL 编码，使其适用于网络传输  
- 即时解码已编码的 URL  
- 处理特殊字符和查询字符串  
- 转换快速准确  
- 界面简洁、精简  

## 🚀 推荐理由
*适合处理网络请求和 API 的开发者。*  

简化网址处理，轻松避免编码错误。','https://www.utilities-online.info/urlencode',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/k5RZWXG.jpeg','https://i.imgur.com/JtnMs1J.jpeg',ARRAY['https://i.imgur.com/pJDYXhT.jpeg']::text[],true,NULL,true,47),
('web-d167fa84d210bf3cdc7130bc','Base64 Image Viewer','使用简单高效的 **Base64 图像查看器**，即时解码和查看图像。

将 Base64 字符串转换成可见图像，无需额外工具即可检查。

## ✨ 主要功能
- 将 Base64 字符串解码为图像  
- 直接在浏览器中即时预览  
- 支持多种图像格式  
- 渲染快速准确  
- 界面简洁、精简  

## 🚀 推荐理由
*适合处理编码图像数据的开发者。*  

几秒内将编码字符串变成清晰图像。','https://base64-viewer.onrender.com/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/QoSkUM6.jpeg','https://i.imgur.com/98yWphT.jpeg',ARRAY['https://i.imgur.com/DPK94Ix.jpeg']::text[],true,NULL,true,48),
('web-f5464164f703a14765601657','Android Asset Studio','使用面向开发者的强大 **Android 资源设计工具**，轻松制作精美应用素材。

便捷生成符合平台规范的图标和视觉资源。

## ✨ 主要功能
- 生成 Android 应用启动器图标  
- 创建自适应图标和旧版图标  
- 自定义形状、颜色与背景  
- 按所需分辨率导出资源  
- 界面简单，提供操作引导  

## 🚀 推荐理由
*适合快速制作专业的应用视觉素材。*  

省去手动处理，设计并导出可直接使用的资源。','https://romannurik.github.io/AndroidAssetStudio/',true,true,false,ARRAY['developer']::text[],'https://i.imgur.com/Evs7VHQ.jpeg','https://i.imgur.com/yjwVMrH.jpeg',ARRAY['https://i.imgur.com/tWdMYhP.jpeg']::text[],true,NULL,true,49),
('web-f88266f31f77db00405cc33f','Ba Ba Dum','通过以游戏和视觉学习为核心的生动**语言学习平台**，用趣味互动的方式学习新语言。

一边玩引人入胜的小游戏，一边轻松探索多种语言。

## ✨ 主要功能
- 学习 9 种不同语言  
- 体验 5 款交互式学习游戏  
- 直观、可视化的学习方式  
- 提升词汇量和识别能力  
- 界面简单，富有吸引力  

## 🚀 推荐理由
*适合初学者和轻松学习的用户。*  

让语言学习变得有趣，令人乐在其中。','https://babadum.com/play/',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/JaltK9J.jpeg','https://i.imgur.com/fDqz4yQ.jpeg',ARRAY['https://i.imgur.com/RtBOEsj.jpeg']::text[],true,NULL,true,50),
('web-6641502fd58de1a411e86b9b','OneLook Dictionary','使用快速可靠的**词典应用**，即时查询词义、释义和用法。

通过清晰准确的解释，更好地理解单词、扩充词汇量。

## ✨ 主要功能
- 即时搜索单词含义  
- 查看释义、近义词和用法  
- 学习发音与词形变化  
- 查询快速，结果准确  
- 界面简洁易用  

## 🚀 推荐理由
*适合学习新词、提高语言能力。*  

轻松积累词汇，理解语言。','https://www.onelook.com/',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/rDhTWUR.jpeg','https://i.imgur.com/cxDONAe.jpeg',ARRAY['https://i.imgur.com/BBkdTly.jpeg']::text[],true,NULL,true,51),
('web-5b8f0810bd48373eed57d430','Keep Formula','借助汇集多种工具的多功能**计算器中心**，轻松解决日常问题。

使用覆盖多种类别的计算器，处理健康、设计等各类计算。

## ✨ 主要功能
- 汇集健康、单位换算等计算器  
- 提供设计与三维打印计算工具  
- 计算快速，结果准确  
- 轻松切换不同类型的计算器  
- 界面简洁有序  

## 🚀 推荐理由
*无需切换应用，即可处理多种计算。*  

不论哪种类别，都能快速得到准确答案。','https://keepformula.github.io/',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/cXWx8C1.jpeg','https://i.imgur.com/XGd7PKb.jpeg',ARRAY['https://i.imgur.com/PsYGF4v.jpeg']::text[],true,NULL,true,52),
('web-dcb18398e7f06d4cafb8740f','Math is Fun','通过为学生、教师和家长打造的生动**学习平台**，用简单有趣的方式学习数学。

借助清晰讲解、互动活动和可视化学习工具探索数学概念。

## ✨ 主要功能
- 用浅显语言解释数学概念  
- 通过互动谜题和游戏练习  
- 提供可打印的练习单，用于学习与复习  
- 图解词典，帮助深入理解  
- 适合幼儿园至高中阶段的学生及教育工作者  

## 🚀 推荐理由
*让数学变得易懂、有趣、容易上手。*  

在乐趣、清晰讲解与练习中打牢数学基础。','https://www.mathsisfun.com/index.htm',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/3O8bvsE.jpeg','https://i.imgur.com/m4QDuCM.jpeg',ARRAY['https://i.imgur.com/gVgtFvH.jpeg']::text[],true,NULL,true,53),
('web-a0199aa3de7d7fce0b576f11','3D Physics Simulator','在专为实验与学习打造的动态**三维物理模拟器**中，探索运动、力与相互作用。

在交互环境中呈现现实世界的物理概念，实时验证想法。

## ✨ 主要功能
- 在三维空间中模拟物体与物理现象  
- 实验力、重力和运动  
- 实时交互与视觉反馈  
- 调节参数，定制模拟  
- 界面流畅，体验沉浸  

## 🚀 推荐理由
*适合学习、测试和探索物理概念。*  

观察物理现象如何发生，通过模拟理解世界的运作。','https://www.new3jcn.com/simulation.html',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/wB8WebJ.jpeg','https://i.imgur.com/cUQGviL.jpeg',ARRAY['https://i.imgur.com/fk8lStl.jpeg']::text[],true,NULL,true,54),
('web-c76f584c8e2c0917c391760e','Circuit Simulator','使用专为逻辑门实验打造的交互式**电路模拟器**，搭建和测试数字电路。

利用与门、或门等基础元件创建电路，直观了解其工作方式。

## ✨ 主要功能
- 模拟 `AND`（与）、`OR`（或）、`NOT`（非）等逻辑门  
- 在交互面板上搭建电路  
- 实时可视化信号流向与输出  
- 实验不同的逻辑组合  
- 界面简单，适合教学  

## 🚀 推荐理由
*适合学习数字电子技术和逻辑设计。*  

通过可视化搭建与测试，更好地理解电路。','https://simulator.io/board',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/tJDG2SR.jpeg','https://i.imgur.com/xHyDwB3.jpeg',ARRAY['https://i.imgur.com/pIAggRS.jpeg']::text[],true,NULL,true,55),
('web-230fa320248755cc5a593b52','Flowchart Maker','使用直观的**流程图制作工具**，设计清晰、有条理的图表，辅助规划和可视化。

借助简单灵活的工具，轻松梳理流程、想法和工作步骤。

## ✨ 主要功能
- 拖放元素创建流程图  
- 轻松使用形状、连接线和标签  
- 以可视化方式整理流程和工作步骤  
- 自定义布局与结构  
- 界面简洁易用  

## 🚀 推荐理由
*适合规划、文档编写和解决问题。*  

将复杂想法变成简单易懂的图表。','https://flow-chart.vercel.app/',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/ODRGzMc.jpeg','https://i.imgur.com/Zawh00d.jpeg',ARRAY['https://i.imgur.com/f5FoPEw.jpeg']::text[],true,NULL,true,56),
('web-ca4fa1e248d4d363acb0d8d0','Anime Openings','通过专为爱好者打造的**动画片头与片尾曲平台**，持续感受动画氛围。

集中在线播放、探索和下载喜爱的动画音乐与视频。

## ✨ 主要功能
- 随时收听免费动画电台  
- 浏览丰富的片头曲与片尾曲资源  
- 轻松观看或下载视频  
- 发现新的动画音乐和曲目  
- 界面简单易用  

## 🚀 推荐理由
*适合动画和音乐爱好者。*  

通过音乐与画面，重温喜爱的动画时刻。','https://openings.moe/',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/UJHfrK5.jpeg','https://i.imgur.com/JWSeaOL.jpeg',ARRAY['https://i.imgur.com/Tlrfqa2.jpeg']::text[],true,NULL,true,57),
('web-ac152c14fef647bc77c178d2','Anime Music','通过不间断的**动画音乐电台**，收听喜爱的片头曲、片尾曲和经典配乐。

连续欣赏喜欢的动画音乐，不受中断。

## ✨ 主要功能
- 全天候播放动画音乐  
- 播放片头曲、片尾曲和原声带  
- 发现新曲目与音乐人  
- 流畅、不间断播放  
- 界面简单整洁  

## 🚀 推荐理由
*适合喜爱音乐的动画迷。*  

随时随地沉浸在动画音乐氛围中。','https://ongaku.js.org/',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/DvAKk75.jpeg','https://i.imgur.com/ZBQQyzP.jpeg',ARRAY['https://i.imgur.com/fklywm4.jpeg']::text[],true,NULL,true,58),
('web-6e49b201bcfa5dbf38a6c248','Live TV','通过流畅的**电视直播平台**，观看世界各地的频道。

探索全球广播节目，轻松实时切换频道。

## ✨ 主要功能
- 在线播放全球电视直播频道  
- 发现不同国家的内容  
- 流畅切换频道  
- 实时直播体验  
- 界面简洁易用  

## 🚀 推荐理由
*适合探索全球电视与直播内容。*  

随时收看，体验跨越国界的电视节目。','https://famelack.com/',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/ym9q74f.jpeg','https://i.imgur.com/oNdmbIc.jpeg',ARRAY['https://i.imgur.com/e4GThOE.jpeg','https://i.imgur.com/8sbVf3O.jpeg']::text[],true,NULL,true,59),
('web-770c0b74bfc5e91c5c3af175','Audio Mass','使用兼顾精确编辑与创意表达的强大**音频编辑器**，轻松处理声音。

工具既适合快速修改，也支持细致剪辑、修整和增强音频。

## ✨ 主要功能
- 轻松剪切和裁剪音频片段  
- 无缝合并多个音频文件  
- 应用音效和增强效果  
- 调整音量并精细调节声音  
- 界面简洁直观  

## 🚀 推荐理由
*适合编辑音乐、语音录音等音频。*  

轻松塑造符合心意的声音效果。','https://audiomass.co/',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/7r231ff.jpeg','https://i.imgur.com/fMe3QUC.jpeg',ARRAY['https://i.imgur.com/9EWUqLK.jpeg']::text[],true,NULL,true,60),
('web-4ac8f17b61b96b17f2fd4bba','OpenCut','使用剪辑流畅、操作灵活的强大**视频编辑器**，轻松创作和编辑视频。

通过直观工具裁剪、组合和增强视频，让编辑简单高效。

## ✨ 主要功能
- 剪切、裁剪和合并视频片段  
- 添加转场与基础特效  
- 调整音频和视频设置  
- 导出多种格式的视频  
- 界面简洁易用  

## 🚀 推荐理由
*适合快速剪辑和创意项目。*  

用简单有效的编辑工具，让视频更生动。','https://opencut.app/projects',true,true,true,ARRAY['media']::text[],'https://i.imgur.com/eAf6xuQ.jpeg','https://i.imgur.com/9nvIYHn.jpeg',ARRAY['https://i.imgur.com/TmpEjCV.jpeg','https://i.imgur.com/C2Twkvq.jpeg','https://i.imgur.com/9ZCr6cM.jpeg']::text[],true,NULL,true,61),
('web-32b65873481f5516ea52a2f4','VERT','使用快速灵活的强大**一体化媒体转换器**，轻松转换媒体文件。

集中处理视频、音频、图像和文档，转换流畅可靠。

## ✨ 主要功能
- 转换视频、音频、图像和文档文件  
- 支持多种输入与输出格式  
- 处理快速高效  
- 转换时保持质量  
- 界面简单易用  

## 🚀 推荐理由
*用一个工具满足各种转换需求。*  

节省时间，无需切换应用即可顺畅转换文件。','https://vert.sh/convert/',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/VtEwcx6.jpeg','https://i.imgur.com/humdbrW.jpeg',ARRAY['https://i.imgur.com/g3Wt9FT.jpeg','https://i.imgur.com/PX1Nf3Q.jpeg','https://i.imgur.com/ytQIqHa.jpeg']::text[],true,NULL,true,62),
('web-1fd6c27d099701b29aa016ac','Worldwide Radio','通过交互式**全球电台应用**，直接在三维地球仪上收听，探索世界各地的音乐与广播。

浏览地球、选择地点，即可开始收听当地电台。

## ✨ 主要功能
- 通过交互式地球仪浏览电台  
- 收听不同国家的广播  
- 导航流畅，体验沉浸  
- 发现新的音乐与文化  
- 界面简洁，富有吸引力  

## 🚀 推荐理由
*适合探索全球音频内容，发现新声音。*  

逐个收听电台，用广播环游世界。','https://www.radio-browser.info/map',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/pu4XuTO.jpeg','https://i.imgur.com/bkYPraD.jpeg',ARRAY['https://i.imgur.com/RhkwAEa.jpeg']::text[],true,NULL,true,63),
('web-277c62c34525ba32f33d5f00','PokeTube','通过简洁、注重隐私的**视频播放界面**，不受干扰地观看视频。

体验轻量、加载快速的播放方式，把注意力放在内容而非广告上。

## ✨ 主要功能
- 无广告的视频观看体验  
- 界面简洁、精简  
- 加载更快，数据流量消耗更少  
- 注重隐私与简便操作  
- 轻松搜索和观看视频  

## 🚀 推荐理由
*适合不受干扰地欣赏视频。*  

以简单、快速、清爽的方式享受内容。','https://poketube.fun/search',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/JjQQiZH.jpeg','https://i.imgur.com/TNY2R1K.jpeg',ARRAY['https://i.imgur.com/G7MuPwo.jpeg','https://i.imgur.com/8jQes26.jpeg']::text[],true,NULL,true,64),
('web-1005b5dbd13396d87884cd67','Musical Piano','使用充满创意音效、趣味多用的**音乐钢琴**，演奏并探索声音。

丰富的乐器和音色选项，让简单音符变成独特的听觉体验。

## ✨ 主要功能
- 使用交互式键盘弹奏钢琴  
- 使用猫叫、放屁声、吉他、小提琴等趣味音效  
- 轻松切换不同乐器  
- 实时播放声音  
- 界面简单有趣  

## 🚀 推荐理由
*适合娱乐、创作和音乐探索。*  

让音乐变得独特而有趣。','https://app-188896.games.s3.yandex.net/188896/z8iwcfuuprqg07y4d57s0yv1vpchf7f1_brotli/index.html?sdk=%2Fsdk%2F_%2Fv2.c9dd7fdd48522a0f7d44.js#origin=https%3A%2F%2Fplayhop.com&app-id=188896&device-type=desktop',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/XaYQDe2.jpeg','https://i.imgur.com/mK94hug.jpeg',ARRAY['https://i.imgur.com/p0X8qod.jpeg']::text[],true,NULL,true,65),
('web-a9e681bd5ca36248d3a3b82c','Voice Changer','使用充满创意效果、有趣又强大的**变声器**，即时改变声音。

尝试不同风格，让自己的声音焕然一新。

## ✨ 主要功能
- 应用机器人、黑客、Sonic、外星人等音效  
- 实时变声  
- 录制并回放变声后的音频  
- 探索多种声音风格  
- 界面简单，支持交互操作  

## 🚀 推荐理由
*适合娱乐、内容创作和声音实验。*  

让声音更独特，展现你的创意。','https://voicechanger.io/',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/rjaJdYT.jpeg','https://i.imgur.com/OHpCkmL.jpeg',ARRAY['https://i.imgur.com/R4T99VL.jpeg']::text[],true,NULL,true,66),
('web-ebd0e7626ea2bc4a43e8e0cf','Pixect','使用提供丰富滤镜与特效的创意**相机应用**，捕捉有趣时刻。

通过多种趣味视觉风格，为照片和视频增添个性。

## ✨ 主要功能
- 应用实时相机滤镜与特效  
- 使用有趣、富有创意的视觉风格  
- 直接通过相机拍摄照片  
- 应用效果时实时预览  
- 界面简单，支持交互操作  

## 🚀 推荐理由
*适合趣味自拍和创意拍摄。*  

让日常瞬间变得有趣又独特。','https://www.pixect.com/',true,true,false,ARRAY['media']::text[],'https://i.imgur.com/neVQNnf.jpeg','https://i.imgur.com/eYVDRoI.jpeg',ARRAY['https://i.imgur.com/5IyHDw1.jpeg']::text[],true,NULL,true,67),
('web-ac58dac5b8016107693f5e8f','Maps','使用智能可靠的**地图应用**，获取准确路线指引，轻松导航和探索世界。

流畅直观地查找地点、规划路线并发现新去处。

## ✨ 主要功能
- 获取实时路线指引与导航  
- 搜索地点、商家和地标  
- 轻松探索附近地点  
- 通过缩放和交互控件浏览地图  
- 界面快速，响应灵敏  

## 🚀 推荐理由
*适合旅行、日常导航和探索。*  

更快抵达目的地，沿途发现更多精彩。','https://marco.kosmos.org/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/2MoAY2T.jpeg','https://i.imgur.com/C62DsOp.jpeg',ARRAY['https://i.imgur.com/RQwMZC9.jpeg']::text[],true,NULL,true,68),
('web-ec99b415ad8ca6f193b65cca','Password Generator','使用兼顾安全与便利的可靠**密码生成器**，即时创建高强度密码。

生成随机密码，帮助保护账户和敏感数据。

## ✨ 主要功能
- 生成高强度随机密码  
- 自定义长度和字符类型  
- 可包含字母、数字与符号  
- 一键复制，快速使用  
- 界面简洁明了  

## 🚀 推荐理由
*适合提升网络账户的安全性。*  

几秒内生成强密码，保护你的账户。','https://gkvgk2001.github.io/Password-Generator/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/NU5bJth.jpeg','https://i.imgur.com/wRjQjBw.jpeg',ARRAY['https://i.imgur.com/edEi7Fp.jpeg']::text[],true,NULL,true,69),
('web-7af455badaaf2bc51ac985fe','URL Shortner','使用快速高效的**短链接生成器**，即时缩短长网址。

轻松将冗长网址变为简洁、便于分享的链接。

## ✨ 主要功能
- 将长网址转换为短链接  
- 便捷复制与分享  
- 快速可靠地生成链接  
- 界面简洁、精简  
- 运行快速  

## 🚀 推荐理由
*适合以简洁方式分享链接。*  

让链接更短、更清晰、更易分享。','https://v.gd/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/Q0AeExi.jpeg','https://i.imgur.com/3zagjRh.jpeg',ARRAY['https://i.imgur.com/zphVxqa.jpeg']::text[],true,NULL,true,70),
('web-ad0d099fbefa7f9e5656c87e','QR Code Generator','使用灵活、富有创意的强大**二维码生成器**，制作美观且可自定义的二维码。

为多种用途创建二维码，兼顾视觉效果，便于随处分享。

## ✨ 主要功能
- 为文字、`URL`、`电话`、`短信`、`电子邮件`、`WiFi`、`位置`和 `vCard` 生成二维码  
- 自定义颜色、样式与设计  
- 即时预览和生成  
- 轻松下载与分享  
- 界面快速易用  

## 🚀 推荐理由
*适合个人、商务及分享需求。*  

几秒内创建实用又醒目的二维码。','https://mini-qr-code-generator.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/l4HmMkH.jpeg','https://i.imgur.com/b321MJt.jpeg',ARRAY['https://i.imgur.com/uThcNgw.jpeg']::text[],true,NULL,true,71),
('web-cc1d00678cce2f15dd627881','Minecraft','在充满无限可能的创意**沙盒游戏**中，探索开放世界，自由建造并生存。

改造环境、收集资源，用方块逐一搭建想象中的一切。

## ✨ 主要功能
- 自由建造建筑和世界  
- 探索广阔、不断变化的环境  
- 收集资源并合成物品  
- 体验创造模式或生存模式  
- 创意拥有无限可能  

## 🚀 推荐理由
*适合创作、探索和冒险。*  

创造自己的世界，按喜欢的方式自由游玩。','https://eaglercraftx.pages.dev/',true,false,true,ARRAY['game']::text[],'https://i.imgur.com/XeuvPod.jpeg','https://i.imgur.com/4rF05Jx.jpeg',ARRAY['https://www.youtube.com/watch?v=7A5YWn33eps','https://i.imgur.com/EE5CHMm.jpeg','https://i.imgur.com/tW3ZWDk.jpeg']::text[],true,NULL,true,72),
('web-7623884cb0aecac486aeb349','GTA VC','走进经典**动作冒险游戏**的生动开放世界，置身霓虹闪耀、活力与混乱并存的城市。

在充满复古氛围与无限可能的动态环境中探索，体验扣人心弦的故事。

## ✨ 主要功能
- 高自由度的开放世界玩法  
- 剧情驱动的任务与支线活动  
- 驾驶载具，探索城市  
- 引人入胜的角色与叙事  
- 动作丰富的游戏体验  

## 🚀 推荐理由
*适合喜爱开放世界动作与故事的玩家。*  

深入充满犯罪、时尚和难忘瞬间的世界。','https://vcgame.studynotes.top/?session=2o6hp5',true,false,false,ARRAY['game']::text[],'https://i.imgur.com/2x4vAbC.jpeg','https://i.imgur.com/PfELUiM.jpeg',ARRAY['https://www.youtube.com/watch?v=BcqMaYdYow0','https://i.imgur.com/n0sPqjp.jpeg','https://i.imgur.com/pnT11ck.jpeg']::text[],true,NULL,true,73),
('web-6b0296006ffe6435fff49ce9','Typing Tools','使用集学习、练习与提速于一体的**打字工具平台**，提升打字技能。

通过交互工具和练习提高准确率与速度，让打字更有趣。

## ✨ 主要功能
- 打字导师提供学习指导  
- 练习盲打技巧  
- 通过趣味打字游戏提升技能  
- 测试打字速度与准确率  
- 跟踪进度并分析表现  

## 🚀 推荐理由
*初学者与熟练用户均适用。*  

更快、更高效、更自信地打字。','https://rapidtyping.com/online-typing-test.html',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/2UKzWhf.jpeg','https://i.imgur.com/ZEbKXhi.jpeg',ARRAY['https://i.imgur.com/Wma0tUw.jpeg']::text[],true,NULL,true,74),
('web-4c8ddc373f31b5d053e7e9c2','WorldGuessr','在基于真实街景的精彩**位置竞猜游戏**中，检验地理知识。

探索随机地点、分析周围环境，猜出自己在地图上的位置。

## ✨ 主要功能
- 根据随机街景猜测地点  
- 交互式探索现实环境  
- 多人模式，与其他玩家竞技  
- 按准确度和距离计分  
- 有趣、引人入胜的游戏体验  

## 🚀 推荐理由
*适合地理爱好者和竞技玩家。*  

虚拟环游世界，挑战知识储备。','https://www.worldguessr.com/',true,true,false,ARRAY['education']::text[],'https://i.imgur.com/rL20ODL.jpeg','https://i.imgur.com/6P3I8C6.jpeg',ARRAY['https://i.imgur.com/yO913EX.jpeg']::text[],true,NULL,true,75),
('web-21a8226679efa4d8697b3f73','Gamepad Tester','使用注重准确性与性能分析的强大**手柄测试工具**，测试并微调控制器。

检查输入、发现问题，确保手柄正常工作。

## ✨ 主要功能
- 测试按键、扳机和模拟摇杆  
- 检测摇杆漂移与输入异常  
- 校准手柄，提高准确性  
- 检查轮询率与响应能力  
- 测试振动及反馈支持  

## 🚀 推荐理由
*适合玩家和从事手柄开发的开发者。*  

确保手柄每次都发挥最佳性能。','https://controllertest.io/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/nT5BQpR.jpeg','https://i.imgur.com/X0QOt1u.jpeg',ARRAY['https://i.imgur.com/G4e3b2j.jpeg']::text[],true,NULL,true,76),
('web-c7e8a20de39acedac40f1ceb','Scientific Calculator','使用精确、多功能的强大**科学计算器**，轻松完成高级计算。

从基础四则运算到复杂数学函数，都能集中处理。

## ✨ 主要功能
- 执行基础与高级计算  
- 支持三角函数、对数和幂运算  
- 使用 `π`、`e` 等常数  
- 界面简洁，响应迅速  
- 计算快速，结果准确  

## 🚀 推荐理由
*适合学生、工程师及日常计算。*  

快速高效地解决复杂问题。','https://sci-calculator.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/TZBzKfq.jpeg','https://i.imgur.com/CKIlfcR.jpeg',ARRAY['https://i.imgur.com/lxM2EAC.jpeg']::text[],true,NULL,true,77),
('web-81849d81d89c001c6a23c8f4','Text Compare','使用清晰高亮差异的强大**文本比较工具**，即时对比文本。

分析两段文字的变化，准确找出编辑之处。

## ✨ 主要功能
- 并排比较两段文本  
- 清晰高亮差异与变化  
- 检测新增、删除和修改内容  
- 比较快速准确  
- 界面简洁易用  

## 🚀 推荐理由
*适合开发者、写作者和审阅人员。*  

快速找出差异，更有把握地审阅变更。','https://diffviewer.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/Aj3Zanw.jpeg','https://i.imgur.com/wpgucV5.jpeg',ARRAY['https://i.imgur.com/rd5Rf4u.jpeg']::text[],true,NULL,true,78),
('web-b96a6c03833a74009d14aeb6','IP Tracker','使用快速准确的强大 **IP 追踪工具**，跟踪和分析网络信息。

查看自己的 IP 信息，或搜索任意 IP 地址，了解其位置与网络详情。

## ✨ 主要功能
- 查看当前 IP 地址及详情  
- 搜索任意 IP，在地图上查看位置  
- 显示互联网服务提供商及网络信息  
- 查询快速准确  
- 界面简洁，信息清晰  

## 🚀 推荐理由
*适合网络诊断和信息查询。*  

轻松了解 IP 详情与地理位置。','https://ip-detective.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/8XwC7lg.jpeg','https://i.imgur.com/8QpE03u.jpeg',ARRAY['https://i.imgur.com/UmE7kRo.jpeg']::text[],true,NULL,true,79),
('web-73b2cd5eb8581feaf17dc850','Egg Timer','使用简单灵活、便于快速启用的**在线计时器**，轻松管理时间。

几秒内设定计时，为任务、锻炼或专注工作把握进度。

## ✨ 主要功能
- 通过简单输入快速设置自定义计时  
- 支持多种时间格式  
- 简单设置，即刻开始  
- 界面简洁、无干扰  
- 运行快速，响应灵敏  

## 🚀 推荐理由
*适合简便、快速地计时。*  

保持专注，轻松管理时间。','https://e.ggtimer.com/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/pJotaIk.jpeg','https://i.imgur.com/4h7G3w3.jpeg',ARRAY['https://i.imgur.com/dVQNwsT.jpeg']::text[],true,NULL,true,80),
('web-e184201386e3a984bdd3737c','Flocus Stopwatch','使用优雅的**美学秒表**，在平静氛围中专注工作、清晰记录时间。

实用功能与舒适视觉体验相结合，帮助保持动力、掌握进度。

## ✨ 主要功能
- 轻松启动、暂停和重置秒表  
- 设计简洁美观，使用时少受干扰  
- 流畅准确地记录时间  
- 界面简约，视觉效果舒缓  
- 控件响应灵敏，操作易用  

## 🚀 推荐理由
*适合专注时段、锻炼和日常计时。*  

优雅记录时间，保持投入状态。','https://flocus.com/aesthetic-stopwatch/',true,true,true,ARRAY['utility']::text[],'https://i.imgur.com/sigICYW.jpeg','https://i.imgur.com/cYhPhKn.jpeg',ARRAY['https://i.imgur.com/m67c891.jpeg']::text[],true,NULL,true,81),
('web-3271de3368d0f44f4bf52607','Alarm Clock','使用简单稳定的可靠**闹钟**，准时起床，有序安排生活。

在简洁专注的界面中，轻松设置闹钟和管理日程。

## ✨ 主要功能
- 设置和管理多个闹钟  
- 自定义闹钟时间与标签  
- 控件简单，设置快捷  
- 提醒可靠准确  
- 界面简洁、无干扰  

## 🚀 推荐理由
*适合日常作息和时间管理。*  

不错过重要时刻，轻松遵循日程。','https://alarm-clock-pi.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/nRmU0eT.jpeg','https://i.imgur.com/ALSQhfE.jpeg',ARRAY['https://i.imgur.com/p9h0CMk.jpeg']::text[],true,NULL,true,82),
('web-e6ab769c72aab6a1e634b998','Plants vs Zombies','在有趣、令人着迷的**塔防游戏**中，用策略与创意保卫家园。

利用各种独特植物，阻挡一波波古怪僵尸侵入庭院。

## ✨ 主要功能
- 富有策略的塔防玩法  
- 多种植物，各具独特能力  
- 不同类型的僵尸，行动方式各有挑战  
- 关卡逐步推进，难度不断提升  
- 生动有趣的画面  

## 🚀 推荐理由
*适合策略爱好者和休闲玩家。*  

规划布局、放置植物，守护花园免遭僵尸入侵。','https://en.gameslol.net/data/pvz/en/index.php',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/ZvFvSQz.jpeg','https://i.imgur.com/M4ZALix.jpeg',ARRAY['https://www.youtube.com/watch?v=CHAbHz8iYHc','https://i.imgur.com/yVcIeBk.jpeg','https://i.imgur.com/at0vpg0.jpeg']::text[],true,NULL,true,83),
('web-446e48d0d5ba1465f02eacb1','Decision Wheel','使用兼具趣味与实用性的多功能**随机选择器**，快速、公平地做决定。

即时生成随机数、抽取选项，或转动转盘选出获胜者。

## ✨ 主要功能
- 即时生成随机数  
- 从列表中随机选择选项  
- 转动转盘选出获胜者  
- 选择过程公平、不偏不倚  
- 界面简单，支持交互操作  

## 🚀 推荐理由
*适合游戏、抽奖和辅助决策。*  

交给随机结果决定，保留惊喜与趣味。','https://random-wheel-two.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/4SnLMH5.jpeg','https://i.imgur.com/GtEwAHq.jpeg',ARRAY['https://i.imgur.com/lehUave.jpeg']::text[],true,NULL,true,84),
('web-095722c240aa2f7151b9e32b','Currency Converter','使用快速可靠的**货币换算器**，即时进行准确的全球货币换算。

获取最新数值，轻松切换不同货币。

## ✨ 主要功能
- 在多种货币间换算  
- 实时更新汇率  
- 支持主要货币及世界各地货币  
- 计算快速准确  
- 界面简洁易用  

## 🚀 推荐理由
*适合旅行、商务和日常换算。*  

掌握最新汇率，更有把握地换算货币。','https://currency-converter-app.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/uxS8Efz.jpeg','https://i.imgur.com/jLSPBev.jpeg',ARRAY['https://i.imgur.com/uf5GspO.jpeg']::text[],true,NULL,true,85),
('web-e4deabc65215f3b6efcae086','Unit Converter','使用适合日常与专业用途的多功能**单位换算器**，轻松换算计量单位。

快速切换不同单位，准确处理多种类别的换算。

## ✨ 主要功能
- 换算长度、重量、温度、体积、面积和时间  
- 支持多种单位制  
- 计算快速准确  
- 轻松切换不同类别  
- 界面简洁易用  

## 🚀 推荐理由
*适合日常事务与工作中的快速换算。*  

即时获得精确结果，操作省心。','https://unit-converter-puce.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/ry5kwIW.jpeg','https://i.imgur.com/wi4OUSI.jpeg',ARRAY['https://i.imgur.com/TICKk9P.jpeg']::text[],true,NULL,true,86),
('web-a3cc31d9ec15c3d5a640e721','Translator','使用快速可靠的**翻译应用**，即时翻译文字，让沟通顺畅无阻。

打破语言障碍，轻松理解多种语言的内容。

## ✨ 主要功能
- 在多种语言间翻译文字  
- 翻译快速准确  
- 支持常用语言及世界各地语言  
- 简单输入，即时获取结果  
- 界面简洁易用  

## 🚀 推荐理由
*适合旅行、学习和日常交流。*  

轻松跨越语言差异，理解彼此、畅快沟通。','https://translate-app-dl.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/WFJsOE2.jpeg','https://i.imgur.com/OyZpKj6.jpeg',ARRAY['https://i.imgur.com/XQg2rCB.jpeg']::text[],true,NULL,true,87),
('web-f5fce13943dd9dff198c0646','Weather','使用可靠的**天气应用**，掌握准确预报，为每日安排提供参考。

集中查看当前天气、未来预报及重要的日照时刻。

## ✨ 主要功能
- 查看每日和每周天气报告  
- 获取实时温度与天气状况  
- 查看日出和日落时间  
- 预报未来几天的天气  
- 界面简洁，易于阅读  

## 🚀 推荐理由
*适合规划一天的活动，提前做好准备。*  

了解天气变化，提前应对。','https://weather-app-tawny-zeta-38.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/P3eGvtD.jpeg','https://i.imgur.com/3z0TqBr.jpeg',ARRAY['https://i.imgur.com/aJMA3mG.jpeg']::text[],true,NULL,true,88),
('web-691c00e43097bb0247a04c9e','Horoscope','通过个性化**星座运势**体验，探索星象预示的安排。

轻松查看过去、当前与即将到来的运势解读，以预测和提示作为每日参考。

## ✨ 主要功能
- 阅读昨天、今天和明天的星座运势  
- 为所有星座提供每日解读  
- 在不同日期间便捷切换  
- 预测清晰简明  
- 界面简洁，富有吸引力  

## 🚀 推荐理由
*适合寻找每日参考，满足好奇心。*  

关注自己的星座，看看未来有何安排。','https://horoscope-app-ten.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/QO2lDTR.jpeg','https://i.imgur.com/EHqItoh.jpeg',ARRAY['https://i.imgur.com/7dPpOcl.jpeg']::text[],true,NULL,true,89),
('web-fc82552a321b2391ef3f37f5','AQI Map','通过动态地球仪上的交互式**空气质量指数地图**，实时探索全球空气质量。

直观呈现世界各地的污染水平，一眼了解环境状况。

## ✨ 主要功能
- 交互式地球仪展示全球空气质量指数  
- 实时可视化 AQI 数据  
- 以颜色区分污染等级，便于理解  
- 缩放并探索不同地区  
- 界面流畅，富有吸引力  

## 🚀 推荐理由
*适合跟踪空气质量、增强环境意识。*  

即时查看全球空气质量，掌握最新情况。','https://world-map-black.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/tUt3aIw.jpeg','https://i.imgur.com/MyJD1xN.jpeg',ARRAY['https://i.imgur.com/y8JzgVj.jpeg']::text[],true,NULL,true,90),
('web-6b6ce95cc79e16d99317a2c4','Hydration Tracker','使用监测每日饮水量的智能**饮水追踪器**，坚持健康习惯。

轻松设置目标、跟踪进度，养成更好的补水习惯。

## ✨ 主要功能
- 记录每日饮水量  
- 设置和自定义饮水目标  
- 接收喝水提醒  
- 随时查看当天进度  
- 界面简洁易用  

## 🚀 推荐理由
*适合保持健康的日常生活习惯。*  

补足水分，保持专注，每天拥有好状态。','https://hydration-tracker.vercel.app/',true,true,false,ARRAY['utility']::text[],'https://i.imgur.com/r8NG9mv.jpeg','https://i.imgur.com/uWfpf7M.jpeg',ARRAY['https://i.imgur.com/kGztV0n.jpeg']::text[],true,NULL,true,91),
('web-0b3cd7084667d8dc0a7b00d5','Rocket Goal','在融合驾驶与竞技玩法的刺激**汽车足球游戏**中，体验高速对抗。

精准发挥技巧，在快节奏比赛中进球、施展特技并与对手较量。

## ✨ 主要功能
- 将汽车驾驶与足球玩法独特结合  
- 快节奏竞技比赛  
- 施展空中动作、翻转与高阶技巧  
- 多人模式，支持团队合作  
- 流畅且动作丰富的体验  

## 🚀 推荐理由
*适合竞技玩家和体育游戏爱好者。*  

在令人热血沸腾的赛场上驾驶、跳跃、进球，赢得胜利。','https://rocketgoal.io/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/KM0VGRk.jpeg','https://i.imgur.com/JN8ee0V.jpeg',ARRAY['https://www.youtube.com/watch?v=Lui6ekga1Pc','https://i.imgur.com/nqW2a5f.jpeg','https://i.imgur.com/yNm7EBc.jpeg']::text[],true,NULL,true,92),
('web-18115cd875b3b795a920e2bd','Among Us','在充满悬念与策略的刺激**社交推理游戏**中，与朋友协作，或用伪装迷惑他们。

完成任务、找出冒名顶替者，或悄悄淘汰其他人而不被发现。

## ✨ 主要功能
- 结合团队合作与欺骗的多人玩法  
- 作为船员完成任务以获胜  
- 扮演冒名顶替者，破坏他人行动  
- 紧急会议与投票系统  
- 机制简单，却引人入胜  

## 🚀 推荐理由
*适合与朋友同玩，检验自己的直觉。*  

保持怀疑，凭智慧战胜所有人。','https://buckshotroulettee.github.io/game/among-us/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/5C8xD43.jpeg','https://i.imgur.com/nmpHtFq.jpeg',ARRAY['https://www.youtube.com/watch?v=0YKjFoGxbec','https://i.imgur.com/RAlYdgu.jpeg','https://i.imgur.com/22OjBi0.jpeg']::text[],true,NULL,true,93),
('web-fe12abeefbc96a1844a35a5b','Fall Beans','加入色彩鲜明、充满搞笑挑战的**派对大逃杀游戏**，享受混乱中的欢乐。

与其他玩家穿越障碍赛道、小游戏和意外状况，争取成为最后的胜者。

## ✨ 主要功能
- 结合趣味小游戏的多人大逃杀  
- 富有挑战的障碍赛道与回合  
- 明亮活泼的画面  
- 在快节奏比赛中与其他玩家竞争  
- 操作简单，玩法引人入胜  

## 🚀 推荐理由
*适合休闲娱乐，感受混乱竞技的乐趣。*  

闪躲、跳跃，跌跌撞撞冲向胜利，尽享热闹有趣的体验。','https://html-classic.itch.zone/html/7581269/HTML5/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/G3TUuyB.jpeg','https://i.imgur.com/DNz60PE.jpeg',ARRAY['https://www.youtube.com/watch?v=HwJBFWeehhk','https://i.imgur.com/tz09To4.jpeg','https://i.imgur.com/4s7TD2P.jpeg']::text[],true,NULL,true,94),
('web-6d16d4805c31fafbbe5a99c1','Granny','在紧张的**恐怖逃脱游戏**中熬过夜晚，任何声音都可能暴露你的位置。

潜行穿过黑暗的房屋、解开谜题，寻找出口并避免被抓住。

## ✨ 主要功能
- 以潜行为核心的生存玩法  
- 解开谜题，打开逃生通路  
- 避免被发现，保持安静  
- 多种路线和策略  
- 紧张、悬疑的氛围  

## 🚀 推荐理由
*适合恐怖与惊悚游戏爱好者。*  

保持安静，迅速思考，趁一切还来得及逃出去。','https://badparentingame.io/play/granny/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/LJryWwL.jpeg','https://i.imgur.com/0bnLLSz.jpeg',ARRAY['https://www.youtube.com/watch?v=4rsXOjQshJs','https://i.imgur.com/FTFhxHI.jpeg','https://i.imgur.com/sVPNsSp.jpeg']::text[],true,NULL,true,95),
('web-42c450263daa3ef5a4c064b7','Traffic Rider','在刺激的**摩托车竞速游戏**中，坐上驾驶座，驰骋公路。

以快节奏的第一人称体验，在高速公路上疾驰、避让车流，挑战极限。

## ✨ 主要功能
- 第一人称摩托车驾驶体验  
- 无尽高速公路竞速玩法  
- 超越车流，赚取奖励  
- 多款摩托车可解锁和升级  
- 操控流畅，代入感强  

## 🚀 推荐理由
*适合速度爱好者和竞速迷。*  

高速驰骋，大胆冒险，称霸公路。','https://azgames.io/game/traffic-rider/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/lr1be3h.jpeg','https://i.imgur.com/6AIOOe8.jpeg',ARRAY['https://www.youtube.com/watch?v=0FimuzxUiQY','https://i.imgur.com/2Qnd4sd.jpeg','https://i.imgur.com/T8bXOYM.jpeg']::text[],true,NULL,true,96),
('web-a74dbe6b0e7a9d10cfa8d82d','Fortzone','投入紧张的**大逃杀射击游戏**，在快节奏战斗与策略较量中争取生存。

探索地图、收集资源，击败并熬过对手，成为最后的幸存者。

## ✨ 主要功能
- 结合生存机制的大逃杀玩法  
- 在动态地图上探索和搜集战利品  
- 快节奏战斗与射击机制  
- 注重策略与站位  
- 多人动作竞技比赛  

## 🚀 推荐理由
*适合动作与生存游戏爱好者。*  

整装待发，保持警觉，一路奋战赢得胜利。','https://game.fortzone.games/fortzone/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/ijVEhz3.jpeg','https://i.imgur.com/YbPKs3V.jpeg',ARRAY['https://i.imgur.com/kapBb5z.jpeg','https://i.imgur.com/AJkMPeH.jpeg','https://i.imgur.com/XyyOJNB.jpeg']::text[],true,NULL,true,97),
('web-b4907e94ca62e38c5333681b','Traffic Rally','在精彩的**车流竞速游戏**中，高速穿越繁忙公路。

躲避车辆、磨练驾驶技巧，在快节奏的高速公路挑战中突破极限。

## ✨ 主要功能
- 紧张刺激的车流竞速玩法  
- 穿行拥挤道路  
- 操控流畅，响应灵敏  
- 多款车辆可供解锁  
- 关卡富有挑战，吸引人持续游玩  

## 🚀 推荐理由
*适合喜爱高速驾驶和敏捷反应的玩家。*  

飞驰穿越车流，证明你的竞速实力。','https://game.azgame.io/traffic-rally/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/7TrqkkM.jpeg','https://i.imgur.com/7nxERAC.jpeg',ARRAY['https://i.imgur.com/AVmDhnz.jpeg','https://i.imgur.com/We6ktlh.jpeg']::text[],true,NULL,true,98),
('web-fc4df9ba4cbfbd90820139e7','Commando Force 2','踏入动作丰富的**射击游戏**战场，迎接激烈战斗与反应速度的考验。

接受任务、消灭敌人，在紧张场景中证明自己的实力。

## ✨ 主要功能
- 快节奏射击玩法  
- 多种任务与目标  
- 丰富武器和战斗风格  
- 富有挑战的敌方遭遇战  
- 操控流畅，响应灵敏  

## 🚀 推荐理由
*适合动作与战斗游戏爱好者。*  

整装待发，保持警觉，征服每一项任务。','https://html5.gamedistribution.com/rvvASMiM/7d0574417a0d4c158b4d6e381f1c4a3e/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/Rfkre8f.jpeg','https://i.imgur.com/ndI8b4C.jpeg',ARRAY['https://www.youtube.com/watch?v=UuDLqCBEmj8','https://i.imgur.com/MqGi6MY.jpeg','https://i.imgur.com/lteFp2r.jpeg']::text[],true,NULL,true,99),
('web-c6bd4e2a2558f31278f51259','GT Traffic Racer','在兼顾刺激与精准操控的**车流竞速游戏**中，体验高速飞驰的快感。

穿越繁忙高速公路，避免碰撞，将驾驶技巧推向极限。

## ✨ 主要功能
- 快节奏高速公路竞速玩法  
- 躲避车流，赢得奖励  
- 多款汽车可解锁和升级  
- 操控流畅，响应灵敏  
- 提供无尽模式及富有挑战的竞速模式  

## 🚀 推荐理由
*适合速度爱好者和竞速迷。*  

高速驾驶，大胆冒险，主宰公路。','https://html5.gamedistribution.com/rvvASMiM/cecfade6d8ef4fb7a4b1924452da4204/index.html?gd_zone_config=eyJwYXJlbnRVUkwiOiJodHRwczovL2h0bWw1LmdhbWVkaXN0cmlidXRpb24uY29tL2NlY2ZhZGU2ZDhlZjRmYjdhNGIxOTI0NDUyZGE0MjA0LyIsInBhcmVudERvbWFpbiI6Imh0bWw1LmdhbWVkaXN0cmlidXRpb24uY29tIiwidG9wRG9tYWluIjoiaHRtbDUuZ2FtZWRpc3RyaWJ1dGlvbi5jb20iLCJoYXNJbXByZXNzaW9uIjp0cnVlLCJsb2FkZXJFbmFibGVkIjp0cnVlLCJob3N0IjoiaHRtbDUuZ2FtZWRpc3RyaWJ1dGlvbi5jb20iLCJ2ZXJzaW9uIjoiMS41LjE4In0%253D',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/TjrlTLj.jpeg','https://i.imgur.com/cQwa82T.jpeg',ARRAY['https://i.imgur.com/krxDwmW.jpeg','https://i.imgur.com/Z0VWPNv.jpeg']::text[],true,NULL,true,100),
('web-7fd81019a9355880368f0bf7','Stickman Dragon Fight','在以激烈动漫战斗为灵感、动作丰富的**火柴人格斗游戏**中，释放强力攻击。

操控战士，施展特殊招式，在快节奏战斗中击败敌人。

## ✨ 主要功能
- 动感十足的火柴人格斗玩法  
- 施展强力连招与特殊攻击  
- 多种角色和能力  
- 富有挑战的敌人战斗  
- 动画流畅，表现生动  

## 🚀 推荐理由
*适合格斗与动作游戏爱好者。*  

提升力量，全力战斗，征服每场对决。','https://h5.ant.games/game-assets/17181010411909/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/FhWQukI.jpeg','https://i.imgur.com/UM7s04d.jpeg',ARRAY['https://i.imgur.com/0wPA5ei.jpeg','https://i.imgur.com/GbvNjDE.jpeg','https://i.imgur.com/BC0gIR2.jpeg']::text[],true,NULL,true,101),
('web-6dee23f7f00cf26b794e467e','DTA 6','沉浸于充满自由与探索乐趣的开放世界，体验生动的**动作冒险游戏**。

完成任务、探索城市，在充满机遇的世界中塑造自己的旅程。

## ✨ 主要功能
- 高自由度的开放世界玩法  
- 剧情驱动的任务与活动  
- 探索细致、鲜活的环境  
- 驾驶载具，与世界互动  
- 玩法引人入胜，拥有无限可能  

## 🚀 推荐理由
*适合开放世界与动作游戏爱好者。*  

开辟自己的道路，体验不受拘束的世界。','https://cdn2.unblocked-games-free.com/games/3938/g2SpKqr4HGOjUQzn/285639/keqtfmn01j5v773e5cw2i8shyxdozu55/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/1bSTT0P.jpeg','https://i.imgur.com/Sxe2P5t.jpeg',ARRAY['https://i.imgur.com/MFzsBVi.jpeg','https://i.imgur.com/x2zuBwh.jpeg','https://i.imgur.com/8N5AEM5.jpeg']::text[],true,NULL,true,102),
('web-be001e8f42269b19c40569b6','Squid Game','在以高风险竞赛为灵感的刺激**生存游戏**中，挺过紧张挑战。

参加一系列致命小游戏，只有最聪明、反应最快的玩家才能过关。

## ✨ 主要功能
- 多款富有挑战的小游戏  
- 以生存为核心的玩法机制  
- 考验反应、时机把握与策略  
- 每轮难度逐渐提升  
- 引人入胜、充满悬念的体验  

## 🚀 推荐理由
*适合竞技与生存游戏爱好者。*  

保持警觉，聪明应对，挺过每次挑战。','https://lagged.com/api/play2/real-squid-game-online/#goog_fullscreen_ad',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/pFgRnLL.jpeg','https://i.imgur.com/sLtyrIE.jpeg',ARRAY['https://i.imgur.com/M3N9utr.jpeg','https://i.imgur.com/nduHrzA.jpeg','https://i.imgur.com/fl4RGuE.jpeg']::text[],true,NULL,true,103),
('web-0b8bd20f0212c26837e78d97','Super Liquid Soccer','走上球场，在兼具趣味与竞技性的精彩**足球游戏**中享受快节奏对抗。

操控球队、攻入球门，在流畅玩法中感受比赛的激情。

## ✨ 主要功能
- 兼具真实感与街机风格的足球玩法  
- 操控球员，执行战术动作  
- 参加比赛与锦标赛  
- 操控流畅，响应灵敏  
- 生动、引人入胜的玩法  

## 🚀 推荐理由
*适合足球迷和竞技玩家。*  

踢出自己的风格，攻入精彩进球，争取每场胜利。','https://h5.ant.games/g/super-liquid-soccer/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/ShNQfo3.jpeg','https://i.imgur.com/DhBFR81.jpeg',ARRAY['https://i.imgur.com/RPP7Zjj.jpeg','https://i.imgur.com/pKsTGlw.jpeg','https://i.imgur.com/sTHjQHu.jpeg']::text[],true,NULL,true,104),
('web-cfedfe71b13b05d7b3793852','ArmedForces IO','在现代战斗环境的快节奏**多人第一人称射击游戏**中，投入激烈战斗。

与真人玩家对抗、选择装备配置，凭技巧与策略主宰战场。

## ✨ 主要功能
- 多人第一人称射击玩法  
- 团队对战、自由混战和夺旗等多种模式 :contentReference[oaicite:0]{index=0}  
- 丰富武器与可自定义的装备配置 :contentReference[oaicite:1]{index=1}  
- 大型地图，注重战术的玩法  
- 操控流畅，射击机制真实  

## 🚀 推荐理由
*适合在线射击与竞技玩法爱好者。*  

组队出击、精准瞄准，在每场比赛中证明实力。','https://h5.ant.games/game-assets/17509912713178/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/2QSB4BD.jpeg','https://i.imgur.com/LvlrjwF.jpeg',ARRAY['https://i.imgur.com/InyL6ot.jpeg','https://i.imgur.com/7tABEKZ.jpeg']::text[],true,NULL,true,105),
('web-b724774bd018de19ec7714e1','Slope 3','在动态三维斜坡上的快节奏**无尽跑酷游戏**中，将反应能力推向极限。

控制高速滚动的小球、躲避障碍，在不断加速的环境中尽可能坚持更久。

## ✨ 主要功能
- 高速无尽玩法，难度持续提升  
- 穿越霓虹三维斜坡，应对急转弯和障碍  
- 简单的左右操作，便于快速反应  
- 随机生成赛道，每次都有独特体验  
- 以刷新高分为目标，玩法令人着迷  

## 🚀 推荐理由
*适合短时高强度游玩和反应训练。*  

保持专注，迅速反应，看看不掉落能坚持多远。','https://h5.ant.games/game-assets/17270664882344/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/C4CtmMy.jpeg','https://i.imgur.com/lw0tgF6.jpeg',ARRAY['https://youtu.be/DVH33NpwJEc?si=OcIV4jirMMera7Kp','https://i.imgur.com/rImOGnD.jpeg','https://i.imgur.com/gxRvzvW.jpeg']::text[],true,NULL,true,106),
('web-e762d0e79c3fc56a5a145c0b','Ping Pong Go!','在考验敏捷反应、玩法有趣的动感**乒乓球游戏**中，享受快速刺激的回合。

精准击球、战胜对手，随时感受乒乓球的乐趣。

## ✨ 主要功能
- 玩法流畅，响应灵敏  
- 精准控制击球与时机  
- 挑战电脑对手，提升技巧  
- 快节奏比赛，难度不断提升  
- 操作简单直观  

## 🚀 推荐理由
*适合快速比赛，体验技巧竞技的乐趣。*  

迅速反应，巧妙应对，主宰球台。','https://h5.ant.games/game-assets/17314991042776/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/BjfapTC.jpeg','https://i.imgur.com/sNFDO0U.jpeg',ARRAY['https://i.imgur.com/5DMvD5p.jpeg','https://i.imgur.com/vGqfUbB.jpeg']::text[],true,NULL,true,107),
('web-1c29413e0f964f6b5a126d74','Head Soccer','加入有趣、快节奏的比赛，在这款搞怪**足球游戏**中操控大头角色，施展夸张动作。

在刺激的一对一对决中，使用强力射门和独特能力攻入球门。

## ✨ 主要功能
- 机制有趣的街机风格足球玩法  
- 操作简单的一对一比赛  
- 使用特殊能力和独特招式  
- 多种角色，各具不同能力  
- 快速、有趣的比赛  

## 🚀 推荐理由
*适合休闲娱乐与竞技游玩。*  

攻入不可思议的进球，享受球场上不间断的精彩对抗。','https://h5.ant.games/game-assets/17587089573318/index.html',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/DSwmCPI.jpeg','https://i.imgur.com/vP2FBIR.jpeg',ARRAY['https://i.imgur.com/POk72wQ.jpeg','https://i.imgur.com/t2a7Idc.jpeg']::text[],true,NULL,true,108),
('web-c1c6ef6007966db8fb920b67','Temple Run 2','在充满障碍与冒险、动作丰富的**无尽跑酷游戏**中奔跑、跳跃、逃离追捕。

穿过危险道路，躲开陷阱，在被追赶时收集奖励。

## ✨ 主要功能
- 快节奏无尽奔跑玩法  
- 躲避障碍，避开危险  
- 收集金币与强化道具  
- 多种环境与挑战  
- 操控流畅，响应灵敏  

## 🚀 推荐理由
*适合短时游玩，体验令人着迷的跑酷乐趣。*  

不断奔跑，迅速反应，刷新自己的最高分。','https://templerungames.github.io/file/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/wn143LJ.jpeg','https://i.imgur.com/6btt2Ns.jpeg',ARRAY['https://www.youtube.com/watch?v=qPMIQobB3ZM','https://i.imgur.com/EN7eLMz.jpeg','https://i.imgur.com/Zj1gb20.jpeg']::text[],true,NULL,true,109),
('web-f6a50b39f7a4f6af9051c8f1','8 Ball Pool','在流畅、引人入胜的**台球游戏**中，体验经典桌球与竞技乐趣。

仔细瞄准、控制击球，抢在对手之前将自己的球全部击入袋中。

## ✨ 主要功能
- 真实的八球台球玩法  
- 精准瞄准与击球控制  
- 对战电脑或挑战其他玩家  
- 流畅的物理效果与球体运动  
- 操作简单直观  

## 🚀 推荐理由
*适合休闲比赛与技巧竞技。*  

找准击球路线，保持专注，清台获胜。','https://77pen.github.io/p8/8-ball-pool/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/iOWelz5.jpeg','https://i.imgur.com/PgPhUuN.jpeg',ARRAY['https://i.imgur.com/77CyE2i.jpeg','https://i.imgur.com/qO3QYdb.jpeg']::text[],true,NULL,true,110),
('web-3657c783516e24fb1c9fcfb3','Dreadhear Parkour','在考验快速反应、富有挑战的**跑酷平台游戏**中，检验敏捷与精准操作能力。

跳跃、攀爬，穿过棘手障碍，逐渐掌握移动技巧。

## ✨ 主要功能
- 跑酷风格的平台跳跃玩法  
- 精准跳跃，越过障碍  
- 难度逐步提高，关卡富有挑战  
- 操控流畅，响应灵敏  
- 依靠技巧逐步推进  

## 🚀 推荐理由
*适合喜欢移动挑战和精准操作的玩家。*  

保持敏锐，把握动作时机，征服每处障碍。','https://77pen.github.io/p7/dreadhead-parkour/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/XQO3BOa.jpeg','https://i.imgur.com/mYZCRcH.jpeg',ARRAY['https://i.imgur.com/PdbJIac.jpeg','https://i.imgur.com/k1yD1jR.jpeg','https://i.imgur.com/JTJMqj1.jpeg']::text[],true,NULL,true,111),
('web-7cfb151fbc188c88040b00a7','Red Ball 4','在有趣、充满冒险的**平台游戏**中，操控勇敢的红球，滚动前进、完成使命。

跳跃、弹跳、击败敌人，穿越富有挑战的关卡。

## ✨ 主要功能
- 经典横向卷轴平台玩法  
- 解开谜题，克服障碍  
- 击败敌人与首领  
- 多个关卡，难度逐渐提升  
- 操作简单流畅  

## 🚀 推荐理由
*适合休闲娱乐和冒险爱好者。*  

向前滚动，保持警觉，力挽狂澜。','https://77pen.github.io/p9/red-ball-4/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/DCcPHmN.jpeg','https://i.imgur.com/kVlXFqU.jpeg',ARRAY['https://i.imgur.com/NbMWH22.jpeg','https://i.imgur.com/NbMWH22.jpeg','https://i.imgur.com/E5lC7R7.jpeg']::text[],true,NULL,true,112),
('web-8270e59bd9e18240bae4f9d0','Angry Birds Slingshot','加入有趣、令人着迷的**物理解谜游戏**，每次发射都至关重要。

利用弹弓发射小鸟，以精准操作和策略摧毁建筑、击败敌人。

## ✨ 主要功能
- 基于弹弓发射，采用真实物理效果  
- 瞄准并发射小鸟，破坏建筑结构  
- 小鸟各具独特能力，丰富策略选择  
- 关卡布局富有创意与挑战  
- 操作简单，机制引人入胜  

## 🚀 推荐理由
*适合解谜爱好者和休闲玩家。*  

巧妙瞄准、精准发射，让目标轰然倒塌。','https://77pen.github.io/p77/angrybirdsslingshotfrenzy-alpha/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/g7z7JU3.jpeg','https://i.imgur.com/4wpvTZa.jpeg',ARRAY['https://www.youtube.com/watch?v=2BU5UdPtmQQ','https://i.imgur.com/HhsDu5I.jpeg','https://i.imgur.com/1KUYd6U.jpeg']::text[],true,NULL,true,113),
('web-9bf8caf44fdcd36fa5d7f27b','Five Nights at Freddy''s','在令人胆寒的**恐怖生存游戏**中熬过长夜，每一秒都至关重要。

神秘的机械玩偶开始活动，监视摄像头、管理有限资源，并时刻保持警觉。

## ✨ 主要功能
- 资源有限的紧张生存玩法  
- 通过安防摄像头追踪动静  
- 策略性地使用电力与防御手段  
- 每晚难度逐步提高  
- 黑暗、沉浸式的氛围  

## 🚀 推荐理由
*适合恐怖与悬疑爱好者。*  

保持冷静，仔细观察，挺过这一夜。','https://run3.io/popgame/fnaf/fnaf1/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/JTJWCu3.jpeg','https://i.imgur.com/rpTCJdk.jpeg',ARRAY['https://www.youtube.com/watch?v=RP4UTOek0-Y','https://i.imgur.com/Jw59GYm.jpeg','https://i.imgur.com/TbPz2ea.jpeg']::text[],true,NULL,true,114),
('web-c8fe83a08cc1f725e9aad0f3','InOrbit','在悬浮太空场景的简约**街机游戏**中，考验时机把握与精准操作。

在旋转平台之间跳跃，留在轨道上，避免漂离到太空。

## ✨ 主要功能
- 单次轻触或点击即可操作  
- 在旋转平台之间跳跃  
- 难度逐步提升，考验时机判断  
- 设计简约，视觉清爽  
- 快节奏体验，令人乐在其中  

## 🚀 推荐理由
*适合短时游玩，考验快速反应。*  

精准把握跳跃时机，尽可能长久地留在轨道上。','https://cdn.primarygames.com/HTML5/InOrbit/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/fFVffwv.jpeg','https://i.imgur.com/bttlunE.jpeg',ARRAY['https://i.imgur.com/dhc4ytJ.jpeg','https://i.imgur.com/FugFsU3.jpeg']::text[],true,NULL,true,115),
('web-8f99bb134d27237ad99e965b','Venge IO','踏入快节奏**多人第一人称射击游戏**的战场，依靠敏捷反应和策略赢得胜利。

选择武器、掌握独特能力，在激烈的在线比赛中与其他玩家竞争。

## ✨ 主要功能
- 多人第一人称射击玩法  
- 多张地图与竞技模式  
- 解锁并使用强大能力  
- 丰富的武器与装备配置  
- 操控流畅，战斗动作丰富  

## 🚀 推荐理由
*适合喜欢在线竞技射击的玩家。*  

投入战斗，磨练瞄准技巧，主宰每场比赛。','https://venge.io/',true,true,false,ARRAY['game']::text[],'https://i.imgur.com/GyP2hPV.jpeg','https://i.imgur.com/cLIeyjR.jpeg',ARRAY['https://www.youtube.com/watch?v=ohOF2dr9F6M','https://i.imgur.com/3kvFtGr.jpeg','https://i.imgur.com/n3vYzPG.jpeg']::text[],true,NULL,true,116),
('web-28c6f3c6e1460a3132887cff','2048','2048小游戏','https://widget.itab.link/games/2048/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/tools-icon/2048.svg','',ARRAY[]::text[],true,'itab-mini-games',true,117),
('web-83f95c85cf423a26382ea4cf','恐龙快跑','Chrome浏览器内置的跑酷小游戏','https://widget.itab.link/games/dino/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/dino.webp','',ARRAY[]::text[],true,'itab-mini-games',true,118),
('web-851967d41d9919945109f69f','3D魔方','','https://widget.itab.link/games/cube/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/cube.webp','',ARRAY[]::text[],true,'itab-mini-games',true,119),
('web-6c1afdea85a1c2e392250df4','令人发疯的2020','','https://2020game.io/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/2020game.webp','',ARRAY[]::text[],true,'itab-mini-games',true,120),
('web-70ea6ec763e9f9c33608a4ec','3D小飞机','','https://widget.itab.link/games/3d-aircraft/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/3d-aircraft.webp','',ARRAY[]::text[],true,'itab-mini-games',true,121),
('web-b7673629aaaac7941ebb71ee','扫雷','','https://widget.itab.link/games/minesweeper/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/minesweeper.webp','',ARRAY[]::text[],true,'itab-mini-games',true,122),
('web-62b0aab175cbebde148ac7af','压扁 Flappy Bird','','https://widget.itab.link/games/flattenFlappybird/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/flattenFlappybird.webp','',ARRAY[]::text[],true,'itab-mini-games',true,123),
('web-b31ebdb3bf8edba266d07158','切积木','','https://widget.itab.link/games/cut/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/cut.webp','',ARRAY[]::text[],true,'itab-mini-games',true,124),
('web-2a4b682c3535616c25b90fb5','解题:数学游戏','','https://widget.itab.link/games/resolvemath/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/resolveAMG.webp','',ARRAY[]::text[],true,'itab-mini-games',true,125),
('web-99ee559b141ad712f1f3c137','数独','','https://widget.itab.link/games/shudu/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/sudoku.webp','',ARRAY[]::text[],true,'itab-mini-games',true,126),
('web-1d67fa6d0d5e28c44d5e76e6','色块消除','','https://widget.itab.link/games/trim-frvr/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/bloks.webp','',ARRAY[]::text[],true,'itab-mini-games',true,127),
('web-188decde54e6a77df2bbfbbc','圣诞老人过悬崖','','https://widget.itab.link/games/tangguo/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/tangguo.webp','',ARRAY[]::text[],true,'itab-mini-games',true,128),
('web-7aa38f53639eab70c486ee93','轮胎找汽车','','https://widget.itab.link/games/car-backwheel/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/car-backwheel.webp','',ARRAY[]::text[],true,'itab-mini-games',true,129),
('web-b8f0725fc0f86f9fc61e2916','网上冲浪','','https://widget.itab.link/games/surf/',true,true,false,ARRAY['game']::text[],'https://files.itab.link/itab/widget/games/surf.webp','',ARRAY[]::text[],true,'itab-mini-games',true,130);
COMMIT;
