import { handleDemoCrmApi } from './demoCrmStore.js';

const CONFIGURED_API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

function resolveApiOrigin() {
  if (!CONFIGURED_API) return '';
  // When accessed from a phone on LAN Wi-Fi (e.g. http://10.x.x.x:5173), use same-origin Vite proxy
  // instead of pointing at the phone's own localhost:4000.
  if (typeof window !== 'undefined') {
    const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if (!isLocalHost && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(CONFIGURED_API)) {
      return '';
    }
  }
  return CONFIGURED_API;
}

const API_ORIGIN = resolveApiOrigin();

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

function isStandaloneStaticHost() {
  // Whenever no live backend API origin is configured, resolve `/api/*` directly via local POS/CRM store
  // in 0ms with zero failed network calls (both in standalone Vite dev and on Vercel production).
  return !API_ORIGIN;
}

export async function api(path, options = {}) {
  const { body, headers, ...rest } = options;
  const targetPath = path.startsWith('/') ? path : `/${path}`;

  const isAuthEndpoint = targetPath.startsWith('/api/auth/');

  // On standalone static hosting (e.g. Vercel without a live remote VITE_API_URL), resolve non-auth `/api/*`
  // directly via local POS/CRM store. Auth endpoints must always verify against a real server endpoint.
  if (targetPath.startsWith('/api/') && !isAuthEndpoint && isStandaloneStaticHost()) {
    return await handleDemoCrmApi(targetPath, options);
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), 4500) : null;

  try {
    const response = await fetch(`${API_ORIGIN}${targetPath}`, {
      credentials: 'include',
      signal: controller?.signal,
      ...rest,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const contentType = response.headers.get('content-type') || '';
    const isStaticFallback =
      !API_ORIGIN &&
      targetPath.startsWith('/api/') &&
      !isAuthEndpoint &&
      (contentType.includes('text/html') || response.status === 404 || response.status === 405 || response.status >= 502);

    if (isStaticFallback) {
      return await handleDemoCrmApi(targetPath, options);
    }

    let payload = null;
    if (response.status !== 204) {
      payload = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : await response.text().catch(() => null);
    }
    if (!response.ok) {
      const message = payload?.message || payload?.error || (typeof payload === 'string' && payload) || `Request failed (${response.status})`;
      throw new ApiError(message, response.status, payload);
    }
    return payload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (targetPath.startsWith('/api/') && !isAuthEndpoint) {
      return await handleDemoCrmApi(targetPath, options);
    }
    throw err;
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }
}

export function apiUrl(path) {
  return `${API_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
}

export function hasLiveSocketBackend() {
  return Boolean(API_ORIGIN);
}

export function socketOrigin() {
  if (!API_ORIGIN) return window.location.origin;
  return API_ORIGIN.replace(/\/api\/?$/, '');
}
