-- Central stock-number reservations. Automatic numbers are never issued twice,
-- including retries from multiple devices. Existing and manually edited stock values are retained.
create table dales_private.stock_counter (
 singleton boolean primary key default true check (singleton),
 next_number bigint not null check (next_number>0)
);
insert into dales_private.stock_counter(singleton,next_number) values(true,1);
create table dales_private.stock_reservations (
 inspection_id text primary key check(inspection_id ~ '^[A-Za-z0-9_-]{1,100}$'),
 stock_number bigint not null unique check(stock_number>0),
 reserved_at timestamptz not null default now(),
 reserved_by uuid not null
);
alter table dales_private.stock_counter enable row level security;
alter table dales_private.stock_reservations enable row level security;
revoke all on dales_private.stock_counter,dales_private.stock_reservations from public,anon,authenticated;
create function dales_private.reserve_stock_number(p_inspection_id text) returns text
language plpgsql security definer set search_path='' as $$
declare n bigint; highest bigint; existing_number bigint;
begin
 if auth.uid() is null or coalesce(dales_private.staff_role(),'') not in ('manager','technician') then
  raise exception 'Authorized Dales staff only' using errcode='42501';
 end if;
 if p_inspection_id is null or p_inspection_id !~ '^[A-Za-z0-9_-]{1,100}$' then raise exception 'Invalid inspection identifier';end if;
 -- Lock a single row to serialize requests across every staff device.
 select next_number into n from dales_private.stock_counter where singleton for update;
 select stock_number into existing_number from dales_private.stock_reservations where inspection_id=p_inspection_id;
 if found then return existing_number::text;end if;
 -- Continue after the highest numeric stock number in any existing vehicle record.
 -- Ignore empty/non-numeric legacy stock labels without changing them.
 select max(case when s ~ '^[0-9]{1,12}$' then s::bigint else null end) into highest
 from (
  select regexp_replace(trim(coalesce(payload#>>'{v,stock}','')), '^\x60', '') s from public.dales_inspections
  union all select trim(coalesce(vehicle->>'stock','')) from public.dales_inventory_drafts
  union all select trim(coalesce(vehicle->>'stock','')) from public.dales_deal_intake
  union all select trim(coalesce(vehicle->>'stock','')) from public.dales_public_inventory
 ) used;
 n:=greatest(n,coalesce(highest,0)+1);
 insert into dales_private.stock_reservations(inspection_id,stock_number,reserved_by) values(p_inspection_id,n,auth.uid());
 update dales_private.stock_counter set next_number=n+1 where singleton;
 return n::text;
end $$;
create function public.dales_reserve_stock_number(p_inspection_id text) returns text
language sql security invoker set search_path='' as $$ select dales_private.reserve_stock_number(p_inspection_id) $$;
revoke all on function dales_private.reserve_stock_number(text),public.dales_reserve_stock_number(text) from public,anon,authenticated;
grant execute on function dales_private.reserve_stock_number(text),public.dales_reserve_stock_number(text) to authenticated;
