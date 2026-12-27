-- Preserve inspections and audit history; prepare deletion by revoking access before deleting Auth.
alter table dales_private.staff_access add column if not exists deletion_pending boolean not null default false;

create or replace function dales_private.manage_staff(p_actor uuid,p_action text,p_email text default null,p_role text default null,p_enabled boolean default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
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
   if p_role not in ('manager','technician') or p_role is null then raise exception 'Invalid staff role'; end if;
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
   if p_role is not null and p_role not in ('manager','technician') then raise exception 'Invalid staff role'; end if;
   update dales_private.staff_access set role=coalesce(p_role,existing.role),enabled=coalesce(p_enabled,existing.enabled) where email=target;
   insert into dales_private.staff_admin_audit(actor_id,action,target_email,role,enabled)
      values(p_actor,p_action,target,coalesce(p_role,existing.role),coalesce(p_enabled,existing.enabled));
 else raise exception 'Invalid action';
 end if;
 return jsonb_build_object('ok',true);
end $$;
