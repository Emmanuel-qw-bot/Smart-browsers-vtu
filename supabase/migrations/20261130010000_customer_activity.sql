-- Lightweight, privacy-conscious activity timestamps for signed-in customers only.
create table if not exists public.customer_activity (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_activity_last_seen_idx on public.customer_activity(last_seen desc);
alter table public.customer_activity enable row level security;
grant select, insert, update on public.customer_activity to authenticated;
grant all on public.customer_activity to service_role;
drop policy if exists customer_activity_self_write on public.customer_activity;
create policy customer_activity_self_write on public.customer_activity
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
drop policy if exists customer_activity_admin_read on public.customer_activity;
create policy customer_activity_admin_read on public.customer_activity
  for select to authenticated
  using (public.has_role(auth.uid(),'admin'));
