-- Honor configured Enterprise analytics grace periods.
-- Additive: replaces only the reporting RPC, preserving owner checks and existing tables.
-- Reporting fixes for campaign-scoped WhatsApp attribution.
-- Preserve aggregate-only storage and the existing owner/Enterprise checks.
create or replace function public.get_vendor_campaign_analytics(_store_id uuid,_days integer default 30)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  since_date date;
  analytics_level text;
  current_plan text;
  campaign_rows jsonb;
  product_rows jsonb;
begin
  if auth.uid() is null or not exists(
    select 1 from public.vendor_stores where id=_store_id and owner_id=auth.uid()
  ) then
    raise exception 'You can only view analytics for your own store.';
  end if;
  if _days is null or _days not in (7,30,90) then
    raise exception 'Choose a 7, 30 or 90 day period.';
  end if;

  -- Resolve plan entitlement with the configured grace period, matching
  -- vendor_current_plan_key. An active subscription with no expiry remains valid.
  select coalesce((
    select s.plan_key
    from public.vendor_subscriptions s
    join public.vendor_subscription_plans p on p.plan_key=s.plan_key
    where s.owner_id=auth.uid()
      and s.status in ('active','grace')
      and (s.expires_at is null or now()<=s.expires_at+make_interval(days=>p.grace_days))
    order by s.expires_at desc nulls first
    limit 1
  ),'starter') into current_plan;
  select features->>'analytics' into analytics_level
    from public.vendor_subscription_plans where plan_key=current_plan;
  if coalesce(analytics_level,'basic')<>'advanced' then
    raise exception 'Campaign analytics is available on the Enterprise plan.';
  end if;

  since_date:=timezone('utc',now())::date-(_days-1);

  select coalesce(jsonb_agg(jsonb_build_object(
    'campaign_id',c.id,
    'campaign_title',c.title,
    'product_id',p.id,
    'product_title',p.title,
    'campaign_views',coalesce((
      select sum(e.event_count) from public.vendor_market_daily_events e
      where e.store_id=_store_id and e.campaign_id=c.id
        and e.event_type='campaign_view' and e.event_date>=since_date
    ),0),
    'campaign_clicks',coalesce((
      select sum(e.event_count) from public.vendor_market_daily_events e
      where e.store_id=_store_id and e.campaign_id=c.id
        and e.event_type='campaign_click' and e.event_date>=since_date
    ),0),
    'campaign_whatsapp_clicks',coalesce((
      select sum(e.event_count) from public.vendor_market_daily_events e
      where e.store_id=_store_id and e.product_id=p.id and e.campaign_id=c.id
        and e.event_type='whatsapp_click' and e.event_date>=since_date
    ),0),
    'product_clicks',coalesce((
      select sum(e.event_count) from public.vendor_market_daily_events e
      where e.store_id=_store_id and e.product_id=p.id
        and e.event_type='product_click' and e.event_date>=since_date
    ),0),
    'whatsapp_clicks',coalesce((
      select sum(e.event_count) from public.vendor_market_daily_events e
      where e.store_id=_store_id and e.product_id=p.id
        and e.event_type='whatsapp_click' and e.event_date>=since_date
    ),0),
    'product_views',coalesce((
      select sum(v.view_count) from public.vendor_product_daily_views v
      where v.store_id=_store_id and v.product_id=p.id and v.view_date>=since_date
    ),0),
    'orders',coalesce((
      select count(*) from public.vendor_orders o
      where o.store_id=_store_id and o.campaign_id=c.id
        and o.created_at>=since_date::timestamptz
        and o.status not in ('cancelled','rejected')
    ),0),
    'order_value_kobo',coalesce((
      select sum(o.total_kobo) from public.vendor_orders o
      where o.store_id=_store_id and o.campaign_id=c.id
        and o.created_at>=since_date::timestamptz
        and o.status not in ('cancelled','rejected')
    ),0),
    'ends_at',c.ends_at,
    'is_active',c.is_active
  ) order by c.created_at desc),'[]'::jsonb) into campaign_rows
  from public.vendor_product_campaigns c
  join public.vendor_products p on p.id=c.product_id
  where c.store_id=_store_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id',p.id,
    'product_title',p.title,
    'views',coalesce((
      select sum(v.view_count) from public.vendor_product_daily_views v
      where v.store_id=_store_id and v.product_id=p.id and v.view_date>=since_date
    ),0),
    'clicks',coalesce((
      select sum(e.event_count) from public.vendor_market_daily_events e
      where e.store_id=_store_id and e.product_id=p.id
        and e.event_type='product_click' and e.event_date>=since_date
    ),0),
    'whatsapp_clicks',coalesce((
      select sum(e.event_count) from public.vendor_market_daily_events e
      where e.store_id=_store_id and e.product_id=p.id
        and e.event_type='whatsapp_click' and e.event_date>=since_date
    ),0)
  ) order by p.created_at desc),'[]'::jsonb) into product_rows
  from public.vendor_products p where p.store_id=_store_id;

  return jsonb_build_object('days',_days,'campaigns',campaign_rows,'products',product_rows);
end;
$$;

revoke all on function public.get_vendor_campaign_analytics(uuid,integer) from public,anon;
grant execute on function public.get_vendor_campaign_analytics(uuid,integer) to authenticated;
