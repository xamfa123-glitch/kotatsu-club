-- ========== Growth update: members' room, weekly Friday party, double votes ==========

-- Members' chat room (€2/month members and the owner only)
alter table public.messages drop constraint if exists messages_room_check;
alter table public.messages add constraint messages_room_check
  check (room in ('general', 'seasonal', 'recs', 'spoilers', 'members'));
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (public.is_admin() or public.is_subscriber(auth.uid()))
$$;
drop policy if exists kc_messages_read on public.messages;
create policy kc_messages_read on public.messages for select
  using (room <> 'members' or public.is_member());
drop policy if exists kc_messages_insert on public.messages;
create policy kc_messages_insert on public.messages for insert
  with check (user_id = auth.uid() and public.can_post() and (is_host = false or public.is_admin())
              and (room <> 'members' or public.is_member()));

-- Weekly club party: every Friday 20:00 Vilnius time, showing the Pick of the week
alter table public.events add column if not exists weekly boolean not null default false;
create unique index if not exists events_one_weekly on public.events (start_at) where weekly;
drop policy if exists kc_events_insert on public.events;
create policy kc_events_insert on public.events for insert
  with check (user_id = auth.uid() and public.can_post() and start_at < now() + interval '60 days'
              and (video_key is not null or anime_id is not null) and (weekly = false or public.is_admin()));
drop policy if exists kc_events_update on public.events;
create policy kc_events_update on public.events for update
  using (user_id = auth.uid() or public.is_admin())
  with check ((user_id = auth.uid() and weekly = false) or public.is_admin());

-- Leader of a week's Pick of the week vote. Members' votes count double.
create or replace function public.week_leader(wk text) returns uuid
language sql stable security definer set search_path = public as $$
  select v.anime_id from public.week_votes v join public.anime a on a.id = v.anime_id
  where v.week = wk
  group by v.anime_id, a.title
  order by sum(case when public.is_subscriber(v.user_id) or exists (select 1 from public.roles r where r.user_id = v.user_id and r.admin) then 2 else 1 end) desc, a.title
  limit 1
$$;

-- Makes sure next Friday's party exists and shows the current vote leader.
-- Safe to call any number of times; the site calls it on every visit.
create or replace function public.ensure_weekly_party() returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  local_now timestamp := now() at time zone 'Europe/Vilnius';
  start_ts timestamptz;
  host uuid;
  pick uuid;
  ev uuid;
begin
  if coalesce((select value from public.settings where key = 'weekly_party'), 'on') = 'off' then return null; end if;
  start_ts := (date_trunc('week', local_now) + interval '4 days 20 hours') at time zone 'Europe/Vilnius';
  if start_ts + interval '3 hours' < now() then
    start_ts := (date_trunc('week', local_now) + interval '11 days 20 hours') at time zone 'Europe/Vilnius';
  end if;
  select id into ev from public.events where weekly and start_at = start_ts limit 1;
  pick := public.week_leader(to_char(start_ts at time zone 'Europe/Vilnius', 'IYYY-"W"IW'));
  if ev is null then
    select user_id into host from public.roles where admin order by user_id limit 1;
    if host is null then return null; end if;
    if pick is null then
      -- no votes yet: the most liked show in the library
      select a.id into pick from public.anime a left join public.likes l on l.anime_id = a.id
      group by a.id order by count(l.*) desc, max(a.score) desc nulls last, a.created_at limit 1;
    end if;
    if pick is null then return null; end if;
    insert into public.events (title, start_at, user_id, anime_id, note, weekly)
    values ('Friday Night Anime', start_ts, host, pick, 'Episode 1', true)
    on conflict (start_at) where weekly do nothing returning id into ev;
  elsif pick is not null and start_ts > now() then
    update public.events set anime_id = pick where id = ev and anime_id is distinct from pick;
  end if;
  return ev;
end $$;
revoke all on function public.ensure_weekly_party() from public;
grant execute on function public.ensure_weekly_party() to anon, authenticated;
grant execute on function public.week_leader(text) to anon, authenticated;
grant execute on function public.is_member() to anon, authenticated;

-- Party room links: the host's episode link (Crunchyroll etc.) and an optional Teleparty invite
alter table public.events add column if not exists watch_url text
  check (char_length(watch_url) <= 400 and watch_url ~ '^https://([a-z0-9-]+\.)?(crunchyroll\.com|netflix\.com|tubitv\.com|youtube\.com|youtu\.be|hidive\.com)/');
alter table public.events add column if not exists party_url text
  check (char_length(party_url) <= 400 and party_url ~ '^https://([a-z0-9-]+\.)?teleparty\.com/');
