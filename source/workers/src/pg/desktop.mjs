import {createHash} from 'node:crypto';
import {validDesktop} from '../../../webos/ddli-api/src/lib/contracts.mjs';
import {stableStringify} from '../../../webos/ddli-lite/src/sync-protocol.mjs';

const rejected = (status, code, message) => Object.assign(new Error(message), {status, code});
const validRevision = n => Number.isSafeInteger(n) && n >= 0;
const validOperation = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

export function createDesktopStore(withClient) {
  async function read(ownerId) {
    const result = await withClient(async db => (await db.query(
      "SELECT revision,document FROM aitab_lite.documents WHERE owner_id=$1 AND kind='desktop'", [ownerId],
    )).rows[0] || null);
    if (!result) return {revision: 0, desktop: null};
    const revision = Number(result.revision);
    if (!validRevision(revision) || revision < 1 || !validDesktop(result.document)) {
      throw rejected(502, 'INVALID_DOCUMENT', '云端布局数据无效');
    }
    return {revision, desktop: result.document};
  }

  async function write(ownerId, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(k=>!['desktop','operationId','expectedRevision'].includes(k)) ||
        !validRevision(input.expectedRevision) || !validOperation(input.operationId) || !validDesktop(input.desktop) ||
        Object.keys(input.desktop).some(k=>!['schemaVersion','baseConfig','navConfig','unionConfig'].includes(k)) ||
        ('unionConfig' in input.desktop&&!Array.isArray(input.desktop.unionConfig))) {
      throw rejected(400, 'INVALID_LAYOUT_WRITE', '布局请求无效');
    }
    const encoded = JSON.stringify(input.desktop);
    if(Buffer.byteLength(encoded)>500000)throw rejected(413,'LAYOUT_TOO_LARGE','布局超出大小限制');
    const requestHash = createHash('sha256').update(`${input.expectedRevision}\n${stableStringify(input.desktop)}`).digest('hex');
    return withClient(async db => {
      await db.query('BEGIN');
      try {
        // The account exists even on its first save; locking it serializes
        // initial inserts and duplicate operations before either reads receipts.
        const owner=await db.query('SELECT id FROM aitab_lite.members WHERE id=$1 FOR UPDATE',[ownerId]);
        if(!owner.rowCount)throw rejected(401,'REQUEST_REJECTED','未登录');
        const receipt = (await db.query(
          'SELECT request_hash,result FROM aitab_lite.sync_receipts AS receipt WHERE owner_id=$1 AND request_id=$2 FOR UPDATE OF receipt',
          [ownerId, input.operationId],
        )).rows[0];
        if (receipt) {
          if (receipt.request_hash !== requestHash) throw rejected(409, 'OPERATION_ID_REUSED', '操作 ID 已用于其他布局');
          await db.query('COMMIT');
          return receipt.result;
        }
        const current = (await db.query(
          "SELECT revision FROM aitab_lite.documents WHERE owner_id=$1 AND kind='desktop' FOR UPDATE", [ownerId],
        )).rows[0];
        const revision = current ? Number(current.revision) : 0;
        if (!validRevision(revision) || revision !== input.expectedRevision) {
          throw rejected(409, 'REVISION_CONFLICT', '云端布局版本已变化');
        }
        if (revision >= Number.MAX_SAFE_INTEGER) throw rejected(409, 'REVISION_CONFLICT', '布局版本已达到上限');
        const next = revision + 1;
        if (current) {
          await db.query("UPDATE aitab_lite.documents SET revision=$2,document=$3::jsonb,updated_at=clock_timestamp() WHERE owner_id=$1 AND kind='desktop'", [ownerId, next, encoded]);
        } else {
          await db.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES($1,'desktop',$2,$3::jsonb)", [ownerId, next, encoded]);
        }
        const result = {revision: next};
        await db.query('INSERT INTO aitab_lite.sync_receipts(owner_id,request_id,request_hash,result) VALUES($1,$2,$3,$4::jsonb)', [ownerId, input.operationId, requestHash, JSON.stringify(result)]);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      }
    });
  }
  return Object.freeze({read, write});
}
