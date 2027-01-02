-- Staff-only policy library. Document bytes and employee correspondence are seeded privately.
create table public.dales_policy_documents (
  code smallint primary key check (code >= 0),
  title text not null, category text not null, version text not null,
  effective_date date not null, file_name text not null,
  size_bytes integer not null check (size_bytes > 0),
  digest_sha256 text not null check (digest_sha256 ~ '^[0-9a-f]{64}$'),
  pdf_data bytea not null default ''::bytea,
  published boolean not null default false,
  check (not published or (octet_length(pdf_data)=size_bytes and
    encode(sha256(pdf_data),'hex')=digest_sha256 and
    substring(pdf_data from 1 for 5)=decode('255044462d','hex')))
);
create table public.dales_policy_welcome (
  edition text primary key,
  heading text not null,
  body text not null
);
create table public.dales_policy_welcome_seen (
  user_id uuid not null references auth.users(id) on delete cascade,
  edition text not null references public.dales_policy_welcome(edition),
  viewed_at timestamptz not null default now(),
  primary key (user_id,edition)
);
alter table public.dales_policy_documents enable row level security;
alter table public.dales_policy_welcome enable row level security;
alter table public.dales_policy_welcome_seen enable row level security;
revoke all on public.dales_policy_documents,public.dales_policy_welcome,public.dales_policy_welcome_seen from public,anon,authenticated;
grant select on public.dales_policy_documents,public.dales_policy_welcome,public.dales_policy_welcome_seen to authenticated;
grant insert (user_id,edition) on public.dales_policy_welcome_seen to authenticated;
create policy staff_read_published_documents on public.dales_policy_documents for select to authenticated
  using (published and (select dales_private.access_role()) in ('manager','technician','time_manager'));
create policy staff_read_welcome on public.dales_policy_welcome for select to authenticated
  using ((select dales_private.access_role()) in ('manager','technician','time_manager'));
create policy staff_read_own_welcome_seen on public.dales_policy_welcome_seen for select to authenticated
  using (user_id=(select auth.uid()) and (select dales_private.access_role()) in ('manager','technician','time_manager'));
create policy staff_record_own_welcome_seen on public.dales_policy_welcome_seen for insert to authenticated
  with check (user_id=(select auth.uid()) and (select dales_private.access_role()) in ('manager','technician','time_manager'));
create function public.dales_policy_pdf(p_code smallint) returns text
  language sql stable security invoker set search_path='' as $$
    select encode(d.pdf_data,'base64') from public.dales_policy_documents d where d.code=p_code
  $$;
revoke all on function public.dales_policy_pdf(smallint) from public,anon,authenticated;
grant execute on function public.dales_policy_pdf(smallint) to authenticated;
