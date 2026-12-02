#!/usr/bin/env python3
"""Validate the AiTab documentation pack without writing files or requesting URLs.

Run with --project-evidence to also check local evidence in the project's artifacts.
jsonschema is only required for --schema.

Checks that were not executed (because a flag was absent) are reported as `skipped`,
counted separately, and never counted as passes.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from html import unescape
import re
import stat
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

# Validate every definition, so full, collapsed and shortcut references share
# one check. Plain bracketed text is not a reference. Code spans/fences are not links.
MD_DEST = r'<[^<>\r\n]*>|(?:[^\s()<>]|\([^\s()<>]*\))*'
INLINE_LINK = re.compile(
    rf'(?=(?<!\\)\[(?:[^][\r\n]|\[[^][\r\n]*\])*\]\(\s*({MD_DEST})'
    r'''(?:\s+(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^)\r\n]*\)))?\s*\))''')
REFERENCE_LINK = re.compile(
    rf'^(?:[ \t]*>[ \t]?)*[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+)?\[[^][\r\n]+\]:'
    rf'[ \t]*(?:\r?\n[ \t]*)?({MD_DEST})', re.M)
CODE_SPAN = re.compile(r'(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)', re.S)
BAD_PATH_CHAR = re.compile(r'[\\/:<>|"?*%\x00-\x1f\x7f]')
WINDOWS_DEVICE = re.compile(r'(?i)(?:con(?:in\$|out\$)?|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)')
PRIVATE_EVIDENCE = {
    'runtime', 'private', 'backups', 'credentials', 'secrets', 'tokens',
    'cookie', 'cookies', 'account', 'accounts', 'session', 'sessions',
}
PRIVATE_SUFFIXES = {'.pem', '.key', '.p12', '.pfx', '.sqlite', '.sqlite3', '.db', '.dump', '.bak'}


def markdown_destinations(text):
    text = CODE_SPAN.sub(' ', text)
    for form, pattern in [('inline', INLINE_LINK), ('reference', REFERENCE_LINK)]:
        for match in pattern.finditer(text):
            dest = match[1]
            if form == 'inline' or dest:
                yield form, unescape(dest[1:-1] if dest.startswith('<') else dest)


def link_location(target, doc_parent):
    """Classify without touching the filesystem; doc_parent is relative to the pack."""
    if re.search(r'[\x00-\x20\x7f]', target[:1]) or re.search(r'[\x00-\x1f\x7f]', target):
        raise ValueError('unsafe local link')
    url = urlsplit(target)
    if url.scheme in {'http', 'https', 'mailto'}:
        return 'external', (), ''
    if url.scheme or url.netloc or url.path.startswith('/'):
        raise ValueError('unsafe local link')
    if not url.path:
        return 'self', (), url.fragment

    climb, parts = 0, []
    for raw in url.path.removesuffix('/').split('/'):
        part = unquote(raw, errors='strict')
        if not parts and raw in {'.', '..'}:
            climb += raw == '..'
        elif (not part or part.endswith((' ', '.')) or BAD_PATH_CHAR.search(part)
              or WINDOWS_DEVICE.match(part)):
            raise ValueError('unsafe local path')
        else:
            parts.append(part)
    parents = doc_parent.parts
    if climb <= len(parents):
        return 'pack', parents[:len(parents) - climb] + tuple(parts), url.fragment
    if climb == len(parents) + 2 and len(parts) >= 2 and parts[0] == 'artifacts':
        if url.path.endswith('/') or any(
            part.startswith('.') or part.casefold() in PRIVATE_EVIDENCE
            or Path(part).stem.casefold() in PRIVATE_EVIDENCE
            or not PRIVATE_SUFFIXES.isdisjoint(s.casefold() for s in Path(part).suffixes)
            for part in parts[1:]
        ):
            raise ValueError('private or invalid evidence path')
        return 'evidence', tuple(parts), ''
    raise ValueError('outside document pack or project evidence')


def indirect(info):
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def checked_target(root, parts, *, evidence=False):
    # Check each path component before descending; never resolve a redirecting
    # ancestor or read artifact contents to mark the link as present.
    target = root
    info = target.lstat()
    for part in parts:
        if indirect(info) or not stat.S_ISDIR(info.st_mode):
            raise ValueError('indirect or invalid local path')
        target /= part
        info = target.lstat()
    if indirect(info) or not (stat.S_ISREG(info.st_mode) or not evidence and stat.S_ISDIR(info.st_mode)):
        raise ValueError('indirect or invalid local target')
    return target


def pack_files(root):
    todo, files, invalid = [root], [], []
    while todo:
        for child in todo.pop().iterdir():
            info = child.lstat()
            if indirect(info):
                invalid.append(child.relative_to(root).as_posix())
            elif stat.S_ISDIR(info.st_mode):
                todo.append(child)
            elif stat.S_ISREG(info.st_mode):
                files.append(child)
    return sorted(files), sorted(invalid)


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


def run(strict_schema: bool = False, check_hashes: bool = False, delivery: bool = False, *, project_evidence: bool = False) -> dict:
    checks = []

    def record(name: str, ok: bool, detail: str = '') -> None:
        checks.append({'name': name, 'status': 'pass' if ok else 'fail', 'passed': bool(ok), 'detail': detail})

    def skip(name: str, detail: str = '') -> None:
        checks.append({'name': name, 'status': 'skipped', 'passed': False, 'detail': detail})

    files, indirect_entries = pack_files(ROOT)
    docs = [p for p in files if p.suffix == '.md']
    parsed, errors = {}, []
    for p in [p for p in files if p.suffix == '.json' and p.name != 'DOCUMENT_CHECK.json']:
        try:
            parsed[p.relative_to(ROOT).as_posix()] = json.loads(p.read_text(encoding='utf-8'))
        except (UnicodeError, json.JSONDecodeError) as exc:
            errors.append(f'{p.name}: {exc}')
    record('JSON syntax', not errors, '; '.join(errors) or f'{len(parsed)} JSON files parsed')

    read_errors, missing_links, bad_fragments, fences, unresolved = [], [], [], [], []
    missing_links.extend(f'{p}: indirect document-pack entry' for p in indirect_entries)
    project = ROOT.parent.parent if ROOT.name == 'platform-plan-v3' and ROOT.parent.name == 'docs' else None
    evidence_counts = {'inline': 0, 'reference': 0}
    evidence_errors = []
    if project_evidence and project is None:
        evidence_errors.append('Project mode requires the checkout at docs/platform-plan-v3')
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
        for index, (form, target) in enumerate(markdown_destinations(clean), 1):
            link = f'{p.relative_to(ROOT).as_posix()} ({form} {index})'
            try:
                kind, parts, fragment = link_location(target, p.relative_to(ROOT).parent)
            except ValueError:
                missing_links.append(f'{link}: unsafe local link')
                continue
            if kind == 'external':
                continue
            if kind == 'evidence':
                evidence_counts[form] += 1
                if not project_evidence or project is None:
                    continue
            failures = evidence_errors if kind == 'evidence' else missing_links
            try:
                dest = p if kind == 'self' else checked_target(
                    project if kind == 'evidence' else ROOT, parts, evidence=kind == 'evidence')
            except (ValueError, OSError):
                failures.append(f'{link}: missing or unsafe target')
                continue
            if fragment and dest.suffix == '.md':
                dt = dest.read_text(encoding='utf-8')
                if f'id="{fragment}"' not in dt:
                    bad_fragments.append(f'{link}: missing Markdown anchor')
    record('UTF-8 document text', not read_errors, '; '.join(read_errors) or f'{len(docs)} Markdown files')
    record('Markdown code fences', not fences, '; '.join(fences) or 'All code fences balanced')
    record('Relative links resolve', not missing_links, '; '.join(missing_links) or 'All intra-pack paths exist')
    link_counts = f'{evidence_counts["inline"]} inline, {evidence_counts["reference"]} reference definitions'
    if project_evidence:
        record('Project evidence links', not evidence_errors, '; '.join(evidence_errors) or link_counts)
    else:
        skip('Project evidence links', f'{link_counts} outside the portable pack; use --project-evidence in the checkout')
    record('Explicit source anchors', not bad_fragments, '; '.join(bad_fragments) or 'All referenced source IDs resolve')
    record('Portable source notation', not unresolved, ','.join(unresolved) or 'No chat-only citation tokens')

    decisions = parsed.get('decisions.json', {}).get('decisions', [])
    ids = [d.get('id') for d in decisions]
    record('Decision IDs', len(ids) == 43 and len(set(ids)) == len(ids), f'{len(ids)} unique product baseline entries')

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
    record('Acceptance IDs unique', len(ac) == 176 and len(set(ac_ids)) == len(ac_ids), f'{len(ac)} checks')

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
               'Delivery snapshot: all 176 functional checks pending')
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
                       'creator': 'https://creator.aitab.de', 'admin': 'https://open.aitab.de'}
           and domains.get('creatorPath') == 'https://web.aitab.de/creator',
           str(origins))
    old = []
    for p in docs + [p for p in files if p.suffix == '.json' and p.name != 'DOCUMENT_CHECK.json']:
        for v in ['admin.aitab.de', 'uc.aitab.de', 'go.aitab.de', 'video.aitab.de',
                  'design.aitab.de', 'slides.aitab.de', 'aitab-apps.de']:
            if v in p.read_text(encoding='utf-8'):
                old.append(f'{p.relative_to(ROOT)}: {v}')
    record('No obsolete product domains', not old, '; '.join(old) or 'No obsolete product domain references')
    record('Selected runtime domain is fixed',
           domains.get('runtimeDomain') == 'https://app.aitab.de',
           str(domains.get('runtimeDomain')))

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
    record('Device declarations', manifests[0].get('devices', {}).get('mobile') == 'viewport-fullscreen'
           and 'mobile' not in manifests[1].get('devices', {}),
           'Only the mobile-enabled example declares a mobile target')

    if strict_schema:
        try:
            import jsonschema
            schema = parsed['examples/app-manifest.schema.json']
            validator = jsonschema.Draft202012Validator(schema)
            jsonschema.Draft202012Validator.check_schema(schema)
            schema_errors = [e.message for m in manifests for e in validator.iter_errors(m)]
            record('JSON Schema examples', not schema_errors, '; '.join(schema_errors) or 'Schema and both manifests validated')

            negative = []
            for overrides in ({'devices': {'desktop': 'page'}}, {'devices': {'tablet': 'tab'}},
                              {'permissions': ['storage.read']}, {'entry': '../index.html'}):
                if validator.is_valid({**manifests[0], **overrides}):
                    negative.append(str(overrides))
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
        'linkMode': 'project' if project_evidence else 'portable',
        'projectEvidenceLinks': evidence_counts,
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
    ap.add_argument('--project-evidence', action='store_true', help='Verify local artifacts as well as intra-pack links')
    args = ap.parse_args()
    result = run(args.schema, args.checksums, args.delivery, project_evidence=args.project_evidence)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    sys.exit(0 if result['status'] == 'passed' else 1)
