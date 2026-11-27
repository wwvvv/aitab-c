import upstream from '../../../artifacts/imgbed/worker/index.js';
import { getSecurityConfig } from './functions/api/manage/sysConfig/security.js';
import { getDatabase } from './functions/utils/databaseAdapter.js';
import { authenticate, AUTH_SCOPE } from './functions/utils/auth/authCore.js';
import { getUploadConfig } from './functions/api/manage/sysConfig/upload.js';
import { getPageConfig } from './functions/api/manage/sysConfig/page.js';
import { handleAitabControl } from './aitab-control.mjs';

const dynamicPaths = ['/api', '/upload', '/file', '/dav', '/random'];
const readOnlyMethods = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE', 'PROPFIND', 'REPORT', 'SEARCH']);
const publicApiPaths = new Set(['/api/auth/adminLogin', '/api/auth/sessionCheck', '/api/auth/logout', '/api/userConfig']);
const disabledPaths = ['/dav', '/random', '/api/public', '/api/auth/login', '/api/auth/resetAuth'];
const matches = (pathname, path) => pathname === path || pathname.startsWith(`${path}/`);

function nonblank(value) {
    return typeof value === 'string' && value.trim().length > 0;
}

function unavailable() {
    return new Response('Service unavailable', {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
    });
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (matches(url.pathname, '/api/aitab')) return handleAitabControl(request, env);
        if ((url.pathname === '/' && !request.headers.get('Cookie')?.includes('admin_session=')) || url.pathname === '/login') {
            return new Response(null, { status: 302, headers: { Location: '/dashboard', 'Cache-Control': 'no-store' } });
        }
        if (disabledPaths.some(path => matches(url.pathname, path))) {
            return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
        }
        if (url.pathname !== '/' && !dynamicPaths.some(path => matches(url.pathname, path))) {
            return upstream.fetch(request, env, ctx);
        }

        const origin = request.headers.get('Origin');
        if (origin !== null && !readOnlyMethods.has(request.method.toUpperCase()) && origin !== url.origin) {
            return new Response('Forbidden', {
                status: 403,
                headers: { 'Cache-Control': 'no-store' },
            });
        }

        if (!nonblank(env.BASIC_USER) || !nonblank(env.BASIC_PASS) || env.BASIC_PASS.trim().length < 16 ||
            !nonblank(env.AUTH_CODE) || env.AUTH_CODE.trim().length < 16) {
            console.error('ImgBed security credentials are not configured');
            return unavailable();
        }

        try {
            const security = await getSecurityConfig(getDatabase(env), env);
            if (!nonblank(security.auth?.admin?.adminUsername) ||
                !nonblank(security.auth?.admin?.adminPassword) ||
                !nonblank(security.auth?.user?.authCode)) {
                console.error('ImgBed security configuration is incomplete');
                return unavailable();
            }
        } catch {
            console.error('ImgBed security configuration is unavailable');
            return unavailable();
        }

        if (!publicApiPaths.has(url.pathname)) {
            const permission = matches(url.pathname, '/file') ? 'list' : matches(url.pathname, '/upload') ? 'upload' : null;
            try {
                const auth = await authenticate({ env, request, url, authScope: AUTH_SCOPE.ADMIN, requiredPermission: permission });
                if (!auth.authorized) {
                    if (url.pathname === '/') {
                        return new Response(null, { status: 302, headers: { Location: '/dashboard', 'Cache-Control': 'no-store' } });
                    }
                    return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } });
                }
            } catch {
                return unavailable();
            }
        }

        if (matches(url.pathname, '/upload')) {
            // A failed private upload must never spill into another, potentially public, channel.
            url.searchParams.set('autoRetry', 'false');
            if (url.pathname === '/upload' || url.pathname === '/upload/') {
                try {
                    const db = getDatabase(env);
                    const [upload, page] = await Promise.all([getUploadConfig(db, env), getPageConfig(db, env)]);
                    const defaults = Object.fromEntries(page.config.map(item => [item.id, item.value]));
                    const channel = url.searchParams.get('uploadChannel') || defaults.defaultUploadChannel || 'telegram';
                    const available = upload[channel]?.channels?.filter(item => item.enabled);
                    const channelName = url.searchParams.get('channelName') ||
                        (channel === defaults.defaultUploadChannel ? defaults.defaultChannelName : '') ||
                        (available?.length === 1 ? available[0].name : '');
                    if (!channelName || !available?.some(item => item.name === channelName)) {
                        return new Response('Invalid upload channel', { status: 400, headers: { 'Cache-Control': 'no-store' } });
                    }
                    url.searchParams.set('uploadChannel', channel);
                    url.searchParams.set('channelName', channelName);
                } catch {
                    return unavailable();
                }
            }
            request = new Request(url, request);
        }
        const response = await upstream.fetch(request, env, ctx);
        if (!matches(url.pathname, '/file')) return response;
        const privateResponse = new Response(response.body, response);
        privateResponse.headers.set('Cache-Control', 'private, no-store');
        privateResponse.headers.set('CDN-Cache-Control', 'no-store');
        privateResponse.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
        privateResponse.headers.set('Vary', 'Cookie, Authorization');
        return privateResponse;
    },
};
