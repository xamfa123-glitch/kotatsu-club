-- Kotatsu Club database setup
-- Paste this whole file into Supabase: SQL Editor -> New query -> Run.
-- Safe to run more than once.

-- ========== Roles (owner/admin, supporter, banned) ==========
create table if not exists public.roles (
  user_id uuid primary key references auth.users on delete cascade,
  admin boolean not null default false,
  supporter boolean not null default false,
  banned boolean not null default false,
  supporter_since timestamptz
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select admin from public.roles where user_id = auth.uid()), false)
$$;

create or replace function public.can_post() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and not coalesce((select banned from public.roles where user_id = auth.uid()), false)
$$;

-- ========== Profiles ==========
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  nick text check (char_length(nick) <= 30),
  color text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  fav text check (char_length(fav) <= 80),
  watching text check (char_length(watching) <= 80),
  genre text check (char_length(genre) <= 30),
  bio text check (char_length(bio) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nick)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'nick', split_part(new.email, '@', 1)), 30))
  on conflict (id) do nothing;
  insert into public.roles (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ========== Chat ==========
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  room text not null check (room in ('general', 'seasonal', 'recs', 'spoilers')),
  body text not null check (char_length(body) between 1 and 1000),
  spoiler boolean not null default false,
  video_key text check (char_length(video_key) <= 60),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  is_host boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists messages_room_time on public.messages (room, created_at desc);

-- Slow mode: one message every 2 seconds per person
create or replace function public.messages_slow_mode() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.messages
             where user_id = new.user_id and created_at > now() - interval '2 seconds') then
    raise exception 'Slow down a little';
  end if;
  return new;
end $$;
drop trigger if exists messages_slow on public.messages;
create trigger messages_slow before insert on public.messages
  for each row execute function public.messages_slow_mode();

-- ========== Anime shelf ==========
create table if not exists public.anime (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  genre text not null check (char_length(genre) <= 30),
  status text not null check (status in ('Watching', 'Finished', 'Want to watch')),
  why text check (char_length(why) <= 140),
  anilist_id int,
  cover_url text check (cover_url is null or cover_url like 'https://s4.anilist.co/%'),
  score int,
  episodes int,
  year int,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists anime_title_unique on public.anime (lower(title));

create table if not exists public.likes (
  anime_id uuid references public.anime on delete cascade,
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  primary key (anime_id, user_id)
);

-- ========== Theater ==========
create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80),
  descr text check (char_length(descr) <= 140),
  path text not null,
  seconds real,
  approved boolean not null default false,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.video_likes (
  video_key text not null check (char_length(video_key) <= 60),
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  primary key (video_key, user_id)
);

create table if not exists public.video_comments (
  id bigint generated always as identity primary key,
  video_key text not null check (char_length(video_key) <= 60),
  body text not null check (char_length(body) between 1 and 300),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);

-- ========== Watch parties ==========
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) <= 80),
  video_key text not null check (char_length(video_key) <= 60),
  start_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table if not exists public.rsvps (
  event_id uuid references public.events on delete cascade,
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  primary key (event_id, user_id)
);

-- ========== Reports, supporter claims, settings ==========
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('message', 'anime', 'video', 'comment', 'profile')),
  target_id text not null,
  what text check (char_length(what) <= 140),
  reason text not null check (char_length(reason) <= 40),
  note text check (char_length(note) <= 200),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.claims (
  user_id uuid primary key default auth.uid() references public.profiles on delete cascade,
  ref text not null check (char_length(ref) between 1 and 80),
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key,
  value text
);

-- ========== Row level security ==========
alter table public.roles enable row level security;
alter table public.profiles enable row level security;
alter table public.messages enable row level security;
alter table public.anime enable row level security;
alter table public.likes enable row level security;
alter table public.videos enable row level security;
alter table public.video_likes enable row level security;
alter table public.video_comments enable row level security;
alter table public.events enable row level security;
alter table public.rsvps enable row level security;
alter table public.reports enable row level security;
alter table public.claims enable row level security;
alter table public.settings enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and policyname like 'kc_%' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- roles: everyone sees supporters/admins (for badges); only admins change them
create policy kc_roles_read on public.roles for select using (true);
create policy kc_roles_admin on public.roles for all using (public.is_admin()) with check (public.is_admin());

-- profiles: public; you edit only your own
create policy kc_profiles_read on public.profiles for select using (true);
create policy kc_profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- messages: public to read; post as yourself; delete your own, admins delete any
create policy kc_messages_read on public.messages for select using (true);
create policy kc_messages_insert on public.messages for insert
  with check (user_id = auth.uid() and public.can_post() and (is_host = false or public.is_admin()));
create policy kc_messages_delete on public.messages for delete using (user_id = auth.uid() or public.is_admin());

-- anime shelf
create policy kc_anime_read on public.anime for select using (true);
create policy kc_anime_insert on public.anime for insert with check (user_id = auth.uid() and public.can_post());
create policy kc_anime_update on public.anime for update using (user_id = auth.uid() or public.is_admin());
create policy kc_anime_delete on public.anime for delete using (user_id = auth.uid() or public.is_admin());

create policy kc_likes_read on public.likes for select using (true);
create policy kc_likes_insert on public.likes for insert with check (user_id = auth.uid() and public.can_post());
create policy kc_likes_delete on public.likes for delete using (user_id = auth.uid());

-- videos: approved ones are public; uploaders see their own; admins see and approve all
create policy kc_videos_read on public.videos for select using (approved or user_id = auth.uid() or public.is_admin());
create policy kc_videos_insert on public.videos for insert
  with check (user_id = auth.uid() and approved = false and public.can_post());
create policy kc_videos_update on public.videos for update using (public.is_admin());
create policy kc_videos_delete on public.videos for delete using (user_id = auth.uid() or public.is_admin());

create policy kc_vlikes_read on public.video_likes for select using (true);
create policy kc_vlikes_insert on public.video_likes for insert with check (user_id = auth.uid() and public.can_post());
create policy kc_vlikes_delete on public.video_likes for delete using (user_id = auth.uid());

create policy kc_vcom_read on public.video_comments for select using (true);
create policy kc_vcom_insert on public.video_comments for insert with check (user_id = auth.uid() and public.can_post());
create policy kc_vcom_delete on public.video_comments for delete using (user_id = auth.uid() or public.is_admin());

-- watch parties: admins schedule, members RSVP
create policy kc_events_read on public.events for select using (true);
create policy kc_events_admin on public.events for all using (public.is_admin()) with check (public.is_admin());
create policy kc_rsvps_read on public.rsvps for select using (true);
create policy kc_rsvps_insert on public.rsvps for insert with check (user_id = auth.uid() and public.can_post());
create policy kc_rsvps_delete on public.rsvps for delete using (user_id = auth.uid());

-- reports: anyone signed in can report; only admins read and clear
create policy kc_reports_insert on public.reports for insert with check (user_id = auth.uid());
create policy kc_reports_admin_read on public.reports for select using (public.is_admin());
create policy kc_reports_admin_delete on public.reports for delete using (public.is_admin());

-- supporter claims: you send and see your own; admins see and clear all
create policy kc_claims_own on public.claims for select using (user_id = auth.uid() or public.is_admin());
create policy kc_claims_insert on public.claims for insert with check (user_id = auth.uid());
create policy kc_claims_update on public.claims for update using (user_id = auth.uid());
create policy kc_claims_delete on public.claims for delete using (user_id = auth.uid() or public.is_admin());

-- settings: public to read (payment link); admins change
create policy kc_settings_read on public.settings for select using (true);
create policy kc_settings_admin on public.settings for all using (public.is_admin()) with check (public.is_admin());

-- ========== Live updates ==========
do $$
declare t text;
begin
  foreach t in array array['messages','anime','likes','videos','video_likes','video_comments','events','rsvps','roles','profiles','reports','claims','settings'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ========== Video storage (member uploads, 50 MB each on the free plan) ==========
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', true, 52428800, array['video/mp4', 'video/webm'])
on conflict (id) do update set public = true, file_size_limit = 52428800, allowed_mime_types = array['video/mp4', 'video/webm'];

drop policy if exists kc_videos_upload on storage.objects;
drop policy if exists kc_videos_remove on storage.objects;
create policy kc_videos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text and public.can_post());
create policy kc_videos_remove on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ========== Make yourself the owner ==========
-- After you have signed up on the site, put YOUR email below and run just these two lines:
-- insert into public.roles (user_id, admin) select id, true from auth.users where email = 'you@example.com'
--   on conflict (user_id) do update set admin = true;

-- ========== Member watch parties (added later; safe to re-run) ==========
alter table public.events alter column video_key drop not null;
alter table public.events add column if not exists user_id uuid default auth.uid() references public.profiles on delete cascade;
alter table public.events add column if not exists anime_id uuid references public.anime on delete set null;
alter table public.events add column if not exists note text check (char_length(note) <= 140);
drop policy if exists kc_events_admin on public.events;
drop policy if exists kc_events_insert on public.events;
drop policy if exists kc_events_update on public.events;
drop policy if exists kc_events_delete on public.events;
create policy kc_events_insert on public.events for insert
  with check (user_id = auth.uid() and public.can_post() and start_at < now() + interval '60 days' and (video_key is not null or anime_id is not null));
create policy kc_events_update on public.events for update using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
create policy kc_events_delete on public.events for delete using (user_id = auth.uid() or public.is_admin());
