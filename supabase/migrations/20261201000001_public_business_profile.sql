-- Configurable public business identity for the landing page.
-- Additive only: preserve existing support contact data and settings.
alter table public.support_settings
  add column if not exists business_name text not null default 'Smart Browsers',
  add column if not exists business_address text not null default '',
  add column if not exists business_address_public boolean not null default false;

-- Public landing page reads only the selected public contact fields.
-- The table already permits public SELECT; the client selects an explicit allowlist.
