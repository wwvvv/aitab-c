# G03 / G04 回填表

版本：v3.0 · 编制日期：2026-11-27 · 状态：已回填（2026-11-27 SSH 只读实测）

本表是 G03（主机盘点）与 G04（公网访问方式）的唯一数据入口。填完运行 `node tools/g03-fill.mjs`，它校验每一项的格式、回填 `GATES.md`、判定 G04 的二选一，并重算 P2-10 / P3-11 / G07 / G14 的解除条件。

值列已于 2026-11-27 通过 SSH 只读采集填入，`node tools/g03-fill.mjs` 已回填 GATES.md 的 G03/G04。重新采集时把值换回 `___` 重跑即可。

## 1. 主机（G03）

命令在 HD-HL 上只读执行，见 [P0_BASELINE.md](P0_BASELINE.md) 第 9.1 节。

| ID | 字段 | 采集命令 | 值 | 单位 | 判据 |
|---|---|---|---|---|---|
| G03-01 | 数据盘容量 | `df -hT` | 98 | GiB | 正整数；写数据分区（PG 所在挂载点）而非根分区 |
| G03-02 | 文件系统 | `lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINT` | ext4 | - | `ext4`/`xfs`/`btrfs`/`zfs` 之一 |
| G03-03 | OS | `cat /etc/os-release` | Debian GNU/Linux 12 (bookworm) | - | `PRETTY_NAME` 原文，含版本号 |
| G03-04 | 内核 | `uname -r` | 6.1.0-52-amd64 | - | 形如 `6.8.0-45-generic` |
| G03-05 | PostgreSQL 版本 | `psql --version` | PostgreSQL 18.6 | - | 形如 `PostgreSQL 16.4` |
| G03-06 | 已装服务 | `systemctl list-units --type=service --state=running` | postgresql(容器), docker, 1panel-core, openresty(容器), redis(容器), mysql(容器), ssh, cloudflared, cron | - | 服务名逗号分隔，含 `postgresql` |
| G03-07 | 公网 IPv4 | `curl -s https://api.ipify.org` | 199.47.242.116 | - | 合法 IPv4 |
| G03-08 | 防火墙现状 | `ufw status verbose` 或 `firewall-cmd --list-all` 或 `iptables -S` | iptables: INPUT policy ACCEPT；1PANEL_BASIC/BEFORE/AFTER 链已建但未挂载到 INPUT，实际不生效 | - | `类型:5432 规则` 形式 |

## 2. 公网条件（G04 判定依据）

| ID | 字段 | 采集方式 | 值 | 判据 |
|---|---|---|---|---|
| G04-01 | 5432 当前是否对公网开放 | 从本机外部 `nc -zv <公网IP> 5432` + G03-08 的规则 | closed | `open` 或 `closed` |
| G04-02 | 公网 IP 是否固定 | 三次间隔取样 `curl -s https://api.ipify.org` | fixed | `fixed` 或 `dynamic` |
| G04-03 | 出站是否受限 | 主机上 `curl -sS -o /dev/null -w '%{http_code}' https://api.cloudflare.com/client/v4/user` | open | `open` 或 `restricted` |

## 3. 备份现状（P0-11）

只记路径，不记凭据。

| ID | 字段 | 采集位置 | 值 | 判据 |
|---|---|---|---|---|
| G03-09 | 备份频率 | 1Panel 计划任务 cron 表达式 | 10 2 * * * | 5 段 cron，另记时区 |
| G03-10 | 保留策略 | 1Panel 计划任务保留设置 | 7 份 | `N 份` 或 `N 天` |
| G03-11 | 备份格式 | 1Panel 数据库备份设置 | sql | `sql`/`dump`/`custom`/`tar`/`dir` 之一 |
| G03-12 | 备份路径 | `ls -la /opt/1panel/backup` 与网盘目标目录 | /opt/1panel/backup/tmp (本地暂存，上传后清空); GoogleDrive 1panel-Backup/199.47.242.116/ | 绝对路径，分号分隔本地与远端 |

## 4. 回填后自动判定的结论

脚本按下列规则写 G04，不改写人工填的值：

| 条件 | G04 结论 |
|---|---|
| `G04-01=closed` 且 `G04-02=fixed` | 方案 A：Cloudflare IP 白名单 + TLS verify-full |
| `G04-01=open` 且 `G04-02=dynamic` | 方案 B：Workers VPC + Tunnel |
| `G04-01=open` 且 `G04-02=fixed` | 方案 A，且先收紧 5432 规则（需单独批准） |
| `G04-03=restricted` | 方案 B，Tunnel 出站受限时另需放行规则 |

## 5. 解除条件

| 项 | 当前 | 解除条件 |
|---|---|---|
| G03 | confirmed | 15 项全部非 `___` 并通过格式校验（2026-11-27 完成） |
| G04 | confirmed | G04-01=closed、G04-02=fixed、G04-03=open → 方案 A；实施前置 G04-P1/P2 需单独批准 |
| P2-10 | deferred | G03-09 至 G03-12 齐备后，用网盘备份在隔离主机演练并记实测 RPO/RTO |
| P3-11 | deferred | G07 满足（依赖 G03 回填后选定运行域） |
| G07 | deferred | 运行域已选定并写入 `examples/domains.json` 的 `runtimeDomain`，DNS 与证书记录可查 |
| G14 | pending | HD-HL 网盘备份演练完成后记实测值 |
