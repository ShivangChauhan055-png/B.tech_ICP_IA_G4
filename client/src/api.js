const origin = (import.meta.env.VITE_API_ORIGIN || '').replace(/\/$/, '');
export const apiOrigin = origin || window.location.origin;
export const hostTokenKey = 'relay-host-token';
export const token = () => localStorage.getItem(hostTokenKey);

export async function api(path, { method = 'GET', body, signal, blob = false } = {}) {
  const multipart = body instanceof FormData;
  const response = await fetch(`${origin}/api/v1${path}`, {
    method, signal,
    headers: {
      ...(token() && { Authorization: `Bearer ${token()}` }),
      ...(body !== undefined && !multipart && { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
  });
  if (response.ok && blob) return response.blob();
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw Object.assign(new Error(result?.error?.message || 'The server could not complete the request'), result?.error);
  }
  return result.data;
}
