-- Configurable public business identity for the landing page.
-- Additive only: preserve existing support contact data and settings.
alter table public.support_settings
  add column if not exists business_name text not null default 'Smart Browsers',
  add column if not exists business_address text not null default '',
  add column if not exists business_address_public boolean not null default false;

-- Keep private contact/address values out of anonymous table reads.
revoke select on public.support_settings from anon;
grant select on public.support_settings to authenticated;
drop policy if exists "Anyone can read support channels" on public.support_settings;
drop policy if exists "Authenticated can read support channels" on public.support_settings;
create policy "Authenticated can read support channels" on public.support_settings
  for select to authenticated using (true);

-- Anonymous landing page gets only fields explicitly marked for public display.
create or replace function public.get_public_business_profile()
returns jsonb
language sql
security definer
set search_path=public
stable
as $$
  select jsonb_build_object(
    'business_name', coalesce(nullif(business_name,''),'Smart Browsers'),
    'business_address', case when business_address_public then business_address else '' end,
    'business_address_public', business_address_public,
    'phone', case when phone_enabled then phone else '' end,
    'phone_enabled', phone_enabled,
    'whatsapp_number', case when whatsapp_enabled then whatsapp_number else '' end,
    'whatsapp_enabled', whatsapp_enabled,
    'support_email', case when email_enabled then support_email else '' end,
    'email_enabled', email_enabled,
    'support_hours', support_hours
  )
  from public.support_settings where id=true;
$$;

revoke all on function public.get_public_business_profile() from public;
grant execute on function public.get_public_business_profile() to anon, authenticated;
