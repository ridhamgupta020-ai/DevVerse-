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

export const API_BASE_URL = normalizeApiBase(import.meta.env.VITE_API_URL);
export const API_CONFIG_ERROR = API_BASE_URL
  ? ''
  : 'The execution service is not configured. Set VITE_API_URL to your API base, for example https://api.example.com/api/v1, then rebuild the client.';
