// Platform API router for /api/v1/*.
//
// Routing is (method, pattern) with optional :params, because catalogue and
// invitation endpoints address a single resource. Three concerns stay separate:
//   - scope:      user origins only; the admin surface lives in admin-router
//   - session:    resolved once; anonymous callers are allowed on public reads
//   - CSRF:       required on every mutation except the pre-session two
//
// A database outage always surfaces as 503 「服务暂不可用」, never as a driver stack.
import {withCors, assertCsrf} from '../security/cors.mjs';
import {createIdentity} from './identity.mjs';
import {getRegistration} from './registration.mjs';
import {
  listPublicApps, getApp, addToLibrary, listLibrary, toggleFavorite,
  rateApp, removeRating, shareMetadata,
} from './catalog.mjs';
import {
  createInvitation, previewInvitation, redeemInvitation, disableInvitation, revokeGrant,
} from './invitations.mjs';
import {
  resolveApp, issueTicket, consumeTicket, endSession, bridgeCall, listClients,
} from './runtime.mjs';
import {
  createUpload, presignParts, completeMultipart, finalizeUpload, getUpload,
} from './uploads.mjs';
import {
  registerFile, listFiles, getFile, listReferences, addReference, removeReference, openFile,
} from './files-service.mjs';
import {
  listProducts, createOrder, listOrders, getOrder, listEntitlements, handleWebhook,
} from './commerce.mjs';
import {
  createCandidate, uploadPackage, submitForReview, listReviews, createPreviewTicket,
  consumePreviewTicket, activeRelease, listCreatorApps, listCreatorReleases, creatorRelease,
  creatorApp, updateCreatorApp, updateCandidate,
} from './publication.mjs';
import {readCreatorAgreement, signCreatorAgreement, assertCreatorQualified, createCreatorApp} from './creator-agreement.mjs';
import {listModels, getBudgets, getCharge} from './ai-budget.mjs';
import {getJob, listJobs} from './jobs.mjs';
import {csrfFor} from '../../../webos/ddli-api/src/lib/contracts.mjs';
import {createDesktopStore} from './desktop.mjs';
import {stageCreatorMedia} from './creator-media.mjs';
// A session exists before these two, and no token can be bound yet.
const PRE_SESSION = new Set(['POST /api/v1/auth/register', 'POST /api/v1/auth/login']);

// A game package is bounded before it is read. The archive cap is set above the
// inspection limit so an archive that is legitimately large still reaches the
// checker, which reports the exact entry that broke the rule.
const MAX_PACKAGE_BYTES = 210 * 1024 * 1024;

// Routes reachable without a session. Everything else answers 401.
const ANONYMOUS_OK = new Set([
  'GET /api/v1/auth/registration',
  'GET /api/v1/catalog/apps',
  'GET /api/v1/catalog/apps/:appId',
  'GET /api/v1/share/:appId',
  'GET /api/v1/invitations/preview',
  'GET /api/v1/runtime/clients',
  'GET /api/v1/commerce/products',
  'GET /api/v1/ai/models',
  'GET /api/v1/apps/:appId/release',
]);

function json(status, body, extra = {}) {
  return Response.json(body, {
    status,
    headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra},
  });
}

const ROUTES = [
  ['GET', '/api/v1/auth/registration', async (ctx) => {
    return json(200, {data: await getRegistration(ctx.env, {withClientImpl: ctx.withClientImpl})});
  }],
  ['POST', '/api/v1/auth/register', (ctx) => ctx.identity.register(ctx.request, ctx.requestId)],
  ['POST', '/api/v1/auth/login', (ctx) => ctx.identity.login(ctx.request, ctx.requestId)],
  ['POST', '/api/v1/auth/logout', (ctx) => ctx.identity.logout(ctx.request, ctx.requestId)],
  ['GET', '/api/v1/auth/session', (ctx) => ctx.identity.session(ctx.request)],
  ['POST', '/api/v1/auth/password', (ctx) => ctx.identity.changePassword(ctx.request, ctx.requestId)],

  // Profile reads and writes always act on the session's own member; the body
  // carries no target user, so an id in the payload is rejected as a bad field.
  ['GET', '/api/v1/me/profile', (ctx) => ctx.identity.profile(ctx.request)],
  ['PATCH', '/api/v1/me/profile', (ctx) => ctx.identity.updateProfile(ctx.request, ctx.requestId)],
  ['DELETE', '/api/v1/me/account', (ctx) => ctx.identity.deleteAccount(ctx.request, ctx.requestId)],
  ['GET', '/api/v1/me/desktop', async (ctx) => json(200, {data: await ctx.desktop.read(ctx.actorId)})],
  ['PUT', '/api/v1/me/desktop', async (ctx) => json(200, {data: await ctx.desktop.write(ctx.actorId, await ctx.request.json())})],
  ['GET', '/api/v1/sync/pull', async (ctx) => json(200, {data: await ctx.desktop.read(ctx.actorId)})],
  ['POST', '/api/v1/sync/push', async (ctx) => json(200, {data: await ctx.desktop.write(ctx.actorId, await ctx.request.json())})],

  ['GET', '/api/v1/catalog/apps', async (ctx) => {
    const q = ctx.url.searchParams;
    const result = await listPublicApps(ctx.env, {
      query: q.get('q') || '',
      kind: q.get('kind') || '',
      tag: q.get('tag') || '',
      page: q.get('page') || 1,
      pageSize: q.get('pageSize') || 24,
    });
    return json(200, {data: result});
  }],

  ['GET', '/api/v1/catalog/apps/:appId', async (ctx) => {
    const app = await getApp(ctx.env, ctx.params.appId, ctx.actorId);
    return json(200, {data: app});
  }],

  // Share metadata is public-only by construction: it never receives a viewer id.
  ['GET', '/api/v1/share/:appId', async (ctx) => {
    const meta = await shareMetadata(ctx.env, ctx.params.appId);
    return json(200, {data: meta});
  }],

  ['GET', '/api/v1/me/apps', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: {items: await listLibrary(ctx.env, ctx.actorId)}});
  }],

  ['POST', '/api/v1/me/apps/:appId', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await addToLibrary(ctx.env, {
        appId: ctx.params.appId, ownerId: ctx.actorId, requestId: ctx.requestId,
      }),
    });
  }],

  ['POST', '/api/v1/me/apps/:appId/favorite', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await toggleFavorite(ctx.env, {
        appId: ctx.params.appId, ownerId: ctx.actorId, value: body?.value,
      }),
    });
  }],

  ['POST', '/api/v1/me/apps/:appId/rating', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await rateApp(ctx.env, {
        appId: ctx.params.appId, ownerId: ctx.actorId,
        rating: body?.rating, requestId: ctx.requestId,
      }),
    });
  }],

  ['DELETE', '/api/v1/me/apps/:appId/rating', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await removeRating(ctx.env, {appId: ctx.params.appId, ownerId: ctx.actorId}),
    });
  }],

  ['GET', '/api/v1/invitations/preview', async (ctx) => {
    return json(200, {data: await previewInvitation(ctx.env, {code: ctx.url.searchParams.get('code') || ''})});
  }],

  ['POST', '/api/v1/invitations/redeem', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await redeemInvitation(ctx.env, {
        code: body?.code || '',
        ownerId: ctx.actorId,
        requestId: ctx.requestId,
        address: ctx.request.headers.get('CF-Connecting-IP') || '',
      }),
    });
  }],

  ['POST', '/api/v1/creator/invitations', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await createInvitation(ctx.env, {
        creatorId: ctx.actorId, input: body || {}, requestId: ctx.requestId,
      }),
    });
  }],

  ['POST', '/api/v1/creator/invitations/:id/disable', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await disableInvitation(ctx.env, {
        id: ctx.params.id, actorId: ctx.actorId, requestId: ctx.requestId,
      }),
    });
  }],

  ['POST', '/api/v1/creator/grants/:id/revoke', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await revokeGrant(ctx.env, {
        grantId: ctx.params.id, actorId: ctx.actorId, requestId: ctx.requestId,
      }),
    });
  }],

  // Launch resolution and the ticket that follows from a `ready` answer. The two
  // are separate calls so the UI can render the reason before it starts a frame.
  ['POST', '/api/v1/runtime/resolve', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await resolveApp(ctx.env, {
        actorId: ctx.actorId, appId: body?.appId || '', device: body?.device || '',
      }),
    });
  }],

  ['POST', '/api/v1/runtime/private-launch', async () => {
    throw Object.assign(Error('私有应用运行暂未开放'), {status:403,code:'PRIVATE_RUNTIME_CLOSED'});
  }],
  ['POST', '/api/v1/runtime/tickets', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await issueTicket(ctx.env, {
        actorId: ctx.actorId, appId: body?.appId || '', device: body?.device || '',
      }),
    });
  }],

  ['POST', '/api/v1/runtime/tickets/:id/consume', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await consumeTicket(ctx.env, {
        actorId: ctx.actorId,
        ticketId: ctx.params.id,
        secret: body?.secret || '',
        runtimeOrigin: body?.runtimeOrigin || '',
      }),
    });
  }],

  ['POST', '/api/v1/runtime/sessions/:id/end', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await endSession(ctx.env, {actorId: ctx.actorId, sessionId: ctx.params.id}),
    });
  }],

  // Bridge calls carry the frame origin and the session nonce in headers, so the
  // body stays the payload only.
  ['POST', '/api/v1/runtime/sessions/:id/bridge', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await bridgeCall(ctx.env, {
        actorId: ctx.actorId,
        sessionId: ctx.params.id,
        origin: ctx.request.headers.get('X-Bridge-Origin') || '',
        nonce: ctx.request.headers.get('X-Bridge-Nonce') || '',
        permission: body?.permission || '',
        payload: body?.payload || {},
      }),
    });
  }],

  ['GET', '/api/v1/runtime/clients', async (ctx) => {
    return json(200, {
      data: listClients(ctx.url.searchParams.get('device') || ''),
    });
  }],

  // Uploads: intent, part URLs, multipart completion, then the finalize that
  // compares the stored object against the record. Each step is a separate call
  // so a client can resume after a reload without re-declaring the file.
  ['POST', '/api/v1/uploads', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(201, {
      data: await createUpload(ctx.env, {actorId: ctx.actorId, input: body || {}, requestId: ctx.requestId}),
    });
  }],

  ['GET', '/api/v1/uploads/:id', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await getUpload(ctx.env, {actorId: ctx.actorId, uploadId: ctx.params.id})});
  }],

  ['POST', '/api/v1/uploads/:id/parts', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await presignParts(ctx.env, {
        actorId: ctx.actorId, uploadId: ctx.params.id,
        from: body?.from ?? 1, count: body?.count ?? 20,
      }),
    });
  }],

  ['POST', '/api/v1/uploads/:id/complete', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await completeMultipart(ctx.env, {actorId: ctx.actorId, uploadId: ctx.params.id}),
    });
  }],

  ['POST', '/api/v1/uploads/:id/finalize', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await finalizeUpload(ctx.env, {actorId: ctx.actorId, uploadId: ctx.params.id}),
    });
  }],

  // Files: registration turns a confirmed upload into a row that references can
  // point at; content is served through this Worker so Range and Range-only
  // authorization stay under one authority.
  ['POST', '/api/v1/files', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(201, {
      data: await registerFile(ctx.env, {
        actorId: ctx.actorId, input: body || {}, requestId: ctx.requestId,
      }),
    });
  }],

  ['GET', '/api/v1/files', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await listFiles(ctx.env, {
        actorId: ctx.actorId,
        appId: ctx.url.searchParams.get('appId') || '',
        projectId: ctx.url.searchParams.get('projectId') || '',
      }),
    });
  }],

  ['GET', '/api/v1/files/:id', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await getFile(ctx.env, {actorId: ctx.actorId, fileId: ctx.params.id})});
  }],

  ['GET', '/api/v1/files/:id/content', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    // The response is the object itself, not an envelope: a player asking for a
    // byte range needs the upstream status and headers unchanged.
    const served = await openFile(ctx.env, {
      actorId: ctx.actorId,
      fileId: ctx.params.id,
      range: ctx.request.headers.get('Range') || '',
      download: ctx.url.searchParams.get('download') === '1',
    });
    return new Response(served.body, {status: served.status, headers: served.headers});
  }],

  ['GET', '/api/v1/files/:id/references', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await listReferences(ctx.env, {actorId: ctx.actorId, fileId: ctx.params.id}),
    });
  }],

  ['POST', '/api/v1/files/:id/references', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(201, {
      data: await addReference(ctx.env, {
        actorId: ctx.actorId, fileId: ctx.params.id, input: body || {},
      }),
    });
  }],

  ['DELETE', '/api/v1/files/references/:id', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await removeReference(ctx.env, {actorId: ctx.actorId, referenceId: ctx.params.id}),
    });
  }],

  // Commerce. Prices are read server-side; the request carries sku and quantity.
  ['GET', '/api/v1/commerce/products', async (ctx) => {
    return json(200, {
      data: await listProducts(ctx.env, {appId: ctx.url.searchParams.get('appId') || ''}),
    });
  }],

  ['POST', '/api/v1/commerce/orders', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(201, {
      data: await createOrder(ctx.env, {
        ownerId: ctx.actorId, input: body || {}, requestId: ctx.requestId,
      }),
    });
  }],

  ['GET', '/api/v1/commerce/orders', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await listOrders(ctx.env, {ownerId: ctx.actorId})});
  }],

  ['GET', '/api/v1/commerce/orders/:id', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await getOrder(ctx.env, {ownerId: ctx.actorId, orderId: ctx.params.id}),
    });
  }],

  ['GET', '/api/v1/me/entitlements', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await listEntitlements(ctx.env, {
        ownerId: ctx.actorId, appId: ctx.url.searchParams.get('appId') || '',
      }),
    });
  }],

  // AI budget is per app; the list shows one row per app so a caller can see
  // that appA's grant is not spendable by appB.
  ['GET', '/api/v1/ai/models', async (ctx) => {
    return json(200, {data: await listModels(ctx.env)});
  }],

  ['GET', '/api/v1/me/ai-budgets', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await getBudgets(ctx.env, {ownerId: ctx.actorId})});
  }],

  ['GET', '/api/v1/ai/charges/:id', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await getCharge(ctx.env, {ownerId: ctx.actorId, chargeId: ctx.params.id}),
    });
  }],

  // Job progress. Claiming and completing stay out of HTTP: a browser is not a
  // worker, and the fence is held by the process doing the work.
  ['GET', '/api/v1/jobs', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await listJobs(ctx.env, {ownerId: ctx.actorId})});
  }],

  ['GET', '/api/v1/jobs/:id', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {
      data: await getJob(ctx.env, {ownerId: ctx.actorId, jobId: ctx.params.id}),
    });
  }],

  // Creator surface. Publishing is not here: an approval and a push live
  // behind the admin API, and a creator route that could publish would make the
  // review queue optional.
  ['GET', '/api/v1/creator/agreement', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await readCreatorAgreement(ctx.env, {actorId: ctx.actorId})});
  }],
  ['POST', '/api/v1/creator/agreement', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {data: await signCreatorAgreement(ctx.env, {actorId: ctx.actorId, version: body?.version, sha256: body?.sha256})});
  }],
  ['GET', '/api/v1/creator/apps/:appId', async ctx => json(200, {data: await creatorApp(ctx.env, {actorId:ctx.actorId,appId:ctx.params.appId})})],
  ['PUT', '/api/v1/creator/apps/:appId', async ctx => {
    await assertCreatorQualified(ctx.env, {actorId:ctx.actorId});
    return json(200, {data:await updateCreatorApp(ctx.env,{actorId:ctx.actorId,appId:ctx.params.appId,input:await ctx.request.json().catch(()=>null)})});
  }],
  ['PUT', '/api/v1/creator/releases/:id', async ctx => {
    await assertCreatorQualified(ctx.env, {actorId:ctx.actorId});
    return json(200, {data:await updateCandidate(ctx.env,{actorId:ctx.actorId,releaseId:ctx.params.id,input:await ctx.request.json().catch(()=>null)})});
  }],
  ['POST', '/api/v1/creator/apps/:appId/media', async ctx => {
    await assertCreatorQualified(ctx.env,{actorId:ctx.actorId});
    const body=await ctx.request.json().catch(()=>null);
    return json(201,{data:await stageCreatorMedia(ctx.env,{actorId:ctx.actorId,appId:ctx.params.appId,fileId:body?.fileId,slot:body?.slot})});
  }],
  ['GET', '/api/v1/creator/apps', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await listCreatorApps(ctx.env, {actorId: ctx.actorId})});
  }],
  ['POST', '/api/v1/creator/apps', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    await assertCreatorQualified(ctx.env, {actorId: ctx.actorId});
    const body = await ctx.request.json().catch(() => null);
    return json(201, {data: await createCreatorApp(ctx.env, {actorId: ctx.actorId, input: body || {}})});
  }],

  ['GET', '/api/v1/creator/apps/:appId/releases', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await listCreatorReleases(ctx.env, {
      actorId: ctx.actorId, appId: ctx.params.appId,
    })});
  }],

  ['GET', '/api/v1/creator/releases/:id', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await creatorRelease(ctx.env, {
      actorId: ctx.actorId, releaseId: ctx.params.id,
    })});
  }],

  ['POST', '/api/v1/creator/releases', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    await assertCreatorQualified(ctx.env, {actorId: ctx.actorId});
    const body = await ctx.request.json().catch(() => null);
    return json(201, {
      data: await createCandidate(ctx.env, {
        actorId: ctx.actorId, input: body || {}, requestId: ctx.requestId,
      }),
    });
  }],

  // The package body is the request body, not a base64 field: a 200MB archive
  // that has been re-encoded is 33% larger and has to be held twice.
  ['PUT', '/api/v1/creator/releases/:id/package', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    await assertCreatorQualified(ctx.env, {actorId: ctx.actorId});
    const declared = Number(ctx.request.headers.get('Content-Length') || 0);
    if (declared > MAX_PACKAGE_BYTES) {
      throw Object.assign(new Error('包体积超出上限'), {status: 413, code: 'PACKAGE_TOO_LARGE'});
    }
    const bytes = Buffer.from(await ctx.request.arrayBuffer());
    if (bytes.length > MAX_PACKAGE_BYTES) {
      throw Object.assign(new Error('包体积超出上限'), {status: 413, code: 'PACKAGE_TOO_LARGE'});
    }
    return json(200, {
      data: await uploadPackage(ctx.env, {
        actorId: ctx.actorId, releaseId: ctx.params.id, buffer: bytes, requestId: ctx.requestId,
      }),
    });
  }],

  ['POST', '/api/v1/creator/releases/:id/submit', async (ctx) => {
    await assertCreatorQualified(ctx.env, {actorId: ctx.actorId});
    return json(200, {
      data: await submitForReview(ctx.env, {actorId: ctx.actorId, releaseId: ctx.params.id}),
    });
  }],

  ['GET', '/api/v1/creator/releases/:id/reviews', async (ctx) => {
    await assertCreatorQualified(ctx.env, {actorId: ctx.actorId});
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(200, {data: await listReviews(ctx.env, {releaseId: ctx.params.id, creatorId: ctx.actorId})});
  }],

  ['POST', '/api/v1/creator/releases/:id/preview-tickets', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    return json(201, {
      data: await createPreviewTicket(ctx.env, {
        actorId: ctx.actorId, releaseId: ctx.params.id,
      }),
    });
  }],

  ['POST', '/api/v1/preview/tickets/:id/consume', async (ctx) => {
    if (!ctx.actorId) throw Object.assign(new Error('未登录'), {status: 401});
    const body = await ctx.request.json().catch(() => null);
    return json(200, {
      data: await consumePreviewTicket(ctx.env, {
        actorId: ctx.actorId, ticketId: ctx.params.id, secret: body?.secret || '',
      }),
    });
  }],

  // What the catalogue serves for one app. Anonymous, because the detail page
  // and the launch check both need it before a session exists.
  ['GET', '/api/v1/apps/:appId/release', async (ctx) => {
    return json(200, {
      data: await activeRelease(ctx.env, {
        appId: ctx.params.appId,
        channel: ctx.url.searchParams.get('channel') || 'stable',
      }),
    });
  }],
];

// Payment webhooks arrive without a session, without an Origin, and with a
// signature over the raw body. They are matched before the session gate and
// handled by their own path, because every rule the rest of this router applies
// (cookie, CSRF, allowed origin) is wrong for a provider callback.
const WEBHOOK_PATH = /^\/api\/v1\/payments\/webhook\/([a-z]+)$/;

// Compiles '/a/:b/c' to a matcher carrying named params.
function compile(pattern) {
  const names = [];
  const source = pattern.replace(/:([A-Za-z]+)/g, (_, name) => {
    names.push(name);
    return '([^/]+)';
  });
  return {regex: new RegExp(`^${source}$`), names};
}

const COMPILED = ROUTES.map(([method, pattern, handler]) => ({method, pattern, handler, ...compile(pattern)}));

function match(method, path) {
  for (const route of COMPILED) {
    if (route.method !== method) continue;
    const found = route.regex.exec(path);
    if (!found) continue;
    const params = {};
    route.names.forEach((name, index) => {
      params[name] = decodeURIComponent(found[index + 1]);
    });
    return {handler: route.handler, params, key: `${method} ${route.pattern}`};
  }
  return null;
}

import {createRuntimeServices,runtimeServicePreAuth} from './runtime-services.mjs';
const servicePrefix='/api/v1/runtime/';
const servicePaths=new Map(createRuntimeServices().map(([method,path,handler])=>[path,{key:method+' '+path,handler,params:{},interfaceName:path.slice(servicePrefix.length).replace('/','.')}]));
import {withClient} from '../db/pg.mjs';
export function createPgApi({env, csrfSecret, withClientImpl}) {
  const identity = createIdentity({env, csrfSecret, withClientImpl});
  const desktop = createDesktopStore(fn=>(withClientImpl??withClient)(env,fn));
  return async function handlePlatformApi(request) {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID();

    return withCors(env, request, 'user', async () => {
      try {
        const method = request.method.toUpperCase();

        const hook = method === 'POST' ? WEBHOOK_PATH.exec(url.pathname) : null;
        if (hook) {
          // Provider callbacks are server-to-server, never browser submissions.
          if (request.headers.has('Origin')) {
            throw Object.assign(new Error('支付回调不接受浏览器来源'), {status: 403, code: 'WEBHOOK_BROWSER_ORIGIN'});
          }
          // `text()` on the untouched request: the signature covers exactly
          // these bytes, and parsing first would lose them.
          const rawBody = await request.text();
          const result = await handleWebhook(env, {
            provider: hook[1],
            rawBody,
            signature: request.headers.get('X-Payment-Signature') || '',
            requestId,
          });
          return json(200, {data: result});
        }

        const service=method==='POST'&&servicePaths.get(url.pathname);
        const route = service || match(method, url.pathname);
        if (!route) throw Object.assign(new Error('请求不存在'), {status: 404, code: 'NOT_FOUND'});

        let runtimeServiceClaims;
        if(service){
          const check=await runtimeServicePreAuth(request,{env,limiter:env.RUNTIME_RATE_LIMITER,interfaceName:service.interfaceName});
          if(check instanceof Response)return check;
          runtimeServiceClaims=check.claims;
        }
        const token = identity.tokenFrom(request);
        const allowAnonymous = ANONYMOUS_OK.has(route.key) || PRE_SESSION.has(route.key);
        let actorId = '';
        if (token) {
          try {
            actorId = (await identity.currentSession(request)).member.id;
          } catch (error) {
            // Only an invalid session degrades to anonymous, and only where
            // anonymous is allowed. A database outage is a 503 and must propagate:
            // reporting it as "not signed in" would hide a dead authority.
            if (Number(error?.status) === 401 && allowAnonymous) {
              actorId = '';
            } else {
              throw error;
            }
          }
        }
        if (!actorId && !allowAnonymous) {
          throw Object.assign(new Error('未登录'), {status: 401});
        }

        if (PRE_SESSION.has(route.key)) {
          assertCsrf(env, request, {scope: 'user', requireToken: false});
        } else {
          const expected = token ? csrfFor(token, csrfSecret) : null;
          assertCsrf(env, request, {scope: 'user', expectedToken: expected, requireToken: true});
        }

        return await route.handler({
          env, request, url, params: route.params, requestId, actorId, identity, csrfSecret,
          withClientImpl, desktop,runtimeServiceClaims,runtimeRateLimited:Boolean(runtimeServiceClaims),
        });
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
