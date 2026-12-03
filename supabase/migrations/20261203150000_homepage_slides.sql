-- Homepage rotating pictures (max 5), managed by admins, readable by everyone.
create table if not exists public.homepage_slides (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);

grant select on public.homepage_slides to anon, authenticated;
grant insert, update, delete on public.homepage_slides to authenticated;
grant all on public.homepage_slides to service_role;

alter table public.homepage_slides enable row level security;

drop policy if exists "Anyone can view homepage slides" on public.homepage_slides;
create policy "Anyone can view homepage slides" on public.homepage_slides
  for select to anon, authenticated using (true);
drop policy if exists "Admins insert homepage slides" on public.homepage_slides;
create policy "Admins insert homepage slides" on public.homepage_slides
  for insert to authenticated with check ((select public.has_role((select auth.uid()), 'admin')));
drop policy if exists "Admins update homepage slides" on public.homepage_slides;
create policy "Admins update homepage slides" on public.homepage_slides
  for update to authenticated using ((select public.has_role((select auth.uid()), 'admin')));
drop policy if exists "Admins delete homepage slides" on public.homepage_slides;
create policy "Admins delete homepage slides" on public.homepage_slides
  for delete to authenticated using ((select public.has_role((select auth.uid()), 'admin')));

-- Enforce the 5-picture limit at database level.
create or replace function public.enforce_homepage_slide_limit()
returns trigger language plpgsql set search_path = public as $$
begin
  if (select count(*) from public.homepage_slides) >= 5 then
    raise exception 'You can upload a maximum of 5 homepage pictures.';
  end if;
  return new;
end $$;
drop trigger if exists homepage_slide_limit on public.homepage_slides;
create trigger homepage_slide_limit before insert on public.homepage_slides
  for each row execute function public.enforce_homepage_slide_limit();

-- Storage: everyone can view pictures in the bucket; only admins upload/delete.
drop policy if exists "Anyone can view homepage slide files" on storage.objects;
create policy "Anyone can view homepage slide files" on storage.objects
  for select to anon, authenticated using (bucket_id = 'homepage-slides');
drop policy if exists "Admins upload homepage slide files" on storage.objects;
create policy "Admins upload homepage slide files" on storage.objects
  for insert to authenticated with check (bucket_id = 'homepage-slides' and (select public.has_role((select auth.uid()), 'admin')));
drop policy if exists "Admins delete homepage slide files" on storage.objects;
create policy "Admins delete homepage slide files" on storage.objects
  for delete to authenticated using (bucket_id = 'homepage-slides' and (select public.has_role((select auth.uid()), 'admin')));
