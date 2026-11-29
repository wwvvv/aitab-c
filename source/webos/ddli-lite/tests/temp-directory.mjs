import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

export async function tempDirectory(t, prefix) {
  const directory = await mkdtemp(path.join(await realpath(tmpdir()), prefix));
  t.after(() => rm(directory, {recursive:true, force:true, maxRetries:3}));
  return directory;
}
