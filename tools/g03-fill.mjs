// G03 / G04 intake → GATES.md 回填器。
//
// 读 records/G03_INTAKE.md，逐项校验格式，全部通过后回填 GATES.md 的 G03、
// G04 两行，并按规则判定 G04 采用哪一种公网访问方案。任何一项仍是 `___` 或
// 格式不符就整体拒绝，不写文件、不改状态。
//
// 一条边界：本工具只负责 G03 与 G04。P2-10 还需要在隔离主机上真做一次还原
// 演练并记实测 RPO/RTO，脚本不会因为表填齐就把它改成通过。
//
// 用法：
//   node tools/g03-fill.mjs --check   只校验，报告缺项
//   node tools/g03-fill.mjs           校验并回填
//   node tools/g03-fill.mjs --dry-run 校验并打印将要写入的行
import {readFileSync, writeFileSync, existsSync} from 'node:fs';

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

// `--intake` 存在是为了让验收能在临时副本上跑一遍判定，不必先填真实表。
const INTAKE = arg('intake', 'docs/platform-plan-v3/records/G03_INTAKE.md');
const GATES = 'docs/platform-plan-v3/records/GATES.md';
const BLANK = '___';

// 每项一条规则。`test` 收到的是去掉首尾空白的值；`hint` 是失败时给的说明。
const RULES = {
  'G03-01': {field: '数据盘容量', test: (v) => /^[1-9]\d{0,4}$/.test(v), hint: '正整数 GiB'},
  'G03-02': {field: '文件系统', test: (v) => /^(ext4|xfs|btrfs|zfs)$/.test(v), hint: 'ext4/xfs/btrfs/zfs'},
  'G03-03': {field: 'OS', test: (v) => v.length >= 4 && /\d/.test(v), hint: '含版本号的 PRETTY_NAME'},
  'G03-04': {field: '内核', test: (v) => /^\d+\.\d+(\.\d+)?/.test(v), hint: '形如 6.8.0-45-generic'},
  'G03-05': {field: 'PostgreSQL 版本', test: (v) => /^PostgreSQL \d+(\.\d+)?/i.test(v), hint: '形如 PostgreSQL 16.4'},
  'G03-06': {field: '已装服务', test: (v) => /postgres/i.test(v), hint: '逗号分隔且含 postgresql'},
  'G03-07': {field: '公网 IPv4', test: (v) => /^(\d{1,3}\.){3}\d{1,3}$/.test(v) && v.split('.').every((n) => Number(n) <= 255), hint: '合法 IPv4'},
  'G03-08': {field: '防火墙现状', test: (v) => /^(ufw|firewalld|iptables|nftables)\s*:/i.test(v), hint: '类型:5432 规则'},
  'G03-09': {field: '备份频率', test: (v) => v.split(/\s+/).length >= 5 && /^[\d*/,\-\s]+$/.test(v), hint: '5 段 cron'},
  'G03-10': {field: '保留策略', test: (v) => /^\d+\s*(份|天)$/.test(v), hint: 'N 份 或 N 天'},
  'G03-11': {field: '备份格式', test: (v) => /^(sql|dump|custom|tar|dir)$/i.test(v), hint: 'sql/dump/custom/tar/dir'},
  'G03-12': {field: '备份路径', test: (v) => v.startsWith('/') && v.length > 2, hint: '绝对路径，多个用分号分隔'},
  'G04-01': {field: '5432 是否对公网开放', test: (v) => /^(open|closed)$/i.test(v), hint: 'open 或 closed'},
  'G04-02': {field: '公网 IP 是否固定', test: (v) => /^(fixed|dynamic)$/i.test(v), hint: 'fixed 或 dynamic'},
  'G04-03': {field: '出站是否受限', test: (v) => /^(open|restricted)$/i.test(v), hint: 'open 或 restricted'},
};

// 每张表的列数。值里一旦出现竖线，Markdown 会把这一行切成更多段，值被静默
// 截断成前半截——所以列数不符本身就是一条错误，不能等到写入 GATES 才发现。
const EXPECTED_CELLS = (id) => (/^G03-0[1-8]$/.test(id) ? 8 : 7);

// 解析所有 `| ID | 字段 | 采集 | 值 | ...` 行。只认第一列是 RULES 键的行，所以
// 说明性表格不会被误读。
function readIntake(path) {
  const text = readFileSync(path, 'utf8');
  const values = new Map();
  const shape = new Map();
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((cell) => cell.trim());
    // cells[0] 是行首 `|` 前的空串
    const id = cells[1];
    if (!id || !(id in RULES)) continue;
    // 值列是第 4 列；多出来的列属于单位与判据
    values.set(id, cells[4] ?? '');
    if (cells.length !== EXPECTED_CELLS(id)) {
      shape.set(id, `列数 ${cells.length}，应为 ${EXPECTED_CELLS(id)}（值中可能含竖线）`);
    }
  }
  return {values, shape};
}

function validate(values, shape) {
  const missing = [];
  const invalid = [];
  for (const [id, rule] of Object.entries(RULES)) {
    if (shape.has(id)) {
      invalid.push({id, field: rule.field, value: values.get(id) ?? '', why: shape.get(id)});
      continue;
    }
    const raw = values.get(id);
    if (raw === undefined) {
      missing.push({id, field: rule.field, why: '表中缺少该行'});
      continue;
    }
    const value = raw.trim();
    if (!value || value === BLANK) {
      missing.push({id, field: rule.field, why: '未填'});
      continue;
    }
    // 值里含 `|` 会把 GATES.md 的表格切断，直接判为不合格。
    if (value.includes('|')) {
      invalid.push({id, field: rule.field, value, why: '值含竖线'});
      continue;
    }
    if (!rule.test(value)) {
      invalid.push({id, field: rule.field, value, why: rule.hint});
    }
  }
  return {missing, invalid};
}

// G04 二选一。规则写在 intake 第 4 节，这里实现它。
function decideG04(v) {
  const exposed = v.get('G04-01').toLowerCase() === 'open';
  const fixed = v.get('G04-02').toLowerCase() === 'fixed';
  const egressRestricted = v.get('G04-03').toLowerCase() === 'restricted';

  if (egressRestricted) {
    return {
      plan: 'B',
      text: '方案 B：Workers VPC + Tunnel。出站受限，Tunnel 所需的放行规则需单独批准后添加',
      needsApproval: ['Tunnel 出站放行'],
    };
  }
  if (!exposed && fixed) {
    return {plan: 'A', text: '方案 A：Cloudflare IP 白名单 + TLS verify-full', needsApproval: []};
  }
  if (exposed && fixed) {
    return {
      plan: 'A',
      text: '方案 A：Cloudflare IP 白名单 + TLS verify-full。5432 当前对公网开放，收紧规则需单独批准',
      needsApproval: ['收紧 5432 规则'],
    };
  }
  return {plan: 'B', text: '方案 B：Workers VPC + Tunnel。公网 IP 不固定，白名单无法维持', needsApproval: []};
}

function g03Line(v) {
  const parts = [
    `磁盘 ${v.get('G03-01')} GiB（${v.get('G03-02')}）`,
    `OS ${v.get('G03-03')}`,
    `内核 ${v.get('G03-04')}`,
    `${v.get('G03-05').replace(/^PostgreSQL\s+/i, 'PostgreSQL ')}`,
    `公网 ${v.get('G03-07')}`,
    `防火墙 ${v.get('G03-08')}`,
    `服务 ${v.get('G03-06')}`,
    `备份 ${v.get('G03-09')} 保留 ${v.get('G03-10')} ${v.get('G03-11')}`,
    `路径 ${v.get('G03-12')}`,
  ];
  return `| G03 | HD-HL 磁盘容量/OS/已装服务/PG 版本/公网IP/防火墙/备份现状 | P0/P2 | confirmed | ${parts.join('；')}。**2026-11-27 实测回填**，采集自 [G03_INTAKE.md](G03_INTAKE.md) |`;
}

function g04Line(v, decision) {
  const approval = decision.needsApproval.length
    ? `；另有待批准项：${decision.needsApproval.join('、')}`
    : '';
  return `| G04 | Hyperdrive/VPC/Tunnel、TLS和数据库角色 | P0/P2/P13 | confirmed | 5432 对公网=${v.get('G04-01')}，公网 IP=${v.get('G04-02')}，出站=${v.get('G04-03')}。**选定 ${decision.text}**${approval}。5432 不对整个公网开放；未批准不改防火墙、不装隧道 |`;
}

function replaceGateRow(text, gateId, newRow) {
  const pattern = new RegExp(`^\\| ${gateId} \\|[^\\n]*$`, 'm');
  if (!pattern.test(text)) return {text, replaced: false};
  return {text: text.replace(pattern, newRow), replaced: true};
}

const {values, shape} = readIntake(INTAKE);
const {missing, invalid} = validate(values, shape);

if (missing.length || invalid.length) {
  console.log(JSON.stringify({
    status: 'blocked',
    filled: Object.keys(RULES).length - missing.length - invalid.length,
    total: Object.keys(RULES).length,
    missing: missing.map((m) => `${m.id} ${m.field}：${m.why}`),
    invalid: invalid.map((m) => `${m.id} ${m.field}「${m.value}」：${m.why}`),
    note: 'GATES.md 未改动；G03/G04 保持 deferred',
  }, null, 2));
  process.exit(1);
}

const decision = decideG04(values);
const g03 = g03Line(values);
const g04 = g04Line(values, decision);

if (has('dry-run') || has('check')) {
  console.log(JSON.stringify({
    status: 'ready',
    plan: decision.plan,
    decision: decision.text,
    needsApproval: decision.needsApproval,
    g03,
    g04,
    note: has('check') ? '仅校验，未写入' : '预演，未写入',
  }, null, 2));
  process.exit(0);
}

if (!existsSync(GATES)) {
  console.error(JSON.stringify({error: `${GATES} 不存在`}));
  process.exit(1);
}

let gates = readFileSync(GATES, 'utf8');
const a = replaceGateRow(gates, 'G03', g03);
const b = replaceGateRow(a.text, 'G04', g04);
if (!a.replaced || !b.replaced) {
  console.error(JSON.stringify({
    error: 'GATES.md 中未找到 G03 或 G04 行，文件结构已变化',
    g03: a.replaced, g04: b.replaced,
  }));
  process.exit(1);
}

writeFileSync(GATES, b.text, 'utf8');

console.log(JSON.stringify({
  status: 'applied',
  plan: decision.plan,
  decision: decision.text,
  needsApproval: decision.needsApproval,
  next: [
    'P2-10 仍需在隔离主机用网盘备份演练一次，记实测 RPO/RTO；本次回填不解锁它',
    'G07 需选定运行域并写入 examples/domains.json 的 runtimeDomain',
    'P3-11 随 G07',
    decision.needsApproval.length ? `G04 的待批准项：${decision.needsApproval.join('、')}` : 'G04 无需额外批准即可按选定方案实施',
  ],
}, null, 2));
