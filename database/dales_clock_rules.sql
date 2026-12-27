
-- Position-based time rules, meal attestations, and missed punch workflow.
alter table dales_private.staff_access add column "position" text not null default 'unassigned'
 check(position in ('unassigned','technician','yard_hand','sales_staff','lube_tech','sales_specialist'));
alter table public.dales_time_entries add column "position" text not null default 'unassigned',
 add column meal_status text not null default 'legacy' check(meal_status in ('legacy','pending','taken','not_taken','already_punched','short_shift')),
 add column meal_seconds integer not null default 0 check(meal_seconds in (0,1800)),
 add column exception_note text not null default '' check(length(exception_note)<=500);
alter table public.dales_time_entries alter column meal_status set default 'pending';

create function dales_private.clock_position(p_id uuid) returns text language sql stable security definer set search_path='' as $$
 select coalesce((select s.position from dales_private.staff_access s join auth.users u on lower(u.email)=s.email where u.id=p_id),'unassigned')
$$;
revoke all on function dales_private.clock_position(uuid) from public,anon,authenticated;
create function dales_private.clock_positions() returns table(email text,"position" text) language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(dales_private.staff_role(),'') not in ('manager','technician') then raise exception 'Staff access required' using errcode='42501';end if;
 return query select s.email,s.position from dales_private.staff_access s where dales_private.staff_role()='manager' or s.email=(select lower(u.email) from auth.users u where u.id=auth.uid());
end $$;
create function dales_private.clock_set_position(p_email text,p_position text) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or dales_private.staff_role() is distinct from 'manager' then raise exception 'Manager access required' using errcode='42501';end if;
 if p_position is null or p_position not in ('technician','yard_hand','sales_staff','lube_tech','sales_specialist','unassigned') then raise exception 'Select a valid position';end if;
 update dales_private.staff_access set position=p_position where email=lower(trim(p_email)) and not deletion_pending;
 if not found then raise exception 'Staff account not found';end if;
end $$;
create function public.dales_clock_positions() returns table(email text,"position" text) language sql stable security invoker set search_path='' as $$ select * from dales_private.clock_positions() $$;
create function public.dales_clock_set_position(p_email text,p_position text) returns void language sql security invoker set search_path='' as $$select dales_private.clock_set_position(p_email,p_position)$$;

-- Preserve the enrolled position on each shift; corrections cannot leave a stale meal deduction.
create function dales_private.clock_snapshot() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then new.position:=dales_private.clock_position(new.employee_id);end if;
 if tg_op='UPDATE' and new.last_action='corrected' and (new.clock_in is distinct from old.clock_in or new.clock_out is distinct from old.clock_out) then new.meal_status:='pending';new.meal_seconds:=0;end if;
 if new.clock_out is null then new.meal_status:='pending';new.meal_seconds:=0;
 elsif new.clock_out-new.clock_in<interval '6 hours' and new.meal_status='taken' then new.meal_status:='short_shift';new.meal_seconds:=0;end if;
 return new;
end $$;
revoke all on function dales_private.clock_snapshot() from public,anon,authenticated;
create trigger dales_clock_snapshot before insert or update on public.dales_time_entries for each row execute function dales_private.clock_snapshot();

create function dales_private.clock_punch_v2(p_action text,p_meal text,p_exception text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); label text; t public.dales_time_entries%rowtype; stamp timestamptz; result_id uuid; pos text; earliest time; meal text; note text:=trim(coalesce(p_exception,''));
begin
 if actor is null or coalesce(dales_private.staff_role(),'') not in ('manager','technician') then raise exception 'Authorized Dales staff only' using errcode='42501';end if;
 if p_action is null or p_action not in ('clock_in','clock_out') then raise exception 'Invalid clock action';end if;
 if length(note)>500 then raise exception 'Exception note must be 500 characters or less';end if;
 label:=dales_private.active_staff_label(actor);
 if label is null then raise exception 'Active staff account required' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dales-time:'||actor::text,0));stamp:=clock_timestamp();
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
end $$;
-- Old clients cannot bypass the earliest-time rule or silently deduct a lunch.
create or replace function dales_private.time_punch(p_action text) returns uuid language sql security definer set search_path='' as $$select dales_private.clock_punch_v2(p_action,'pending','')$$;
create function public.dales_time_punch_v2(p_action text,p_meal text,p_exception text) returns uuid language sql security invoker set search_path='' as $$select dales_private.clock_punch_v2(p_action,p_meal,p_exception)$$;

create function dales_private.clock_adjust_v2(p_action text,p_entry_id uuid,p_employee_id uuid,p_clock_in timestamp,p_clock_out timestamp,p_revision integer,p_reason text,p_meal text) returns uuid language plpgsql security definer set search_path='' as $$
declare result_id uuid; t public.dales_time_entries%rowtype; meal text;
begin
 if auth.uid() is null or dales_private.staff_role() is distinct from 'manager' then raise exception 'Manager access required' using errcode='42501';end if;
 if p_meal is null or p_meal not in ('taken','not_taken','already_punched','pending','short_shift','legacy') then raise exception 'Select meal status';end if;
 result_id:=dales_private.time_adjust(p_action,p_entry_id,p_employee_id,p_clock_in,p_clock_out,p_revision,p_reason);
 if p_action='void' then return result_id;end if;
 select * into t from public.dales_time_entries where id=result_id;
 meal:=case when t.clock_out is null then 'pending' when t.clock_out-t.clock_in<interval '6 hours' then 'short_shift' else p_meal end;
 if meal='short_shift' and t.clock_out-t.clock_in>=interval '6 hours' then meal:='pending';end if;
 update public.dales_time_entries set meal_status=meal,meal_seconds=case when meal='taken' then 1800 else 0 end,revision=revision+1,updated_at=clock_timestamp(),last_action='corrected',last_reason=trim(p_reason) where id=result_id;
 return result_id;
end $$;
create function public.dales_time_adjust_v2(p_action text,p_entry_id uuid,p_employee_id uuid,p_clock_in timestamp,p_clock_out timestamp,p_revision integer,p_reason text,p_meal text) returns uuid language sql security invoker set search_path='' as $$select dales_private.clock_adjust_v2(p_action,p_entry_id,p_employee_id,p_clock_in,p_clock_out,p_revision,p_reason,p_meal)$$;

create function public.dales_time_window_v2(p_from date,p_through date) returns table(id uuid,employee_id uuid,employee_label text,clock_in timestamptz,clock_out timestamptz,voided boolean,revision integer,last_action text,last_reason text,period_seconds bigint,"position" text,meal_status text,meal_seconds integer,period_meal_seconds bigint,paid_seconds bigint,exception_note text)
language sql stable security invoker set search_path='' as $$
 select w.*,t.position,t.meal_status,t.meal_seconds,
  case when not w.voided and w.clock_out is not null and (w.clock_in at time zone 'America/Los_Angeles')::date between p_from and p_through then least(w.period_seconds,t.meal_seconds::bigint) else 0 end,
  case when w.voided or w.clock_out is null then 0 else w.period_seconds-case when (w.clock_in at time zone 'America/Los_Angeles')::date between p_from and p_through then least(w.period_seconds,t.meal_seconds::bigint) else 0 end end,
  t.exception_note
 from public.dales_time_window(p_from,p_through) w join public.dales_time_entries t on t.id=w.id order by w.clock_in desc,w.id
$$;

create table public.dales_time_exceptions(
 id uuid primary key default gen_random_uuid(),employee_id uuid not null,employee_label text not null,
 kind text not null check(kind in ('missed_in','missed_out','missed_both','other')),
 reported_time timestamp not null, note text not null check(length(note) between 1 and 500),
 created_at timestamptz not null default clock_timestamp(), resolved_at timestamptz, resolved_by uuid, resolution text
);
alter table public.dales_time_exceptions enable row level security;
revoke all on public.dales_time_exceptions from public,anon,authenticated;
grant select on public.dales_time_exceptions to authenticated;
create policy dales_time_exceptions_staff on public.dales_time_exceptions for select to authenticated using((select dales_private.staff_role())='manager' or ((select dales_private.staff_role())='technician' and employee_id=(select auth.uid())));
create index dales_time_exceptions_employee on public.dales_time_exceptions(employee_id,created_at desc);
create function dales_private.clock_exception(p_kind text,p_time timestamp,p_note text) returns uuid language plpgsql security definer set search_path='' as $$
declare result_id uuid; label text;
begin
 if auth.uid() is null or coalesce(dales_private.staff_role(),'') not in ('manager','technician') then raise exception 'Staff access required' using errcode='42501';end if;
 label:=dales_private.active_staff_label(auth.uid());
 if label is null or p_kind not in ('missed_in','missed_out','missed_both','other') or p_kind is null or p_time is null or p_time>(clock_timestamp() at time zone 'America/Los_Angeles') or length(trim(coalesce(p_note,''))) not between 1 and 500 then raise exception 'Provide a past date/time and an explanation';end if;
 insert into public.dales_time_exceptions(employee_id,employee_label,kind,reported_time,note) values(auth.uid(),label,p_kind,p_time,trim(p_note)) returning id into result_id;
 return result_id;
end $$;
create function dales_private.clock_resolve(p_id uuid,p_resolution text) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or dales_private.staff_role() is distinct from 'manager' then raise exception 'Manager access required' using errcode='42501';end if;
 if length(trim(coalesce(p_resolution,''))) not between 1 and 500 then raise exception 'Explain the resolution';end if;
 update public.dales_time_exceptions set resolved_at=clock_timestamp(),resolved_by=auth.uid(),resolution=trim(p_resolution) where id=p_id and resolved_at is null;
 if not found then raise exception 'Request not found or already resolved';end if;
end $$;
create function public.dales_clock_exception(p_kind text,p_time timestamp,p_note text) returns uuid language sql security invoker set search_path='' as $$select dales_private.clock_exception(p_kind,p_time,p_note)$$;
create function public.dales_clock_resolve(p_id uuid,p_resolution text) returns void language sql security invoker set search_path='' as $$select dales_private.clock_resolve(p_id,p_resolution)$$;

revoke all on function dales_private.clock_positions(),dales_private.clock_set_position(text,text),public.dales_clock_positions(),public.dales_clock_set_position(text,text),dales_private.clock_punch_v2(text,text,text),public.dales_time_punch_v2(text,text,text),dales_private.clock_adjust_v2(text,uuid,uuid,timestamp,timestamp,integer,text,text),public.dales_time_adjust_v2(text,uuid,uuid,timestamp,timestamp,integer,text,text),public.dales_time_window_v2(date,date),dales_private.clock_exception(text,timestamp,text),dales_private.clock_resolve(uuid,text),public.dales_clock_exception(text,timestamp,text),public.dales_clock_resolve(uuid,text) from public,anon,authenticated;
grant execute on function dales_private.clock_positions(),dales_private.clock_set_position(text,text),public.dales_clock_positions(),public.dales_clock_set_position(text,text),dales_private.clock_punch_v2(text,text,text),public.dales_time_punch_v2(text,text,text),dales_private.clock_adjust_v2(text,uuid,uuid,timestamp,timestamp,integer,text,text),public.dales_time_adjust_v2(text,uuid,uuid,timestamp,timestamp,integer,text,text),public.dales_time_window_v2(date,date),dales_private.clock_exception(text,timestamp,text),dales_private.clock_resolve(uuid,text),public.dales_clock_exception(text,timestamp,text),public.dales_clock_resolve(uuid,text) to authenticated;
