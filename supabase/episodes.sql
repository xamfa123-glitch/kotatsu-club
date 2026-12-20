-- Official free episodes (YouTube uploads by the studio or a licensed channel), added by admins only
create table if not exists public.episodes (
  id uuid primary key default gen_random_uuid(),
  anilist_id int not null,
  ep int check (ep is null or ep between 0 and 5000),
  title text check (title is null or char_length(title) <= 80),
  youtube_id text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  channel text not null check (char_length(channel) between 1 and 60),
  user_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (anilist_id, youtube_id)
);
alter table public.episodes enable row level security;
drop policy if exists kc_episodes_read on public.episodes;
create policy kc_episodes_read on public.episodes for select using (true);
drop policy if exists kc_episodes_insert on public.episodes;
create policy kc_episodes_insert on public.episodes for insert with check (public.is_admin());
drop policy if exists kc_episodes_delete on public.episodes;
create policy kc_episodes_delete on public.episodes for delete using (public.is_admin());
grant select on public.episodes to anon, authenticated;
grant insert, delete on public.episodes to authenticated;
do $$ begin
  alter publication supabase_realtime add table public.episodes;
exception when others then null; end $$;
