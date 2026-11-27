// Pull and verify the latest scheduled PostgreSQL backup from dalios-shanghai
// into runtime/offsite-backups/ with strict SHA-256 verification and Windows ACLs.
import { mkdir, readFile, writeFile, rename, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destDir = path.join(root, 'runtime', 'offsite-backups');
const reportPath = path.join(root, 'artifacts', 'cloud-backup-offsite-latest.json');
const sshArgs = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'StrictHostKeyChecking=yes', '-o', 'UpdateHostKeys=no', 'dalios-shanghai'];

const sha256 = buf => createHash('sha256').update(buf).digest('hex');

function sshExec(script, encoding = 'utf8', maxBuffer = 16 * 1024 * 1024) {
  const res = spawnSync('ssh.exe', [...sshArgs, 'bash', '-s'], {
    input: Buffer.from(script, 'utf8'),
    encoding,
    windowsHide: true,
    timeout: 60000,
    maxBuffer,
  });
  if (res.error || res.status !== 0) {
    throw Object.assign(new Error('SSH_EXEC_FAILED: ' + (res.stderr ? res.stderr.toString() : res.error?.message)), {
      code: 'SSH_EXEC_FAILED',
    });
  }
  return res.stdout;
}

await mkdir(destDir, { recursive: true });

if (process.platform === 'win32') {
  const user = process.env.USERNAME || 'Administrator';
  const acl = spawnSync('icacls', [
    destDir,
    '/inheritance:r',
    '/grant:r',
    `${user}:(OI)(CI)F`,
    'SYSTEM:(OI)(CI)F',
  ], { encoding: 'utf8', windowsHide: true });
  if (acl.status !== 0) {
    throw new Error('ICACLS_FAILED: ' + acl.stderr);
  }
}

const metaLines = sshExec(`set -eu
cd /opt/ddli-api/backups/scheduled
latest=$(ls -1 scheduled-*.dump 2>/dev/null | sort | tail -n 1)
test -n "$latest"
printf '%s\n' "$latest"
stat -c %s "$latest"
head -n 1 "$latest.sha256"
head -n 1 last-success
cat last-run.json
`).trim().split(/\r?\n/);

const meta = {
  name: metaLines[0]?.trim(),
  bytes: Number(metaLines[1]?.trim()),
  shaLine: metaLines[2]?.trim(),
  lastSuccess: metaLines[3]?.trim(),
  lastRun: JSON.parse(metaLines.slice(4).join('\n')),
};
if (!/^scheduled-[0-9TZ-]+-[a-f0-9]+\.dump$/.test(meta.name)) {
  throw new Error('INVALID_ARCHIVE_NAME: ' + meta.name);
}
const expectedSha = meta.shaLine.split(/\s+/)[0];
if (!/^[a-f0-9]{64}$/.test(expectedSha)) {
  throw new Error('INVALID_EXPECTED_SHA');
}
if (meta.lastRun?.status !== 'success' || meta.lastRun?.exitCode !== 0) {
  throw new Error('REMOTE_LAST_RUN_NOT_SUCCESS: ' + JSON.stringify(meta.lastRun));
}

const localDumpPath = path.join(destDir, meta.name);
const localShaPath = localDumpPath + '.sha256';
const localTocPath = localDumpPath + '.toc';

let alreadyPresent = false;
try {
  const existingBytes = await readFile(localDumpPath);
  if (existingBytes.length === meta.bytes && sha256(existingBytes) === expectedSha) {
    alreadyPresent = true;
  }
} catch {}

if (!alreadyPresent) {
  const dumpBuffer = sshExec(`cat "/opt/ddli-api/backups/scheduled/${meta.name}"`, 'buffer');
  const actualSha = sha256(dumpBuffer);
  if (dumpBuffer.length !== meta.bytes || actualSha !== expectedSha) {
    throw new Error(`ARCHIVE_SHA_MISMATCH: expected ${expectedSha}, got ${actualSha}`);
  }
  const partPath = localDumpPath + '.part';
  await writeFile(partPath, dumpBuffer, { mode: 0o600 });
  await rename(partPath, localDumpPath);
  await writeFile(localShaPath, meta.shaLine + '\n', { mode: 0o600 });

  const tocText = sshExec(`cat "/opt/ddli-api/backups/scheduled/${meta.name}.toc" 2>/dev/null || true`, 'utf8');
  if (tocText) {
    await writeFile(localTocPath, tocText, { mode: 0o600 });
  }
}

await writeFile(path.join(destDir, 'last-run.json'), JSON.stringify(meta.lastRun, null, 2) + '\n', { mode: 0o600 });
await writeFile(path.join(destDir, 'last-success'), meta.lastSuccess + '\n', { mode: 0o600 });

const localArchives = (await readdir(destDir)).filter(n => /^scheduled-.*\.dump$/.test(n)).sort();
const report = {
  checkedAt: new Date().toISOString(),
  passed: true,
  remoteHost: 'dalios-shanghai',
  latestArchive: {
    name: meta.name,
    bytes: meta.bytes,
    sha256: expectedSha,
    alreadyPresent,
    verifiedOnDisk: true,
  },
  lastRun: meta.lastRun,
  lastSuccessEpoch: Number(meta.lastSuccess),
  localOffsiteDir: 'runtime/offsite-backups',
  localArchiveCount: localArchives.length,
  localArchives,
  aclRestrictedToCurrentUserAndSystem: process.platform === 'win32',
};

await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
