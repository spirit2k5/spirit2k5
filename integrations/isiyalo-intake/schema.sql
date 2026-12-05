-- Prepared only. Inspect the confirmed Isiyalo project before applying.
-- Generate a migration using the installed CLI's `supabase migration new --help`.
begin;
create table public.isiyalo_intakes (
  id uuid primary key,
  reference text not null unique,
  created_at timestamptz not null default now(),
  provider text not null check (provider in ('tsholofelo','umusa','isiyalo')),
  service text not null,
  full_name text not null,
  preferred_contact text not null check (preferred_contact in ('whatsapp','call','email')),
  request_data jsonb not null,
  consent_version text not null,
  consent_text text not null,
  policy_version text not null,
  policy_text text not null,
  signature_name text not null,
  signature_date date not null,
  accepted_at timestamptz not null default now(),
  payload_hash text not null check (length(payload_hash) = 64)
);
alter table public.isiyalo_intakes enable row level security;
alter table public.isiyalo_intakes force row level security;
revoke all on public.isiyalo_intakes from public, anon, authenticated;
grant select on public.isiyalo_intakes to authenticated;
grant select, insert on public.isiyalo_intakes to service_role;
-- Staff access is assigned only with the Auth admin API / Dashboard app_metadata.
-- The policy reads authoritative auth.users data on every request, so removing
-- the staff flag takes effect without waiting for an old JWT claim to expire.
create schema if not exists isiyalo_private;
revoke all on schema isiyalo_private from public, anon;
grant usage on schema isiyalo_private to authenticated;
create function isiyalo_private.is_verified_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and coalesce(u.is_anonymous, false) = false
      and u.raw_app_meta_data ->> 'isiyalo_staff' = 'true'
      and exists (
        select 1 from auth.sessions s
        where s.user_id = u.id
          and s.id::text = (select auth.jwt() ->> 'session_id')
          and (s.not_after is null or s.not_after > now())
      )
  );
$$;
revoke all on function isiyalo_private.is_verified_staff() from public, anon;
grant execute on function isiyalo_private.is_verified_staff() to authenticated;
create policy isiyalo_verified_staff_read on public.isiyalo_intakes
  for select to authenticated
  using ((select isiyalo_private.is_verified_staff()));
create index isiyalo_intakes_created_at on public.isiyalo_intakes (created_at desc);
comment on table public.isiyalo_intakes is 'Sensitive intake and policy snapshots. No public read or direct browser insert. No clinical answers in notifications.';
commit;
