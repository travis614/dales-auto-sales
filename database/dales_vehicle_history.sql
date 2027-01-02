-- Private source-level NMVTIS review; original deal attachments remain readable.
begin;
create or replace function dales_private.can_process_deals()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.uid() is not null and (dales_private.staff_role()='manager'
 or (dales_private.staff_role()='technician' and dales_private.clock_position(auth.uid()) in ('sales_staff','sales_specialist'))),false)
$$;
revoke all on function dales_private.can_process_deals() from public,anon,authenticated;
grant execute on function dales_private.can_process_deals() to authenticated;
create table if not exists public.dales_vehicle_history (
 source_key text primary key check (source_key ~ '^(inspection:[A-Za-z0-9_-]{1,100}|inventory:[0-9a-f-]{36})$'),
 vin text not null check (vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
 payload jsonb not null check (jsonb_typeof(payload) = 'object'),
 revision integer not null default 1 check (revision > 0),
 updated_at timestamptz not null default now(),
 updated_by uuid not null default auth.uid()
);
alter table public.dales_vehicle_history enable row level security;
revoke all on public.dales_vehicle_history from public, anon, authenticated;
grant select, insert, update(vin,payload,revision,updated_at,updated_by) on public.dales_vehicle_history to authenticated;
create policy "Managers read intake vehicle history" on public.dales_vehicle_history for select to authenticated
 using ((select dales_private.can_process_deals()));
create policy "Managers create intake vehicle history" on public.dales_vehicle_history for insert to authenticated
 with check ((select dales_private.can_process_deals()) and updated_by = (select auth.uid())
 and ((source_key like 'inspection:%' and exists (select 1 from public.dales_inspections i where i.id=substring(source_key from 12) and not i.deleted and upper(trim(i.payload #>> '{v,vin}'))=vin))
 or (source_key like 'inventory:%' and exists (select 1 from public.dales_inventory_drafts i where i.id::text=substring(source_key from 11) and i.inspection_id is null and upper(trim(i.vehicle->>'vin'))=vin))));
create policy "Managers update intake vehicle history" on public.dales_vehicle_history for update to authenticated
 using ((select dales_private.can_process_deals()))
 with check ((select dales_private.can_process_deals()) and updated_by = (select auth.uid())
 and ((source_key like 'inspection:%' and exists (select 1 from public.dales_inspections i where i.id=substring(source_key from 12) and not i.deleted and upper(trim(i.payload #>> '{v,vin}'))=vin))
 or (source_key like 'inventory:%' and exists (select 1 from public.dales_inventory_drafts i where i.id::text=substring(source_key from 11) and i.inspection_id is null and upper(trim(i.vehicle->>'vin'))=vin))));
create policy "Managers upload intake vehicle history PDFs" on storage.objects for insert to authenticated
 with check (bucket_id='dales-nmvtis-reports' and (select dales_private.can_process_deals())
 and name ~ '^intake/(inspection/[A-Za-z0-9_-]{1,100}|inventory/[0-9a-f-]{36})/[0-9a-f-]{36}[.]pdf$'
 and ((split_part(name,'/',2)='inspection' and exists(select 1 from public.dales_inspections i where i.id=split_part(name,'/',3) and not i.deleted))
 or (split_part(name,'/',2)='inventory' and exists(select 1 from public.dales_inventory_drafts i where i.id::text=split_part(name,'/',3) and i.inspection_id is null))));
create policy "Managers read retained intake vehicle history PDFs" on storage.objects for select to authenticated
 using (bucket_id='dales-nmvtis-reports' and (select dales_private.can_process_deals())
 and name ~ '^intake/(inspection/[A-Za-z0-9_-]{1,100}|inventory/[0-9a-f-]{36})/[0-9a-f-]{36}[.]pdf$');

-- Sales can process deals; technicians, yard staff and anonymous users cannot.
create policy "Sales read deal intake" on public.dales_deal_intake for select to authenticated using ((select dales_private.can_process_deals()));
create policy "Sales read deal details" on public.dales_deal_details for select to authenticated using ((select dales_private.can_process_deals()));
create policy "Sales create deal details" on public.dales_deal_details for insert to authenticated with check ((select dales_private.can_process_deals()));
create policy "Sales update deal details" on public.dales_deal_details for update to authenticated using ((select dales_private.can_process_deals())) with check ((select dales_private.can_process_deals()));
create policy "Sales read previously retained deal PDFs" on storage.objects for select to authenticated
 using (bucket_id='dales-nmvtis-reports' and (select dales_private.can_process_deals())
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf$'
 and exists(select 1 from public.dales_deal_intake d where d.id::text=split_part(name,'/',1)));
-- Durable manager override audit; never exposed to anonymous or ordinary staff.
create table if not exists dales_private.deal_override_audit (
 id bigint generated always as identity primary key, changed_at timestamptz not null default now(),
 actor uuid not null, record_type text not null, record_id uuid not null,
 before_values jsonb not null, after_values jsonb not null
);
revoke all on dales_private.deal_override_audit from public,anon,authenticated;
create or replace function dales_private.deal_price_fields(d jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('price',d->'price','docFee',d->'docFee','feeMode',d->'feeMode',
 'manualDmv',d->'manualDmv','additionalDmvFee',d->'additionalDmvFee','additionalDmvReason',d->'additionalDmvReason','additionalDmvCategory',d->'additionalDmvCategory')
$$;
revoke all on function dales_private.deal_price_fields(jsonb) from public,anon,authenticated;
create or replace function dales_private.guard_deal_changes() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 role text:=dales_private.staff_role(); actor uuid:=auth.uid();
 olda jsonb; newa jsonb:=new.payload->'bhphTestAccount'; oe jsonb; ne jsonb;
 oldprice jsonb; newprice jsonb:=dales_private.deal_price_fields(new.payload);
 original_price numeric; oldn integer; newn integer; k integer; event jsonb;
begin
 if actor is null then return new; end if; -- Existing privileged server maintenance only.
 if not dales_private.can_process_deals() then raise exception 'Sales or manager access required' using errcode='42501';end if;
 if tg_op='INSERT' then
   select advertised_price into original_price from public.dales_deal_intake where id=new.deal_id;
   oldprice=jsonb_build_object('advertised_price',original_price,'docFee',50,'feeMode','auto');
   if role<>'manager' then
     if nullif(new.payload->>'price','')::numeric is distinct from original_price
        or coalesce(nullif(new.payload->>'docFee','')::numeric,50)<>50
        or coalesce(new.payload->>'feeMode','auto')<>'auto'
        or coalesce(nullif(new.payload->>'additionalDmvFee','')::numeric,0)<>0
        or new.payload->'trainingReversal' is not null
     then raise exception 'Manager override required for sale price, processing fee, manual DMV fees or cancellation' using errcode='42501';end if;
     if newa is not null and (jsonb_typeof(newa->'events') is distinct from 'array' or jsonb_array_length(newa->'events')<>0) then raise exception 'Activate the account before posting payments';end if;
   end if;
 else
   oldprice=dales_private.deal_price_fields(old.payload);
   olda=old.payload->'bhphTestAccount';
   if role<>'manager' then
     if newprice is distinct from oldprice then raise exception 'Manager override required for price and fee changes' using errcode='42501';end if;
     if (new.payload->'trainingReversal') is distinct from (old.payload->'trainingReversal') then raise exception 'Manager access required for deal cancellation' using errcode='42501';end if;
     if old.payload->'trainingReversal' is not null and new.payload is distinct from old.payload then raise exception 'Canceled deals are manager-only';end if;
     if olda is null then
       if newa is not null and (jsonb_typeof(newa->'events') is distinct from 'array' or jsonb_array_length(newa->'events')<>0) then raise exception 'Activate the account before posting payments';end if;
     else
       if newa is null or (newa-'events') is distinct from (olda-'events') or (new.payload-ARRAY['bhphTestAccount','count']) is distinct from (old.payload-ARRAY['bhphTestAccount','count']) then raise exception 'Active account terms and sale record require manager override' using errcode='42501';end if;
       oe=olda->'events';ne=newa->'events';
       if jsonb_typeof(oe) is distinct from 'array' or jsonb_typeof(ne) is distinct from 'array' then raise exception 'Invalid payment history';end if;
       oldn=jsonb_array_length(oe);newn=jsonb_array_length(ne);
       if newn<oldn or newn>oldn+1 then raise exception 'Payment deletion, restart and reversal require a manager' using errcode='42501';end if;
       if oldn>0 then for k in 0..oldn-1 loop if (ne->k) is distinct from (oe->k) then raise exception 'Existing payment history cannot be changed by sales staff' using errcode='42501';end if;end loop;end if;
       if newn=oldn+1 then
         event=ne->oldn;
         if event->>'type' is distinct from 'payment' or event->>'recordedById' is distinct from actor::text or coalesce(event->>'method','') not in ('cash','terminal') or coalesce(event->>'amountCents','') !~ '^[1-9][0-9]*$' then raise exception 'Only a new payment recorded by the signed-in employee is permitted' using errcode='42501';end if;
         if exists(select 1 from jsonb_array_elements(oe) x where x->>'type'='cancellation' or x->>'id'=event->>'id') then raise exception 'Canceled account or duplicate payment';end if;
       end if;
     end if;
   end if;
 end if;
 if role='manager' and oldprice is distinct from newprice then
    insert into dales_private.deal_override_audit(actor,record_type,record_id,before_values,after_values) values(actor,'deal',new.deal_id,oldprice,newprice);
 end if;
 return new;
end $$;
revoke all on function dales_private.guard_deal_changes() from public,anon,authenticated;
create trigger dales_deal_guard_sales before insert or update on public.dales_deal_details for each row execute function dales_private.guard_deal_changes();
create or replace function dales_private.guard_inventory_price() returns trigger
language plpgsql security definer set search_path='' as $$
declare prev numeric; actor uuid:=auth.uid(); role text:=dales_private.staff_role();
begin
 if actor is null then return new;end if;
 if tg_op='UPDATE' then prev=old.price;end if;
 if new.price is distinct from prev then
  if role is distinct from 'manager' then raise exception 'Manager override required for asking-price changes' using errcode='42501';end if;
  insert into dales_private.deal_override_audit(actor,record_type,record_id,before_values,after_values) values(actor,'inventory',new.id,jsonb_build_object('price',prev),jsonb_build_object('price',new.price));
 end if;
 return new;
end $$;
revoke all on function dales_private.guard_inventory_price() from public,anon,authenticated;
create trigger dales_inventory_price_guard before insert or update on public.dales_inventory_drafts for each row execute function dales_private.guard_inventory_price();
-- Readiness is checked on the server before the inventory can be sold or newly published.
create or replace function dales_private.intake_history_ready(k text,v text) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.dales_vehicle_history h where h.source_key=k and h.vin=v
 and h.payload->>'intakeSource'=k and h.payload->>'intakeVin'=v
 and ((h.payload->>'status'='exempt' and h.payload->>'exemption' in ('Salvage title / certificate of destruction','Non-motorized vehicle','Vehicle type not reported to NMVTIS','Other rule-based title-brand exception') and length(trim(coalesce(h.payload->>'details','')))>0)
 or (h.payload->>'status'='required' and h.payload#>>'{report,vin}'=v
 and h.payload->>'reportDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and h.payload->>'reportDate'<=to_char(now() at time zone 'America/Los_Angeles','YYYY-MM-DD')
 and h.payload->'titleVerified'='true'::jsonb
 and (h.payload->>'findings'='none' or (h.payload->>'findings'='disclosed' and length(trim(coalesce(h.payload->>'details','')))>0))
 and h.payload#>>'{report,path}' like 'intake/'||replace(k,':','/')||'/%'
 and exists(select 1 from storage.objects o where o.bucket_id='dales-nmvtis-reports' and o.name=h.payload#>>'{report,path}'))))
$$;
revoke all on function dales_private.intake_history_ready(text,text) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION dales_private.inventory_action(p_id uuid, p_action text, p_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d public.dales_inventory_drafts%rowtype; i public.dales_inspections%rowtype; source_id text; safe jsonb;
begin
 if not coalesce((select dales_private.staff_role())='manager' or (p_action='sold' and (select dales_private.can_process_deals())),false) then raise exception 'Sales or manager access required; only managers may publish or hide listings' using errcode='42501';end if;
 select inspection_id into source_id from public.dales_inventory_drafts where id=p_id;
 if not found then raise exception 'Inventory draft not found';end if;
 if source_id is not null then select * into i from public.dales_inspections where id=source_id for share;end if;
 select * into d from public.dales_inventory_drafts where id=p_id for update;
 if d.revision is distinct from p_revision then raise exception 'Listing changed on another device. Reload before continuing.' using errcode='40001';end if;
 if d.status='sold' then raise exception 'Vehicle already sold; deal handoff is retained';end if;
 safe=jsonb_build_object('year',d.vehicle->>'year','make',d.vehicle->>'make','model',d.vehicle->>'model','trim',d.vehicle->>'trim','vin',d.vehicle->>'vin','stock',d.vehicle->>'stock','mileage',d.vehicle->>'mileage','engine',d.vehicle->>'engine','drive',d.vehicle->>'drive','trans',d.vehicle->>'trans','power',d.vehicle->>'power','color',d.vehicle->>'color');
 if p_action in ('publish','sold') and upper(trim(coalesce(safe->>'vin',''))) ~ '^[A-HJ-NPR-Z0-9]{17}$' and not dales_private.intake_history_ready(case when d.inspection_id is not null then 'inspection:'||d.inspection_id else 'inventory:'||d.id::text end, upper(trim(safe->>'vin'))) then raise exception 'Complete the vehicle history review at intake before retail release or sale';end if;
 if p_action='publish' then
  if d.legacy_source_id is null and (i.id is null or i.deleted or i.payload->>'status' is distinct from 'Completed' or i.payload#>>'{final,decision}' is distinct from 'Approved for retail sale') then raise exception 'Complete inspection and manager retail approval required before publishing';end if;
  if coalesce(trim(safe->>'year'),'')='' or coalesce(trim(safe->>'make'),'')='' or coalesce(trim(safe->>'model'),'')='' or (d.legacy_source_id is null and (coalesce(trim(safe->>'stock'),'')='' or coalesce(trim(safe->>'vin'),'')='' or coalesce(safe->>'mileage','') !~ '^[0-9]{1,8}$')) or (coalesce(safe->>'mileage','')<>'' and safe->>'mileage' !~ '^[0-9]{1,8}$') or d.price is null or length(trim(d.description))=0 then raise exception 'Vehicle year, make, model, price and description required; inspection-based listings also require stock, VIN and mileage';end if;
  if cardinality(d.photos)<1 or exists(select 1 from unnest(d.photos) f where f is null or f !~ '^[0-9a-f-]{36}\.jpg$' or (not exists(select 1 from storage.objects o where o.bucket_id='dales-sale-photos' and o.name=d.id::text||'/'||f) and not exists(select 1 from public.dales_legacy_sale_photos lp where lp.inventory_id=d.id and lp.file_name=f))) then raise exception 'At least one valid saved sale photo is required';end if;
  insert into public.dales_public_inventory(id,vehicle,price,headline,description,features,guarantee,photos,published_at)
  values(d.id,safe,d.price,d.headline,d.description,d.features,d.guarantee,d.photos,now())
  on conflict(id) do update set vehicle=excluded.vehicle,price=excluded.price,headline=excluded.headline,description=excluded.description,features=excluded.features,guarantee=excluded.guarantee,photos=excluded.photos,published_at=now();
  update public.dales_inventory_drafts set status='published' where id=d.id;
 elsif p_action='hide' then
  delete from public.dales_public_inventory where id=d.id;
  update public.dales_inventory_drafts set status='hidden' where id=d.id;
 elsif p_action='sold' then
  -- This is an intake handoff, not a sale contract or BHPH loan. Advertised price is not the actual sale price.
  insert into public.dales_deal_intake(inventory_id,inspection_id,vehicle,advertised_price,listing_snapshot,created_by)
  values(d.id,d.inspection_id,safe,d.price,jsonb_build_object('headline',d.headline,'description',d.description,'features',d.features,'guarantee',d.guarantee,'photos',d.photos),auth.uid());
  delete from public.dales_public_inventory where id=d.id;
  update public.dales_inventory_drafts set status='sold' where id=d.id;
 else raise exception 'Invalid inventory action';end if;
 return jsonb_build_object('ok',true);
end $function$
;
commit;
