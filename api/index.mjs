import { waitUntil } from '@vercel/functions';
import { createCloudHandler } from '../server/cloud-handler.mjs';
const handle = createCloudHandler({ schedule: promise => waitUntil(promise.catch(() => {})) });
// Vercel may retain the original URL or expose the Function URL while adding
// its rewrite hint. Normalize one exact known OAuth hint only when it matches
// the original route (or Function entry); callback origin/state remain verified
// by the handler. Ambiguous or mismatched hints stay present and fail closed.
export function externalRequestURL(raw, origin) {
  const url = new URL(raw, origin);
  const routes = url.searchParams.getAll('path');
  if (url.origin !== new URL(origin).origin || routes.length !== 1) return url;
  const route = routes[0];
  if (route !== 'auth/google/start' && route !== 'auth/google/callback') return url;
  const canonicalPath = '/api/' + route;
  if (url.pathname === '/api/index' || url.pathname === '/api/index.mjs' || url.pathname === canonicalPath) {
    url.pathname = canonicalPath;
    url.searchParams.delete('path');
  }
  return url;
}
export function createNodeHandler(dispatch = handle) {
return async function handler(req, res) {
  const protocol = req.headers['x-forwarded-proto'] || 'https';
  const origin = `${protocol}://${req.headers.host}`;
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (value != null) headers.set(name, Array.isArray(value) ? value.join(',') : value);
  let body;
  if (!['GET', 'HEAD'].includes(req.method)) {
    if (req.body !== undefined) body = typeof req.body === 'string' || Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body);
    else {
      const parts = []; let size = 0;
      for await (const part of req) { size += part.length; if (size > 2000000) { res.statusCode = 413; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify({ error: '請求過大。', status: 413 })); return; } parts.push(part); }
      body = Buffer.concat(parts);
    }
  }
  const response = await dispatch(new Request(externalRequestURL(req.url, origin), { method: req.method, headers, ...(body === undefined ? {} : { body }) }));
  res.statusCode = response.status;
  for (const [name, value] of response.headers) if (name !== 'set-cookie') res.setHeader(name, value);
  const cookies = response.headers.getSetCookie();
  if (cookies.length) res.setHeader('set-cookie', cookies);
  res.end(Buffer.from(await response.arrayBuffer()));
};
}
export default createNodeHandler();
