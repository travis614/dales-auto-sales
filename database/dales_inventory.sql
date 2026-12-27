-- Private ad drafts, a physically separate public projection, and the future deal intake queue.
create table public.dales_inventory_drafts (
 id uuid primary key default gen_random_uuid(),
 inspection_id text not null unique references public.dales_inspections(id),
 vehicle jsonb not null check (jsonb_typeof(vehicle)='object' and octet_length(vehicle::text)<=10000),
 price numeric(12,2) check (price is null or price>0),
 headline text not null default '' check (length(headline)<=180),
 description text not null default '' check(length(description)<=10000),
 features text not null default '' check(length(features)<=4000),
 guarantee text not null default '' check(length(guarantee)<=500),
 photos text[] not null default '{}' check(cardinality(photos)<=40),
 status text not null default 'draft' check(status in ('draft','published','hidden','sold')),
 revision integer not null default 1,
 updated_at timestamptz not null default now()
);
alter table public.dales_inventory_drafts enable row level security;
revoke all on public.dales_inventory_drafts from public,anon,authenticated;
grant select on public.dales_inventory_drafts to authenticated;
grant insert (inspection_id,vehicle,price,headline,description,features,guarantee,photos) on public.dales_inventory_drafts to authenticated;
grant update (vehicle,price,headline,description,features,guarantee,photos) on public.dales_inventory_drafts to authenticated;
create policy dales_inventory_staff_select on public.dales_inventory_drafts for select to authenticated using((select dales_private.staff_role()) in ('manager','technician'));
create policy dales_inventory_staff_insert on public.dales_inventory_drafts for insert to authenticated with check(
 (select dales_private.staff_role()) in ('manager','technician') and exists(select 1 from public.dales_inspections i where i.id=inspection_id and not i.deleted));
create policy dales_inventory_staff_update on public.dales_inventory_drafts for update to authenticated
 using((select dales_private.staff_role()) in ('manager','technician') and status<>'sold')
 with check((select dales_private.staff_role()) in ('manager','technician') and status<>'sold');

create function dales_private.inventory_revision() returns trigger language plpgsql security invoker set search_path='' as $$
begin new.revision=old.revision+1;new.updated_at=now();return new;end $$;
revoke all on function dales_private.inventory_revision() from public,anon,authenticated;
create trigger dales_inventory_rev before update on public.dales_inventory_drafts for each row execute function dales_private.inventory_revision();

-- Contains only explicitly approved customer-facing fields. No inspection ID, internal notes, costs or pre-inspection photos.
create table public.dales_public_inventory (
 id uuid primary key,
 vehicle jsonb not null,
 price numeric(12,2) not null,
 headline text not null,
 description text not null,
 features text not null,
 guarantee text not null,
 photos text[] not null,
 published_at timestamptz not null default now()
);
alter table public.dales_public_inventory enable row level security;
revoke all on public.dales_public_inventory from public,anon,authenticated;
grant select on public.dales_public_inventory to anon,authenticated;
create policy dales_public_catalog_read on public.dales_public_inventory for select to anon,authenticated using(true);

create table public.dales_deal_intake (
 id uuid primary key default gen_random_uuid(),
 inventory_id uuid not null unique references public.dales_inventory_drafts(id),
 inspection_id text not null references public.dales_inspections(id),
 vehicle jsonb not null,
 advertised_price numeric(12,2),
 listing_snapshot jsonb not null,
 status text not null default 'pending' check(status in ('pending','processed')),
 created_at timestamptz not null default now(),
 created_by uuid not null
);
alter table public.dales_deal_intake enable row level security;
revoke all on public.dales_deal_intake from public,anon,authenticated;
grant select on public.dales_deal_intake to authenticated;
create policy dales_deal_manager_read on public.dales_deal_intake for select to authenticated using((select dales_private.staff_role())='manager');

-- Private bucket. Public customers can request signed URLs only for explicitly published sale photos.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('dales-sale-photos','dales-sale-photos',false,8388608,array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
create policy dales_sale_photos_staff_read on storage.objects for select to authenticated using(
 bucket_id='dales-sale-photos' and (select dales_private.staff_role()) in ('manager','technician')
 and exists(select 1 from public.dales_inventory_drafts d where d.id::text=split_part(name,'/',1)));
create policy dales_sale_photos_public_read on storage.objects for select to anon,authenticated using(
 bucket_id='dales-sale-photos' and exists(select 1 from public.dales_public_inventory p
 where p.id::text=split_part(name,'/',1) and split_part(name,'/',2)=any(p.photos) and name=p.id::text||'/'||split_part(name,'/',2)));
create policy dales_sale_photos_staff_upload on storage.objects for insert to authenticated with check(
 bucket_id='dales-sale-photos' and (select dales_private.staff_role()) in ('manager','technician')
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
 and exists(select 1 from public.dales_inventory_drafts d where d.id::text=split_part(name,'/',1) and d.status<>'sold'));
-- No direct overwrite or delete. Removing a photo from a draft changes the ordered reference list only.

create function dales_private.inventory_action(p_id uuid,p_action text,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.dales_inventory_drafts%rowtype; i public.dales_inspections%rowtype; source_id text; safe jsonb;
begin
 if (select dales_private.staff_role()) is distinct from 'manager' then raise exception 'Manager access required' using errcode='42501';end if;
 select inspection_id into source_id from public.dales_inventory_drafts where id=p_id;
 if source_id is null then raise exception 'Inventory draft not found';end if;
 select * into i from public.dales_inspections where id=source_id for share;
 select * into d from public.dales_inventory_drafts where id=p_id for update;
 if d.revision is distinct from p_revision then raise exception 'Listing changed on another device. Reload before continuing.' using errcode='40001';end if;
 if d.status='sold' then raise exception 'Vehicle already sold; deal handoff is retained';end if;
 safe=jsonb_build_object('year',d.vehicle->>'year','make',d.vehicle->>'make','model',d.vehicle->>'model','trim',d.vehicle->>'trim','vin',d.vehicle->>'vin','stock',d.vehicle->>'stock','mileage',d.vehicle->>'mileage','engine',d.vehicle->>'engine','drive',d.vehicle->>'drive','trans',d.vehicle->>'trans','power',d.vehicle->>'power','color',d.vehicle->>'color');
 if p_action='publish' then
  if i.deleted or i.payload->>'status' is distinct from 'Completed' or i.payload#>>'{final,decision}' is distinct from 'Approved for retail sale' then raise exception 'Complete inspection and manager retail approval required before publishing';end if;
  if coalesce(trim(safe->>'year'),'')='' or coalesce(trim(safe->>'make'),'')='' or coalesce(trim(safe->>'model'),'')='' or coalesce(trim(safe->>'stock'),'')='' or coalesce(trim(safe->>'vin'),'')='' or coalesce(safe->>'mileage','') !~ '^[0-9]{1,8}$' or d.price is null or length(trim(d.description))=0 then raise exception 'Vehicle year, make, model, stock, VIN, mileage, price and description required';end if;
  if cardinality(d.photos)<1 or exists(select 1 from unnest(d.photos) f where f is null or f !~ '^[0-9a-f-]{36}\.jpg$' or not exists(select 1 from storage.objects o where o.bucket_id='dales-sale-photos' and o.name=d.id::text||'/'||f)) then raise exception 'At least one valid saved sale photo is required';end if;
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
revoke all on function dales_private.inventory_action(uuid,text,integer) from public,anon,authenticated;
grant execute on function dales_private.inventory_action(uuid,text,integer) to authenticated;
create function public.dales_inventory_action(p_id uuid,p_action text,p_revision integer)
returns jsonb language sql security invoker set search_path='' as $$ select dales_private.inventory_action(p_id,p_action,p_revision) $$;
revoke all on function public.dales_inventory_action(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.dales_inventory_action(uuid,text,integer) to authenticated;

-- Unpublish if the underlying inspection is later deleted or loses completed retail approval.
create function dales_private.hide_invalid_inventory() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if new.deleted or new.payload->>'status' is distinct from 'Completed' or new.payload#>>'{final,decision}' is distinct from 'Approved for retail sale' then
  for target in update public.dales_inventory_drafts set status='hidden' where inspection_id=new.id and status='published' returning id loop
   delete from public.dales_public_inventory where id=target;
  end loop;
 end if;
 return new;
end $$;
revoke all on function dales_private.hide_invalid_inventory() from public,anon,authenticated;
create trigger dales_hide_invalid_inventory after update on public.dales_inspections for each row execute function dales_private.hide_invalid_inventory();
