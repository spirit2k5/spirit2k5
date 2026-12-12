-- Recovery email tokens exist only in Edge memory and the recipient's email.
-- Apply after the email history category constraint includes password_reset.
begin;
create table isiyalo_private.password_reset_rate (
 recipient_hash text not null check(recipient_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default clock_timestamp()
);
create index isiyalo_password_reset_rate_recent on isiyalo_private.password_reset_rate(created_at);
create index isiyalo_password_reset_rate_recipient on isiyalo_private.password_reset_rate(recipient_hash,created_at);
alter table isiyalo_private.password_reset_rate enable row level security;
revoke all on isiyalo_private.password_reset_rate from public,anon,authenticated,service_role;

-- Auth-table access stays in this fixed-path, private, server-only helper.
create function isiyalo_private.password_reset_begin(p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target_email text:=lower(trim(p_email)); hash_value text; target_id uuid; settings public.isiyalo_email_settings; history_id uuid; delivery_key text;
begin
 if target_email is null or length(target_email)>254 or target_email !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then return null; end if;
 hash_value:=encode(extensions.digest(convert_to(target_email,'UTF8'),'sha256'),'hex');
 -- Rate limits apply before looking up the account and cannot be bypassed by
 -- spoofing an IP header. Unknown recipients consume the same bounded budget.
 perform pg_advisory_xact_lock(73436);
 delete from isiyalo_private.password_reset_rate where created_at<clock_timestamp()-interval '1 day';
 if exists(select 1 from isiyalo_private.password_reset_rate r where r.recipient_hash=hash_value and r.created_at>clock_timestamp()-interval '10 minutes')
 or (select count(*) from isiyalo_private.password_reset_rate where created_at>clock_timestamp()-interval '1 hour')>=20 then return null; end if;
 insert into isiyalo_private.password_reset_rate(recipient_hash) values(hash_value);
 select * into settings from public.isiyalo_email_settings where singleton;
 -- Security recovery remains available when transactional booking mail is paused.
 if settings.reply_to is null or settings.delivery_verified_at is null then return null; end if;
 if exists(select 1 from isiyalo_private.email_suppressions where recipient=target_email) then return null; end if;
 select u.id into target_id from auth.users u
 where lower(u.email)=target_email and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (exists(select 1 from public.isiyalo_client_profiles c where c.user_id=u.id)
 or exists(select 1 from public.isiyalo_team_members m where m.user_id=u.id and m.active
  and (m.role='admin' or exists(select 1 from public.isiyalo_practitioners p where p.id=m.practitioner_id and p.active))));
 if target_id is null then return null; end if;
 history_id:=gen_random_uuid();delivery_key:='isiyalo/recovery/'||history_id::text;
 insert into public.isiyalo_email_history(id,recipient,category,subject,status,idempotency_key,attempts)
 values(history_id,target_email,'password_reset','Reset your Isiyalo password | Isiyalo','sending',delivery_key,1);
 return jsonb_build_object('user_id',target_id,'email',target_email,'reply_to',settings.reply_to,'id',history_id,'idempotency_key',delivery_key);
end $$;
revoke all on function isiyalo_private.password_reset_begin(text) from public,anon,authenticated;
grant execute on function isiyalo_private.password_reset_begin(text) to service_role;
create function public.isiyalo_password_reset_begin(p_email text) returns jsonb
language sql security invoker set search_path='' as $$select isiyalo_private.password_reset_begin(p_email)$$;
revoke all on function public.isiyalo_password_reset_begin(text) from public,anon,authenticated;
grant execute on function public.isiyalo_password_reset_begin(text) to service_role;
commit;
