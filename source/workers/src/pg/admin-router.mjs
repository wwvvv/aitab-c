// Management API for /open/api/v1/*.
//
// Every request passes Access verification first. A valid Access assertion with
// no matching administrator account, or with no role, is denied: the assertion
// proves identity to Cloudflare, not authority inside the platform.
//
// Routes are (method, pattern, operation) triples. `operation` is the RBAC key
// checked before the handler runs, so a route cannot exist without a permission
// that guards it.
//
// CSRF: the token is derived from the verified Access assertion and handed out
// by GET /open/api/v1/session. A mutation must send it back in X-CSRF-Token;
// Origin and Sec-Fetch-Site are checked in the same step.
import {withCors, assertCsrf} from '../security/cors.mjs';
import {verifyAccessJwt} from '../security/access.mjs';
import {resolveActor, authorize, grantRole, revokeRole, readAudit, ROLES} from './rbac.mjs';
import {getRegistration, setRegistration} from './registration.mjs';
import {csrfFor} from '../../../webos/ddli-api/src/lib/contracts.mjs';
import {
  listReviewQueue, claimReview, decideReview, listReviews, publishRelease, createPreviewTicket,
  getAdminRelease, consumePreviewTicket, listPublishableReleases,
  suspendApp, resumeApp, rollbackApp, listPublicationEvents,
} from './publication.mjs';
import {restrictCreator} from './creator-agreement.mjs';
import {getAppCapabilities, setAppCapabilities} from './runtime-capabilities.mjs';
import {withClient} from '../db/pg.mjs';

const creatorRestriction = async (ctx, action) => {
  const memberId = ctx.body?.memberId;
  const reason = ctx.body?.reason;
  if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)
      || Object.keys(ctx.body).some((key) => !['memberId', 'reason'].includes(key))
      || typeof memberId !== 'string' || !memberId.trim()
      || typeof reason !== 'string' || !reason.trim() || reason.length > 1000) {
    throw badInput();
  }
  return {
    ...(await ctx.creatorRestrictions.restrictCreator(ctx.env, {
      memberId: memberId.trim(),
      action,
      actorId: ctx.actor.id,
      requestId: ctx.requestId,
      reason: reason.trim(),
    })),
    requestId: ctx.requestId,
  };
};

const DEFAULT_CREATOR_RESTRICTIONS = Object.freeze({restrictCreator});
const DEFAULT_REGISTRATION = Object.freeze({getRegistration, setRegistration});
const DEFAULT_RUNTIME_CAPABILITIES = Object.freeze({getAppCapabilities, setAppCapabilities});


const json = (status, body) => Response.json(body, {
  status,
  headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
});

const badInput = (message = '请求参数不正确') =>
  Object.assign(new Error(message), {status: 400, code: 'BAD_INPUT'});

// The switch is a single boolean and nothing else. Extra keys are refused so a
// caller cannot smuggle a second setting into the same write.
function registrationInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badInput();
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'registrationOpen' || typeof body.registrationOpen !== 'boolean') {
    throw badInput();
  }
  return body.registrationOpen;
}

function compile(pattern) {
  const names = [];
  const source = pattern.replace(/:([A-Za-z]+)/g, (_, name) => {
    names.push(name);
    return '([^/]+)';
  });
  return {regex: new RegExp(`^${source}$`), names};
}

const ROUTES = [
  ['GET', '/open/api/v1/session', 'admin.session.read', async (ctx) => ({
    actor: ctx.actor, roles: ROLES, csrfToken: ctx.csrfToken,
    requestId: ctx.requestId,
  })],
  ['GET', '/open/api/v1/overview', 'admin.dashboard.read', ctx => withClient(ctx.env, async client => {
    const {rows:[counts]}=await client.query(`SELECT
      (SELECT count(*)::int FROM aitab_lite.catalog_releases WHERE status IN ('submitted','in_review')) AS pending,
      (SELECT count(DISTINCT app_id)::int FROM aitab_lite.catalog_releases WHERE status='published') AS published`);
    const {rows:events}=await client.query(`SELECT action,target,result,time FROM (
      SELECT action,resource_id AS target,result,created_at AS time FROM aitab_lite.audit_events
      WHERE actor_id=$1 AND resource_type IN ('member','creator')
      UNION ALL
      SELECT action,app_id || ' ' || COALESCE(detail->>'version','') AS target,'allow' AS result,created_at AS time
      FROM aitab_lite.publication_events WHERE actor_id=$1
    ) recent ORDER BY time DESC,action,target LIMIT 20`,[ctx.actor.id]);
    return {...counts,events};
  })],

  // Registration switch. Reads require the permission too, so the value does
  // not become an anonymous oracle through this surface. The write is attributed
  // to the resolved actor; the register endpoint re-checks the value inside its
  // own database transaction, so closing here takes effect on the next attempt.
  ['GET', '/open/api/v1/settings/registration', 'admin.settings.registration',
    async (ctx) => ctx.registration.getRegistration(ctx.env)],

  ['PUT', '/open/api/v1/settings/registration', 'admin.settings.registration',
    async (ctx) => ctx.registration.setRegistration(ctx.env, registrationInput(ctx.body), ctx.actor.id)],

  ['GET', '/open/api/v1/audit', 'admin.audit.read', async (ctx) => ({
    events: await readAudit(ctx.env, {limit: ctx.url.searchParams.get('limit')}),
    requestId: ctx.requestId,
  })],

  ['POST', '/open/api/v1/roles', 'admin.role.grant', async (ctx) => ({
    ...(await grantRole(ctx.env, {
      actor: ctx.actor, memberId: ctx.body?.memberId, role: ctx.body?.role, requestId: ctx.requestId,
    })),
    requestId: ctx.requestId,
  })],

  ['DELETE', '/open/api/v1/roles', 'admin.role.revoke', async (ctx) => ({
    ...(await revokeRole(ctx.env, {
      actor: ctx.actor, memberId: ctx.body?.memberId, role: ctx.body?.role, requestId: ctx.requestId,
    })),
    requestId: ctx.requestId,
  })],

  // Creator qualification is opt-in via the signed agreement. Admins may only
  // restrict it; these routes intentionally expose no activation operation.
  ['POST', '/open/api/v1/creators/ban', 'admin.creator.restrict',
    async (ctx) => creatorRestriction(ctx, 'ban')],
  ['POST', '/open/api/v1/creators/unban', 'admin.creator.restrict',
    async (ctx) => creatorRestriction(ctx, 'unban')],

  ['POST', '/open/api/v1/creators/revoke', 'admin.creator.restrict',
    async (ctx) => creatorRestriction(ctx, 'revoke')],


  // Review queue. A reviewer reads the report produced at upload, not a
  // description written by the uploader.
  ['GET', '/open/api/v1/apps/:appId/capabilities', 'admin.app.capabilities',
    async (ctx) => ({
      ...(await ctx.runtimeCapabilities.getAppCapabilities(ctx.env,{appId:ctx.params.appId})),
      requestId:ctx.requestId,
    })],
  ['PUT', '/open/api/v1/apps/:appId/capabilities', 'admin.app.capabilities',
    async (ctx) => ({
      ...(await ctx.runtimeCapabilities.setAppCapabilities(ctx.env,{
        appId:ctx.params.appId,capabilities:ctx.body,actor:ctx.actor,requestId:ctx.requestId,
      })),
      requestId:ctx.requestId,
    })],


  ['GET', '/open/api/v1/reviews', 'admin.app.review', async (ctx) => ({
    ...(await listReviewQueue(ctx.env, {limit: ctx.url.searchParams.get('limit')})),
    requestId: ctx.requestId,
  })],
  ['GET', '/open/api/v1/releases/:releaseId', 'admin.app.review',
    async (ctx) => ({release: await getAdminRelease(ctx.env, {releaseId: ctx.params.releaseId}), requestId: ctx.requestId})],
  ['POST', '/open/api/v1/releases/:releaseId/preview', 'admin.app.review', async ctx => {
    const actorId=ctx.actor.id;
    const ticket=await createPreviewTicket(ctx.env,{actorId,releaseId:ctx.params.releaseId,role:'reviewer'});
    const {appId,version,entryUrl,expiresAt}=await consumePreviewTicket(ctx.env,{actorId,ticketId:ticket.ticketId,secret:ticket.secret,audience:'reviewer'});
    return {appId,version,entryUrl,expiresAt,requestId:ctx.requestId};
  }],
  ['POST', '/open/api/v1/reviews/:releaseId/claim', 'admin.app.review', async (ctx) => ({
    ...(await claimReview(ctx.env, {reviewerId: ctx.actor.id, releaseId: ctx.params.releaseId})),
    requestId: ctx.requestId,
  })],

  ['POST', '/open/api/v1/releases/:releaseId/decision', 'admin.app.review', async (ctx) => ({
    ...(await decideReview(ctx.env, {
      reviewerId: ctx.actor.id,
      releaseId: ctx.params.releaseId,
      input: ctx.body || {},
    })),
    requestId: ctx.requestId,
  })],

  ['GET', '/open/api/v1/releases/:releaseId/reviews', 'admin.app.review', async (ctx) => ({
    ...(await listReviews(ctx.env, {releaseId: ctx.params.releaseId})),
    requestId: ctx.requestId,
  })],

  // Publishing is a separate permission from reviewing: the person who approves
  // a build is not required to be the person who pushes it live.
  ['GET', '/open/api/v1/publications', 'admin.publish.control', async ctx => ({
    ...(await listPublishableReleases(ctx.env)),requestId:ctx.requestId,
  })],
  ['POST', '/open/api/v1/releases/:releaseId/publish', 'admin.publish.control', async (ctx) => ({
    ...(await publishRelease(ctx.env, {
      actorId: ctx.actor.id,
      releaseId: ctx.params.releaseId,
      reason: ctx.body?.reason || '',
    })),
    requestId: ctx.requestId,
  })],

  ['POST', '/open/api/v1/apps/:appId/suspend', 'admin.publish.control', async (ctx) => ({
    ...(await suspendApp(ctx.env, {
      actorId: ctx.actor.id, appId: ctx.params.appId, reason: ctx.body?.reason,
    })),
    requestId: ctx.requestId,
  })],
  ['POST', '/open/api/v1/apps/:appId/resume', 'admin.publish.control', async (ctx) => ({
    ...(await resumeApp(ctx.env, {
      actorId: ctx.actor.id, appId: ctx.params.appId, reason: ctx.body?.reason || '',
    })),
    requestId: ctx.requestId,
  })],

  ['POST', '/open/api/v1/apps/:appId/rollback', 'admin.publish.control', async (ctx) => ({
    ...(await rollbackApp(ctx.env, {
      actorId: ctx.actor.id,
      appId: ctx.params.appId,
      channel: ctx.body?.channel || 'stable',
      version: ctx.body?.version,
      reason: ctx.body?.reason || '',
    })),
    requestId: ctx.requestId,
  })],

  ['GET', '/open/api/v1/apps/:appId/events', 'admin.publish.control', async (ctx) => ({
    ...(await listPublicationEvents(ctx.env, {
      appId: ctx.params.appId,
      limit: ctx.url.searchParams.get('limit'),
    })),
    requestId: ctx.requestId,
  })],
];

const COMPILED = ROUTES.map(([method, pattern, operation, handler]) => ({
  method, pattern, operation, handler, ...compile(pattern),
}));

function match(method, path) {
  for (const route of COMPILED) {
    if (route.method !== method) continue;
    const found = route.regex.exec(path);
    if (!found) continue;
    const params = {};
    route.names.forEach((name, index) => {
      params[name] = decodeURIComponent(found[index + 1]);
    });
    return {...route, params};
  }
  return null;
}

export function createAdminApi({
  env, csrfSecret, fetcher = fetch,
  verifyAccess = verifyAccessJwt,
  resolveAccessActor = resolveActor,
  authorizeOperation = authorize,
  registration = DEFAULT_REGISTRATION,
  creatorRestrictions = DEFAULT_CREATOR_RESTRICTIONS,
  runtimeCapabilities = DEFAULT_RUNTIME_CAPABILITIES,
}) {
  if (typeof csrfSecret !== 'string' || csrfSecret.length < 32) {
    throw new Error('WORKER_CONFIGURATION_INVALID');
  }
  return async function handleAdminApi(request) {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID();

    return withCors(env, request, 'admin', async () => {
      let claims;
      let csrfToken = '';
      try {
        claims = await verifyAccess({request, env, fetcher});
        // Bound to the Access subject, not to one assertion: Access rotates the
        // JWT during a long session, and a token that expired with it would
        // reject a legitimate write mid-page. The subject only ever leaves the
        // server through the session response.
        csrfToken = csrfFor(
          typeof claims.sub === 'string' && claims.sub ? claims.sub : String(claims.email || ''),
          csrfSecret,
        );
      } catch (error) {
        // Recorded without an actor: the caller never proved a platform identity.
        return json(403, {
          error: {code: error?.code || 'ACCESS_DENIED', message: '请求被拒绝', retryable: false},
          requestId,
        });
      }

      let actor;
      try {
        actor = await resolveAccessActor(env, claims);
      } catch {
        return json(403, {
          error: {code: 'NOT_ADMIN', message: '请求被拒绝', retryable: false},
          requestId,
        });
      }

      try {
        const method = request.method.toUpperCase();
        const route = match(method, url.pathname);
        if (!route) throw Object.assign(new Error('请求不存在'), {status: 404, code: 'NOT_FOUND'});

        if (method !== 'GET' && method !== 'HEAD') {
          // Access proves who the caller is, not that the request came from the
          // management page: the double-submit token closes that gap, and the
          // origin check inside assertCsrf refuses a cross-site form post.
          assertCsrf(env, request, {
            scope: 'admin',
            expectedToken: csrfToken,
          });
        }

        await authorizeOperation(env, {
          actor, operation: route.operation,
          resourceType: 'admin_api', resourceId: url.pathname, requestId,
        });

        // Only the routes that take a body read one; a GET must not consume the
        // stream before the handler sees the request.
        let body = null;
        if (method !== 'GET' && method !== 'HEAD') {
          body = await request.json().catch(() => null);
        }

        const data = await route.handler({
          env, actor, request, url, params: route.params, requestId, body,
          csrfToken, csrfSecret, registration, creatorRestrictions, runtimeCapabilities,
        });
        return json(200, {data});
      } catch (error) {
        const status = Number(error?.status) || 500;
        const unavailable = status === 503 || error?.code === 'DB_UNAVAILABLE';
        return json(unavailable ? 503 : status, {
          error: {
            code: error?.code || (unavailable ? 'DB_UNAVAILABLE' : 'REQUEST_REJECTED'),
            message: unavailable ? '服务暂不可用' : String(error?.message || '请求被拒绝'),
            retryable: unavailable,
          },
          requestId,
        });
      }
    });
  };
}
