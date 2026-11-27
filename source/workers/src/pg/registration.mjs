// Registration switch for the platform identity surface.
//
// One row holds the switch, and two callers share it: the public
// `/api/v1/auth/registration` read and the management write. Registration itself
// re-reads this row under a share lock inside the member-insert transaction, so
// closing the switch takes effect at the database write even when a cached page
// or an open tab still shows the button.
//
// The switch lives in its own table rather than the legacy `site_settings` row:
// the new platform starts empty, and retiring the old desktop must not move an
// operator's toggle by accident.
import {withClient, transaction, serviceUnavailable} from '../db/pg.mjs';

const reject = (status, message, code) =>
  Object.assign(new Error(message), {status, code});

const SETTING_MISSING = () => serviceUnavailable();

export async function getRegistration(env, {withClientImpl = withClient} = {}) {
  return withClientImpl(env, async (client) => {
    const {rows} = await client.query(
      'SELECT registration_open FROM aitab_lite.platform_settings WHERE singleton',
    );
    // A missing row is a configuration fault, never an implicit "open".
    if (!rows.length) throw SETTING_MISSING();
    return {registrationOpen: rows[0].registration_open === true};
  });
}

export async function setRegistration(env, registrationOpen, actorId, {withClientImpl = withClient} = {}) {
  if (typeof registrationOpen !== 'boolean') {
    throw reject(400, '请求被拒绝', 'BAD_REQUEST');
  }
  if (typeof actorId !== 'string' || !actorId) {
    throw reject(403, '请求被拒绝', 'ACCESS_DENIED');
  }

  return withClientImpl(env, async (client) => {
    return transaction(client, async (tx) => {
      const {rows} = await tx.query(
        `UPDATE aitab_lite.platform_settings
            SET registration_open = $1, updated_by = $2, updated_at = now()
          WHERE singleton
          RETURNING registration_open`,
        [registrationOpen, actorId],
      );
      if (!rows.length) throw SETTING_MISSING();
      const open = rows[0].registration_open === true;
      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, action, resource_type, resource_id, result, detail)
         VALUES ($1,'admin.registration.update','platform_settings','registration','allow',$2)`,
        [actorId, JSON.stringify({registrationOpen: open})],
      );
      return {registrationOpen: open};
    }, {actor: actorId});
  });
}
