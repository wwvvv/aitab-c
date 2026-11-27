import bcrypt from 'bcryptjs'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { sessionHash } from './documents.mjs'
import { profileUpdate } from './profile.mjs'

const failure = status => Object.assign(new Error('Authentication unavailable or credentials invalid'), { status })
const userDTO = row => ({ id: row.id, username: row.username, nickname: row.nickname || '', email: row.email || '', avatar: row.avatar || '' })
export function canonicalUsername(value) {
  if (typeof value !== 'string') throw failure(400)
  const username = value.trim().toLowerCase()
  if (!/^[a-z0-9_.@+\-]{3,254}$/.test(username)) throw failure(400)
  return username
}
function passwordInput(value) {
  // bcrypt truncates at 72 bytes; reject rather than silently accepting aliases.
  if (typeof value !== 'string' || !value || Buffer.byteLength(value, 'utf8') > 72 || value.includes('\0')) throw failure(400)
  return value
}

export function createAuth({ pool }) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') throw Error('Database pool required')
  // Generated once per runtime, never a real user credential or a fixed login.
  let dummyHash
  const dummy = () => dummyHash ||= bcrypt.hash(randomBytes(32).toString('hex'), 12)
  async function charge(key, limit) {
    const result = await pool.query(`INSERT INTO aitab_lite.login_buckets(key,window_start,attempts)
      VALUES($1,date_trunc('minute',clock_timestamp()),1)
      ON CONFLICT(key) DO UPDATE SET
        attempts=CASE WHEN aitab_lite.login_buckets.window_start=EXCLUDED.window_start
          THEN LEAST(aitab_lite.login_buckets.attempts+1,1000000) ELSE 1 END,
        window_start=EXCLUDED.window_start RETURNING attempts`, [key])
    if (result.rows[0].attempts > limit) throw failure(429)
  }
  async function transaction(operation) {
    const db = await pool.connect()
    try {
      await db.query('BEGIN')
      const result = await operation(db)
      await db.query('COMMIT')
      return result
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {})
      throw error
    } finally { db.release() }
  }
  return Object.freeze({
    async registrationStatus() {
      return {registrationOpen:(await pool.query('SELECT registration_open FROM aitab_lite.site_settings WHERE singleton')).rows[0]?.registration_open === true};
    },
    async register(inputUsername,inputPassword) {
      if(typeof inputUsername!=='string'||!/^[a-zA-Z0-9_]{3,24}$/.test(inputUsername)||typeof inputPassword!=='string'||inputPassword.length<8)throw failure(400);
      const username=canonicalUsername(inputUsername),password=passwordInput(inputPassword);
      await charge('global',120);
      return transaction(async db=>{
        const settings=(await db.query('SELECT registration_open,default_desktop FROM aitab_lite.site_settings WHERE singleton FOR SHARE')).rows[0];
        if(!settings?.registration_open)throw failure(403);
        const id=randomUUID(),hash=await bcrypt.hash(password,12);
        try { await db.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$2)',[id,username,hash]); }
        catch(error){if(error.code==='23505')throw failure(409);throw error;}
        if(settings.default_desktop)await db.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES($1,'desktop',1,$2)",[id,settings.default_desktop]);
        return {username};
      });
    },
    async login(inputUsername, inputPassword) {
      const username = canonicalUsername(inputUsername), password = passwordInput(inputPassword)
      await charge('global', 120)
      // Global budget bounds new keys even when every request names a new user.
      await pool.query("DELETE FROM aitab_lite.login_buckets WHERE window_start < clock_timestamp()-interval '15 minutes'")
      await charge(createHash('sha256').update('login\0').update(username).digest('hex'), 5)
      const original = (await pool.query(`SELECT id,username,password_hash,disabled
        FROM aitab_lite.members WHERE username=$1`, [username])).rows[0]
      const valid = await bcrypt.compare(password, original?.password_hash || await dummy())
      if (!valid || !original || original.disabled) throw failure(401)
      return transaction(async db => {
        // Verify again after obtaining the same per-member lock used by disable,
        // logout and document writes. Password changes cannot race a fresh login.
        const current = (await db.query(`SELECT id,username,password_hash,disabled,nickname,email,avatar
          FROM aitab_lite.members WHERE id=$1 FOR UPDATE`, [original.id])).rows[0]
        if (!current || current.disabled || current.username !== username || current.password_hash !== original.password_hash) throw failure(401)
        const active = (await db.query(`SELECT count(*)::int AS count FROM aitab_lite.sessions
          WHERE member_id=$1 AND NOT revoked AND expires_at>now()`, [current.id])).rows[0].count
        if (active >= 10) throw failure(429)
        const token = randomBytes(32).toString('base64url')
        const row = (await db.query(`INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at)
          VALUES($1,$2,now()+interval '1 hour') RETURNING expires_at`, [sessionHash(token), current.id])).rows[0]
        return { token, user: userDTO(current), expiresAt: new Date(row.expires_at).getTime() }
      })
    },
    async updateProfile(token,input) {
      const update=profileUpdate(input), field=Object.hasOwn(update,'nickname')?'nickname':'avatar'
      const digest=sessionHash(token)
      await transaction(async db=>{
        const owner=(await db.query(`SELECT m.id FROM aitab_lite.members m JOIN aitab_lite.sessions s ON s.member_id=m.id
          WHERE s.token_hash=$1 AND NOT s.revoked AND NOT m.disabled AND s.expires_at>clock_timestamp() FOR UPDATE OF m`,[digest])).rows[0]
        if(!owner)throw failure(401)
        const updated=await db.query(`UPDATE aitab_lite.members SET ${field}=$2 WHERE id=$1 AND NOT disabled
          AND EXISTS(SELECT 1 FROM aitab_lite.sessions WHERE token_hash=$3 AND member_id=$1 AND NOT revoked AND expires_at>clock_timestamp())`,[owner.id,update[field],digest])
        if(!updated.rowCount)throw failure(401)
      })
    },
    async changePassword(token, inputCurrentPassword, inputNewPassword) {
      const currentPassword = passwordInput(inputCurrentPassword), newPassword = passwordInput(inputNewPassword)
      if (newPassword.length < 8) throw failure(400)
      const digest = sessionHash(token)
      const owner = (await pool.query(`SELECT member_id FROM aitab_lite.sessions
        WHERE token_hash=$1 AND NOT revoked AND expires_at>clock_timestamp()`, [digest])).rows[0]?.member_id
      if (!owner) throw failure(401)
      await charge('global', 120)
      await charge(createHash('sha256').update('password\0').update(owner).digest('hex'), 5)
      return transaction(async db => {
        // Keep the same member-first lock order as login/logout. Recheck the
        // session after waiting so a revoked session cannot change a password.
        const member = (await db.query(`SELECT id,password_hash FROM aitab_lite.members
          WHERE id=$1 AND NOT disabled FOR UPDATE`, [owner])).rows[0]
        if (!member || !(await db.query(`SELECT 1 FROM aitab_lite.sessions
          WHERE token_hash=$1 AND member_id=$2 AND NOT revoked AND expires_at>clock_timestamp()`,
          [digest, owner])).rowCount) throw failure(401)
        if (!await bcrypt.compare(currentPassword, member.password_hash)) throw failure(400)
        const hash = await bcrypt.hash(newPassword, 12)
        await db.query('UPDATE aitab_lite.members SET password_hash=$2 WHERE id=$1', [owner, hash])
        await db.query('UPDATE aitab_lite.sessions SET revoked=true WHERE member_id=$1', [owner])
      })
    },
    async deleteAccount(token,inputCurrentPassword) {
      const password=passwordInput(inputCurrentPassword), digest=sessionHash(token)
      const owner=(await pool.query(`SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1 AND NOT revoked AND expires_at>clock_timestamp()`,[digest])).rows[0]?.member_id
      if(!owner)throw failure(401)
      await charge('global',120)
      await charge(createHash('sha256').update('password\0').update(owner).digest('hex'),5)
      await transaction(async db=>{
        const member=(await db.query('SELECT id,password_hash FROM aitab_lite.members WHERE id=$1 AND NOT disabled FOR UPDATE',[owner])).rows[0]
        if(!member || !(await db.query('SELECT 1 FROM aitab_lite.sessions WHERE token_hash=$1 AND member_id=$2 AND NOT revoked AND expires_at>clock_timestamp()',[digest,owner])).rowCount)throw failure(401)
        if(!await bcrypt.compare(password,member.password_hash))throw failure(400)
        if((await db.query('SELECT 1 FROM aitab_lite.administrators WHERE member_id=$1',[owner])).rowCount)throw failure(403)
        if((await db.query("SELECT 1 FROM aitab_lite.assets WHERE owner_id=$1 AND status<>'deleted' UNION ALL SELECT 1 FROM aitab_lite.asset_uploads WHERE owner_id=$1 LIMIT 1",[owner])).rowCount)throw failure(409)
        for(const table of ['ai_runs','ai_conversations','ai_accounts','notes_receipts','notes_v2','notes_state','history_receipts','history_snapshots','reader_books','app_center_ratings','app_center_acquisitions','documents']){
          await db.query('DELETE FROM aitab_lite.'+table+' WHERE owner_id=$1',[owner])
        }
        await db.query('DELETE FROM aitab_lite.sessions WHERE member_id=$1',[owner])
        await db.query('DELETE FROM aitab_lite.members WHERE id=$1',[owner])
      })
    },
    async session(token) {
      let hash
      try { hash = sessionHash(token) } catch { return null }
      const row = (await pool.query(`SELECT m.id,m.username,m.nickname,m.email,m.avatar,s.expires_at
        FROM aitab_lite.sessions s JOIN aitab_lite.members m ON m.id=s.member_id
        WHERE s.token_hash=$1 AND NOT s.revoked AND NOT m.disabled AND s.expires_at>now()`, [hash])).rows[0]
      return row ? { user: userDTO(row), expiresAt: new Date(row.expires_at).getTime() } : null
    },
    async logout(token) {
      let hash
      try { hash = sessionHash(token) } catch { return }
      await transaction(async db => {
        const row = (await db.query('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1', [hash])).rows[0]
        if (!row) return
        await db.query('SELECT id FROM aitab_lite.members WHERE id=$1 FOR UPDATE', [row.member_id])
        await db.query('UPDATE aitab_lite.sessions SET revoked=true WHERE token_hash=$1', [hash])
      })
    },
    // Operator/service entry only. Deliberately not exposed as a public route.
    async disable(memberId) {
      if (typeof memberId !== 'string' || !memberId || memberId.length > 120) throw failure(400)
      await transaction(async db => {
        await db.query('SELECT id FROM aitab_lite.members WHERE id=$1 FOR UPDATE', [memberId])
        await db.query('UPDATE aitab_lite.members SET disabled=true WHERE id=$1', [memberId])
        await db.query('UPDATE aitab_lite.sessions SET revoked=true WHERE member_id=$1', [memberId])
      })
    },
  })
}
