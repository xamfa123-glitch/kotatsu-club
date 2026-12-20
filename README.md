# Kotatsu Club

A cozy anime hangout website: chat rooms, a shared anime shelf (with AniList posters and scores),
member profiles, a theater with original anime, member video uploads, watch parties and a €5 supporter pass.

It is a plain static site (HTML, CSS, JavaScript; no build step). Logins, the database, live chat and
video uploads run on [Supabase](https://supabase.com) (free plan).

## Set up (once)

1. **Create a Supabase project** (free) at supabase.com.
2. **Create the database:** in Supabase open *SQL Editor → New query*, paste all of `supabase/schema.sql`, press *Run*.
   It is safe to run again later.
3. **Sign-in settings:** *Authentication → Sign In / Providers → Email*: keep Email on.
   Turn **Confirm email off** for now (Supabase's built-in mailer only sends a few emails per hour; add your own
   SMTP under *Authentication → Emails* later if you want confirmations).
   *Authentication → URL Configuration*: set **Site URL** to the website's address.
4. **Connect the site:** put the Project URL and the **publishable key** (`sb_publishable_…`, older projects:
   "anon public" key) into `config.js`. Both are meant to be public. Never put the secret / service_role key anywhere in this repo.
5. **Make yourself the owner:** sign up on the site, then run in the SQL Editor (with your email):
   ```sql
   insert into public.roles (user_id, admin) select id, true from auth.users where email = 'you@example.com'
     on conflict (user_id) do update set admin = true;
   ```
   Reload the site: an **Owner** tab appears.
6. **Supporter pass:** make a €5 Stripe Payment Link and paste it in *Owner → Payment link*.
   Members who paid press "Send to the owner"; check the name in Stripe, then press *Approve*.

## Hosting

Any static host works (GitHub Pages, Netlify, Cloudflare Pages). The Shadow Gate videos in `video/` are
plain files (each under 30 MB). Member uploads go to the Supabase `videos` bucket (50 MB per file on the free plan).

## Safety

- Every table has row level security (see `supabase/schema.sql`): people can only post as themselves,
  only edit or delete their own things, and only the owner (admin) can approve videos, clear reports,
  approve supporters, ban people and set the payment link.
- Member videos stay hidden until the owner approves them.
- Slow mode: the database refuses more than one chat message every 2 seconds per person.
- Only original work in the theater. For other anime the shelf links to official streaming sites.

## Payments (Stripe)

Two products, both as Stripe **Payment Links**:
- **Supporter pass**: pay what you want, one-time. Paste its link in Owner → "€5 supporter pass link".
- **Creator subscription**: €2/month (recurring). Paste its link in Owner → "Creator subscription link".
  Only Creator subscribers (and the owner) can upload videos.

The site adds `client_reference_id=<member id>` to the links, and the `stripe-webhook` Edge Function
(`supabase/functions/stripe-webhook`) switches perks on and off automatically:
1. Stripe → Developers → Webhooks → Add endpoint:
   `https://kqoqjdicdlgmeuwoczyv.supabase.co/functions/v1/stripe-webhook`, events
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
2. Supabase → Edge Functions → Secrets: `STRIPE_WEBHOOK_SECRET` (the endpoint's `whsec_…`) and
   `STRIPE_SECRET_KEY` (a restricted key with Subscriptions: Read).
3. Optional: Stripe customer portal link → Owner → "Manage-subscription link", so subscribers can cancel themselves.

## Big video uploads (Cloudflare R2)

Member videos go to Cloudflare R2 (free up to 10 GB, no viewing fees, up to 5 GB per file) once it's set up;
until then they go to Supabase Storage (50 MB per file).
1. Cloudflare → R2 → create bucket (e.g. `kotatsu-videos`). Settings → Public access → allow the r2.dev URL.
2. Bucket Settings → CORS policy:
   `[{"AllowedOrigins":["https://kotatsuclub.top","https://www.kotatsuclub.top"],"AllowedMethods":["PUT","GET"],"AllowedHeaders":["content-type"],"MaxAgeSeconds":3600}]`
3. R2 → Manage API tokens → Create token with Object Read & Write on that bucket.
4. Supabase → Edge Functions → Secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
5. Owner tab → "Video storage address": the bucket's public `https://pub-….r2.dev` URL.
The `r2-upload` Edge Function only hands upload links to Creator subscribers and the owner.
