-- Campaign analytics and server-validated campaign order attribution.
-- All visitor analytics are aggregate counters; no visitor IDs are stored.
create table if not exists public.vendor_market_daily_events (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.vendor_stores(id) on delete cascade,
  product_id uuid not null references public.vendor_products(id) on delete cascade,
  campaign_id uuid,
  campaign_key uuid generated always as (coalesce(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid)) stored,
  event_date date not null default (timezone('utc',now())::date),
  event_type text not null check (event_type in ('campaign_view','campaign_click','product_click','whatsapp_click','attributed_order')),
  event_count bigint not null default 1 check (event_count>0),
  constraint vendor_market_event_campaign_required check (event_type not in ('campaign_view','campaign_click','attributed_order') or campaign_id is not null),
  constraint vendor_market_event_campaign_not_sentinel check (campaign_id is null or campaign_id <> '00000000-0000-0000-0000-000000000000'::uuid)
);
create unique index if not exists vendor_market_daily_events_uniq
  on public.vendor_market_daily_events(store_id,product_id,campaign_key,event_date,event_type);
create index if not exists vendor_market_daily_events_store_date
  on public.vendor_market_daily_events(store_id,event_date desc);
create index if not exists vendor_market_daily_events_campaign_date
  on public.vendor_market_daily_events(campaign_id,event_date desc);
alter table public.vendor_market_daily_events enable row level security;
revoke all on public.vendor_market_daily_events from anon,authenticated;
grant all on public.vendor_market_daily_events to service_role;

alter table public.vendor_orders
  add column if not exists campaign_id uuid references public.vendor_product_campaigns(id) on delete set null,
  add column if not exists campaign_title_snapshot text;

-- Drop the old RPC signature so it cannot bypass campaign pricing.
drop function if exists public.create_vendor_order(uuid,text,text,text,integer,text);
create function public.create_vendor_order(
  _product_id uuid,_buyer_name text,_buyer_phone text,_delivery_location text,
  _quantity integer,_buyer_note text default '',_campaign_id uuid default null
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  p public.vendor_products%rowtype;
  s public.vendor_stores%rowtype;
  c public.vendor_product_campaigns%rowtype;
  o public.vendor_orders%rowtype;
  total bigint;
  unit_price bigint;
begin
  if char_length(trim(coalesce(_buyer_name,''))) not between 2 and 100 then raise exception 'Enter your full name.'; end if;
  if char_length(trim(coalesce(_buyer_phone,''))) not between 7 and 30 then raise exception 'Enter a valid phone number.'; end if;
  if char_length(trim(coalesce(_delivery_location,''))) not between 2 and 300 then raise exception 'Enter your delivery or pickup location.'; end if;
  if _quantity is null or _quantity not between 1 and 99 then raise exception 'Quantity must be between 1 and 99.'; end if;
  select * into p from public.vendor_products where id=_product_id and is_available=true for share;
  if not found then raise exception 'This product is unavailable.'; end if;
  if p.stock_quantity is not null and p.stock_quantity<_quantity then raise exception 'Not enough stock available for this quantity.'; end if;
  select * into s from public.vendor_stores where id=p.store_id;
  if not found then raise exception 'Seller shop not found.'; end if;
  unit_price:=p.price_kobo;
  if _campaign_id is not null then
    select * into c from public.vendor_product_campaigns
      where id=_campaign_id and product_id=p.id and store_id=s.id
        and is_active=true and starts_at<=now() and ends_at>now() for share;
    if not found then raise exception 'This campaign has expired or no longer applies to this product.'; end if;
    if c.campaign_type='percentage' then unit_price:=round(p.price_kobo*(1-(c.discount_percent/100.0)))::bigint;
    else unit_price:=c.promotional_price_kobo; end if;
    if unit_price<=0 or unit_price>=p.price_kobo then raise exception 'This campaign does not provide a valid discount.'; end if;
  end if;
  total:=unit_price*_quantity;
  insert into public.vendor_orders(store_id,owner_id,buyer_name,buyer_phone,delivery_location,buyer_note,total_kobo,campaign_id,campaign_title_snapshot)
  values(s.id,s.owner_id,trim(_buyer_name),trim(_buyer_phone),trim(_delivery_location),left(coalesce(_buyer_note,''),500),total,_campaign_id,case when _campaign_id is null then null else c.title end)
  returning * into o;
  insert into public.vendor_order_items(order_id,product_id,product_title,product_image_url,quantity,unit_price_kobo,line_total_kobo)
  values(o.id,p.id,p.title,p.image_url,_quantity,unit_price,total);
  if _campaign_id is not null then
    insert into public.vendor_market_daily_events(store_id,product_id,campaign_id,event_date,event_type,event_count)
    values(s.id,p.id,_campaign_id,timezone('utc',now())::date,'attributed_order',1)
    on conflict(store_id,product_id,campaign_key,event_date,event_type)
    do update set event_count=public.vendor_market_daily_events.event_count+1;
  end if;
  return jsonb_build_object('order_id',o.id,'order_number',o.order_number,'total_kobo',o.total_kobo,
    'unit_price_kobo',unit_price,'original_unit_price_kobo',p.price_kobo,'campaign_id',_campaign_id,
    'campaign_title',case when _campaign_id is null then null else c.title end,'store_name',s.store_name);
end;
$$;
revoke all on function public.create_vendor_order(uuid,text,text,text,integer,text,uuid) from public;
grant execute on function public.create_vendor_order(uuid,text,text,text,integer,text,uuid) to anon,authenticated;

create or replace function public.record_vendor_market_event(_event_type text,_product_id uuid,_campaign_id uuid default null)
returns boolean language plpgsql security definer set search_path=public as $$
declare p public.vendor_products%rowtype; c public.vendor_product_campaigns%rowtype;
begin
  if _event_type not in ('campaign_view','campaign_click','product_click','whatsapp_click') then raise exception 'Unsupported analytics event.'; end if;
  if _event_type in ('campaign_view','campaign_click') and _campaign_id is null then raise exception 'Campaign is required for this event.'; end if;
  select * into p from public.vendor_products where id=_product_id and is_available=true;
  if not found then return false; end if;
  if _campaign_id is not null then
    select * into c from public.vendor_product_campaigns
      where id=_campaign_id and product_id=p.id and store_id=p.store_id
        and is_active=true and starts_at<=now() and ends_at>now();
    if not found then return false; end if;
  end if;
  insert into public.vendor_market_daily_events(store_id,product_id,campaign_id,event_date,event_type,event_count)
  values(p.store_id,p.id,_campaign_id,timezone('utc',now())::date,_event_type,1)
  on conflict(store_id,product_id,campaign_key,event_date,event_type)
  do update set event_count=public.vendor_market_daily_events.event_count+1;
  return true;
end;
$$;
revoke all on function public.record_vendor_market_event(text,uuid,uuid) from public;
grant execute on function public.record_vendor_market_event(text,uuid,uuid) to anon,authenticated;

create or replace function public.get_vendor_campaign_analytics(_store_id uuid,_days integer default 30)
returns jsonb language plpgsql security definer set search_path=public as $$
declare since_date date; analytics_level text; current_plan text; campaign_rows jsonb; product_rows jsonb;
begin
  if auth.uid() is null or not exists(select 1 from public.vendor_stores where id=_store_id and owner_id=auth.uid()) then
    raise exception 'You can only view analytics for your own store.';
  end if;
  if _days is null or _days not in (7,30,90) then raise exception 'Choose a 7, 30 or 90 day period.'; end if;
  select coalesce((select plan_key from public.vendor_subscriptions
    where owner_id=auth.uid() and status in ('active','grace') and (expires_at is null or expires_at>now())
    order by expires_at desc limit 1),'starter') into current_plan;
  select features->>'analytics' into analytics_level from public.vendor_subscription_plans where plan_key=current_plan;
  if coalesce(analytics_level,'basic')<>'advanced' then raise exception 'Campaign analytics is available on the Enterprise plan.'; end if;
  since_date:=timezone('utc',now())::date-(_days-1);

  select coalesce(jsonb_agg(jsonb_build_object(
    'campaign_id',c.id,'campaign_title',c.title,'product_id',p.id,'product_title',p.title,
    'campaign_views',coalesce((select sum(e.event_count) from public.vendor_market_daily_events e where e.store_id=_store_id and e.campaign_id=c.id and e.event_type='campaign_view' and e.event_date>=since_date),0),
    'campaign_clicks',coalesce((select sum(e.event_count) from public.vendor_market_daily_events e where e.store_id=_store_id and e.campaign_id=c.id and e.event_type='campaign_click' and e.event_date>=since_date),0),
    'product_clicks',coalesce((select sum(e.event_count) from public.vendor_market_daily_events e where e.store_id=_store_id and e.product_id=p.id and e.event_type='product_click' and e.event_date>=since_date),0),
    'whatsapp_clicks',coalesce((select sum(e.event_count) from public.vendor_market_daily_events e where e.store_id=_store_id and e.product_id=p.id and e.event_type='whatsapp_click' and e.event_date>=since_date),0),
    'product_views',coalesce((select sum(v.view_count) from public.vendor_product_daily_views v where v.store_id=_store_id and v.product_id=p.id and v.view_date>=since_date),0),
    'orders',coalesce((select count(*) from public.vendor_orders o where o.store_id=_store_id and o.campaign_id=c.id and o.created_at>=since_date::timestamptz and o.status not in ('cancelled','rejected')),0),
    'order_value_kobo',coalesce((select sum(o.total_kobo) from public.vendor_orders o where o.store_id=_store_id and o.campaign_id=c.id and o.created_at>=since_date::timestamptz and o.status not in ('cancelled','rejected')),0),
    'ends_at',c.ends_at,'is_active',c.is_active
  ) order by c.created_at desc),'[]'::jsonb) into campaign_rows
  from public.vendor_product_campaigns c join public.vendor_products p on p.id=c.product_id where c.store_id=_store_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id',p.id,'product_title',p.title,
    'views',coalesce((select sum(v.view_count) from public.vendor_product_daily_views v where v.store_id=_store_id and v.product_id=p.id and v.view_date>=since_date),0),
    'clicks',coalesce((select sum(e.event_count) from public.vendor_market_daily_events e where e.store_id=_store_id and e.product_id=p.id and e.event_type='product_click' and e.event_date>=since_date),0),
    'whatsapp_clicks',coalesce((select sum(e.event_count) from public.vendor_market_daily_events e where e.store_id=_store_id and e.product_id=p.id and e.event_type='whatsapp_click' and e.event_date>=since_date),0)
  ) order by p.created_at desc),'[]'::jsonb) into product_rows from public.vendor_products p where p.store_id=_store_id;
  return jsonb_build_object('days',_days,'campaigns',campaign_rows,'products',product_rows);
end;
$$;
revoke all on function public.get_vendor_campaign_analytics(uuid,integer) from public,anon;
grant execute on function public.get_vendor_campaign_analytics(uuid,integer) to authenticated;

create or replace function public.get_active_market_campaigns()
returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'campaign_id',c.id,'campaign_title',c.title,'campaign_type',c.campaign_type,
   'discount_percent',c.discount_percent,'promotional_price_kobo',c.promotional_price_kobo,
   'campaign_price_kobo',case when c.campaign_type='percentage' then round(p.price_kobo*(1-(c.discount_percent/100.0)))::bigint else c.promotional_price_kobo end,
   'starts_at',c.starts_at,'ends_at',c.ends_at,'product_id',p.id,'product_title',p.title,
   'product_description',p.description,'category',p.category,'state',p.state,'original_price_kobo',p.price_kobo,
   'image_url',p.image_url,'store_name',s.store_name,'store_slug',s.slug
 ) order by c.ends_at asc),'[]'::jsonb)
 from public.vendor_product_campaigns c join public.vendor_products p on p.id=c.product_id join public.vendor_stores s on s.id=c.store_id
 where c.is_active=true and c.starts_at<=now() and c.ends_at>now() and p.is_available=true
   and (case when c.campaign_type='percentage' then round(p.price_kobo*(1-(c.discount_percent/100.0)))::bigint else c.promotional_price_kobo end)>0
   and (case when c.campaign_type='percentage' then round(p.price_kobo*(1-(c.discount_percent/100.0)))::bigint else c.promotional_price_kobo end)<p.price_kobo;
$$;
grant execute on function public.get_active_market_campaigns() to anon,authenticated;
