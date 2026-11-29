// Administrator RBAC on PostgreSQL.
//
// Flow: verified Access claims -> member lookup by email -> role set from
// admin_roles -> operation permission check. A role grants a fixed set of
// operations; an operation with no matching role is denied, never defaulted.
//
// Every allow and deny lands in audit_events with the actor and request id, so a
// reviewer can reconstruct who did what.
import {withClient, transaction, setLocal, advisoryXactLock} from '../db/pg.mjs';

export const ROLES = Object.freeze([
  'platform_admin',
  'app_reviewer',
  'operations',
  'support',
  'finance',
]);

// operation -> roles allowed to perform it. Absence means nobody.
const PERMISSIONS = Object.freeze({
  'admin.session.read': ['platform_admin', 'app_reviewer', 'operations', 'support', 'finance'],
  'admin.dashboard.read': ['platform_admin', 'app_reviewer', 'operations'],
  'admin.audit.read': ['platform_admin', 'operations'],
  'admin.role.grant': ['platform_admin'],
  'admin.role.revoke': ['platform_admin'],
  'admin.app.capabilities': ['platform_admin'],
  'admin.app.review': ['platform_admin', 'app_reviewer'],
  'admin.publish.control': ['platform_admin', 'operations'],
  'admin.refund.issue': ['platform_admin', 'finance'],
  'admin.creator.restrict': ['platform_admin'],
  // The registration switch decides who may create an account, so it is an
  // operational control rather than support tooling.
  'admin.settings.registration': ['platform_admin', 'operations'],
});

export const OPERATIONS = Object.freeze(Object.keys(PERMISSIONS));

export function rolesFor(operation) {
  return PERMISSIONS[operation] || [];
}

export function can(roles, operation) {
  const allowed = PERMISSIONS[operation];
  if (!allowed) return false;
  return roles.some((role) => allowed.includes(role));
}

export const accessDenied = (message = '请求被拒绝') =>
  Object.assign(new Error(message), {status: 403, code: 'ACCESS_DENIED'});

const notAdmin = () => Object.assign(new Error('请求被拒绝'), {status: 403, code: 'NOT_ADMIN'});

// Resolves the Access identity to an administrator account and its roles.
// A verified Access user without a member row or without any role is denied;
// the Access assertion alone never grants platform privileges.
export async function resolveActor(env, claims) {
  const email = String(claims.email || '').toLowerCase();
  if (!email) throw notAdmin();

  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT m.id, m.username, m.email, m.disabled,
              COALESCE((SELECT array_agg(r.role ORDER BY r.role)
                        FROM aitab_lite.admin_roles r WHERE r.member_id = m.id), '{}') AS roles
         FROM aitab_lite.members m
        WHERE lower(m.email) = $1
        LIMIT 1`,
      [email],
    );
    const member = rows[0];
    if (!member || member.disabled) throw notAdmin();
    if (!member.roles.length) throw notAdmin();
    return {id: member.id, username: member.username, email: member.email, roles: member.roles};
  });
}

export async function auditEvent(env, {actor, action, resourceType, resourceId, requestId, result, detail}) {
  return withClient(env, async (client) => {
    await client.query(
      `INSERT INTO aitab_lite.audit_events
         (actor_id, actor_role, action, resource_type, resource_id, request_id, result, detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        actor?.id || null,
        actor?.roles?.join(',') || null,
        action,
        resourceType,
        resourceId || null,
        requestId || null,
        result,
        detail ? JSON.stringify(detail) : null,
      ],
    );
  });
}

// Authorisation check that also writes the audit row, so a denial is as traceable
// as a success.
export async function authorize(env, {actor, operation, resourceType, resourceId, requestId}) {
  const ok = can(actor.roles, operation);
  await auditEvent(env, {
    actor,
    action: operation,
    resourceType,
    resourceId,
    requestId,
    result: ok ? 'allow' : 'deny',
  });
  if (!ok) throw accessDenied();
  return ok;
}

// Role change is serialised per member with a transaction-scoped advisory lock:
// two concurrent grants cannot interleave into an unexpected role set.
export async function grantRole(env, {actor, memberId, role, requestId}) {
  if (!ROLES.includes(role)) throw Object.assign(new Error('角色不存在'), {status: 400});
  if (memberId === actor.id && role === 'platform_admin') {
    // Self-escalation is denied; another platform_admin must grant it.
    await auditEvent(env, {
      actor, action: 'admin.role.grant', resourceType: 'member', resourceId: memberId,
      requestId, result: 'deny', detail: {role, reason: 'self_escalation'},
    });
    throw accessDenied();
  }

  return withClient(env, async (client) => {
    const changes = await transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actor.id);
      // Lock on the target member id hashed to a bigint, transaction-scoped.
      await advisoryXactLock(tx, Number.parseInt(memberId.replace(/-/g, '').slice(0, 15), 16) & 0x7fffffffffffffff);
      const exists = await tx.query('SELECT 1 FROM aitab_lite.members WHERE id = $1', [memberId]);
      if (!exists.rowCount) throw Object.assign(new Error('账号不存在'), {status: 404});
      const inserted = await tx.query(
        `INSERT INTO aitab_lite.admin_roles(member_id, role, granted_by)
         VALUES ($1,$2,$3)
         ON CONFLICT (member_id, role) DO NOTHING
         RETURNING role`,
        [memberId, role, actor.id],
      );
      const roles = await tx.query(
        'SELECT array_agg(role ORDER BY role) AS roles FROM aitab_lite.admin_roles WHERE member_id = $1',
        [memberId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, actor_role, action, resource_type, resource_id, request_id, result, detail)
         VALUES ($1,$2,'admin.role.grant','member',$3,$4,'allow',$5)`,
        [actor.id, actor.roles.join(','), memberId, requestId, JSON.stringify({role, created: inserted.rowCount > 0})],
      );
      return roles.rows[0].roles;
    });
    return {memberId, role, roles: changes};
  });
}

export async function revokeRole(env, {actor, memberId, role, requestId}) {
  if (!ROLES.includes(role)) throw Object.assign(new Error('角色不存在'), {status: 400});
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actor.id);
      await advisoryXactLock(tx, Number.parseInt(memberId.replace(/-/g, '').slice(0, 15), 16) & 0x7fffffffffffffff);
      const removed = await tx.query(
        'DELETE FROM aitab_lite.admin_roles WHERE member_id = $1 AND role = $2 RETURNING role',
        [memberId, role],
      );
      const remaining = await tx.query(
        'SELECT COALESCE(array_agg(role ORDER BY role), \'{}\') AS roles FROM aitab_lite.admin_roles WHERE member_id = $1',
        [memberId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, actor_role, action, resource_type, resource_id, request_id, result, detail)
         VALUES ($1,$2,'admin.role.revoke','member',$3,$4,$5,$6)`,
        [
          actor.id, actor.roles.join(','), memberId, requestId,
          removed.rowCount ? 'allow' : 'deny',
          JSON.stringify({role, removed: removed.rowCount > 0}),
        ],
      );
      return {memberId, role, roles: remaining.rows[0].roles};
    });
  });
}

export async function readAudit(env, {limit = 50} = {}) {
  const capped = Math.max(1, Math.min(Number(limit) || 50, 200));
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT id, actor_id, actor_role, action, resource_type, resource_id,
              request_id, result, detail, created_at
         FROM aitab_lite.audit_events
        ORDER BY id DESC
        LIMIT $1`,
      [capped],
    );
    return rows;
  });
}
