-- Separate time-clock manager: normal employee access plus audited timekeeping administration.
alter table dales_private.staff_access drop constraint staff_access_role_check;
alter table dales_private.staff_access add constraint staff_access_role_check check (role in ('manager','technician','time_manager'));
create function dales_private.access_role() returns text language sql stable security definer set search_path='' as $$
 select s.role from dales_private.staff_access s join auth.users u on lower(u.email)=s.email
 where u.id=(select auth.uid()) and u.email_confirmed_at is not null and u.is_anonymous is false
 and s.enabled and not s.deletion_pending and (u.banned_until is null or u.banned_until < now())
$$;
-- Existing employee/manager permission checks continue to see only their original two roles.
create or replace function dales_private.staff_role() returns text language sql stable security definer set search_path='' as $$
 select case r when 'time_manager' then 'technician' else r end from (select dales_private.access_role() as r) a
$$;
create function dales_private.can_manage_time() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(dales_private.access_role() in ('manager','time_manager'),false)
$$;
create function public.dales_access_role() returns text language sql stable security invoker set search_path='' as $$ select dales_private.access_role() $$;
revoke all on function dales_private.access_role(),dales_private.can_manage_time(),public.dales_access_role() from public,anon,authenticated,service_role;
grant execute on function dales_private.access_role(),dales_private.can_manage_time(),public.dales_access_role() to authenticated;
-- Timekeepers can read all punches, audit history and exception requests, but cannot directly write tables.
alter policy dales_time_staff_read on public.dales_time_entries using ((select dales_private.can_manage_time()) or ((select dales_private.staff_role())='technician' and employee_id=(select auth.uid())));
alter policy dales_time_exceptions_staff on public.dales_time_exceptions using ((select dales_private.can_manage_time()) or ((select dales_private.staff_role())='technician' and employee_id=(select auth.uid())));
alter policy dales_time_audit_manager on public.dales_time_audit using ((select dales_private.can_manage_time()));

CREATE OR REPLACE FUNCTION dales_private.time_adjust(p_action text, p_entry_id uuid, p_employee_id uuid, p_clock_in timestamp without time zone, p_clock_out timestamp without time zone, p_revision integer, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.dales_time_entries%rowtype; employee uuid; label text; start_at timestamptz; end_at timestamptz; stamp timestamptz; result_id uuid;
begin
 if auth.uid() is null or not dales_private.can_manage_time() then raise exception 'Time clock manager access required' using errcode='42501';end if;
 if p_action is null or p_action not in ('add','edit','void') then raise exception 'Invalid correction action';end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 500 then raise exception 'Enter a correction reason (1–500 characters)';end if;
 if p_action='add' then employee:=p_employee_id;label:=dales_private.active_staff_label(employee);if label is null then raise exception 'Select an active staff member';end if;
 else
  select employee_id into employee from public.dales_time_entries where id=p_entry_id;
  if not found then raise exception 'Time record not found';end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dales-time:'||employee::text,0));stamp:=clock_timestamp();
 if p_action<>'add' then
  select * into t from public.dales_time_entries where id=p_entry_id for update;
  if not found or t.revision is distinct from p_revision or t.voided then raise exception 'Time record changed or was voided; refresh and retry';end if;
 end if;
 if p_action='void' then
  update public.dales_time_entries set voided=true,revision=revision+1,updated_at=stamp,last_action='voided',last_reason=trim(p_reason) where id=t.id returning id into result_id;
  return result_id;
 end if;
 if p_clock_in is null then raise exception 'Enter the clock-in date and time';end if;
 start_at:=p_clock_in at time zone 'America/Los_Angeles';
 end_at:=p_clock_out at time zone 'America/Los_Angeles';
 if (start_at at time zone 'America/Los_Angeles')<>p_clock_in or (p_clock_out is not null and (end_at at time zone 'America/Los_Angeles')<>p_clock_out) then raise exception 'Invalid local time across daylight-saving transition';end if;
 if start_at>stamp or (end_at is not null and (end_at<=start_at or end_at>stamp)) then raise exception 'Times must be in the past and clock-out must follow clock-in';end if;
 if exists(select 1 from public.dales_time_entries e where e.employee_id=employee and not e.voided and (p_action='add' or e.id<>p_entry_id) and tstzrange(e.clock_in,e.clock_out,'[)') && tstzrange(start_at,end_at,'[)')) then raise exception 'This time entry overlaps another time record';end if;
 if p_action='add' then
  insert into public.dales_time_entries(employee_id,employee_label,clock_in,clock_out,last_action,last_reason) values(employee,label,start_at,end_at,'added',trim(p_reason)) returning id into result_id;
 else
  update public.dales_time_entries set clock_in=start_at,clock_out=end_at,revision=revision+1,updated_at=stamp,last_action='corrected',last_reason=trim(p_reason) where id=t.id returning id into result_id;
 end if;
 return result_id;
end $function$
;
CREATE OR REPLACE FUNCTION dales_private.clock_adjust_v2(p_action text, p_entry_id uuid, p_employee_id uuid, p_clock_in timestamp without time zone, p_clock_out timestamp without time zone, p_revision integer, p_reason text, p_meal text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result_id uuid; t public.dales_time_entries%rowtype; meal text;
begin
 if auth.uid() is null or not dales_private.can_manage_time() then raise exception 'Time clock manager access required' using errcode='42501';end if;
 if p_meal is null or p_meal not in ('taken','not_taken','already_punched','pending','short_shift','legacy') then raise exception 'Select meal status';end if;
 result_id:=dales_private.time_adjust(p_action,p_entry_id,p_employee_id,p_clock_in,p_clock_out,p_revision,p_reason);
 if p_action='void' then return result_id;end if;
 select * into t from public.dales_time_entries where id=result_id;
 meal:=case when t.clock_out is null then 'pending' when t.clock_out-t.clock_in<interval '6 hours' then 'short_shift' else p_meal end;
 if meal='short_shift' and t.clock_out-t.clock_in>=interval '6 hours' then meal:='pending';end if;
 update public.dales_time_entries set meal_status=meal,meal_seconds=case when meal='taken' then 1800 else 0 end,revision=revision+1,updated_at=clock_timestamp(),last_action='corrected',last_reason=trim(p_reason) where id=result_id;
 return result_id;
end $function$
;
CREATE OR REPLACE FUNCTION dales_private.clock_resolve(p_id uuid, p_resolution text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not dales_private.can_manage_time() then raise exception 'Time clock manager access required' using errcode='42501';end if;
 if length(trim(coalesce(p_resolution,''))) not between 1 and 500 then raise exception 'Explain the resolution';end if;
 update public.dales_time_exceptions set resolved_at=clock_timestamp(),resolved_by=auth.uid(),resolution=trim(p_resolution) where id=p_id and resolved_at is null;
 if not found then raise exception 'Request not found or already resolved';end if;
end $function$
;
CREATE OR REPLACE FUNCTION dales_private.manage_staff(p_actor uuid, p_action text, p_email text DEFAULT NULL::text, p_role text DEFAULT NULL::text, p_enabled boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor_email text;
 target text := lower(trim(coalesce(p_email,'')));
 existing dales_private.staff_access%rowtype;
 target_id uuid;
 target_confirmed boolean;
begin
 -- Serialize modifications, so permission checks and writes are atomic.
 if p_action <> 'list' then perform pg_catalog.pg_advisory_xact_lock(73941206); end if;
 select lower(u.email) into actor_email
   from auth.users u join dales_private.staff_access s on s.email=lower(u.email)
   where u.id=p_actor and u.email_confirmed_at is not null and u.is_anonymous is false
     and (u.banned_until is null or u.banned_until < now()) and s.enabled and s.role='manager';
 if actor_email is null then raise exception 'Manager permission required' using errcode='42501'; end if;
 if p_action='list' then
   return coalesce((select jsonb_agg(jsonb_build_object(
      'email',s.email,'role',s.role,'enabled',s.enabled,'deletion_pending',s.deletion_pending,
      'name',coalesce(u.raw_user_meta_data->>'full_name',''),
      'job_title',coalesce(u.raw_user_meta_data->>'job_title',''),
      'account_status',case when u.id is null then 'No login' when u.email_confirmed_at is null then 'Pending email' when u.banned_until > now() then 'Banned' else 'Confirmed' end
    ) order by s.enabled desc,s.email)
    from dales_private.staff_access s left join auth.users u on lower(u.email)=s.email),'[]'::jsonb);
 end if;
 if target='' or length(target)>254 or target !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
   raise exception 'Enter a valid email address';
 end if;
 if target=actor_email then raise exception 'You cannot change or remove your own access'; end if;
 if p_action in ('prepare_delete','finish_delete','prepare_resend') then
   select * into existing from dales_private.staff_access where email=target for update;
   if not found then raise exception 'Staff entry not found'; end if;
   select u.id,u.email_confirmed_at is not null into target_id,target_confirmed from auth.users u where lower(u.email)=target and u.is_anonymous is false limit 1;
   if p_action='prepare_delete' then
     update dales_private.staff_access set enabled=false,deletion_pending=true where email=target;
     insert into dales_private.staff_admin_audit(actor_id,action,target_email,role,enabled) values(p_actor,p_action,target,existing.role,false);
     return jsonb_build_object('user_id',target_id);
   elsif p_action='finish_delete' then
     if not existing.deletion_pending then raise exception 'Deletion was not prepared'; end if;
     if exists(select 1 from auth.users u where lower(u.email)=target) then raise exception 'Login still exists; retry deletion'; end if;
     delete from dales_private.staff_access where email=target;
     insert into dales_private.staff_admin_audit(actor_id,action,target_email,role,enabled) values(p_actor,'delete',target,existing.role,false);
   else
     if existing.deletion_pending then raise exception 'Account deletion is pending'; end if;
     if target_id is null then raise exception 'No existing login to resend'; end if;
     insert into dales_private.staff_admin_audit(actor_id,action,target_email,role,enabled) values(p_actor,'resend_requested',target,existing.role,existing.enabled);
     return jsonb_build_object('confirmed',target_confirmed,'enabled',existing.enabled);
   end if;
 elsif p_action='add' then
   if p_role not in ('manager','technician','time_manager') or p_role is null then raise exception 'Invalid staff role'; end if;
   select u.id into target_id from auth.users u where lower(u.email)=target and u.is_anonymous is false limit 1;
   if target_id is null then raise exception 'No existing Auth account for that address'; end if;
   insert into dales_private.staff_access(email,role,enabled) values(target,p_role,true)
     on conflict(email) do nothing;
   if not found then raise exception 'Staff entry already exists. Use its role or access controls.'; end if;
   insert into dales_private.staff_admin_audit(actor_id,action,target_email,role,enabled)
     values(p_actor,p_action,target,p_role,true);
 elsif p_action='set' then
   select * into existing from dales_private.staff_access where email=target for update;
   if not found then raise exception 'Staff entry not found'; end if;
   if existing.deletion_pending then raise exception 'Account deletion is pending; retry deletion'; end if;
   if p_role is not null and p_role not in ('manager','technician','time_manager') then raise exception 'Invalid staff role'; end if;
   update dales_private.staff_access set role=coalesce(p_role,existing.role),enabled=coalesce(p_enabled,existing.enabled) where email=target;
   insert into dales_private.staff_admin_audit(actor_id,action,target_email,role,enabled)
      values(p_actor,p_action,target,coalesce(p_role,existing.role),coalesce(p_enabled,existing.enabled));
 else raise exception 'Invalid action';
 end if;
 return jsonb_build_object('ok',true);
end $function$
;
-- Separate, minimal staff roster for timekeeping; does not grant assignment or account permissions.
create function dales_private.time_staff() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not dales_private.can_manage_time() then raise exception 'Time clock manager access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email)) order by coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email))
 from auth.users u join dales_private.staff_access s on s.email=lower(u.email) where s.enabled and not s.deletion_pending and u.email_confirmed_at is not null and not u.is_anonymous and (u.banned_until is null or u.banned_until<now())),'[]'::jsonb);
end $$;
create function public.dales_time_staff() returns jsonb language sql stable security invoker set search_path='' as $$ select dales_private.time_staff() $$;
revoke all on function dales_private.time_staff(),public.dales_time_staff() from public,anon,authenticated,service_role;
grant execute on function dales_private.time_staff(),public.dales_time_staff() to authenticated;
