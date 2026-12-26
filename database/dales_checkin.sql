-- Dales internal apps: confirmed, allowlisted staff only. No public access.
create schema dales_private;
revoke all on schema dales_private from public, anon, authenticated;
grant usage on schema dales_private to authenticated;
create table dales_private.staff_access (
  email text primary key check (email=lower(email)),
  role text not null check (role in ('manager','technician')),
  enabled boolean not null default true
);
alter table dales_private.staff_access enable row level security;
revoke all on dales_private.staff_access from public, anon, authenticated;
create function dales_private.staff_role() returns text
language sql stable security definer set search_path = ''
as $$
  select s.role from dales_private.staff_access s
  join auth.users u on lower(u.email)=s.email
  where u.id=(select auth.uid()) and u.email_confirmed_at is not null
    and u.is_anonymous is false and s.enabled
    and (u.banned_until is null or u.banned_until < now())
$$;
revoke all on function dales_private.staff_role() from public, anon, authenticated;
grant execute on function dales_private.staff_role() to authenticated;
create function public.dales_staff_role() returns text
language sql stable security invoker set search_path = ''
as $$ select dales_private.staff_role() $$;
revoke all on function public.dales_staff_role() from public, anon, authenticated;
grant execute on function public.dales_staff_role() to authenticated;

create table public.dales_inspections (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  payload jsonb not null check (
    jsonb_typeof(payload)='object' and payload->>'id'=id
    and octet_length(payload::text) <= 1500000
    and payload->>'status' in ('Draft','Completed','Completed (partial)')
    and payload ?& array['v','answers','notes','measure','cost','final','scan','repairs','extra','step','created','updated']
  ),
  revision integer not null default 1 check (revision > 0),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid not null default auth.uid()
);
alter table public.dales_inspections enable row level security;
revoke all on public.dales_inspections from public, anon, authenticated;
grant select,insert,update on public.dales_inspections to authenticated;
create policy dales_staff_read on public.dales_inspections for select to authenticated
using ((select dales_private.staff_role()) in ('manager','technician'));
create policy dales_staff_insert on public.dales_inspections for insert to authenticated
with check ((select dales_private.staff_role()) in ('manager','technician'));
create policy dales_staff_update on public.dales_inspections for update to authenticated
using ((select dales_private.staff_role()) in ('manager','technician'))
with check ((select dales_private.staff_role()) in ('manager','technician'));

create function dales_private.validate_inspection_write() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare staff text := dales_private.staff_role();
begin
  if staff is null or staff not in ('manager','technician') then raise exception 'Staff access required' using errcode='42501'; end if;
  if tg_op='INSERT' then
    if new.deleted or new.revision <> 1 then raise exception 'Invalid initial revision'; end if;
  else
    if old.deleted or new.id <> old.id or new.revision <> old.revision+1 then raise exception 'Invalid inspection revision'; end if;
    if staff <> 'manager' and (new.deleted or old.payload#>>'{final,decision}'='Approved for retail sale') then
      raise exception 'Manager permission required' using errcode='42501';
    end if;
  end if;
  if new.payload#>>'{final,decision}'='Approved for retail sale' then
    if staff <> 'manager' then raise exception 'Manager permission required' using errcode='42501'; end if;
    if new.payload->>'status' = 'Completed (partial)' then raise exception 'Retail approval requires a complete inspection'; end if;
    if new.payload->>'status' = 'Completed' and exists (select 1 from jsonb_array_elements(new.payload->'repairs') r where r->>'priority' is distinct from 'Monitor' and r->>'resolution' is distinct from 'Completed') then raise exception 'Open required repair'; end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;
revoke all on function dales_private.validate_inspection_write() from public, anon, authenticated;
grant execute on function dales_private.validate_inspection_write() to authenticated;
create trigger dales_validate_inspection before insert or update on public.dales_inspections for each row execute function dales_private.validate_inspection_write();
