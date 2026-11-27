import {createHash} from 'node:crypto';

// Reviewed original archive, shared by runtime and the migrated build pipeline.
// Updating the supplied inventory alone must never authorize a different archive.
export const ITAB_2331_INVENTORY_SHA256 = '6e3b811e0f8802583577e0305cbd335ef8a18d6271e4500f25cd89f02b90149c';
export const ITAB_2331_FILE_COUNT = 593;
export function verifyItab2331Inventory(inventory) {
  const reject = () => { throw Error('ITAB_2331_INPUT_REJECTED'); };
  if (inventory?.version !== '2.3.31' || inventory.entry !== 'newtab.html' ||
      !Array.isArray(inventory.files) || inventory.files.length !== ITAB_2331_FILE_COUNT) reject();
  const files = inventory.files.map(item => {
    if (!item || typeof item.path !== 'string' || !Number.isSafeInteger(item.bytes) || item.bytes < 0 ||
        typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256)) reject();
    return {path:item.path, bytes:item.bytes, sha256:item.sha256};
  });
  const canonical = {version:inventory.version, entry:inventory.entry, files};
  if (createHash('sha256').update(JSON.stringify(canonical)).digest('hex') !== ITAB_2331_INVENTORY_SHA256) reject();
  return canonical;
}
