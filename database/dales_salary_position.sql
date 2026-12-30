-- Salary is an explicitly selected position, separate from account permissions.
alter table dales_private.staff_access drop constraint staff_access_position_check;
alter table dales_private.staff_access add constraint staff_access_position_check check (position in ('unassigned','technician','yard_hand','sales_staff','lube_tech','sales_specialist','salary'));

CREATE OR REPLACE FUNCTION dales_private.clock_set_position(p_email text, p_position text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target_id uuid;
begin
 if auth.uid() is null or dales_private.staff_role() is distinct from 'manager' then raise exception 'Manager access required' using errcode='42501';end if;
 if p_position is null or p_position not in ('technician','yard_hand','sales_staff','lube_tech','sales_specialist','unassigned','salary') then raise exception 'Select a valid position';end if;
 select u.id into target_id from auth.users u where lower(u.email)=lower(trim(p_email)) and not u.is_anonymous limit 1;
 if target_id is not null then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dales-time:'||target_id::text,0));
  if p_position='salary' and exists(select 1 from public.dales_time_entries where employee_id=target_id and clock_out is null and not voided) then
   raise exception 'Close or correct the employee''s open hourly punch before switching to Salary';
  end if;
 end if;
 update dales_private.staff_access set position=p_position where email=lower(trim(p_email)) and not deletion_pending;
 if not found then raise exception 'Staff account not found';end if;
end $function$
;

CREATE OR REPLACE FUNCTION dales_private.clock_punch_v2(p_action text, p_meal text, p_exception text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); label text; t public.dales_time_entries%rowtype; stamp timestamptz; result_id uuid; pos text; earliest time; meal text; note text:=trim(coalesce(p_exception,''));
begin
 if actor is null or coalesce(dales_private.staff_role(),'') not in ('manager','technician') then raise exception 'Authorized Dales staff only' using errcode='42501';end if;
 if p_action is null or p_action not in ('clock_in','clock_out') then raise exception 'Invalid clock action';end if;
 if length(note)>500 then raise exception 'Exception note must be 500 characters or less';end if;
 label:=dales_private.active_staff_label(actor);
 if label is null then raise exception 'Active staff account required' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dales-time:'||actor::text,0));stamp:=clock_timestamp();
 if dales_private.clock_position(actor)='salary' then raise exception 'Salaried staff do not use the personal time clock' using errcode='42501';end if;
 select * into t from public.dales_time_entries where employee_id=actor and clock_out is null and not voided for update;
 if p_action='clock_in' then
  if found then return t.id;end if;
  pos:=dales_private.clock_position(actor);earliest:=case when pos='yard_hand' then time '08:00' else time '09:00' end;
  if (stamp at time zone 'America/Los_Angeles')::time<earliest and note='' then raise exception 'Normal clock-in is unavailable before %. If work has actually begun, use the early-work exception and explain.',earliest;end if;
  if exists(select 1 from public.dales_time_entries where employee_id=actor and not voided and clock_out>stamp) then raise exception 'Existing time record overlaps this punch; contact management';end if;
  insert into public.dales_time_entries(employee_id,employee_label,clock_in,last_action,exception_note) values(actor,label,stamp,'clock_in',note) returning id into result_id;
 else
  if not found then raise exception 'You are not clocked in. Submit a missed punch if needed.';end if;
  if stamp<=t.clock_in then raise exception 'Clock-out must be later than clock-in';end if;
  meal:=case when stamp-t.clock_in<interval '6 hours' then 'short_shift' else coalesce(p_meal,'pending') end;
  if meal not in ('taken','not_taken','already_punched','pending','short_shift') or (meal='short_shift' and stamp-t.clock_in>=interval '6 hours') then raise exception 'Choose a valid meal status';end if;
  update public.dales_time_entries set clock_out=stamp,revision=revision+1,updated_at=stamp,last_action='clock_out',last_reason='',meal_status=meal,meal_seconds=case when meal='taken' then 1800 else 0 end,
  exception_note=left(concat_ws(' | ',nullif(t.exception_note,''),nullif(note,'')),500) where id=t.id returning id into result_id;
 end if;
 return result_id;
end $function$
;

CREATE OR REPLACE FUNCTION dales_private.clock_exception(p_kind text, p_time timestamp without time zone, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result_id uuid; label text;
begin
 if auth.uid() is null or coalesce(dales_private.staff_role(),'') not in ('manager','technician') then raise exception 'Staff access required' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dales-time:'||auth.uid()::text,0));
 if dales_private.clock_position(auth.uid())='salary' then raise exception 'Salaried staff do not submit punch exceptions' using errcode='42501';end if;
 label:=dales_private.active_staff_label(auth.uid());
 if label is null or p_kind not in ('missed_in','missed_out','missed_both','other') or p_kind is null or p_time is null or p_time>(clock_timestamp() at time zone 'America/Los_Angeles') or length(trim(coalesce(p_note,''))) not between 1 and 500 then raise exception 'Provide a past date/time and an explanation';end if;
 insert into public.dales_time_exceptions(employee_id,employee_label,kind,reported_time,note) values(auth.uid(),label,p_kind,p_time,trim(p_note)) returning id into result_id;
 return result_id;
end $function$
;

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
 if dales_private.clock_position(employee)='salary' and (p_action='add' or (p_action='edit' and p_clock_out is null)) then raise exception 'Salaried staff do not receive new or reopened hourly punches';end if;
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

CREATE OR REPLACE FUNCTION dales_private.time_staff()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not dales_private.can_manage_time() then raise exception 'Time clock manager access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email)) order by coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email))
 from auth.users u join dales_private.staff_access s on s.email=lower(u.email) where s.enabled and s.position<>'salary' and not s.deletion_pending and u.email_confirmed_at is not null and not u.is_anonymous and (u.banned_until is null or u.banned_until<now())),'[]'::jsonb);
end $function$
;
