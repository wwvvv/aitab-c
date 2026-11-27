#!/usr/bin/env python3
"""Validate the AiTab documentation snapshot; no project or cloud resources are touched.

Run from any directory: python checks/validate_docs.py [--schema] [--checksums] [--delivery]
jsonschema is only required for --schema. This script writes no files.

Checks that were not executed (because a flag was absent) are reported as `skipped`,
counted separately, and never counted as passes.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent

SECRET_PATTERNS = [
    (r'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}', 'JWT'),
    (r'\bsk-[A-Za-z0-9]{16,}', 'provider key'),
    (r'\bAKIA[0-9A-Z]{16}\b', 'AWS access key id'),
    (r'postgres(?:ql)?://[^/\s:]+:[^@\s]+@', 'postgres connection string'),
    (r'-----BEGIN [A-Z ]*PRIVATE KEY-----', 'private key block'),
    (r'\bghp_[A-Za-z0-9]{20,}\b', 'github token'),
    (r'\bxox[baprs]-[A-Za-z0-9-]{10,}\b', 'slack token'),
    (r'\bglpat-[A-Za-z0-9_-]{20,}\b', 'gitlab token'),
]

SCAN_SUFFIXES = {'.md', '.json', '.jsonc', '.py', '.yml', '.yaml', '.toml'}
SCAN_EXCLUDE = {'CHECKSUMS.sha256', 'DOCUMENT_CHECK.json'}


def acceptance_table(path: Path) -> dict:
    """Parse the `| ID | 检查 | 通过条件 | ...` table of a Markdown file."""
    if not path.is_file():
        return {}
    rows = {}
    lines = path.read_text(encoding='utf-8').splitlines()
    i = 0
    while i < len(lines):
        if re.match(r'^\|\s*ID\s*\|\s*检查\s*\|\s*通过条件\s*\|', lines[i]):
            i += 2
            while i < len(lines) and lines[i].startswith('|'):
                cells = [c.strip() for c in lines[i].strip().strip('|').split('|')]
                if len(cells) >= 3:
                    rows[cells[0]] = cells[2]
                i += 1
            continue
        i += 1
    return rows


def run(strict_schema: bool = False, check_hashes: bool = False, delivery: bool = False) -> dict:
    checks = []

    def record(name: str, ok: bool, detail: str = '') -> None:
        checks.append({'name': name, 'status': 'pass' if ok else 'fail', 'passed': bool(ok), 'detail': detail})

    def skip(name: str, detail: str = '') -> None:
        checks.append({'name': name, 'status': 'skipped', 'passed': False, 'detail': detail})

    files = sorted(p for p in ROOT.rglob('*') if p.is_file())
    docs = [p for p in files if p.suffix == '.md']
    parsed, errors = {}, []
    for p in [p for p in files if p.suffix == '.json' and p.name != 'DOCUMENT_CHECK.json']:
        try:
            parsed[p.relative_to(ROOT).as_posix()] = json.loads(p.read_text(encoding='utf-8'))
        except (UnicodeError, json.JSONDecodeError) as exc:
            errors.append(f'{p.name}: {exc}')
    record('JSON syntax', not errors, '; '.join(errors) or f'{len(parsed)} JSON files parsed')

    read_errors, missing_links, bad_fragments, fences, unresolved = [], [], [], [], []
    for p in docs:
        try:
            text = p.read_text(encoding='utf-8')
        except UnicodeError as exc:
            read_errors.append(f'{p.name}: {exc}'); continue
        if '\ufffd' in text or '\x00' in text:
            read_errors.append(str(p.relative_to(ROOT)))
        if len(re.findall(r'^```', text, re.M)) % 2:
            fences.append(str(p.relative_to(ROOT)))
        clean = re.sub(r'^```.*?^```\s*$', '', text, flags=re.M | re.S)
        unresolved.extend(re.findall(r'(?<![\w])(?:turn\d+(?:file|view|search)\d+|\uE200|\uE202)', clean))
        for target in re.findall(r'\[[^\]]*\]\(([^)]+)\)', clean):
            if urlsplit(target).scheme or target.startswith('//'):
                continue
            fragment = target.split('#', 1)[1] if '#' in target else None
            rel = unquote(target.split('#', 1)[0].split('?', 1)[0])
            dest = (p.parent / rel).resolve() if rel else p
            try:
                dest.relative_to(ROOT)
            except ValueError:
                missing_links.append(f'{p.relative_to(ROOT)} -> unsafe {target}'); continue
            if not dest.exists():
                missing_links.append(f'{p.relative_to(ROOT)} -> {target}'); continue
            if fragment and dest.suffix == '.md':
                dt = dest.read_text(encoding='utf-8')
                if f'id="{fragment}"' not in dt:
                    bad_fragments.append(f'{p.relative_to(ROOT)} -> {target}')
    record('UTF-8 document text', not read_errors, '; '.join(read_errors) or f'{len(docs)} Markdown files')
    record('Markdown code fences', not fences, '; '.join(fences) or 'All code fences balanced')
    record('Relative links resolve', not missing_links, '; '.join(missing_links) or 'All intra-pack paths exist')
    record('Explicit source anchors', not bad_fragments, '; '.join(bad_fragments) or 'All referenced source IDs resolve')
    record('Portable source notation', not unresolved, ','.join(unresolved) or 'No chat-only citation tokens')

    decisions = parsed.get('decisions.json', {}).get('decisions', [])
    ids = [d.get('id') for d in decisions]
    record('Decision IDs', len(ids) == 42 and len(set(ids)) == len(ids), f'{len(ids)} unique product baseline entries')

    stage_items = parsed.get('stages.json', {}).get('stages', [])
    stage_ids = [s.get('id') for s in stage_items]
    record('Stage IDs', stage_ids == [f'P{i}' for i in range(14)], ', '.join(stage_ids))
    missing_stage = [s.get('document') for s in stage_items if not (ROOT / s.get('document', 'MISSING')).is_file()]
    record('Stage task files', not missing_stage, '; '.join(missing_stage) or 'All 14 stage task files exist')
    deps_ok = all(dep in stage_ids and stage_ids.index(dep) < stage_ids.index(s['id'])
                  for s in stage_items for dep in s.get('dependsOn', []))
    record('Stage dependency ordering', deps_ok, 'Dependencies point to earlier declared stages')
    shape_miss = [s['id'] for s in stage_items
                  if not all(isinstance(s.get(k), list) and s.get(k) for k in ('deliverables', 'not_in_scope', 'stop_conditions'))]
    record('Stage scope declarations', not shape_miss,
           '; '.join(shape_miss) or 'Every stage declares deliverables, not_in_scope and stop_conditions')

    ac = parsed.get('acceptance.json', {}).get('items', [])
    ac_ids = [a.get('id') for a in ac]
    record('Acceptance IDs unique', len(ac) == 144 and len(set(ac_ids)) == len(ac_ids), f'{len(ac)} checks')

    master = acceptance_table(ROOT / 'ACCEPTANCE.md')
    drift = []
    for a in ac:
        aid, expected = a.get('id'), a.get('expected')
        stage = a.get('stage')
        if stage not in stage_ids:
            drift.append(f'{aid}: 未知阶段 {stage}'); continue
        if master.get(aid) != expected:
            drift.append(f'{aid}: ACCEPTANCE.md 文案不一致')
        stage_row = acceptance_table(ROOT / 'steps' / f'{stage}.md').get(aid)
        if stage_row != expected:
            drift.append(f'{aid}: steps/{stage}.md 文案不一致或缺失')
    record('Acceptance text matches in three places', not drift,
           '; '.join(drift) or f'{len(ac)} items identical across acceptance.json, ACCEPTANCE.md and steps/Px.md')

    statuses = {'pending', 'running', 'passed', 'failed', 'blocked', 'deferred'}
    record('Acceptance status values', all(a.get('status') in statuses for a in ac), 'Allowed states only')
    if delivery:
        record('Delivery acceptance remains pending',
               all(a.get('status') == 'pending' and a.get('evidence') == [] for a in ac),
               'Delivery snapshot: all 144 functional checks pending')
    else:
        skip('Delivery acceptance remains pending', 'Pass --delivery for the pre-implementation snapshot check')
    record('Passed checks have evidence',
           all(a.get('status') != 'passed' or bool(a.get('evidence')) for a in ac),
           'A passed functional status requires linked evidence')

    gates, gate_late = {}, []
    gate_path = ROOT / 'records' / 'GATES.md'
    if gate_path.is_file():
        for line in gate_path.read_text(encoding='utf-8').splitlines():
            cells = [c.strip() for c in line.strip().strip('|').split('|')]
            if len(cells) >= 3 and re.fullmatch(r'G\d+', cells[0]):
                gates[cells[0]] = set(re.findall(r'P\d+', cells[2]))
    for gid, impact in gates.items():
        if not impact:
            continue
        refs = {s['id'] for s in stage_items if gid in json.dumps(s, ensure_ascii=False)}
        if not refs:
            continue
        early_impact = min(int(p[1:]) for p in impact)
        early_ref = min(int(p[1:]) for p in refs)
        if early_impact > early_ref:
            gate_late.append(f'{gid}: 门禁登记 {impact}，但 {sorted(refs)} 已依赖它')
    record('Gate leads its dependent stage', not gate_late,
           '; '.join(gate_late) or f'{len([g for g in gates if gates[g]])} gate rows checked; none scheduled after a dependent stage')

    domains = parsed.get('examples/domains.json', {})
    origins = domains.get('origins', {})
    record('Latest fixed domains',
           origins == {'website': 'https://aitab.de', 'web': 'https://web.aitab.de',
                       'creator': 'https://creator.aitab.de', 'admin': 'https://open.aitab.de'},
           str(origins))
    old = []
    for p in docs + [p for p in files if p.suffix == '.json' and p.name != 'DOCUMENT_CHECK.json']:
        for v in ['admin.aitab.de', 'uc.aitab.de', 'go.aitab.de', 'video.aitab.de',
                  'design.aitab.de', 'slides.aitab.de', 'aitab-apps.de']:
            if v in p.read_text(encoding='utf-8'):
                old.append(f'{p.relative_to(ROOT)}: {v}')
    record('No obsolete product domains', not old, '; '.join(old) or 'Only final product domains and unset isolation domain')
    record('Unselected runtime domain remains unset',
           domains.get('runtimeDomain') is None and domains.get('runtimeDomainConfigKey') == 'APP_RUNTIME_DOMAIN',
           'No domain ownership fabricated')

    clients = parsed.get('examples/client-registry.json', {}).get('clients', [])
    record('No unpublished client downloads',
           all(c['status'] == 'planned' and c.get('downloadUrl') is None for c in clients),
           f'{len(clients)} planned entries; no fake installers')

    # Independent re-statement of the decision order in runtime/resolve.mjs. If a
    # branch moves, this check disagrees with the file the worker actually runs.
    case_doc = parsed.get('examples/runtime-resolver-cases.json', {})
    defaults = case_doc.get('defaults', {})
    vectors = case_doc.get('cases', [])
    case_errors = []
    for c in vectors:
        facts = dict(defaults)
        facts.update({k: v for k, v in c.items() if k in defaults})
        if facts.get('dbAvailable', True) is False:
            result = 'service_unavailable'
        elif facts.get('suspended', False) is True:
            result = 'app_suspended'
        elif not facts.get('added', True):
            result = 'not_added'
        elif not facts.get('visibleToAccount', True):
            result = 'access_required'
        elif not facts.get('grantLive', True) and facts.get('trialExpired', False):
            result = 'trial_expired'
        elif not facts.get('grantLive', True) and facts.get('purchaseRequired', False):
            result = 'purchase_required'
        elif not facts.get('playable', True) or not facts.get('deviceSupported', True):
            result = 'device_unsupported'
        elif not facts.get('capabilitiesSatisfied', True):
            # capability_missing is internal; the public contract folds it.
            result = 'device_unsupported'
        elif not facts.get('runtimeSupported', True):
            result = 'client_required' if facts.get('releasedCompatibleClient', False) else 'client_not_released'
        else:
            result = 'ready'
        if result != c.get('expected'):
            case_errors.append(c['id'])
    covered = len({c.get('expected') for c in vectors})
    record('Capability resolver vectors', not case_errors,
           ', '.join(case_errors) or f'{len(vectors)} vectors consistent, {covered} public statuses covered')

    manifests = [parsed.get(f'examples/app-manifest.{s}.json', {}) for s in ['web-app', 'web-game']]
    mv = []
    for name, m in zip(['web-app', 'web-game'], manifests):
        comp = m.get('compatibility', {}).get('mobile')
        rt_mobile = m.get('runtime', {}).get('mobile')
        if comp is True and (not rt_mobile or rt_mobile.get('display') != 'viewport-fullscreen'):
            mv.append(f'{name}: mobile=true 但 runtime.mobile 缺失或非 viewport-fullscreen')
        if comp is False and rt_mobile is not None:
            mv.append(f'{name}: mobile=false 但声明了 runtime.mobile')
    record('Mobile viewport contract', not mv,
           '; '.join(mv) or 'mobile=true 使用 viewport-fullscreen；mobile=false 不声明 runtime.mobile')

    if strict_schema:
        try:
            import jsonschema
            schema = parsed['examples/app-manifest.schema.json']
            validator = jsonschema.Draft202012Validator(schema)
            jsonschema.Draft202012Validator.check_schema(schema)
            schema_errors = [e.message for m in manifests for e in validator.iter_errors(m)]
            record('JSON Schema examples', not schema_errors, '; '.join(schema_errors) or 'Schema and both manifests validated')

            negative = []
            bad_window = json.loads(json.dumps(manifests[0]))
            bad_window['runtime']['mobile']['display'] = 'window'
            if validator.is_valid(bad_window):
                negative.append('mobile 使用 window 未被拒绝')
            bad_mobile = json.loads(json.dumps(manifests[1]))
            bad_mobile['runtime']['mobile'] = {'display': 'viewport-fullscreen'}
            if validator.is_valid(bad_mobile):
                negative.append('compatibility.mobile=false 时声明 runtime.mobile 未被拒绝')
            bad_lazy = json.loads(json.dumps(manifests[1]))
            bad_lazy['localization']['preloadOnAdd'] = True
            if validator.is_valid(bad_lazy):
                negative.append('strategy=lazy 配 preloadOnAdd=true 未被拒绝')
            bad_online = json.loads(json.dumps(manifests[0]))
            bad_online['localization'] = {'strategy': 'online', 'preloadOnAdd': True, 'offlineSupport': True}
            if validator.is_valid(bad_online):
                negative.append('strategy=online 配 preloadOnAdd/offlineSupport=true 未被拒绝')
            record('JSON Schema negative cases', not negative, '; '.join(negative) or '4 invalid manifests rejected')
        except ImportError:
            record('JSON Schema examples', False, '--schema needs jsonschema installed; no dependency installed automatically')
        except Exception as exc:
            record('JSON Schema examples', False, str(exc))
    else:
        skip('JSON Schema examples', 'Not requested in this run; pass --schema for strict schema validation')
        skip('JSON Schema negative cases', 'Not requested in this run; pass --schema for strict schema validation')

    leaked = []
    for p in files:
        if p.suffix not in SCAN_SUFFIXES or p.name in SCAN_EXCLUDE:
            continue
        rel = p.relative_to(ROOT).as_posix()
        if rel == 'checks/validate_docs.py':
            continue
        try:
            text = p.read_text(encoding='utf-8')
        except UnicodeError:
            continue
        for pattern, label in SECRET_PATTERNS:
            for hit in re.finditer(pattern, text):
                line = text.count('\n', 0, hit.start()) + 1
                leaked.append(f'{rel}:{line} {label}')
    record('No secret material', not leaked, '; '.join(leaked) or f'{len(SECRET_PATTERNS)} patterns scanned, 0 hits')

    if check_hashes:
        checksum = ROOT / 'CHECKSUMS.sha256'
        wrong, entries = [], 0
        if not checksum.exists():
            wrong.append('CHECKSUMS.sha256 missing')
        else:
            for line in checksum.read_text(encoding='utf-8').splitlines():
                if not line.strip():
                    continue
                digest, rel = line.split('  ', 1)
                entries += 1
                target = (ROOT / rel).resolve()
                try:
                    target.relative_to(ROOT)
                except ValueError:
                    wrong.append(f'unsafe path {rel}'); continue
                if not target.is_file() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
                    wrong.append(rel)
        record('Delivered file checksums', not wrong, '; '.join(wrong) or f'{entries} file digests match')
    else:
        skip('Delivered file checksums', 'Not requested in this run; pass --checksums')

    failed = [c['name'] for c in checks if c['status'] == 'fail']
    return {
        'documentVersion': '3.0',
        'status': 'failed' if failed else 'passed',
        'checkCount': len(checks),
        'passedCount': sum(c['status'] == 'pass' for c in checks),
        'failedCount': len(failed),
        'skippedCount': sum(c['status'] == 'skipped' for c in checks),
        'checks': checks,
        'scope': 'documentation only; project functionality, cloud and VPS deployment were not tested',
        'functionalAcceptance': {
            'total': len(ac),
            'passed': sum(a.get('status') == 'passed' for a in ac),
            'pending': sum(a.get('status') == 'pending' for a in ac),
            'deferred': sum(a.get('status') == 'deferred' for a in ac),
        },
    }


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--schema', action='store_true')
    ap.add_argument('--checksums', action='store_true')
    ap.add_argument('--delivery', action='store_true')
    args = ap.parse_args()
    result = run(args.schema, args.checksums, args.delivery)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    sys.exit(0 if result['status'] == 'passed' else 1)
