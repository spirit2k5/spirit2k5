-- Account registration only. No clinical records or appointment intake.
create table public.isiyalo_client_profiles(
 user_id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null check(length(trim(full_name)) between 2 and 120),
 privacy_notice_version text not null default 'client-privacy-v1-2026-12-06',
 privacy_acknowledged_at timestamptz not null default now()
);
alter table public.isiyalo_client_profiles enable row level security;
revoke all on public.isiyalo_client_profiles from public,anon,authenticated;
grant select on public.isiyalo_client_profiles to authenticated;
grant insert(user_id,full_name) on public.isiyalo_client_profiles to authenticated;
grant all on public.isiyalo_client_profiles to service_role;
create function isiyalo_private.client_account_owner() returns uuid
language sql stable security definer set search_path='' as $$
 select u.id from auth.users u
 where u.id=(select auth.uid()) and u.email_confirmed_at is not null
 and not coalesce(u.is_anonymous,false)
 and not exists(select 1 from public.isiyalo_team_members m where m.user_id=u.id)
 and exists(select 1 from auth.sessions s where s.user_id=u.id and s.id::text=(select auth.jwt()->>'session_id')
 and (s.not_after is null or s.not_after>now()))
$$;
revoke all on function isiyalo_private.client_account_owner() from public,anon,authenticated;
grant execute on function isiyalo_private.client_account_owner() to authenticated;
create policy isiyalo_clients_self_read on public.isiyalo_client_profiles for select to authenticated
 using(user_id=(select isiyalo_private.client_account_owner()));
create policy isiyalo_clients_self_insert on public.isiyalo_client_profiles for insert to authenticated
 with check(user_id=(select isiyalo_private.client_account_owner()));
