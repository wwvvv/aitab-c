import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// A cycle cannot embed the final digest of every member. Keep that component and
// any dependent chunks on their Vite URLs, which the Worker always revalidates.
export async function fingerprintCreator(root) {
  const directory = path.join(root, 'assets');
  const names = (await readdir(directory)).filter(name => /\.(?:js|css|svg|woff2?)$/.test(name));
  if (!names.length) return;
  const escape = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = new RegExp(`(?<![\\w.~%-])(?:${names.map(escape).join('|')})(?![\\w.~%-])`, 'g');
  const files = new Map();
  const mapped = new Map();
  for (const name of names) {
    const bytes = await readFile(path.join(directory, name));
    const text = /\.(js|css|svg)$/.test(name) ? bytes.toString('utf8') : null;
    files.set(name, { bytes, text, dependencies: new Set(text?.match(matches) ?? []) });
  }
  const rewrite = text => text.replace(matches, name => mapped.get(name) ?? name);
  while (files.size) {
    let resolved = 0;
    for (const [name, {bytes, text, dependencies}] of files) {
      if ([...dependencies].some(dependency => !mapped.has(dependency))) continue;
      const final = text === null ? bytes : Buffer.from(rewrite(text));
      const digest = createHash('sha256').update(final).digest('hex');
      const target = `sha256-${digest}${path.extname(name)}`;
      await writeFile(path.join(directory, target), final);
      mapped.set(name, target);
      files.delete(name);
      resolved++;
    }
    if (!resolved) break;
  }
  for (const [name, {text}] of files) {
    if (text !== null) await writeFile(path.join(directory, name), rewrite(text));
  }
  const document = path.join(root, 'index.html');
  await writeFile(document, rewrite(await readFile(document, 'utf8')));
}
