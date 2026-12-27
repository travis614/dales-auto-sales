-- Original pre-inspection photos, private storage linked to inspection ID.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('dales-preinspection-photos','dales-preinspection-photos',false,20971520,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','image/heic-sequence','image/heif-sequence'])
on conflict (id) do nothing;

-- Paths are exactly <inspection-id>/<uuid>_<label>_<filename>.
-- The record must exist and be visible under the existing staff/inspection RLS.
create policy dales_photo_staff_read on storage.objects for select to authenticated
using (
 bucket_id='dales-preinspection-photos'
 and (select dales_private.staff_role()) in ('manager','technician')
 and name ~ '^[A-Za-z0-9_-]{1,100}/[0-9a-f-]{36}_[A-Za-z0-9_.-]{1,180}$'
 and exists (select 1 from public.dales_inspections i where i.id=split_part(name,'/',1) and not i.deleted)
);

create policy dales_photo_staff_upload on storage.objects for insert to authenticated
with check (
 bucket_id='dales-preinspection-photos'
 and (select dales_private.staff_role()) in ('manager','technician')
 and name ~ '^[A-Za-z0-9_-]{1,100}/[0-9a-f-]{36}_[A-Za-z0-9_.-]{1,180}$'
 and exists (select 1 from public.dales_inspections i where i.id=split_part(name,'/',1) and not i.deleted
    and ((select dales_private.staff_role())='manager' or i.payload#>>'{final,decision}' is distinct from 'Approved for retail sale'))
);
-- No UPDATE policy: photos cannot be overwritten. Manager-only removal preserves evidence.
create policy dales_photo_manager_remove on storage.objects for delete to authenticated
using (
 bucket_id='dales-preinspection-photos'
 and (select dales_private.staff_role())='manager'
 and name ~ '^[A-Za-z0-9_-]{1,100}/[0-9a-f-]{36}_[A-Za-z0-9_.-]{1,180}$'
 and exists (select 1 from public.dales_inspections i where i.id=split_part(name,'/',1) and not i.deleted)
);
