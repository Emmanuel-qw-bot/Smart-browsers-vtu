-- Public availability controls for Mini Shop and DataLock. Admin controls remain manual.
create table if not exists public.feature_availability_settings (
 id boolean primary key default true check(id),
 mini_shop_enabled boolean not null default true,
 mini_shop_countdown_until timestamptz,
 mini_shop_disabled_message text not null default 'Mini Shop is coming soon.',
 datalock_enabled boolean not null default true,
 datalock_countdown_until timestamptz,
 datalock_disabled_message text not null default 'DataLock Vault is coming soon.',
 updated_at timestamptz not null default now(),
 updated_by uuid references public.profiles(id)
);
insert into public.feature_availability_settings(id) values(true) on conflict(id) do nothing;
alter table public.feature_availability_settings enable row level security;
grant select on public.feature_availability_settings to authenticated;
grant all on public.feature_availability_settings to service_role;
create policy feature_availability_admin_manage on public.feature_availability_settings for all to authenticated
 using(public.has_role(auth.uid(),'admin')) with check(public.has_role(auth.uid(),'admin'));
-- Customer reads are served from the server with service role; this table is not publicly readable.
revoke select on public.feature_availability_settings from anon,authenticated;
-- Subscription purchases must require an actual shop, enforced in the database.
create or replace function public.purchase_vendor_subscription(_plan_key text,_billing_period text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare p public.vendor_subscription_plans%rowtype; current_sub public.vendor_subscriptions%rowtype; price bigint; days integer; wallet_bal bigint; ref text; sid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in to subscribe.'; end if;
 if not exists(select 1 from public.vendor_stores where owner_id=auth.uid()) then raise exception 'Create your Mini Shop first to access Seller Plans.'; end if;
 if _plan_key not in ('pro','enterprise') or _billing_period not in ('weekly','monthly') then raise exception 'Invalid plan or billing option.'; end if;
 select * into p from vendor_subscription_plans where plan_key=_plan_key and enabled=true;
 if not found then raise exception 'This plan is not available right now.'; end if;
 price:=case when _billing_period='weekly' then p.weekly_price_kobo else p.monthly_price_kobo end;
 if price<=0 then raise exception 'This plan has no payable subscription price.'; end if;
 select * into current_sub from vendor_subscriptions where owner_id=auth.uid() and status='active' and expires_at>now() order by expires_at desc limit 1;
 if current_sub.id is not null and current_sub.plan_key=_plan_key then raise exception 'You already have this plan active.'; end if;
 select balance_kobo into wallet_bal from wallets where user_id=auth.uid() for update;
 if wallet_bal is null then raise exception 'Wallet not found.'; end if;
 if wallet_bal<price then raise exception 'Insufficient wallet balance. Please fund your wallet first.'; end if;
 ref:='vendor-subscription:'||auth.uid()::text||':'||gen_random_uuid()::text;
 perform wallet_post(auth.uid(),'purchase',-price,ref,'Vendor subscription: '||p.name||' ('||_billing_period||')');
 days:=case when _billing_period='weekly' then 7 else 30 end;
 update vendor_subscriptions set status='expired',updated_at=now() where owner_id=auth.uid() and status='active';
 insert into vendor_subscriptions(owner_id,plan_key,status,billing_period,started_at,expires_at)
 values(auth.uid(),_plan_key,'active',_billing_period,now(),now()+make_interval(days=>days)) returning id into sid;
 return jsonb_build_object('subscription_id',sid,'plan',_plan_key,'expires_at',now()+make_interval(days=>days),'charged_kobo',price);
end $$;
revoke execute on function public.purchase_vendor_subscription(text,text) from public,anon;
grant execute on function public.purchase_vendor_subscription(text,text) to authenticated;
