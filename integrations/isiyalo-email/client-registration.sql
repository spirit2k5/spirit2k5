-- Apply after client-accounts.sql, client-emails.sql and password-reset.sql.
-- No link, token, password or password hash is copied into these private tables.
begin;
alter table public.isiyalo_email_history drop constraint isiyalo_email_history_category_check;
alter table public.isiyalo_email_history add constraint isiyalo_email_history_category_check check(category in (
 'test','practitioner_booking_requested','admin_booking_requested','admin_booking_accepted','admin_booking_declined',
 'appointment_assigned','practitioner_appointment_cancelled','practitioner_invitation','password_reset','client_verification',
 'booking_requested','booking_declined','appointment_confirmed','appointment_rescheduled','appointment_cancelled',
 'appointment_reminder','practitioner_appointment_reminder'));

create table isiyalo_private.client_registration_rate(
 recipient_hash text not null check(recipient_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default clock_timestamp()
);
create index isiyalo_client_registration_rate_recent on isiyalo_private.client_registration_rate(created_at);
create index isiyalo_client_registration_rate_recipient on isiyalo_private.client_registration_rate(recipient_hash,created_at);
create table isiyalo_private.client_registration_intents(
 id uuid primary key default gen_random_uuid(),
 recipient text not null unique check(recipient=lower(trim(recipient)) and length(recipient)<=254),
 user_id uuid unique references auth.users(id) on delete cascade,
 auth_created_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 reserved_at timestamptz not null default clock_timestamp(),
 attempt_id uuid not null default gen_random_uuid(),
 history_id uuid references public.isiyalo_email_history(id),
 password_chosen_at timestamptz,
 completed_at timestamptz,
 check((user_id is null)=(auth_created_at is null))
);
alter table isiyalo_private.client_registration_rate enable row level security;
alter table isiyalo_private.client_registration_intents enable row level security;
revoke all on isiyalo_private.client_registration_rate,isiyalo_private.client_registration_intents from public,anon,authenticated,service_role;

create function isiyalo_private.client_registration_begin(p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target_email text:=lower(trim(p_email)); hash_value text; settings public.isiyalo_email_settings;
 intent isiyalo_private.client_registration_intents; account auth.users; history_key uuid; delivery_key text;
begin
 if target_email is null or length(target_email)>254 or length(split_part(target_email,'@',1))>64
 or split_part(target_email,'@',1) like '.%' or split_part(target_email,'@',1) like '%.' or split_part(target_email,'@',1) like '%..%'
 or target_email !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then return null; end if;
 hash_value:=encode(extensions.digest(convert_to(target_email,'UTF8'),'sha256'),'hex');
 -- Quotas apply to unknown and known recipients before any Auth lookup.
 perform pg_advisory_xact_lock(73437);
 delete from isiyalo_private.client_registration_rate where created_at<clock_timestamp()-interval '1 day';
 if exists(select 1 from isiyalo_private.client_registration_rate r where r.recipient_hash=hash_value and r.created_at>clock_timestamp()-interval '10 minutes')
 or (select count(*) from isiyalo_private.client_registration_rate where created_at>clock_timestamp()-interval '1 hour')>=20 then return null; end if;
 insert into isiyalo_private.client_registration_rate(recipient_hash) values(hash_value);
 select * into settings from public.isiyalo_email_settings where singleton;
 if settings.reply_to is null or settings.delivery_verified_at is null
 or exists(select 1 from isiyalo_private.email_suppressions where recipient=target_email) then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(target_email,73438));
 select * into intent from isiyalo_private.client_registration_intents where recipient=target_email for update;
 -- A durable unresolved reservation is never taken over by another invocation.
 if intent.history_id is not null and exists(select 1 from public.isiyalo_email_history h where h.id=intent.history_id and h.status in ('sending','queued','needs_review')) then return null; end if;
 if (select count(*) from auth.users u where lower(u.email)=target_email)>1 then return null; end if;
 select * into account from auth.users u where lower(u.email)=target_email;
 if account.id is not null then
  if intent.user_id is distinct from account.id or intent.auth_created_at is distinct from account.created_at
  or account.email_confirmed_at is not null or account.confirmed_at is not null or account.invited_at is not null
  or coalesce(account.is_anonymous,false) or exists(select 1 from public.isiyalo_team_members m where m.user_id=account.id)
  or exists(select 1 from public.isiyalo_client_profiles c where c.user_id=account.id) then return null; end if;
 elsif intent.user_id is not null then return null;
 end if;
 if intent.id is null then
  insert into isiyalo_private.client_registration_intents(recipient) values(target_email) returning * into intent;
 else
  update isiyalo_private.client_registration_intents set reserved_at=clock_timestamp(),attempt_id=gen_random_uuid() where id=intent.id returning * into intent;
 end if;
 history_key:=gen_random_uuid();delivery_key:='isiyalo/registration/'||intent.attempt_id::text;
 insert into public.isiyalo_email_history(id,recipient,category,subject,status,idempotency_key,attempts)
 values(history_key,target_email,'client_verification','Verify your client email | Isiyalo','sending',delivery_key,1);
 update isiyalo_private.client_registration_intents set history_id=history_key where id=intent.id;
 return jsonb_build_object('intent_id',intent.id,'attempt_id',intent.attempt_id,'reserved_at',intent.reserved_at,'user_id',intent.user_id,
  'auth_created_at',intent.auth_created_at,'email',target_email,'reply_to',settings.reply_to,'id',history_key,'idempotency_key',delivery_key);
end $$;

create function isiyalo_private.client_registration_bind(p_intent_id uuid,p_attempt_id uuid,p_user_id uuid,p_user_created_at timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
declare intent isiyalo_private.client_registration_intents; account auth.users;
begin
 select * into intent from isiyalo_private.client_registration_intents where id=p_intent_id for update;
 if intent.id is null or intent.attempt_id is distinct from p_attempt_id or intent.completed_at is not null then return false; end if;
 select * into account from auth.users where id=p_user_id;
 if account.id is null or lower(account.email) is distinct from intent.recipient or account.created_at is distinct from p_user_created_at
 or account.email_confirmed_at is not null or account.confirmed_at is not null or account.invited_at is not null or coalesce(account.is_anonymous,false)
 or exists(select 1 from public.isiyalo_team_members m where m.user_id=account.id)
 or exists(select 1 from public.isiyalo_client_profiles c where c.user_id=account.id)
 or not exists(select 1 from public.isiyalo_email_history h where h.id=intent.history_id and h.status='sending') then return false; end if;
 if intent.user_id is null then
  if account.created_at<intent.reserved_at or account.raw_user_meta_data->>'isiyalo_registration_intent' is distinct from intent.id::text then return false; end if;
 elsif intent.user_id is distinct from account.id or intent.auth_created_at is distinct from account.created_at then return false;
 end if;
 update isiyalo_private.client_registration_intents set user_id=account.id,auth_created_at=account.created_at where id=intent.id;
 return true;
end $$;
revoke all on function isiyalo_private.client_registration_begin(text),isiyalo_private.client_registration_bind(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function isiyalo_private.client_registration_begin(text),isiyalo_private.client_registration_bind(uuid,uuid,uuid,timestamptz) to service_role;
create function public.isiyalo_client_registration_begin(p_email text) returns jsonb
language sql security invoker set search_path='' as $$select isiyalo_private.client_registration_begin(p_email)$$;
create function public.isiyalo_client_registration_bind(p_intent_id uuid,p_attempt_id uuid,p_user_id uuid,p_user_created_at timestamptz) returns boolean
language sql security invoker set search_path='' as $$select isiyalo_private.client_registration_bind(p_intent_id,p_attempt_id,p_user_id,p_user_created_at)$$;
revoke all on function public.isiyalo_client_registration_begin(text),public.isiyalo_client_registration_bind(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.isiyalo_client_registration_begin(text),public.isiyalo_client_registration_bind(uuid,uuid,uuid,timestamptz) to service_role;

-- Only a password change after email verification marks profile completion ready.
-- This observes Auth's normal password hash update, persisting only a timestamp.
create function isiyalo_private.client_registration_password_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.email_confirmed_at is not null and new.encrypted_password is not null and new.encrypted_password<>''
 and new.encrypted_password is distinct from old.encrypted_password then
  update isiyalo_private.client_registration_intents set password_chosen_at=clock_timestamp()
  where user_id=new.id and auth_created_at=new.created_at and recipient=lower(new.email) and completed_at is null;
 end if;
 return new;
end $$;
revoke all on function isiyalo_private.client_registration_password_changed() from public,anon,authenticated,service_role;
create trigger isiyalo_client_registration_password_changed after update of encrypted_password on auth.users
 for each row execute function isiyalo_private.client_registration_password_changed();

alter table public.isiyalo_client_profiles alter column privacy_notice_version set default 'client-privacy-v2-2026-12-12';
alter table public.isiyalo_client_profiles add column adult_acknowledged_at timestamptz;
revoke insert on public.isiyalo_client_profiles from authenticated;
revoke insert(user_id,full_name) on public.isiyalo_client_profiles from authenticated;
drop policy isiyalo_clients_self_insert on public.isiyalo_client_profiles;
create function isiyalo_private.complete_client_registration(p_full_name text,p_adult boolean,p_privacy_version text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; intent isiyalo_private.client_registration_intents; profile public.isiyalo_client_profiles; acknowledged timestamptz:=clock_timestamp();
begin
 if p_adult is distinct from true or p_privacy_version is distinct from 'client-privacy-v2-2026-12-12'
 or p_full_name is null or length(trim(p_full_name)) not between 2 and 120 or p_full_name ~ '[\r\n[:cntrl:]]' then
  raise exception 'Confirm you are an adult, read the current privacy notice and enter your name' using errcode='22023'; end if;
 owner_id:=isiyalo_private.client_account_owner();
 if owner_id is null then raise exception 'A current verified client session is required' using errcode='42501'; end if;
 select i.* into intent from isiyalo_private.client_registration_intents i join auth.users u on u.id=i.user_id
 where i.user_id=owner_id and i.auth_created_at=u.created_at and i.recipient=lower(u.email) for update of i;
 if intent.id is null or intent.password_chosen_at is null then raise exception 'Verify your email and choose your own password first' using errcode='42501'; end if;
 select * into profile from public.isiyalo_client_profiles where user_id=owner_id;
 if profile.user_id is not null then return to_jsonb(profile); end if;
 insert into public.isiyalo_client_profiles(user_id,full_name,privacy_notice_version,privacy_acknowledged_at,adult_acknowledged_at)
 values(owner_id,trim(p_full_name),'client-privacy-v2-2026-12-12',acknowledged,acknowledged) returning * into profile;
 update isiyalo_private.client_registration_intents set completed_at=acknowledged where id=intent.id;
 return to_jsonb(profile);
end $$;
revoke all on function isiyalo_private.complete_client_registration(text,boolean,text) from public,anon,authenticated,service_role;
grant execute on function isiyalo_private.complete_client_registration(text,boolean,text) to authenticated;
create function public.isiyalo_complete_client_registration(p_full_name text,p_adult boolean,p_privacy_version text) returns jsonb
language sql security invoker set search_path='' as $$select isiyalo_private.complete_client_registration(p_full_name,p_adult,p_privacy_version)$$;
revoke all on function public.isiyalo_complete_client_registration(text,boolean,text) from public,anon,service_role;
grant execute on function public.isiyalo_complete_client_registration(text,boolean,text) to authenticated;

-- A verified user who closed the page before choosing a password/profile can
-- recover using the existing fixed recovery route. No unbound user gains access.
create or replace function isiyalo_private.password_reset_begin(p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target_email text:=lower(trim(p_email)); hash_value text; target_id uuid; settings public.isiyalo_email_settings; history_id uuid; delivery_key text;
begin
 if target_email is null or length(target_email)>254 or target_email !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then return null; end if;
 hash_value:=encode(extensions.digest(convert_to(target_email,'UTF8'),'sha256'),'hex');
 perform pg_advisory_xact_lock(73436);
 delete from isiyalo_private.password_reset_rate where created_at<clock_timestamp()-interval '1 day';
 if exists(select 1 from isiyalo_private.password_reset_rate r where r.recipient_hash=hash_value and r.created_at>clock_timestamp()-interval '10 minutes')
 or (select count(*) from isiyalo_private.password_reset_rate where created_at>clock_timestamp()-interval '1 hour')>=20 then return null; end if;
 insert into isiyalo_private.password_reset_rate(recipient_hash) values(hash_value);
 select * into settings from public.isiyalo_email_settings where singleton;
 if settings.reply_to is null or settings.delivery_verified_at is null then return null; end if;
 if exists(select 1 from isiyalo_private.email_suppressions where recipient=target_email) then return null; end if;
 select u.id into target_id from auth.users u
 where lower(u.email)=target_email and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (exists(select 1 from public.isiyalo_client_profiles c where c.user_id=u.id)
 or exists(select 1 from public.isiyalo_team_members m where m.user_id=u.id and m.active
  and (m.role='admin' or exists(select 1 from public.isiyalo_practitioners p where p.id=m.practitioner_id and p.active)))
 or (not exists(select 1 from public.isiyalo_team_members m where m.user_id=u.id)
  and exists(select 1 from isiyalo_private.client_registration_intents i where i.user_id=u.id and i.auth_created_at=u.created_at and i.recipient=target_email)));
 if target_id is null then return null; end if;
 history_id:=gen_random_uuid();delivery_key:='isiyalo/recovery/'||history_id::text;
 insert into public.isiyalo_email_history(id,recipient,category,subject,status,idempotency_key,attempts)
 values(history_id,target_email,'password_reset','Reset your Isiyalo password | Isiyalo','sending',delivery_key,1);
 return jsonb_build_object('user_id',target_id,'email',target_email,'reply_to',settings.reply_to,'id',history_id,'idempotency_key',delivery_key);
end $$;
commit;
