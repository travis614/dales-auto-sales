-- Manager-owned private deal details. No public access, no changes to inventory publishing.
begin;
create table if not exists public.dales_deal_details (
 deal_id uuid primary key references public.dales_deal_intake(id) on delete restrict,
 payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 65536),
 revision integer not null default 1 check (revision > 0),
 updated_at timestamptz not null default now()
);
alter table public.dales_deal_details enable row level security;
revoke all on public.dales_deal_details from anon, authenticated, public;
grant select, insert(deal_id,payload), update(payload,revision,updated_at) on public.dales_deal_details to authenticated;
create policy "Managers read deal details" on public.dales_deal_details for select to authenticated using ((select dales_private.staff_role()) = 'manager');
create policy "Managers create deal details" on public.dales_deal_details for insert to authenticated with check ((select dales_private.staff_role()) = 'manager');
create policy "Managers update deal details" on public.dales_deal_details for update to authenticated using ((select dales_private.staff_role()) = 'manager') with check ((select dales_private.staff_role()) = 'manager');
commit;
