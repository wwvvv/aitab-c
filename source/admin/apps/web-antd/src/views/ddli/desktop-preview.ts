export type PreviewIssue = { message: string; offset?: number };
export type DesktopGroup = { id: string; name: string; children: unknown[] };
export type PreviewDesktop = { navConfig: DesktopGroup[] } | null;
export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}


// The preview only requires the fields it reads. The server remains responsible
// for the complete desktop contract; these checks do not gate saving.
export function parseDesktopPreview(text: string): { desktop?: PreviewDesktop; issue?: PreviewIssue } {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (error) {
    const detail = error instanceof Error ? error.message : 'JSON 格式错误';
    const position = /position\s+(\d+)/i.exec(detail);
    const lineColumn = /line\s+(\d+)\s+column\s+(\d+)/i.exec(detail);
    let offset = position ? Number(position[1]) : undefined;
    if (offset === undefined && lineColumn) {
      const lines = text.split('\n');
      const line = Number(lineColumn[1]);
      if (line > 0 && line <= lines.length) offset = lines.slice(0, line - 1).reduce((sum, part) => sum + part.length + 1, 0) + Number(lineColumn[2]) - 1;
    }
    if (offset === undefined && /end of json/i.test(detail)) offset = text.length;
    const location = offset === undefined ? '' : `（第 ${text.slice(0, offset).split('\n').length} 行，第 ${offset - text.lastIndexOf('\n', offset - 1)} 列）`;
    return { issue: { message: `JSON 语法错误${location}：${detail}`, offset } };
  }
  if (value === null) return { desktop: null };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { issue: { message: '$：桌面应为对象或 null' } };
  const desktop = record(value);
  if (desktop.schemaVersion !== 1) return { issue: { message: '$.schemaVersion：应为 1' } };
  if (!Array.isArray(desktop.navConfig)) return { issue: { message: '$.navConfig：应为分组数组' } };
  if (!desktop.baseConfig || typeof desktop.baseConfig !== 'object' || Array.isArray(desktop.baseConfig)) return { issue: { message: '$.baseConfig：应为对象' } };
  if (desktop.unionConfig !== undefined && !Array.isArray(desktop.unionConfig)) return { issue: { message: '$.unionConfig：应为数组' } };
  if (desktop.navConfig.length > 20) return { issue: { message: '$.navConfig：最多 20 个分组' } };
  const groups: DesktopGroup[] = [];
  for (let i = 0; i < desktop.navConfig.length; i++) {
    const candidate: unknown = desktop.navConfig[i];
    const group = record(candidate);
    const path = `$.navConfig[${i}]`;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return { issue: { message: `${path}：应为分组对象` } };
    if (typeof group.id !== 'string' || !group.id) return { issue: { message: `${path}.id：应为非空字符串` } };
    if (typeof group.name !== 'string') return { issue: { message: `${path}.name：应为字符串` } };
    if (!Array.isArray(group.children)) return { issue: { message: `${path}.children：应为数组` } };
    if (group.id.length > 120) return { issue: { message: `${path}.id：最多 120 个字符` } };
    if (group.name.length > 120) return { issue: { message: `${path}.name：最多 120 个字符` } };
    if (group.children.length > 300) return { issue: { message: `${path}.children：最多 300 个项目` } };
    groups.push({ id: group.id, name: group.name, children: group.children });
  }
  let nodes = 0;
  function walk(node: unknown, path: string, depth: number): string | undefined {
    if (++nodes > 8000) return `${path}：桌面内容超过 8000 个节点`;
    if (depth > 17) return `${path}：嵌套层数超过 17 层`;
    if (node === null || typeof node === 'boolean') return;
    if (typeof node === 'number') return Number.isFinite(node) ? undefined : `${path}：数字必须有限`;
    if (typeof node === 'string') return node.length <= 12000 ? undefined : `${path}：字符串超过 12000 个字符`;
    if (Array.isArray(node)) {
      if (node.length > 600) return `${path}：数组超过 600 项`;
      for (let i = 0; i < node.length; i++) { const issue = walk(node[i], `${path}[${i}]`, depth + 1); if (issue) return issue; }
      return;
    }
    if (typeof node !== 'object') return `${path}：不支持的数据类型`;
    const entries = Object.entries(node);
    if (entries.length > 150) return `${path}：对象超过 150 个字段`;
    for (const [key, child] of entries) {
      const childPath = `${path}[${JSON.stringify(key)}]`;
      if (['__proto__', 'constructor', 'prototype'].includes(key)) return `${childPath}：不支持的字段`;
      if (['url', 'href', 'link'].includes(key.toLowerCase()) && typeof child === 'string') {
        const url = child.trim();
        if (url && !['chrome://history/', 'chrome://extensions/'].includes(url) && !/^(?:https?:\/\/|itab:\/\/)/i.test(url)) return `${childPath}：链接格式不受支持`;
      }
      const issue = walk(child, childPath, depth + 1); if (issue) return issue;
    }
  }
  const issue = walk(value, '$', 0);
  if (issue) return { issue: { message: issue } };
  return { desktop: { navConfig: groups } };
}
export function itemLayout(value: unknown) {
  const item = record(value);
  const match = /^(\d+)x(\d+)$/.exec(typeof item.size === 'string' ? item.size : '');
  const height = Math.max(1, Math.min(4, Number(match?.[1]) || 1));
  const width = Math.max(1, Math.min(14, Number(match?.[2]) || 1));
  const positions = typeof item.pos === 'string' ? item.pos.split(';') : [];
  const position = positions.map((part: string) => /^(\d+):(\d+),(\d+)$/.exec(part)).find((part: RegExpExecArray | null) => part?.[1] === '14');
  const x = Number(position?.[2]), y = Number(position?.[3]);
  return { width, height, x: x > 0 && x + width <= 15 ? x : undefined, y: y > 0 && y <= 100 ? y : undefined };
}
export function imageSource(value: unknown): string {
  const item = record(value);
  const src = item.editedCurrentSrc || item.src;
  return typeof src === 'string' && /^(https?:\/\/|\/)/i.test(src) && !src.startsWith('//') ? src : '';
}
