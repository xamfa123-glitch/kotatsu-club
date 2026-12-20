// Gives Creator subscribers a short-lived link to upload a video straight to Cloudflare R2,
// and lets the uploader or the owner delete it again.
// Secrets (Supabase -> Edge Functions -> Secrets): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
// R2_SECRET_ACCESS_KEY, R2_BUCKET.
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const MAX = 5 * 1024 * 1024 * 1024; // R2 single-upload limit
const TYPES: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const env = (k: string) => Deno.env.get(k) ?? '';
  if (!env('R2_ACCOUNT_ID') || !env('R2_ACCESS_KEY_ID') || !env('R2_SECRET_ACCESS_KEY') || !env('R2_BUCKET')) return json({ error: 'not_configured' }, 503);

  // act as the signed-in member, so the database's own rules decide what they may do
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
  });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json({ error: 'sign_in' }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const r2 = new AwsClient({ accessKeyId: env('R2_ACCESS_KEY_ID'), secretAccessKey: env('R2_SECRET_ACCESS_KEY'), service: 's3', region: 'auto' });
  const base = `https://${env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com/${env('R2_BUCKET')}`;

  if (body.action === 'delete') {
    const key = String(body.key ?? '');
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|webm)$/.test(key)) return json({ error: 'bad_key' }, 400);
    const { data: admin } = await db.rpc('is_admin');
    if (!key.startsWith(user.id + '/') && admin !== true) return json({ error: 'not_yours' }, 403);
    const r = await r2.fetch(`${base}/${key}`, { method: 'DELETE' });
    return json({ ok: r.ok || r.status === 404 });
  }

  const { data: allowed } = await db.rpc('can_upload');
  if (allowed !== true) return json({ error: 'subscribe' }, 403);
  const ext = TYPES[String(body.type)];
  const size = Number(body.size);
  if (!ext) return json({ error: 'type' }, 400);
  if (!Number.isFinite(size) || size <= 0 || size > MAX) return json({ error: 'size' }, 400);

  const key = `${user.id}/${crypto.randomUUID()}.${ext}`;
  const url = new URL(`${base}/${key}`);
  url.searchParams.set('X-Amz-Expires', '3600');
  const signed = await r2.sign(new Request(url, { method: 'PUT', headers: { 'Content-Type': String(body.type) } }), { aws: { signQuery: true } });
  return json({ key, url: signed.url });
});
