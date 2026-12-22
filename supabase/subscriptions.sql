-- ========== Creator subscription (€2/month via Stripe) ==========
-- Only subscribers (and the owner) can share videos. The Stripe webhook
-- (supabase/functions/stripe-webhook) keeps this table up to date.
create table if not exists public.subscriptions (
  user_id uuid primary key references public.profiles on delete cascade,
  customer_id text unique,
  subscription_id text unique,
  status text not null default 'incomplete',
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
drop policy if exists kc_subs_read on public.subscriptions;
create policy kc_subs_read on public.subscriptions for select using (true);
-- the site only needs who is a member; Stripe ids stay private (webhook only)
revoke select on public.subscriptions from anon, authenticated;
grant select (user_id, status, current_period_end) on public.subscriptions to anon, authenticated;
-- no insert/update/delete policies: only the webhook (service role) writes here.

create or replace function public.is_subscriber(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.subscriptions
                 where user_id = uid and status in ('active', 'trialing', 'past_due')
                   and (current_period_end is null or current_period_end > now() - interval '3 days'))
$$;

create or replace function public.can_upload() returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_post() and (public.is_admin() or public.is_subscriber(auth.uid()))
$$;

drop policy if exists kc_videos_insert on public.videos;
create policy kc_videos_insert on public.videos for insert
  with check (user_id = auth.uid() and approved = false and public.can_upload());

drop policy if exists kc_videos_upload on storage.objects;
create policy kc_videos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text and public.can_upload());

do $$ begin
  alter publication supabase_realtime add table public.subscriptions;
exception when duplicate_object then null; end $$;
