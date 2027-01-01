export async function api(path, { body, raw, method, type = 'application/octet-stream' } = {}) {
  const res = await fetch('/api' + path, {
    method: method || (body || raw ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : raw ? { 'Content-Type': type } : {},
    body: body ? JSON.stringify(body) : raw,
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || (res.status === 429 ? 'too many attempts, wait a while' : 'request failed'));
  }
  return (res.headers.get('content-type') || '').includes('json') ? res.json() : new Uint8Array(await res.arrayBuffer());
}
