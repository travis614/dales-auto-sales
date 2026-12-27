-- Explicitly authorized existing-lot import. No inspection completion is fabricated.
-- New auction vehicles continue to require completed, manager-approved inspections.
alter table public.dales_inventory_drafts alter column inspection_id drop not null;
alter table public.dales_inventory_drafts add column legacy_source_id text unique check(legacy_source_id ~ '^[0-9]{10,30}$');
alter table public.dales_inventory_drafts add column legacy_source_date date;
alter table public.dales_inventory_drafts add column legacy_photo_ids text[] not null default '{}';
alter table public.dales_inventory_drafts add constraint dales_inventory_origin check (
 (inspection_id is not null and legacy_source_id is null) or
 (inspection_id is null and legacy_source_id is not null and legacy_source_date is not null));
alter table public.dales_deal_intake alter column inspection_id drop not null;

-- Existing sale photos from the dealer's own public Facebook posts, imported via authorized
-- data migration. Separate from normal private Storage uploads. References disappear on unpublish.
create table public.dales_legacy_sale_photos (
 inventory_id uuid not null references public.dales_inventory_drafts(id),
 file_name text not null check(file_name ~ '^[0-9a-f-]{36}[.]jpg$'),
 jpeg_base64 text not null check(length(jpeg_base64) between 4 and 500000 and jpeg_base64 ~ '^[A-Za-z0-9+/]+={0,2}$'),
 primary key(inventory_id,file_name)
);
alter table public.dales_legacy_sale_photos enable row level security;
revoke all on public.dales_legacy_sale_photos from public,anon,authenticated;
grant select on public.dales_legacy_sale_photos to anon,authenticated;
create policy dales_legacy_photo_staff on public.dales_legacy_sale_photos for select to authenticated
 using((select dales_private.staff_role()) in ('manager','technician'));
create policy dales_legacy_photo_public on public.dales_legacy_sale_photos for select to anon,authenticated using(
 exists(select 1 from public.dales_public_inventory p where p.id=inventory_id and file_name=any(p.photos)));
-- No client insert/update/delete of legacy origin or photo rows. Uploads through the normal
-- sale-photo editor still work; imported images can be removed from the ordered ad references.
create or replace function dales_private.inventory_action(p_id uuid,p_action text,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.dales_inventory_drafts%rowtype; i public.dales_inspections%rowtype; source_id text; safe jsonb;
begin
 if (select dales_private.staff_role()) is distinct from 'manager' then raise exception 'Manager access required' using errcode='42501';end if;
 select inspection_id into source_id from public.dales_inventory_drafts where id=p_id;
 if not found then raise exception 'Inventory draft not found';end if;
 if source_id is not null then select * into i from public.dales_inspections where id=source_id for share;end if;
 select * into d from public.dales_inventory_drafts where id=p_id for update;
 if d.revision is distinct from p_revision then raise exception 'Listing changed on another device. Reload before continuing.' using errcode='40001';end if;
 if d.status='sold' then raise exception 'Vehicle already sold; deal handoff is retained';end if;
 safe=jsonb_build_object('year',d.vehicle->>'year','make',d.vehicle->>'make','model',d.vehicle->>'model','trim',d.vehicle->>'trim','vin',d.vehicle->>'vin','stock',d.vehicle->>'stock','mileage',d.vehicle->>'mileage','engine',d.vehicle->>'engine','drive',d.vehicle->>'drive','trans',d.vehicle->>'trans','power',d.vehicle->>'power','color',d.vehicle->>'color');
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
end $$;
