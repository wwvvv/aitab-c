import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { lockNotesState, advanceSyncTimestamp } from './notes-v2-state.mjs'
import { validDesktop, validApps } from '../../ddli-api/src/lib/contracts.mjs'
import {retireMiniGamesDesktop} from './app-center-games-cutover.mjs';
import {removeRetiredDesktop} from './retired-components.mjs';

const failure = status => Object.assign(new Error('Document request rejected'), { status })
const validators = { desktop: validDesktop, apps: validApps }
function kindCheck(kind) {
  if (!Object.hasOwn(validators, kind)) throw failure(400)
}
export function sessionHash(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(token)) throw failure(401)
  return createHash('sha256').update(token).digest('hex')
}

// No module-level pool, environment reads, migration, or implicit credentials.
// Row locks serialize writes with logout/disable, not just a prior HTTP check.
export function createSessionTransaction(pool) {
  async function transaction(token, operation) {
    const hash = sessionHash(token)
    const db = await pool.connect()
    // A caller that already opened a transaction hands over a joined connection:
    // no nested BEGIN, and the outer owner keeps COMMIT/ROLLBACK and release.
    const joined = Boolean(db.inTransaction)
    try {
      if (!joined) await db.query('BEGIN')
      // Discover immutable owner, then lock in the same order as login/logout:
      // member first, session second. A join's physical lock order is not stable.
      const owner = (await db.query('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1', [hash])).rows[0]?.member_id
      if (!owner) throw failure(401)
      const member = (await db.query('SELECT id FROM aitab_lite.members WHERE id=$1 AND NOT disabled FOR SHARE', [owner])).rows[0]
      if (!member) throw failure(401)
      const session = (await db.query(`SELECT member_id FROM aitab_lite.sessions
        WHERE token_hash=$1 AND member_id=$2 AND NOT revoked
        AND expires_at>clock_timestamp() FOR SHARE`, [hash, owner])).rows[0]
      if (!session) throw failure(401)
      // The predicate above can run BEFORE waiting on a row lock. Check real
      // time again after holding both locks, including when the locker changed
      // no row and PostgreSQL therefore has no new tuple to re-evaluate.
      const live = (await db.query(`SELECT 1 FROM aitab_lite.sessions
        WHERE token_hash=$1 AND expires_at>clock_timestamp()`, [hash])).rowCount
      if (!live) throw failure(401)
      const value = await operation(db, session.member_id)
      if (!joined) await db.query('COMMIT')
      return value
    } catch (error) {
      if (!joined) await db.query('ROLLBACK').catch(() => {})
      throw error
    } finally { db.release() }
  }
  return transaction
}

export function createDocuments(pool, { notesV2 = false } = {}) {
  const transaction = createSessionTransaction(pool)
  async function select(db, owner, kind) {
    const row = (await db.query(`SELECT revision,document FROM aitab_lite.documents
      WHERE owner_id=$1 AND kind=$2`, [owner, kind])).rows[0]
    if (!row) return null
    const revision = Number(row.revision)
    if (!Number.isSafeInteger(revision) || revision < 1 || !validators[kind](row.document)) throw failure(502)
    return { revision, document:kind==='desktop'?removeRetiredDesktop(retireMiniGamesDesktop(row.document)):row.document }
  }
  return Object.freeze({
    read(token, kind) {
      kindCheck(kind)
      return transaction(token, async (db, owner) => {
        const state = notesV2 && kind === 'apps' ? await lockNotesState(db, owner) : null
        return { owner, stored: await select(db, owner, kind), ...(state ? {notesV2:state.enabled} : {}) }
      })
    },
    write(token, kind, expectedRevision, document) {
      kindCheck(kind)
      if(kind==='desktop')document=removeRetiredDesktop(retireMiniGamesDesktop(document))
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
          expectedRevision >= Number.MAX_SAFE_INTEGER || !validators[kind](document) ||
          Buffer.byteLength(JSON.stringify(document)) > 500000) throw failure(400)
      return transaction(token, async (db, owner) => {
        const state = await lockNotesState(db, owner)
        if (notesV2 && kind === 'apps') {
          // Serialize legacy writes with migration and sync.
          if (state.enabled) {
            const previous = await select(db, owner, kind)
            if (!isDeepStrictEqual(document.notes, previous?.document.notes || []))
              return { owner, conflict:true, currentRevision:previous?.revision || 0, notesV2:true }
          }
        }
        const result = expectedRevision === 0
          ? await db.query(`INSERT INTO aitab_lite.documents(owner_id,kind,revision,document)
              VALUES($1,$2,1,$3::jsonb) ON CONFLICT(owner_id,kind) DO NOTHING RETURNING revision`,
            [owner, kind, JSON.stringify(document)])
          : await db.query(`UPDATE aitab_lite.documents SET document=$3::jsonb,
              revision=revision+1,updated_at=now() WHERE owner_id=$1 AND kind=$2
              AND revision=$4 RETURNING revision`, [owner, kind, JSON.stringify(document), expectedRevision])
        if (!result.rowCount) return { owner, conflict: true, currentRevision: (await select(db, owner, kind))?.revision || 0 }
        await advanceSyncTimestamp(db, owner)
        return { owner, revision: Number(result.rows[0].revision) }
      })
    },
  })
}
