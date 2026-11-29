export type Agreement = { content: string; version: string; sha256: string; signingOpen: boolean; signed: boolean; signedAt?: string | null };
export type Manifest = { appId?: string; name?: string; version?: string; entry?: string; kind?: string; devices?: Record<string, string> };
export type Diagnostic = { code?: string; path?: string; message?: string };
export type PackageReport = { errors?: Diagnostic[]; warnings?: Diagnostic[] };
export type AppItem = { appId: string; name: string; kind: string; iconUrl?: string; coverUrl?: string; version?: string | null; status?: string; summary?: string; description?: string; tags?: string[]; visibility?: string };
export type Release = { releaseId: string; appId: string; version: string; status: string; packageBytes: number | null; manifest: Manifest | null; report: PackageReport | null; nicknameAuth: boolean };
export const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
export function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function toRelease(value: unknown): Release {
  const item = record(value);
  if (typeof item.releaseId !== 'string' || typeof item.appId !== 'string' ||
      typeof item.version !== 'string' || typeof item.status !== 'string') {
    throw Error('服务器返回的候选版本信息不完整');
  }
  return {
    releaseId: item.releaseId,
    appId: item.appId,
    version: item.version,
    status: item.status,
    packageBytes: typeof item.packageBytes === 'number' ? item.packageBytes : null,
    manifest: item.manifest && typeof item.manifest === 'object' ? record(item.manifest) as Manifest : null,
    report: item.report && typeof item.report === 'object' ? record(item.report) as PackageReport : null,
    nicknameAuth: item.nicknameAuth === true,
  };
}
export function diagnosticList(value: unknown): Diagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.map(entry => {
    const item = record(entry);
    return {
      ...(typeof item.code === 'string' ? { code: item.code } : {}),
      ...(typeof item.path === 'string' ? { path: item.path } : {}),
      ...(typeof item.message === 'string' ? { message: item.message } : {}),
    };
  });
}
