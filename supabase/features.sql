-- ========== Community features (2026-12-20): replies, anime lists, polls, pick of the week, suggestions ==========

-- Chat replies
alter table public.messages add column if not exists reply_to bigint references public.messages on delete set null;

-- Personal anime lists with ratings
create table if not exists public.user_list (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  anime_id uuid not null references public.anime on delete cascade,
  status text not null check (status in ('Watching', 'Finished', 'Plan to watch', 'Dropped')),
  rating int check (rating between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (user_id, anime_id)
);

-- Polls (any member can ask; one vote per person, changeable)
create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(question) between 3 and 140),
  options text[] not null check (array_length(options, 1) between 2 and 6),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  closes_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now()
);
create table if not exists public.poll_votes (
  poll_id uuid not null references public.polls on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  choice int not null check (choice between 0 and 5),
  primary key (poll_id, user_id)
);

-- Pick of the week: each member votes for one library anime per ISO week
create table if not exists public.week_votes (
  week text not null check (week ~ '^[0-9]{4}-W[0-9]{2}$'),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  anime_id uuid not null references public.anime on delete cascade,
  primary key (week, user_id)
);

-- Site suggestions with upvotes; the owner sets the status
create table if not exists public.suggestions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 100),
  body text check (char_length(body) <= 500),
  status text not null default 'new' check (status in ('new', 'planned', 'done', 'declined')),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.suggestion_votes (
  suggestion_id uuid not null references public.suggestions on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  primary key (suggestion_id, user_id)
);

alter table public.user_list enable row level security;
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
alter table public.week_votes enable row level security;
alter table public.suggestions enable row level security;
alter table public.suggestion_votes enable row level security;

drop policy if exists kc_ul_read on public.user_list;
drop policy if exists kc_ul_ins on public.user_list;
drop policy if exists kc_ul_upd on public.user_list;
drop policy if exists kc_ul_del on public.user_list;
create policy kc_ul_read on public.user_list for select using (true);
create policy kc_ul_ins on public.user_list for insert with check (user_id = auth.uid() and public.can_post());
create policy kc_ul_upd on public.user_list for update using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_post());
create policy kc_ul_del on public.user_list for delete using (user_id = auth.uid());

drop policy if exists kc_polls_read on public.polls;
drop policy if exists kc_polls_ins on public.polls;
drop policy if exists kc_polls_del on public.polls;
create policy kc_polls_read on public.polls for select using (true);
create policy kc_polls_ins on public.polls for insert with check (user_id = auth.uid() and public.can_post() and closes_at <= now() + interval '31 days');
create policy kc_polls_del on public.polls for delete using (user_id = auth.uid() or public.is_admin());

drop policy if exists kc_pv_read on public.poll_votes;
drop policy if exists kc_pv_ins on public.poll_votes;
drop policy if exists kc_pv_upd on public.poll_votes;
drop policy if exists kc_pv_del on public.poll_votes;
create policy kc_pv_read on public.poll_votes for select using (true);
create policy kc_pv_ins on public.poll_votes for insert with check (user_id = auth.uid() and public.can_post()
  and exists (select 1 from public.polls p where p.id = poll_id and p.closes_at > now() and choice < array_length(p.options, 1)));
create policy kc_pv_upd on public.poll_votes for update using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_post()
  and exists (select 1 from public.polls p where p.id = poll_id and p.closes_at > now() and choice < array_length(p.options, 1)));
create policy kc_pv_del on public.poll_votes for delete using (user_id = auth.uid());

drop policy if exists kc_wv_read on public.week_votes;
drop policy if exists kc_wv_ins on public.week_votes;
drop policy if exists kc_wv_upd on public.week_votes;
drop policy if exists kc_wv_del on public.week_votes;
create policy kc_wv_read on public.week_votes for select using (true);
create policy kc_wv_ins on public.week_votes for insert with check (user_id = auth.uid() and public.can_post() and week = to_char(now(), 'IYYY-"W"IW'));
create policy kc_wv_upd on public.week_votes for update using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_post() and week = to_char(now(), 'IYYY-"W"IW'));
create policy kc_wv_del on public.week_votes for delete using (user_id = auth.uid());

drop policy if exists kc_sg_read on public.suggestions;
drop policy if exists kc_sg_ins on public.suggestions;
drop policy if exists kc_sg_upd on public.suggestions;
drop policy if exists kc_sg_del on public.suggestions;
create policy kc_sg_read on public.suggestions for select using (true);
create policy kc_sg_ins on public.suggestions for insert with check (user_id = auth.uid() and public.can_post() and status = 'new');
create policy kc_sg_upd on public.suggestions for update using (public.is_admin()) with check (public.is_admin());
create policy kc_sg_del on public.suggestions for delete using (user_id = auth.uid() or public.is_admin());

drop policy if exists kc_sv_read on public.suggestion_votes;
drop policy if exists kc_sv_ins on public.suggestion_votes;
drop policy if exists kc_sv_del on public.suggestion_votes;
create policy kc_sv_read on public.suggestion_votes for select using (true);
create policy kc_sv_ins on public.suggestion_votes for insert with check (user_id = auth.uid() and public.can_post());
create policy kc_sv_del on public.suggestion_votes for delete using (user_id = auth.uid());

grant select on public.user_list, public.polls, public.poll_votes, public.week_votes, public.suggestions, public.suggestion_votes to anon, authenticated;
grant insert, update, delete on public.user_list, public.polls, public.poll_votes, public.week_votes, public.suggestions, public.suggestion_votes to authenticated;

do $$ declare t text; begin
  foreach t in array array['user_list','polls','poll_votes','week_votes','suggestions','suggestion_votes'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when others then null; end;
  end loop;
end $$;
