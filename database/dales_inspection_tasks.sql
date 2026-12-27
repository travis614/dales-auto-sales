-- Private, centrally synchronized inspection work assignments.
create table public.dales_inspection_tasks (
 id uuid primary key default gen_random_uuid(),
 inspection_id text not null references public.dales_inspections(id),
 kind text not null check (kind in ('inspection','task')),
 title text not null check (length(trim(title)) between 1 and 250),
 assigned_to uuid not null,
 assigned_label text not null,
 assigned_by uuid not null,
 status text not null default 'assigned' check (status in ('assigned','in_progress','completed','cancelled')),
 revision integer not null default 1 check (revision > 0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 completed_at timestamptz
);
create unique index dales_task_one_inspection on public.dales_inspection_tasks(inspection_id) where kind='inspection' and status<>'cancelled';
create index dales_task_assignee on public.dales_inspection_tasks(assigned_to, status);
create index dales_task_inspection on public.dales_inspection_tasks(inspection_id);
alter table public.dales_inspection_tasks enable row level security;
revoke all on public.dales_inspection_tasks from public,anon,authenticated;
grant select on public.dales_inspection_tasks to authenticated;
create policy dales_task_read on public.dales_inspection_tasks for select to authenticated using (
 ((select dales_private.staff_role())='manager' or ((select dales_private.staff_role())='technician' and assigned_to=(select auth.uid())))
 and exists(select 1 from public.dales_inspections i where i.id=inspection_id and not i.deleted)
);
create function dales_private.assignment_staff() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if dales_private.staff_role() is distinct from 'manager' then raise exception 'Manager permission required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email),'role',s.role) order by coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email)) from auth.users u join dales_private.staff_access s on s.email=lower(u.email) where s.enabled and not s.deletion_pending and u.email_confirmed_at is not null and not u.is_anonymous and (u.banned_until is null or u.banned_until<now())),'[]'::jsonb);
end $$;
create function dales_private.task_assign(p_inspection_id text,p_assignee uuid,p_kind text,p_title text,p_task_id uuid,p_revision integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare label text; task_id uuid;
begin
 if dales_private.staff_role() is distinct from 'manager' then raise exception 'Manager permission required' using errcode='42501'; end if;
 perform 1 from public.dales_inspections where id=p_inspection_id and not deleted for share;
 if not found then raise exception 'Save the inspection before assigning work'; end if;
 select coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email) into label from auth.users u join dales_private.staff_access s on s.email=lower(u.email) where u.id=p_assignee and s.enabled and not s.deletion_pending and u.email_confirmed_at is not null and not u.is_anonymous and (u.banned_until is null or u.banned_until<now());
 if label is null then raise exception 'Choose an active Dales staff member'; end if;
 if p_task_id is null then
  if p_kind is null or p_kind not in ('inspection','task') then raise exception 'Invalid assignment type'; end if;
  if p_kind='inspection' then p_title:='Complete vehicle inspection'; end if;
  if p_title is null or length(trim(p_title)) not between 1 and 250 then raise exception 'Enter a task description (1–250 characters)'; end if;
  insert into public.dales_inspection_tasks(inspection_id,kind,title,assigned_to,assigned_label,assigned_by) values(p_inspection_id,p_kind,trim(p_title),p_assignee,label,auth.uid()) returning id into task_id;
 else
  update public.dales_inspection_tasks set assigned_to=p_assignee,assigned_label=label,assigned_by=auth.uid(),status='assigned',completed_at=null,revision=revision+1,updated_at=now()
   where id=p_task_id and inspection_id=p_inspection_id and revision=p_revision and status not in ('cancelled','completed') returning id into task_id;
  if not found then raise exception 'Assignment changed; refresh and try again'; end if;
 end if;
 return task_id;
exception when unique_violation then raise exception 'This vehicle already has an inspection assignment. Reassign the existing task instead.';
end $$;
create function dales_private.task_status(p_id uuid,p_revision integer,p_status text) returns uuid
language plpgsql security definer set search_path='' as $$
declare staff text:=dales_private.staff_role(); task_id uuid;
begin
 if staff is null or staff not in ('manager','technician') then raise exception 'Staff permission required' using errcode='42501'; end if;
 if p_status is null or p_status not in ('assigned','in_progress','completed','cancelled') then raise exception 'Invalid task status'; end if;
 update public.dales_inspection_tasks t set status=p_status,revision=t.revision+1,updated_at=now(),completed_at=case when p_status='completed' then now() else null end
 where t.id=p_id and t.revision=p_revision and exists(select 1 from public.dales_inspections i where i.id=t.inspection_id and not i.deleted)
 and ((staff='manager' and t.status<>'cancelled' and t.status<>p_status) or
 (staff='technician' and t.assigned_to=auth.uid() and ((t.status='assigned' and p_status in ('in_progress','completed')) or (t.status='in_progress' and p_status='completed'))))
 returning t.id into task_id;
 if not found then raise exception 'Assignment changed or you do not have permission; refresh and try again'; end if;
 return task_id;
end $$;
create function public.dales_assignment_staff() returns jsonb language sql stable security invoker set search_path='' as $$ select dales_private.assignment_staff() $$;
create function public.dales_task_assign(p_inspection_id text,p_assignee uuid,p_kind text,p_title text,p_task_id uuid,p_revision integer) returns uuid language sql security invoker set search_path='' as $$ select dales_private.task_assign(p_inspection_id,p_assignee,p_kind,p_title,p_task_id,p_revision) $$;
create function public.dales_task_status(p_id uuid,p_revision integer,p_status text) returns uuid language sql security invoker set search_path='' as $$ select dales_private.task_status(p_id,p_revision,p_status) $$;
revoke all on function dales_private.assignment_staff(),dales_private.task_assign(text,uuid,text,text,uuid,integer),dales_private.task_status(uuid,integer,text),public.dales_assignment_staff(),public.dales_task_assign(text,uuid,text,text,uuid,integer),public.dales_task_status(uuid,integer,text) from public,anon,authenticated;
grant execute on function dales_private.assignment_staff(),dales_private.task_assign(text,uuid,text,text,uuid,integer),dales_private.task_status(uuid,integer,text),public.dales_assignment_staff(),public.dales_task_assign(text,uuid,text,text,uuid,integer),public.dales_task_status(uuid,integer,text) to authenticated;
