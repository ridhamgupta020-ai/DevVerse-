function normalizeApiBase(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) return '';

  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    return `${url.protocol}//${url.host}${path}`;
  } catch {
    return '';
  }
}

// Same-origin is the production default: the deployment must route /api/v1 to
// the backend. An explicit VITE_API_URL is useful for split deployments.
export const API_BASE_URL = normalizeApiBase(import.meta.env.VITE_API_URL) || '/api/v1';

export function apiUrl(path: string): string {
  return `${API_BASE_URL}/${path.replace(/^\/+/, '')}`;
}

export function isMixedContentUrl(url: string): boolean {
  if (typeof window === 'undefined' || window.location.protocol !== 'https:') return false;
  return new URL(url, window.location.href).protocol === 'http:';
}
