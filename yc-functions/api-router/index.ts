import { handler as quizzesHandler } from '../api-quizzes';
import { handler as resultsHandler } from '../api-results';
import { handler as billingHandler } from '../api-billing';
import { handler as adminHandler } from '../api-admin';
import { handler as supportHandler } from '../api-support';
import { handler as aiProxyHandler } from '../api-ai-proxy';
import { handler as uploadHandler } from '../upload-asset';
import { handler as redeemPromoHandler } from '../billing-redeem-promo';
import { handler as grantProHandler } from '../billing-admin-grant-pro';
import { handler as sessionsHandler } from '../save-quiz-session';
import { handler as authHandler } from '../api-auth';
import { corsHeaders, handleCors, isAllowedOrigin } from '../_shared/cors';
import { SESSION_COOKIE } from '../_shared/session';

type Handler = (event: any) => Promise<any>;

function normalizePath(event: any): string {
  const rawPath =
    event.path ||
    event.requestContext?.identity?.path ||
    event.requestContext?.http?.target ||
    event.url ||
    event.requestContext?.http?.path ||
    event.requestContext?.path ||
    event.rawPath ||
    event.params?.path ||
    '';

  const path = String(rawPath).split('?')[0] || '/';
  return path.startsWith('/') ? path : `/${path}`;
}

function apiSegments(event: any): string[] {
  const proxy =
    event.pathParameters?.proxy ||
    event.pathParameters?.['proxy+'] ||
    event.params?.proxy ||
    event.params?.path?.proxy ||
    event.params?.path?.['proxy+'] ||
    event.params?.pathParams?.proxy ||
    event.params?.pathParams?.['proxy+'];
  if (typeof proxy === 'string' && proxy.trim()) {
    return proxy.split('/').filter(Boolean).map(decodeURIComponent);
  }

  const path = normalizePath(event);
  const withoutApi = path.replace(/^\/api\/?/, '');
  const segments = withoutApi.split('/').filter(Boolean).map(decodeURIComponent);

  if (segments.length === 1 && (segments[0] === '{proxy+}' || segments[0] === ':proxy')) {
    const requestPath = event.requestContext?.requestPath || event.requestContext?.resourcePath || '';
    return String(requestPath).replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  }

  return segments;
}

function withParams(event: any, params: Record<string, string | undefined>): any {
  return {
    ...event,
    pathParameters: {
      ...(event.pathParameters || {}),
      ...Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)),
    },
  };
}

function response(origin: string | undefined, statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

async function dispatch(event: any, handler: Handler, params: Record<string, string | undefined> = {}) {
  const normalizedEvent = withParams(event, params);
  const result = await handler(normalizedEvent);
  return {
    ...result,
    headers: {
      ...(result?.headers || {}),
      ...corsHeaders(normalizedEvent.headers?.origin),
    },
  };
}

export async function handler(request: any) {
  const headers = Object.fromEntries(
    Object.entries(request.headers || {}).map(([key, value]) => [key.toLowerCase(), String(value)]),
  );
  const method = String(request.httpMethod || 'GET').toUpperCase();
  const event = { ...request, headers, httpMethod: method };
  const { origin, cookie } = headers;
  if (method === 'OPTIONS') return handleCors(event);
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
      && cookie?.includes(`${SESSION_COOKIE}=`)
      && !isAllowedOrigin(origin)) {
    return response(origin, 403, { error: 'Недопустимый источник запроса.' });
  }

  let segments: string[];
  try {
    segments = apiSegments(event);
  } catch (error) {
    if (error instanceof URIError) return response(origin, 400, { error: 'Invalid request path' });
    throw error;
  }
  const [resource, ...rest] = segments;
  try {
    switch (resource) {
      case 'quizzes':
        return await dispatch(event, quizzesHandler, { id: rest[0] });

      case 'results':
        return await dispatch(event, resultsHandler);

      case 'billing': {
        const action = rest.join('/');
        if (action === 'redeem-promo') return await dispatch(event, redeemPromoHandler);
        if (action === 'grant-pro') return await dispatch(event, grantProHandler);
        return await dispatch(event, billingHandler, { action });
      }

      case 'admin':
        return await dispatch(event, adminHandler, { action: rest.join('/') });

      case 'support':
        if (rest[0] === 'tickets' && rest[1] && rest[2] === 'messages') {
          return await dispatch(event, supportHandler, { ticketId: rest[1] });
        }
        if (rest[0] === 'tickets' && !rest[1]) return await dispatch(event, supportHandler);
        return response(origin, 404, { error: 'Not found' });

      case 'ai-proxy':
        return await dispatch(event, aiProxyHandler);

      case 'upload':
        return await dispatch(event, uploadHandler);

      case 'sessions':
        return await dispatch(event, sessionsHandler, { action: rest[0] || 'create' });

      case 'auth':
        return await dispatch(event, authHandler, { action: rest.join('/') });

      default:
        return response(origin, 404, { error: 'Not found' });
    }
  } catch (error) {
    console.error('Router error:', error instanceof Error ? error.name : 'UnknownError');
    return response(origin, 500, { error: 'Internal server error' });
  }
}
