# DDLI 本地 PDF 引擎

独立实现；只写此目录。基线 `7ef9b84a2757ef7eee7f4805a121e96aa187d2e2` + 预存 dirty 工作区，未提交、部署、接 DB、读取秘密或修改原版 iTab。此包不包含 HTTP/UI/会员权限接线。

## 安装与 API

在此目录执行（不要在父级安装这些依赖）：

```powershell
npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
npm test
```

```js
import { convertPdf, operations, limits, PdfEngineError } from './engine.mjs';
const result = await convertPdf({
  operation: 'merge-pdf',
  files: [{ name: 'input.pdf', bytes: new Uint8Array(pdfBytes) }],
  signal: abortController.signal, // 可省略
  options: { ranges: ['1-3'] }, // 可省略，默认 {}
});
// result = { bytes: Uint8Array, filename: string, contentType: string }
// operations 是 Object.freeze(string[])，可用 includes；不是 Set。
```

只接收内存字节，不接收 URL、路径、文件流；name 必须为无斜杠、反斜杠、冒号及控制字符的 basename。名称不用于输出路径或 ZIP 条目。输入缓冲区复制后发送 Worker，不转移/清空调用方缓冲区。

## options 契约（2026-10-31 增量）

`convertPdf({ operation, files, signal, options = {} })`，返回仍为 `{bytes,filename,contentType}`。
options 经白名单校验、复制，通过 workerData 传入真实 Worker；Worker 再校验一次。不修改调用者的 options、ranges 或输入字节。

| 参数 | 仅允许的 operation | 含义 / 缺省 |
|---|---|---|
| pageRange | pdf-to-word / pdf-to-excel / pdf-to-ppt / pdf-to-images | 单页如 `2`、闭区间如 `1-3`；缺省全页 |
| splitRanges | split-pdf | 逗号分组如 `1-2,3-4,2`，按组序输出多页 `group-001.pdf` 等 ZIP；缺省仍逐页 `page-001.pdf` |
| ranges | merge-pdf | 与 files 等长的字符串数组，每文件一个范围，按文件及范围内页序合并；缺省所有文件全页 |
| imageFormat | pdf-to-images | `jpg` / `png`；真实 JPEG / PNG 编码，扩展名对应；缺省 png |
| dpi | pdf-to-images | 有限 number，72..300（含边界，允许小数）；缺省108，不自动改成 UI 的200 |

页码 **1-based**；`all` 和 `0-0` 均表示全页（亦可作为 merge 单文件范围或 split 单个分组）。
其他零值、倒置、越界、NaN、空串、空分组、小数页码、前导零、空白、单范围内的多个区间均拒绝，不自动裁切或纠正。
单范围最多32字符；splitRanges最多1024字符/50组；ranges必须为密集数组且与files等长。
options须为普通对象（允许null原型），不接受null、数组、字符串、Date、getter、未知键或symbol键。
已知参数跨功能、非法参数均为 `INVALID_INPUT`；未知operation仍为 `UNSUPPORTED_OPERATION`。
不接受password/layout/OCR等选项，不静默忽略。

单源 PDF 仍最多50页；merge按**选择后累计复制页数**限50（重复文件亦计数），不再用未选择的源页总和限制显式范围。
split按所有分组累计复制页数限50，重复/重叠页也计数；超出返回 `LIMIT_EXCEEDED`，不输出部分结果。
无options的原行为不变：全页、逐页split、全页merge、PNG108DPI。
图片ZIP及Excel工作表保留源页号（选择第2页得到 `page-002.jpg` / `Page 2`）；PPT只含选中页，仍使用PNG。

DPI控制请求scale=dpi/72，但大页降采样至 **400万像素且最长边4096**，最终宽高向下取整（最少1像素）；大页实际DPI可能低于请求值。
JPEG使用Canvas默认质量、白底；未新增质量参数。UI要200DPI时明确传 `{imageFormat:'jpg',dpi:200,pageRange:'2'}`。
本目录不修改component-handler；lead须把options从UI/外层workerData透传到此API，未知UI字段不能混入白名单。

## 已实现能力（静态 manifest 即 operations）

| operation | 输入 | 实际输出 |
|---|---|---|
| image-ocr | 1 个 PNG/JPEG/BMP | recognized.txt，UTF-8 中英文文字；不还原排版 |
| images-to-pdf | 1–20 个 PNG/JPEG，按 files 顺序 | converted.pdf，一图一页，保留长宽比 |
| pdf-to-images | 1 个 PDF | pages.zip，page-001.png 起，PDF.js 真正渲染 |
| merge-pdf | 1–20 个 PDF | converted.pdf，按文件及页顺序复制页面 |
| split-pdf | 1 个 PDF | pages.zip，page-001.pdf 起，一页一文件 |
| compress-pdf | 1 个 PDF | converted.pdf，pdf-lib 对象流重写；不保证变小，不做图像重采样 |
| pdf-to-word | 1 个有文字层的 PDF | converted.docx，按页分节、按 PDF.js content item 顺序导出文字 |
| pdf-to-excel | 同上 | converted.xlsx，每页一张工作表，Line/Text 两列 |
| pdf-to-ppt | 1 个 PDF | converted.pptx，每页实际渲染为 PNG，等比居中放入独立 16:9 幻灯片 |

MIME 分别为 application/pdf、application/zip，以及标准 OpenXML wordprocessingml.document / spreadsheetml.sheet / presentationml.presentation MIME（见实现）。

Word/PPT/Excel → PDF及其他未列出的 operation 返回 `UNSUPPORTED_OPERATION`，不在 manifest 中。无可提取文字时 Word/Excel 返回 `NO_EXTRACTABLE_TEXT`，不会生成假 OCR 成果。混合扫描/文字 PDF 的空页保留为空页/空表，不自动识别图片文字。

## 限制与错误

- 总输入 ≤15 MiB，最多20文件，单源 PDF 页数及累计复制输出页数 ≤50；单图最多1600万像素。
- 默认渲染 scale=1.5（108 DPI），大页降采样至不超过400万像素/最长边4096，白色背景。
- 输出及中间累积编码图像（PNG/JPEG）≤64 MiB。输出大小检查发生在内存生成后，不是流式背压。
- 每次调用独立 Worker，60秒超时；AbortSignal 可预取消/运行中取消。结束前终止 Worker，移除监听器和计时器。
- Worker JS old-space 限256 MiB；这**不等于进程总 RSS 或原生 Canvas 内存硬上限**，不提供不可信文件的 OS 级沙箱。调用端仍须限制并发、上传体积、速率，并提供请求断开 signal。
- 运行时不联网、不上传用户文档、不持久化用户字节；只读本包安装的字体/CMap/WASM。Worker stdout/stderr 被消费而不转发，错误不含原始文档/库堆栈。
- 不执行 PDF JavaScript；PDF.js `isEvalSupported:false`，无系统字体依赖。加密 PDF 拒绝，不接受密码。修改 PDF 不保证保留数字签名、交互表单、书签、嵌入附件等文档级特性。
- Office 文字转换不承诺版式、表格结构、多栏视觉阅读顺序或字体保真；仅保留提取器的内容顺序。PPT 是不可编辑的页面图片，不是文字重建。尚未用桌面 Office 做视觉打开验收。

所有对外错误为 `PdfEngineError extends Error`，字段 `{ name:'PdfEngineError', code:string, message:string }`，没有 details/status/cause。错误码：

`UNSUPPORTED_OPERATION`, `INVALID_INPUT`, `LIMIT_EXCEEDED`, `INVALID_IMAGE`, `INVALID_PDF`, `ENCRYPTED_PDF`, `NO_EXTRACTABLE_TEXT`, `ABORTED`, `TIMEOUT`, `ENGINE_FAILURE`, `CONVERSION_FAILED`。

接线方应保留 code 显示明确原因，不把失败包装成成功下载。认证、HTTP 状态映射和会员规则由 lead 所有，本目录不决定。

## Node 与平台边界

本机 Windows x64 Node **24.19.0** 和 **20.20.1** 执行同一真实输出测试；详见 `verification.json`。package engines 最低20.16来自固定 PDF.js 包声明，不代表所有20.x补丁均已测。没有使用要求 Node22+ 的最新 PDF.js 6.x。

这是 Node API / 无外部程序的引擎，但**不是全依赖纯 JavaScript**：真实页面渲染需要 `@napi-rs/canvas` 的平台原生 N-API addon（npm 分发 Skia 二进制）。不依赖 Python、浏览器、LibreOffice、OCR 或系统服务。安装时不要 omit optional，否则可能缺平台二进制。

Makers/Linux/无 Worker 或禁原生 addon 的运行时未验证；不能将 Windows 通过描述为云函数兼容。如果“纯 Node”要求零原生二进制，该完整渲染方案不符合此更严格定义。打包时须保留 worker.mjs、PDF.js legacy worker/字体/CMaps/WASM、Canvas 平台 addon，不能只复制 engine.mjs。

Canvas 固定为0.1.100以与 PDF.js 的 `^0.1.88` 同一安装版本，避免不同 N-API Canvas 对象混用。该兼容约束不可只看 semver 更新；需重跑嵌入 PNG/JPEG 的真实渲染用例。

## 依赖版本、许可证与来源

直接依赖精确版本，传递依赖与 integrity 固定在 package-lock.json；通过 npm 官方 registry 元数据和已安装 package.json 核对。以下为上游许可证，不是完整第三方材料审核。

| 包 | 版本 | 许可证 / 官方资料 |
|---|---|---|
| pdf-lib | 1.17.1 | MIT，https://pdf-lib.js.org/ |
| pdfjs-dist | 5.4.624 | Apache-2.0，https://mozilla.github.io/pdf.js/examples/ |
| @napi-rs/canvas | 0.1.100 | MIT，https://github.com/Brooooooklyn/canvas |
| docx | 9.15.0 | MIT，https://docx.js.org/ |
| exceljs | 4.4.0 | MIT，https://github.com/exceljs/exceljs |
| pptxgenjs | 4.0.1 | MIT，https://gitbrent.github.io/PptxGenJS/ |
| image-size | 2.0.2 | MIT，https://github.com/image-size/image-size |
| jszip | 3.10.1 | MIT OR GPL-3.0-or-later（本集成选MIT），https://stuk.github.io/jszip/ |

分发须保留上述及传递包的 LICENSE/NOTICE，Canvas 内嵌 Skia/字体等还有第三方 notices。npm 安装报告 exceljs 传递依赖 inflight/glob/rimraf/fstream/lodash.isequal/uuid 弃用；没有运行漏洞审计，不声明依赖无漏洞或完成发行许可证验收。

## 验证与历史失败

测试自产一/多页英文文字+红色矩形 PDF、PNG/JPEG，在内存中验证 PDF 页数与文字、PNG 解码后的颜色/文字像素、ZIP 条目、DOCX XML 文字顺序、ExcelJS 重开 XLSX 单元格、PPTX 幻灯片及真实图片。不是仅判断文件非空。还覆盖输入/页数/像素上限、错误格式、合成加密 trailer 拒绝、无文字、取消、超时。

超时测试是 **mock timer + 真实 Worker 终止**，不是持续60秒的压力测试；加密样本只验证拒绝入口，不是密码算法兼容测试。没有真实用户文件、DB、HTTP/UI、生产或外部平台测试。

最初8/13通过；并发安装导致锁文件不一致，已串行修复并干净 npm ci。随后修复 Windows PDF.js 资源路径末尾斜杠、Canvas 多版本混用、懒加载页树错误映射、pdf-lib ES5 Error 子类 instanceof 丢失。最终测试以 verification.json 为准，原始失败没有当作成功。Node20包首次下载 ECONNRESET，重试成功；验证程序只留在本目录忽略的 .compat 中。

已读取可用 skill catalog、agent-reach 网页路线、diagnosing-bugs、pdf/documents 技能；catalog 无名为 office/systematic-debugging 的技能，用上述匹配能力。此任务交付代码而非办公文档成品，测试样本只在内存生成，不引入技能的 Python/Office 外部程序路线。

### 本轮参数验证记录

旧16项测试保持，增加真实选页DOCX/XLSX文字、merge范围页序、split多页/重复分组、JPEG/PNG魔数和选页颜色/尺寸、PPT选页PNG一致性、108DPI默认、72/200/300DPI、4M/4096降采样、全参数跨operation拒绝、无效/越界范围和累计50/51页边界。
本轮先复跑旧16项通过；选页Word测试先红（旧实现忽略options），实现后绿；merge选页50测试先红（旧源总页数上限），修正为每源+选后累计限制。
中途完整测试27/28：负例误将split合法的 `1,2` 当作非法，修正测试后复验；不是隐藏转换错误。README首次更新遇到Python默认GBK解码失败，显式UTF-8后完成。
本轮Node24/Node20新运行、源摘要和日志见verification.json当前runs。旧test-node20.tap/test-node24.tap仅对应历史16项，不证明新增代码。
已按可用skill catalog读取匹配的实现/TDD/PDF技能；这是代码与内存夹具验证，不是PDF文档成品制作，不引入外部Office/Python转换路线。


## 图片OCR（2026-11-01）
image-ocr沿用同一Worker/AbortSignal/60秒上限，单图1600万像素、总输入15MiB，文字结果最多1MiB；空白识别明确NO_RECOGNIZED_TEXT，不生成假成功。运行时只读模型，不缓存或联网下载。Docker构建调用prepareOcrModels生成镜像内models目录，并核对精确锁定模型SHA256；请求只调用verifyOcrModels。缺失/漂移返回OCR_MODELS_UNAVAILABLE。运营配置DDLI_OCR_MODELS_DIR仅用于本地绝对目录测试，不是API用户参数。
独立模型/数据准备不改变用户文件不落盘约定。测试默认模型输出在D:\opt\ddlitab\artifacts\ocr-engine-test-models；Docker测试使用镜像已准备目录和只读合成图片，禁止把生成models目录手工放回宿主源码。依赖引擎9项并不代表网站开放9项，当前HTTP白名单尚未加入OCR；后续接线须按实际能力启用。
无网络只读Docker的32项引擎测试已通过（原28+OCR4），主服务305项通过。OCR识别会受字体与图像质量影响：首个默认字体样例将DDLI误读为DOLI，改用已核实字体的确定性样例通过；不能把固定样例正确率当真实图片100%准确。
