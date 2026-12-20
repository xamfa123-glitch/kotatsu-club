// Stripe webhook for the Kotatsu Club creator subscription.
// Keeps public.subscriptions in step with Stripe so only paying members can share videos,
// and switches on the one-time supporter pass as soon as it is paid.
// Secrets (set in Supabase -> Edge Functions -> Secrets, never in code):
//   STRIPE_SECRET_KEY      a restricted key with read access to Subscriptions
//   STRIPE_WEBHOOK_SECRET  the endpoint's signing secret (whsec_...)
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

let stripe: Stripe | null = null, db: any = null;
const crypto = Stripe.createSubtleCryptoProvider();
function setup(): boolean {
  const key = Deno.env.get('STRIPE_SECRET_KEY'), url = Deno.env.get('SUPABASE_URL'), svc = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key || !url || !svc || !Deno.env.get('STRIPE_WEBHOOK_SECRET')) return false;
  stripe ??= new Stripe(key, { httpClient: Stripe.createFetchHttpClient() });
  db ??= createClient(url, svc, { auth: { persistSession: false } });
  return true;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// current_period_end moved from the subscription to its items in newer Stripe API versions
const periodEnd = (s: any): string | null => {
  const t = s?.current_period_end ?? s?.items?.data?.[0]?.current_period_end;
  return typeof t === 'number' ? new Date(t * 1000).toISOString() : null;
};
const idOf = (x: any): string | null => typeof x === 'string' ? x : x?.id ?? null;

async function saveSub(userId: string, sub: any) {
  const { error } = await db.from('subscriptions').upsert({
    user_id: userId,
    customer_id: idOf(sub.customer),
    subscription_id: sub.id,
    status: sub.status,
    current_period_end: periodEnd(sub),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  if (!setup()) return new Response('Not configured yet: add the Stripe secrets', { status: 503 });
  const sig = req.headers.get('stripe-signature');
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe!.webhooks.constructEventAsync(body, sig ?? '', Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '', undefined, crypto);
  } catch (e) {
    return new Response(`Bad signature: ${(e as Error).message}`, { status: 400 });
  }
  try {
    if (event.type === 'checkout.session.completed') {
      const s = event.data.object as Stripe.Checkout.Session;
      const userId = s.client_reference_id;
      const subId = idOf(s.subscription);
      if (s.mode === 'subscription' && userId && UUID.test(userId) && subId) {
        const sub = await stripe!.subscriptions.retrieve(subId);
        await saveSub(userId, sub);
      } else if (s.mode === 'payment' && s.payment_status === 'paid' && userId && UUID.test(userId)) {
        // the one-time €5 supporter pass: switch the perks on straight away
        const { error } = await db.from('roles').upsert({ user_id: userId, supporter: true, supporter_since: new Date().toISOString() }, { onConflict: 'user_id' });
        if (error) throw error;
        await db.from('claims').delete().eq('user_id', userId);
      }
    } else if (event.type.startsWith('customer.subscription.')) {
      const sub = event.data.object as Stripe.Subscription;
      const { data } = await db.from('subscriptions').select('user_id')
        .or(`subscription_id.eq.${sub.id},customer_id.eq.${idOf(sub.customer)}`).limit(1);
      const userId = data?.[0]?.user_id;
      if (userId) await saveSub(userId, sub); // unknown until checkout.session.completed links it
    }
  } catch (e) {
    console.error(e);
    return new Response('error', { status: 500 }); // Stripe retries
  }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
});
