# Makers 发布包源码

本目录是 **EdgeOne Makers 免费版** 的本地配置和边缘函数源码，用来把审核过的 `web-public` 静态文件放到国内节点，并把需要回源的路径转发到 Cloudflare Worker。

- 不要在仓库根目录执行 `edgeone makers deploy` 或 `link`。整仓不是发布物，里面有 Worker 源码和本地运行时目录。
- 真正可上传的目录由 `tools/build-makers-package.mjs` 生成本地预发布包（默认 `artifacts/makers-publish/`），其中只包含 `public/`（来自 web-public，已排除超限文件）、`edge-functions/` 和 `edgeone.json`。
- 未经 Aco 批准，不要执行 `edgeone makers deploy`、`link`、创建项目或绑定域名。
- 官网 `site-public` 本分支未合并，先不管。

环境变量只写名字，不写值：

- `AITAB_ORIGIN_HOST`：Cloudflare Worker 回源主机名，当前是 `unknown` / 待确认，不要假定 `api.aitab.de` 已经可用。未配置或仍是 unknown 时，函数 fail-closed 返回 503。
- `AITAB_ORIGIN_SECRET`：写入请求头 `X-Aitab-Origin-Secret` 的密钥。长度需至少 32，与 Worker 侧 `ESA_ORIGIN_SECRET_CURRENT` / `ESA_ORIGIN_SECRET_PREVIOUS` 对应。值只放在 Makers 控制台环境变量里，不入库、不写进聊天。

说明文档见 `docs/cloud-drafts/makers/`。原有 ESA / OSS 草案保留，正式上线或量大后再考虑切回去。
