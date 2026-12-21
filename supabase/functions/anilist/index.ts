// Read-only AniList relay with a short cache, used when a visitor's browser
// can't reach graphql.anilist.co directly. Only plain queries are passed on.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const cache = new Map<string, { at: number; body: string }>();
const TTL = 30 * 60 * 1000;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('POST only', { status: 405, headers: CORS });
  let q: { query?: unknown; variables?: unknown };
  try { q = await req.json(); } catch { return new Response('bad json', { status: 400, headers: CORS }); }
  const query = typeof q.query === 'string' ? q.query : '';
  if (!query.startsWith('query') || /mutation|subscription/i.test(query) || query.length > 1500) {
    return new Response('not allowed', { status: 400, headers: CORS });
  }
  const vars = q.variables && typeof q.variables === 'object' ? q.variables : {};
  const key = JSON.stringify([query, vars]);
  if (key.length > 3000) return new Response('too big', { status: 400, headers: CORS });
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return new Response(hit.body, { headers: { ...CORS, 'Content-Type': 'application/json', 'X-Cache': 'hit' } });
  const r = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables: vars }),
  });
  const body = await r.text();
  if (r.ok) {
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), body });
  }
  return new Response(body, { status: r.status, headers: { ...CORS, 'Content-Type': 'application/json' } });
});
