import fs from 'node:fs';
import path from 'node:path';
import {defaultRepoRoot, extractRunWorkerFirst, loadPolicyFromText} from './deploy-assets.mjs';

export {defaultRepoRoot};

export const DRAFT_DIR_REL = 'docs/cloud-drafts';
export const DISCLAIMER = '草案，不是云 API 请求';

const PLACEHOLDER_RE = /^(unknown|null|undefined|)$|\{\{[A-Z0-9_]+\}\}/i;
const FORBIDDEN_ID_KEYS = /(?:siteId|instanceId|zoneId|database_id|accountId|account_id|bucketName|^name$|assignedCname|websiteBucket|webBucket|publisherRoleRef|esaReadRoleRef)$/i;
const SECRET_VALUE_RE = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/;
const CORS_STAR_RE = /access-control-allow-origin\s*[:=]\s*\[?\s*['"]?\*|alloworigin['"]?\s*:\s*\[?\s*['"]?\*|cors\s*[:=]\s*\[?\s*['"]?\*/i;
const TRUST_FORWARDED_RE = /trust(?:Client)?(?:X)?Forwarded(?:Host|For|Proto|Headers)?\s*["']?\s*[:=]\s*true/i;
const CACHEABLE = /^(public|immutable|max-age|s-maxage|ttl|cache-everything|cacheable|shared-cache|public-immutable-long|manifest-cache-advice)/i;
const SAFE_CACHE = new Set(['bypass', 'no-store', 'no-cache', 'entry-no-cache']);

export function draftDir(repoRoot = defaultRepoRoot()) {
  return path.join(repoRoot, DRAFT_DIR_REL);
}

export function listDraftFiles(repoRoot = defaultRepoRoot()) {
  const dir = draftDir(repoRoot);
  return fs.readdirSync(dir)
    .filter((name) => /\.(json|jsonc|md)$/i.test(name))
    .map((name) => path.join(dir, name));
}

export function loadJsonDrafts(repoRoot = defaultRepoRoot()) {
  const dir = draftDir(repoRoot);
  const out = {};
  for (const name of fs.readdirSync(dir).filter((item) => item.endsWith('.json'))) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    out[name] = {name, text, data: JSON.parse(text)};
  }
  return out;
}

function walk(value, visit, trail = []) {
  visit(value, trail);
  if (Array.isArray(value)) value.forEach((item, index) => walk(item, visit, trail.concat(index)));
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) walk(child, visit, trail.concat(key));
  }
}

function pathOf(trail) {
  return trail.map(String).join('.');
}

function collectNeverCacheSpec(drafts) {
  const specs = [];
  for (const draft of Object.values(drafts)) {
    if (draft.data.neverCache) specs.push(draft.data.neverCache);
  }
  if (!specs.length) return null;
  const prefixes = new Set();
  const exact = new Set();
  for (const spec of specs) {
    for (const item of spec.prefixes || []) prefixes.add(item);
    for (const item of spec.exactPaths || []) exact.add(item);
    for (const item of spec.loginStatePrefixes || []) prefixes.add(item);
    for (const item of spec.captchaPaths || []) exact.add(item);
    for (const item of spec.userFilePrefixes || []) prefixes.add(item);
  }
  return {prefixes: [...prefixes], exactPaths: [...exact]};
}

export function pathMatchesNeverCache(pathname, spec) {
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (spec.exactPaths.includes(normalized)) return true;
  return spec.prefixes.some((prefix) => {
    const base = prefix.endsWith('/') ? prefix : `${prefix}/`;
    return normalized === prefix.replace(/\/$/, '') || normalized === prefix || normalized.startsWith(base) || (prefix.endsWith('/*') && (normalized === prefix.slice(0, -2) || normalized.startsWith(prefix.slice(0, -1))));
  });
}

function rulePaths(rule) {
  const match = rule.match || {};
  return [...(match.paths || []), ...(match.prefixes || []), ...(match.entryPaths || [])];
}

function expandPolicyPatterns(policy) {
  const patterns = new Set([
    ...(policy.runWorkerFirst?.entry || []),
    ...(policy.runWorkerFirst?.dynamic || []),
    ...(policy.runWorkerFirst?.workerServedStatic || []),
    ...(policy.deniedPublicPrefixes || []),
    ...(policy.deniedExactPaths || []),
  ]);
  if (policy.adminNoStorePrefix) patterns.add(policy.adminNoStorePrefix);
  return [...patterns];
}

function draftCoversPattern(pattern, rules) {
  const sample = pattern.endsWith('/*') ? `${pattern.slice(0, -1)}sample` : pattern;
  for (const rule of rules) {
    const match = rule.match || {};
    const host = match.host || (match.hosts || [])[0];
    if (host && host !== 'aitab.ddli.cn') continue;
    const prefixes = match.prefixes || [];
    const paths = [...(match.paths || []), ...(match.entryPaths || [])];
    if (paths.includes(pattern) || paths.includes(sample)) return rule;
    if (prefixes.some((prefix) => {
      const base = prefix.endsWith('/*') ? prefix.slice(0, -1) : (prefix.endsWith('/') ? prefix : `${prefix}/`);
      const exact = prefix.endsWith('/*') ? prefix.slice(0, -2) : prefix.replace(/\/$/, '');
      return pattern === prefix || pattern === exact || pattern.startsWith(base) || sample.startsWith(base) || (pattern.endsWith('/*') && (base.startsWith(pattern.slice(0, -1)) || pattern.slice(0, -1) === base));
    })) return rule;
    if (match.buildManifestOnly || match.staticWhitelist) continue;
  }
  return null;
}

export function validateCloudDrafts(repoRoot = defaultRepoRoot()) {
  const issues = [];
  const notes = [];
  const drafts = loadJsonDrafts(repoRoot);
  const expected = [
    'deployment-plan.draft.json',
    'esa.draft.json',
    'oss.draft.json',
    'ram-publisher-policy.draft.json',
    'workers.draft.json',
    'legacy-redirect.draft.json',
    'dns.draft.json',
    'route-policy.draft.json',
  ];
  for (const name of expected) {
    if (!drafts[name]) issues.push(`${name}: 缺失草案文件`);
  }

  for (const {name, text, data} of Object.values(drafts)) {
    if (data.disclaimer !== DISCLAIMER) issues.push(`${name}: 缺少或错误的 disclaimer「${DISCLAIMER}」`);
    if (data.providerNativeConfig !== false) issues.push(`${name}: providerNativeConfig 必须为 false`);
    if (data.deployable !== false) issues.push(`${name}: deployable 必须为 false`);
    if (data.notACloudApiRequest !== true) issues.push(`${name}: 必须标注 notACloudApiRequest=true`);
    if (SECRET_VALUE_RE.test(text)) issues.push(`${name}: 疑似写入了密钥或私钥材料`);
    if (CORS_STAR_RE.test(text)) issues.push(`${name}: 草案出现 CORS *`);
    if (TRUST_FORWARDED_RE.test(text)) issues.push(`${name}: 草案把信任 X-Forwarded-* 设为 true`);

    walk(data, (value, trail) => {
      const key = String(trail[trail.length - 1] || '');
      if (FORBIDDEN_ID_KEYS.test(key) && typeof value === 'string') {
        const allowedUnknown = PLACEHOLDER_RE.test(value) || value.startsWith('docs/') || value.startsWith('http');
        const allowedFixed = ['aitab.de', 'www.aitab.de', 'api.aitab.de', 'cloud.aitab.de', 'cdn.aitab.de', 'web.aitab.de', 'ddli.cn', 'aitab.ddli.cn'].includes(value);
        // 生产 Secret 只允许写变量名，不能当云资源 ID 或缺省成 unknown。
        const allowedSecretName = trail.includes('secretNamesOnly') && key === 'name' && /^[A-Z][A-Z0-9_]{2,}$/.test(value);
        if (!allowedUnknown && !allowedFixed && !allowedSecretName && !value.includes('unknown')) {
          issues.push(`${name}: ${pathOf(trail)} 看起来像实资源名/ID，但本轮应为占位符或 unknown（实际值=${value}）`);
        }
      }
    });
  }

  const route = drafts['route-policy.draft.json']?.data;
  const esa = drafts['esa.draft.json']?.data;
  const redirect = drafts['legacy-redirect.draft.json']?.data;
  const plan = drafts['deployment-plan.draft.json']?.data;
  const never = collectNeverCacheSpec(drafts);
  if (!never) issues.push('草案缺少 neverCache 路径清单');

  if (route && never) {
    for (const rule of route.rules || []) {
      for (const item of rulePaths(rule)) {
        const sample = item.endsWith('*/') ? `${item.slice(0, -2)}/x/` : item.endsWith('/*') ? `${item.slice(0, -1)}x` : item;
        if (pathMatchesNeverCache(sample, never) || pathMatchesNeverCache(item.replace(/\/\*$/, '/'), never) || (never.prefixes.includes(item) || never.exactPaths.includes(item))) {
          const cache = String(rule.cache || '');
          if (!SAFE_CACHE.has(cache)) issues.push(`route-policy 规则 ${rule.id} 把不可缓存路径 ${item} 设为 ${cache}`);
        }
      }
    }
  }

  if (esa && never) {
    for (const rule of esa.cacheRules || []) {
      const paths = [...(rule.match?.prefixes || []), ...(rule.match?.paths || [])];
      const hits = paths.filter((item) => never.prefixes.includes(item) || never.exactPaths.includes(item) || pathMatchesNeverCache(item.replace(/\/\*$/, '/x'), never));
      if (hits.length && !SAFE_CACHE.has(String(rule.cache || '')) && rule.edge !== 'bypass') {
        issues.push(`esa 缓存规则 ${rule.id} 把不可缓存路径设为 ${rule.cache}: ${hits.join(', ')}`);
      }
    }
    if (esa.trustClientForwardedHeaders !== false) issues.push('esa.draft.json: trustClientForwardedHeaders 必须为 false');
    const secretRule = (esa.transformRules || []).find((rule) => rule.id === 'transform-workers-origin-secret');
    if (!secretRule) issues.push('esa.draft.json: 缺少回源密钥头注入规则');
    else {
      if (secretRule.mustNotCopyClientXForwarded !== true) issues.push('回源密钥规则必须明确不得复制客户端 X-Forwarded-*');
      if (secretRule.mustNotSendSecretToOss !== true) issues.push('回源密钥不得发给 OSS');
    }
    if ((esa.ruleCountEstimate?.originRules || 0) > 10 || (esa.ruleCountEstimate?.cacheRules || 0) > 10 || (esa.ruleCountEstimate?.transformRules || 0) > 10) {
      notes.push('规则估算已超过基础版候选配额，升套餐必须另批');
    }
  }

  if (redirect) {
    const match = redirect.match || {};
    if (match.matchSubdomains !== false || match.matchParentDomain !== false || match.wildcardHostForbidden !== true) {
      issues.push('301 草案必须明确不匹配子域和父域，并禁止通配主机');
    }
    const exact = match.exactHosts || [];
    if (!(exact.length === 1 && exact[0] === 'aitab.de')) issues.push('301 草案 exactHosts 只能是 aitab.de（www 必须另批）');
    const excluded = new Set(match.excludedHosts || []);
    for (const host of ['api.aitab.de', 'cloud.aitab.de', 'cdn.aitab.de', 'web.aitab.de']) {
      if (!excluded.has(host)) issues.push(`301 草案未排除 ${host}`);
    }
    for (const expr of redirect.forbiddenExpressions || []) {
      if (/eq "aitab\.de"/.test(expr)) issues.push(`forbiddenExpressions 误伤精确匹配: ${expr}`);
    }
    if (redirect.enabled === true || plan?.legacyRedirect?.enabled === true) {
      issues.push('本阶段 301/跳转不得标为已启用');
    }
  }

  const wranglerText = fs.readFileSync(path.join(repoRoot, 'source/workers/wrangler.jsonc'), 'utf8');
  const runWorkerFirst = extractRunWorkerFirst(wranglerText);
  const policy = loadPolicyFromText(fs.readFileSync(path.join(repoRoot, 'tools/deploy-path-policy.json'), 'utf8'));
  const policyPatterns = expandPolicyPatterns(policy);
  const wranglerSet = new Set(runWorkerFirst);
  const policySet = new Set([...(policy.runWorkerFirst?.entry || []), ...(policy.runWorkerFirst?.dynamic || []), ...(policy.runWorkerFirst?.workerServedStatic || [])]);
  for (const item of wranglerSet) {
    if (!policySet.has(item)) issues.push(`run_worker_first 有 ${item}，deploy-path-policy 没有`);
  }
  for (const item of policySet) {
    if (!wranglerSet.has(item)) issues.push(`deploy-path-policy 有 ${item}，run_worker_first 没有`);
  }

  if (route) {
    const rules = route.rules || [];
    const required = [...new Set([...runWorkerFirst, ...policyPatterns])];
    for (const pattern of required) {
      if (pattern === '/ddli.cn/*') {
        const analytics = rules.find((rule) => (rule.match?.paths || []).includes('/ddli.cn/analytics/collect'));
        if (!analytics || !SAFE_CACHE.has(String(analytics.cache))) {
          issues.push('缺少 /ddli.cn/analytics/collect 的 Worker + 不可缓存规则');
        }
        continue;
      }
      const rule = draftCoversPattern(pattern, rules);
      if (!rule) issues.push(`草案路由未覆盖 run_worker_first/策略路径 ${pattern}`);
      else if (pattern !== '/' && (policy.deniedPublicPrefixes || []).some((prefix) => pattern === prefix || pattern === prefix.replace(/\/$/, '/*') || pattern.startsWith(prefix)) && !SAFE_CACHE.has(String(rule.cache))) {
        issues.push(`动态策略路径 ${pattern} 在规则 ${rule.id} 中被设为可缓存 (${rule.cache})`);
      }
    }
    const website = rules.find((rule) => rule.id === 'website-entry');
    if (!website || website.priority !== 60) issues.push('官网入口规则必须存在且优先级为 60');
    const catchAll = rules.find((rule) => rule.id === 'website-catchall');
    if (!catchAll || catchAll.priority !== 80) issues.push('官网 catch-all 必须存在且优先级为 80，低于 /products/');
  }

  const template = fs.readFileSync(path.join(repoRoot, DRAFT_DIR_REL, 'wrangler.production.template.jsonc'), 'utf8');
  if (!template.includes(DISCLAIMER) || !template.includes('deployable": false')) issues.push('生产 wrangler 模板未标明草案且不可部署');
  if (/aitab-local/.test(template) && !/mustNot|禁止|不得/.test(template)) issues.push('生产模板不得把 aitab-local 配成正式库');
  if (/"CSRF_SECRET"\s*:/.test(template) || /"ESA_ORIGIN_SECRET_CURRENT"\s*:/.test(template)) {
    issues.push('生产模板把密钥写进了 vars');
  }

  return {
    ok: issues.length === 0,
    issues,
    notes,
    stats: {
      jsonDrafts: Object.keys(drafts).length,
      runWorkerFirst: runWorkerFirst.length,
      policyPatterns: policyPatterns.length,
    },
  };
}
