-- Manager task history and employee timekeeping. All writes use staff-checked RPCs.
create table public.dales_task_history (
 id bigint generated always as identity primary key,
 task_id uuid not null references public.dales_inspection_tasks(id),
 action text not null,
 previous_status text,
 new_status text not null,
 previous_assignee text,
 new_assignee text not null,
 actor_id uuid not null,
 actor_label text not null,
 occurred_at timestamptz not null default clock_timestamp()
);
create index dales_task_history_task on public.dales_task_history(task_id,occurred_at desc);
alter table public.dales_task_history enable row level security;
revoke all on public.dales_task_history from public,anon,authenticated;
grant select on public.dales_task_history to authenticated;
create policy dales_task_history_manager on public.dales_task_history for select to authenticated
 using ((select dales_private.staff_role())='manager');
create function dales_private.log_task_history() returns trigger language plpgsql security definer set search_path='' as $$
declare actor text; action_name text;
begin
 select coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email) into actor from auth.users u where u.id=auth.uid();
 if tg_op='INSERT' then action_name:='Assigned';
 elsif old.assigned_to is distinct from new.assigned_to then action_name:='Reassigned';
 elsif old.status is distinct from new.status then action_name:=case new.status when 'in_progress' then 'Started' when 'completed' then 'Completed' when 'cancelled' then 'Cancelled' when 'assigned' then 'Reopened' else 'Updated' end;
 else action_name:='Updated';end if;
 insert into public.dales_task_history(task_id,action,previous_status,new_status,previous_assignee,new_assignee,actor_id,actor_label)
 values(new.id,action_name,case when tg_op='UPDATE' then old.status end,new.status,case when tg_op='UPDATE' then old.assigned_label end,new.assigned_label,coalesce(auth.uid(),new.assigned_by),coalesce(actor,'System'));
 return new;
end $$;
revoke all on function dales_private.log_task_history() from public,anon,authenticated;
create trigger dales_task_history_write after insert or update on public.dales_inspection_tasks for each row execute function dales_private.log_task_history();

create table public.dales_time_entries (
 id uuid primary key default gen_random_uuid(),
 employee_id uuid not null,
 employee_label text not null,
 clock_in timestamptz not null,
 clock_out timestamptz,
 voided boolean not null default false,
 revision integer not null default 1 check(revision>0),
 last_action text not null check(last_action in ('clock_in','clock_out','added','corrected','voided')),
 last_reason text not null default '' check(length(last_reason)<=500),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check(clock_out is null or clock_out>clock_in)
);
create unique index dales_time_single_open on public.dales_time_entries(employee_id) where clock_out is null and not voided;
create index dales_time_employee_date on public.dales_time_entries(employee_id,clock_in desc);
create index dales_time_date on public.dales_time_entries(clock_in desc);
alter table public.dales_time_entries enable row level security;
revoke all on public.dales_time_entries from public,anon,authenticated;
grant select on public.dales_time_entries to authenticated;
create policy dales_time_staff_read on public.dales_time_entries for select to authenticated using(
 (select dales_private.staff_role())='manager' or ((select dales_private.staff_role())='technician' and employee_id=(select auth.uid()))
);
create table public.dales_time_audit (
 id bigint generated always as identity primary key,
 entry_id uuid not null references public.dales_time_entries(id),
 actor_id uuid not null,
 actor_label text not null,
 action text not null,
 reason text not null,
 previous_entry jsonb,
 new_entry jsonb not null,
 occurred_at timestamptz not null default clock_timestamp()
);
create index dales_time_audit_entry on public.dales_time_audit(entry_id,occurred_at desc);
alter table public.dales_time_audit enable row level security;
revoke all on public.dales_time_audit from public,anon,authenticated;
grant select on public.dales_time_audit to authenticated;
create policy dales_time_audit_manager on public.dales_time_audit for select to authenticated using((select dales_private.staff_role())='manager');
create function dales_private.active_staff_label(p_id uuid) returns text language sql stable security definer set search_path='' as $$
 select coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email)
 from auth.users u join dales_private.staff_access s on s.email=lower(u.email)
 where u.id=p_id and s.enabled and not s.deletion_pending and u.email_confirmed_at is not null and not u.is_anonymous and (u.banned_until is null or u.banned_until<now())
$$;
revoke all on function dales_private.active_staff_label(uuid) from public,anon,authenticated;
create function dales_private.log_time_audit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.dales_time_audit(entry_id,actor_id,actor_label,action,reason,previous_entry,new_entry)
 values(new.id,auth.uid(),coalesce(dales_private.active_staff_label(auth.uid()),'Staff'),new.last_action,new.last_reason,case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new));
 return new;
end $$;
revoke all on function dales_private.log_time_audit() from public,anon,authenticated;
create trigger dales_time_audit_write after insert or update on public.dales_time_entries for each row execute function dales_private.log_time_audit();

create function dales_private.time_punch(p_action text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); label text; t public.dales_time_entries%rowtype; stamp timestamptz; result_id uuid;
begin
 if actor is null or coalesce(dales_private.staff_role(),'') not in ('manager','technician') then raise exception 'Authorized Dales staff only' using errcode='42501';end if;
 if p_action is null or p_action not in ('clock_in','clock_out') then raise exception 'Invalid clock action';end if;
 label:=dales_private.active_staff_label(actor);
 if label is null then raise exception 'Active staff account required' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dales-time:'||actor::text,0));stamp:=clock_timestamp();
 select * into t from public.dales_time_entries where employee_id=actor and clock_out is null and not voided for update;
 if p_action='clock_in' then
  if found then return t.id;end if;
  if exists(select 1 from public.dales_time_entries where employee_id=actor and not voided and clock_out>stamp) then raise exception 'Existing time record overlaps this punch; contact management';end if;
  insert into public.dales_time_entries(employee_id,employee_label,clock_in,last_action) values(actor,label,stamp,'clock_in') returning id into result_id;
 else
  if not found then raise exception 'You are not clocked in. Refresh the clock status.';end if;
  if stamp<=t.clock_in then raise exception 'Clock-out must be later than clock-in';end if;
  update public.dales_time_entries set clock_out=stamp,revision=revision+1,updated_at=stamp,last_action='clock_out',last_reason='' where id=t.id returning id into result_id;
 end if;
 return result_id;
end $$;
create function dales_private.time_adjust(p_action text,p_entry_id uuid,p_employee_id uuid,p_clock_in timestamp,p_clock_out timestamp,p_revision integer,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare t public.dales_time_entries%rowtype; employee uuid; label text; start_at timestamptz; end_at timestamptz; stamp timestamptz; result_id uuid;
begin
 if auth.uid() is null or dales_private.staff_role() is distinct from 'manager' then raise exception 'Manager access required' using errcode='42501';end if;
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
end $$;
create function public.dales_time_punch(p_action text) returns uuid language sql security invoker set search_path='' as $$ select dales_private.time_punch(p_action) $$;
create function public.dales_time_adjust(p_action text,p_entry_id uuid,p_employee_id uuid,p_clock_in timestamp,p_clock_out timestamp,p_revision integer,p_reason text) returns uuid language sql security invoker set search_path='' as $$ select dales_private.time_adjust(p_action,p_entry_id,p_employee_id,p_clock_in,p_clock_out,p_revision,p_reason) $$;
create function public.dales_time_window(p_from date,p_through date) returns table(id uuid,employee_id uuid,employee_label text,clock_in timestamptz,clock_out timestamptz,voided boolean,revision integer,last_action text,last_reason text,period_seconds bigint)
language plpgsql stable security invoker set search_path='' as $$
declare start_at timestamptz; end_at timestamptz;
begin
 if coalesce(dales_private.staff_role(),'') not in ('manager','technician') then raise exception 'Authorized Dales staff only' using errcode='42501';end if;
 if p_from is null or p_through is null or p_through<p_from or p_through-p_from>366 then raise exception 'Choose a valid date range (up to 367 days)';end if;
 start_at:=p_from::timestamp at time zone 'America/Los_Angeles';end_at:=(p_through+1)::timestamp at time zone 'America/Los_Angeles';
 return query select t.id,t.employee_id,t.employee_label,t.clock_in,t.clock_out,t.voided,t.revision,t.last_action,t.last_reason,
  greatest(0,floor(extract(epoch from (least(coalesce(t.clock_out,now()),end_at)-greatest(t.clock_in,start_at)))))::bigint
 from public.dales_time_entries t where t.clock_in<end_at and coalesce(t.clock_out,'infinity'::timestamptz)>start_at order by t.clock_in desc,t.id;
end $$;
revoke all on function dales_private.time_punch(text),dales_private.time_adjust(text,uuid,uuid,timestamp,timestamp,integer,text),public.dales_time_punch(text),public.dales_time_adjust(text,uuid,uuid,timestamp,timestamp,integer,text),public.dales_time_window(date,date) from public,anon,authenticated;
grant execute on function dales_private.time_punch(text),dales_private.time_adjust(text,uuid,uuid,timestamp,timestamp,integer,text),public.dales_time_punch(text),public.dales_time_adjust(text,uuid,uuid,timestamp,timestamp,integer,text),public.dales_time_window(date,date) to authenticated;
