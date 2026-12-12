-- Automatic staff booking notifications; apply after schema.sql and repair.sql.
-- No clinical/client content or permanent worker credential. Does not enable email.
begin;
-- A semantic version distinguishes A -> B -> A from an unchanged/no-op write.
alter table public.isiyalo_booking_requests add column email_revision bigint not null default 1 check(email_revision>0);
alter table public.isiyalo_calendar_events add column email_revision bigint not null default 1 check(email_revision>0);
create function isiyalo_private.email_source_version() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then new.email_revision:=1;
 else new.email_revision:=old.email_revision+case when row(new.practitioner_id,new.room_id,new.starts_at,new.ends_at,new.status) is distinct from row(old.practitioner_id,old.room_id,old.starts_at,old.ends_at,old.status) then 1 else 0 end; end if;
 return new;
end $$;
revoke all on function isiyalo_private.email_source_version() from public,anon,authenticated,service_role;
create trigger isiyalo_email_request_version before insert or update on public.isiyalo_booking_requests for each row execute function isiyalo_private.email_source_version();
create trigger isiyalo_email_event_version before insert or update on public.isiyalo_calendar_events for each row execute function isiyalo_private.email_source_version();
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

alter table public.isiyalo_email_history drop constraint isiyalo_email_history_category_check;
alter table public.isiyalo_email_history add constraint isiyalo_email_history_category_check check(category in (
 'test','practitioner_booking_requested','admin_booking_requested','admin_booking_accepted','admin_booking_declined',
 'appointment_assigned','practitioner_appointment_cancelled','practitioner_invitation'));
alter table isiyalo_private.email_outbox add column source_revision text check(source_revision='test' or source_revision ~ '^[a-f0-9]{64}$');

-- A fingerprint never contains title, private_note, service_label or clinical data.
create function isiyalo_private.email_source_revision(p_source_type text,p_source_id uuid) returns text
language sql stable security invoker set search_path='' set timezone='UTC' as $$
 select case p_source_type
 when 'test' then 'test'
 when 'request' then (select encode(extensions.digest(convert_to(jsonb_build_array('request',r.practitioner_id,r.room_id,r.starts_at,r.ends_at,r.status,r.email_revision)::text,'UTF8'),'sha256'),'hex') from public.isiyalo_booking_requests r where r.id=p_source_id)
 when 'event' then (select encode(extensions.digest(convert_to(jsonb_build_array('event',e.practitioner_id,e.room_id,e.starts_at,e.ends_at,e.status,e.email_revision)::text,'UTF8'),'sha256'),'hex') from public.isiyalo_calendar_events e where e.id=p_source_id)
 end
$$;
create function isiyalo_private.email_preference_enabled(p_category text,p_preferences jsonb) returns boolean
language sql immutable security invoker set search_path='' as $$
 select coalesce(case
 when p_category='test' then true
 when p_category in ('admin_booking_requested','admin_booking_accepted','admin_booking_declined') then (p_preferences->>'admin')::boolean
 when p_category in ('appointment_assigned','practitioner_appointment_cancelled') then (p_preferences->>'booking')::boolean
 when p_category in ('practitioner_booking_requested','practitioner_invitation') then (p_preferences->>'practitioner')::boolean
 else false end,false)
$$;
revoke all on function isiyalo_private.email_source_revision(text,uuid),isiyalo_private.email_preference_enabled(text,jsonb) from public,anon,authenticated;
grant execute on function isiyalo_private.email_source_revision(text,uuid),isiyalo_private.email_preference_enabled(text,jsonb) to service_role;

-- An owner-confirmed, successfully tested operations mailbox need not be an Auth user.
-- Otherwise retain the earlier active, verified administrator-account requirement.
create or replace function isiyalo_private.email_admin_recipient() returns text
language sql stable security definer set search_path='' as $$
 select s.admin_recipient from public.isiyalo_email_settings s
 where s.singleton and s.admin_recipient is not null
 and not exists(select 1 from isiyalo_private.email_suppressions x where x.recipient=s.admin_recipient)
 and ((s.admin_recipient=s.test_recipient and s.test_recipient_confirmed and s.delivery_verified_at is not null)
 or exists(select 1 from auth.users u join public.isiyalo_team_members m on m.user_id=u.id and m.role='admin' and m.active
 where lower(u.email)=s.admin_recipient and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)))
$$;

create function isiyalo_private.email_outbox_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 new.source_revision:=isiyalo_private.email_source_revision(new.source_type,new.source_id);
 if new.source_revision is null then raise exception 'Notification source unavailable' using errcode='22023'; end if;
 return new;
end $$;
revoke all on function isiyalo_private.email_outbox_revision() from public,anon,authenticated,service_role;
create trigger isiyalo_email_capture_revision before insert on isiyalo_private.email_outbox for each row execute function isiyalo_private.email_outbox_revision();
update isiyalo_private.email_outbox set source_revision='test' where source_type='test';
-- Earlier non-test queued rows lack an authentic full snapshot; retire rather than guess.
update public.isiyalo_email_history h set status='needs_review',updated_at=now()
from isiyalo_private.email_outbox b where b.id=h.id and b.source_type<>'test' and h.status in ('queued','sending');
update isiyalo_private.email_outbox b set retryable=false,failure_code='source_changed'
from public.isiyalo_email_history h where h.id=b.id and b.source_type<>'test' and h.status='needs_review' and b.source_revision is null;

create or replace function public.isiyalo_email_enqueue(p_source_type text,p_source_id uuid,p_recipient_kind text) returns uuid
language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare s public.isiyalo_email_settings; r public.isiyalo_booking_requests; e public.isiyalo_calendar_events;
 p public.isiyalo_practitioners; recipient_email text; category_name text; state_name text; starts timestamptz; key_text text; new_id uuid; template_vars jsonb;
begin
 select * into s from public.isiyalo_email_settings where singleton for share;
 if s.reply_to is null then raise exception 'Reply address required' using errcode='22023'; end if;
 if p_source_type='test' and p_recipient_kind='test' and p_source_id is null then
  if s.test_recipient is null or not s.test_recipient_confirmed then raise exception 'Confirmed test recipient required' using errcode='22023'; end if;
  recipient_email:=s.test_recipient; category_name:='test'; state_name:='test'; template_vars:=jsonb_build_object('reference','Delivery test');
  key_text:='test/'||recipient_email||'/'||date_trunc('minute',now())::text;
 else
  if not s.enabled then raise exception 'Email is disabled' using errcode='22023'; end if;
  if p_source_type='request' then
   select * into r from public.isiyalo_booking_requests where id=p_source_id;
   if not found or r.status not in ('pending','accepted','declined') then raise exception 'Booking request required' using errcode='22023'; end if;
   select * into p from public.isiyalo_practitioners where id=r.practitioner_id and active;
   starts:=r.starts_at; state_name:=r.status;
   if r.status='pending' and p_recipient_kind='practitioner' and (s.preferences->>'practitioner')::boolean then category_name:='practitioner_booking_requested';
   elsif p_recipient_kind='admin' and (s.preferences->>'admin')::boolean then category_name:=case r.status when 'accepted' then 'admin_booking_accepted' when 'declined' then 'admin_booking_declined' else 'admin_booking_requested' end;
   else raise exception 'Notification preference disabled' using errcode='22023'; end if;
  elsif p_source_type='event' and p_recipient_kind='practitioner' and (s.preferences->>'booking')::boolean then
   select * into e from public.isiyalo_calendar_events where id=p_source_id and status in ('booked','cancelled');
   if not found then raise exception 'Appointment required' using errcode='22023'; end if;
   select * into p from public.isiyalo_practitioners where id=e.practitioner_id and active;
   starts:=e.starts_at; state_name:=e.status;
   category_name:=case when e.status='cancelled' then 'practitioner_appointment_cancelled' else 'appointment_assigned' end;
  else raise exception 'Unsupported notification source' using errcode='22023'; end if;
  if p.id is null then raise exception 'Active practitioner required' using errcode='22023'; end if;
  if state_name in ('pending','booked') and starts<=now() then raise exception 'Future appointment required' using errcode='22023'; end if;
  if p_recipient_kind='practitioner' then
   recipient_email:=isiyalo_private.email_practitioner_recipient(p.id);
  elsif p_recipient_kind='admin' then
   recipient_email:=isiyalo_private.email_admin_recipient();
  end if;
  if recipient_email is null then raise exception 'Verified staff recipient required' using errcode='22023'; end if;
  template_vars:=jsonb_build_object('reference',p_source_id::text,'startsAt',starts,'practitionerName',p.display_name);
  key_text:=p_source_type||'/'||p_source_id||'/'||isiyalo_private.email_source_revision(p_source_type,p_source_id)||'/'||recipient_email||'/'||category_name;
 end if;
 if exists(select 1 from isiyalo_private.email_suppressions where recipient=recipient_email) then raise exception 'Recipient suppressed' using errcode='22023'; end if;
 -- Serialize identical enqueue requests before either table is written.
 perform pg_advisory_xact_lock(hashtextextended(key_text,73432));
 select id into new_id from isiyalo_private.email_outbox where dedup_key=key_text;
 if new_id is not null then return new_id; end if;
 new_id:=gen_random_uuid();
 insert into public.isiyalo_email_history(id,recipient,category,idempotency_key) values(new_id,recipient_email,category_name,'isiyalo/'||new_id);
 insert into isiyalo_private.email_outbox(id,dedup_key,recipient_kind,source_type,source_id,source_state,template_data,reply_to)
 values(new_id,key_text,p_recipient_kind,p_source_type,p_source_id,state_name,template_vars,s.reply_to);
 return new_id;
end $$;

create or replace function public.isiyalo_email_claim(p_id uuid default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare o isiyalo_private.email_outbox; h public.isiyalo_email_history; s public.isiyalo_email_settings; token uuid:=gen_random_uuid(); source_ok boolean;
begin
 select * into s from public.isiyalo_email_settings where singleton for share;
 select b.* into o from isiyalo_private.email_outbox b join public.isiyalo_email_history x on x.id=b.id
 where (p_id is null or b.id=p_id) and x.status in ('queued','sending') and b.retryable and b.next_attempt_at<=now() and (b.lease_until is null or b.lease_until<now())
 and (s.enabled or b.recipient_kind='test') order by x.created_at for update of b skip locked limit 1;
 if not found then return null; end if;
 select * into h from public.isiyalo_email_history where id=o.id for update;
 if h.attempts>=5 or (o.first_attempt_at is not null and o.first_attempt_at<now()-interval '23 hours') then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=o.id;
  update isiyalo_private.email_outbox set retryable=false,failure_code=case when h.attempts>=5 then 'attempt_limit' else 'idempotency_expired' end where id=o.id;
  return null;
 end if;
 source_ok:=o.source_type='test';
 if o.source_type='request' then select exists(select 1 from public.isiyalo_booking_requests where id=o.source_id and status=o.source_state and starts_at=(o.template_data->>'startsAt')::timestamptz) into source_ok;
 elsif o.source_type='event' then select exists(select 1 from public.isiyalo_calendar_events where id=o.source_id and status=o.source_state and starts_at=(o.template_data->>'startsAt')::timestamptz) into source_ok; end if;
 if o.source_state in ('pending','booked') and (o.template_data->>'startsAt')::timestamptz<=clock_timestamp() then source_ok:=false; end if;
 source_ok:=source_ok and o.source_revision is not null and o.source_revision=isiyalo_private.email_source_revision(o.source_type,o.source_id);
 if not source_ok then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=o.id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='source_changed' where id=o.id; return null;
 end if;
 if not isiyalo_private.email_preference_enabled(h.category,s.preferences) or
 exists(select 1 from isiyalo_private.email_suppressions where recipient=h.recipient) or
 (o.recipient_kind='test' and (not s.test_recipient_confirmed or s.test_recipient is distinct from h.recipient or s.reply_to is distinct from o.reply_to)) or
 (o.recipient_kind='admin' and h.recipient is distinct from isiyalo_private.email_admin_recipient()) or
 (o.recipient_kind='practitioner' and h.recipient is distinct from isiyalo_private.email_practitioner_recipient(
  coalesce((select r.practitioner_id from public.isiyalo_booking_requests r where o.source_type='request' and r.id=o.source_id),
           (select e.practitioner_id from public.isiyalo_calendar_events e where o.source_type='event' and e.id=o.source_id)))) then
  update public.isiyalo_email_history set status='suppressed',updated_at=now() where id=o.id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='recipient_unavailable' where id=o.id; return null;
 end if;
 update isiyalo_private.email_outbox set lease_id=token,lease_until=now()+interval '2 minutes',first_attempt_at=coalesce(first_attempt_at,now()) where id=o.id;
 update public.isiyalo_email_history set status='sending',attempts=attempts+1,updated_at=now() where id=o.id;
 return jsonb_build_object('id',h.id,'lease_id',token,'recipient',h.recipient,'category',h.category,'idempotency_key',h.idempotency_key,'template_data',o.template_data,'reply_to',o.reply_to,'payload_hash',o.payload_hash);
end $$;

create or replace function public.isiyalo_email_prepare(p_id uuid,p_lease_id uuid,p_hash text,p_subject text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare o isiyalo_private.email_outbox; h public.isiyalo_email_history; s public.isiyalo_email_settings;
begin
 select * into o from isiyalo_private.email_outbox where id=p_id and lease_id=p_lease_id and lease_until>now() for update;
 if not found then return false; end if;
 select * into h from public.isiyalo_email_history where id=p_id for update;
 select * into s from public.isiyalo_email_settings where singleton for share;
 if o.source_revision is null or o.source_revision is distinct from isiyalo_private.email_source_revision(o.source_type,o.source_id)
 or (o.source_state in ('pending','booked') and (o.template_data->>'startsAt')::timestamptz<=clock_timestamp()) then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=p_id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='source_changed',lease_until=null where id=p_id; return false;
 end if;
 if not (s.enabled or o.recipient_kind='test') or not isiyalo_private.email_preference_enabled(h.category,s.preferences) or
 exists(select 1 from isiyalo_private.email_suppressions where recipient=h.recipient) or
 (o.recipient_kind='test' and (not s.test_recipient_confirmed or s.test_recipient is distinct from h.recipient or s.reply_to is distinct from o.reply_to)) or
 (o.recipient_kind='admin' and h.recipient is distinct from isiyalo_private.email_admin_recipient()) or
 (o.recipient_kind='practitioner' and h.recipient is distinct from isiyalo_private.email_practitioner_recipient(
  coalesce((select r.practitioner_id from public.isiyalo_booking_requests r where o.source_type='request' and r.id=o.source_id),
           (select e.practitioner_id from public.isiyalo_calendar_events e where o.source_type='event' and e.id=o.source_id)))) then
  update public.isiyalo_email_history set status='suppressed',updated_at=now() where id=p_id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='recipient_unavailable',lease_until=null where id=p_id; return false;
 end if;
 if o.payload_hash is not null and o.payload_hash<>p_hash then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=p_id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='payload_changed',lease_until=null where id=p_id; return false;
 end if;
 update isiyalo_private.email_outbox set payload_hash=p_hash where id=p_id;
 update public.isiyalo_email_history set subject=p_subject where id=p_id;
 return true;
end $$;

-- These privileged triggers enqueue only known source IDs, after the source write.
-- Missing/suppressed recipient or disabled preference must not reject a booking.
create function isiyalo_private.email_automatic_queue() returns trigger
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare recipient_kind text; should_queue boolean:=false; source_kind text;
begin
 if not exists(select 1 from public.isiyalo_email_settings where singleton and enabled) then return new; end if;
 if tg_table_name='isiyalo_booking_requests' then
  source_kind:='request';
  if tg_op='INSERT' then should_queue:=new.status='pending';
  else should_queue:=row(new.practitioner_id,new.room_id,new.starts_at,new.ends_at,new.status) is distinct from row(old.practitioner_id,old.room_id,old.starts_at,old.ends_at,old.status); end if;
  if should_queue then
   foreach recipient_kind in array (case when new.status='pending' then array['practitioner','admin'] else array['admin'] end) loop
    begin perform public.isiyalo_email_enqueue(source_kind,new.id,recipient_kind);
    exception when sqlstate '22023' or unique_violation then null; end;
   end loop;
  end if;
 elsif tg_table_name='isiyalo_calendar_events' then
  source_kind:='event';
  if tg_op='INSERT' then should_queue:=new.status='booked';
  else should_queue:=(new.status='booked' and row(new.practitioner_id,new.room_id,new.starts_at,new.ends_at,new.status) is distinct from row(old.practitioner_id,old.room_id,old.starts_at,old.ends_at,old.status)) or (old.status='booked' and new.status='cancelled'); end if;
  if should_queue then
   begin perform public.isiyalo_email_enqueue(source_kind,new.id,'practitioner');
   exception when sqlstate '22023' or unique_violation then null; end;
  end if;
 end if;
 return new;
end $$;
revoke all on function isiyalo_private.email_automatic_queue() from public,anon,authenticated,service_role;
create trigger isiyalo_email_request_changed after insert or update of status,practitioner_id,room_id,starts_at,ends_at on public.isiyalo_booking_requests for each row execute function isiyalo_private.email_automatic_queue();
create trigger isiyalo_email_event_changed after insert or update of status,practitioner_id,room_id,starts_at,ends_at on public.isiyalo_calendar_events for each row execute function isiyalo_private.email_automatic_queue();

-- A cron wake-up carries one random, short-lived, single-use nonce. No provider or
-- service-role key is stored in cron command text or passed to pg_net.
create table isiyalo_private.email_worker_tokens(
 token_hash text primary key check(token_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz not null,
 created_at timestamptz not null default clock_timestamp()
);
create table isiyalo_private.email_worker_state(
 singleton boolean primary key default true check(singleton),
 last_wake_at timestamptz
);
insert into isiyalo_private.email_worker_state(singleton) values(true);
alter table isiyalo_private.email_worker_tokens enable row level security;
alter table isiyalo_private.email_worker_state enable row level security;
revoke all on isiyalo_private.email_worker_tokens,isiyalo_private.email_worker_state from public,anon,authenticated,service_role;
grant select,delete on isiyalo_private.email_worker_tokens to service_role;

create function public.isiyalo_email_worker_authorize(p_token text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare consumed text;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return false; end if;
 delete from isiyalo_private.email_worker_tokens
 where token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex') and expires_at>clock_timestamp()
 returning token_hash into consumed;
 return consumed is not null;
end $$;
revoke all on function public.isiyalo_email_worker_authorize(text) from public,anon,authenticated;
grant execute on function public.isiyalo_email_worker_authorize(text) to service_role;

create function isiyalo_private.email_worker_wake() returns void
language plpgsql security definer set search_path='' as $$
declare wake_token text; last_wake timestamptz;
begin
 perform pg_advisory_xact_lock(73433);
 delete from isiyalo_private.email_worker_tokens where expires_at<=clock_timestamp();
 if not exists(select 1 from public.isiyalo_email_settings where singleton and enabled) then return; end if;
 if not exists(select 1 from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id
 where h.status in ('queued','sending') and b.retryable and b.next_attempt_at<=clock_timestamp() and (b.lease_until is null or b.lease_until<clock_timestamp())) then return; end if;
 select last_wake_at into last_wake from isiyalo_private.email_worker_state where singleton for update;
 if last_wake is not null and date_trunc('minute',last_wake)=date_trunc('minute',clock_timestamp()) then return; end if;
 wake_token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into isiyalo_private.email_worker_tokens(token_hash,expires_at)
 values(encode(extensions.digest(convert_to(wake_token,'UTF8'),'sha256'),'hex'),clock_timestamp()+interval '5 minutes');
 perform net.http_post(
  url:='https://zshpbytvptwqhbsdxftg.supabase.co/functions/v1/isiyalo-email-worker',
  body:=jsonb_build_object('token',wake_token),headers:='{"Content-Type":"application/json"}'::jsonb,timeout_milliseconds:=60000);
 update isiyalo_private.email_worker_state set last_wake_at=clock_timestamp() where singleton;
end $$;
revoke all on function isiyalo_private.email_worker_wake() from public,anon,authenticated,service_role;
revoke all on net.http_request_queue from public,anon,authenticated;
-- A uniquely named schedule is updated in place if already provisioned.
select cron.schedule('isiyalo-email-worker','* * * * *','select isiyalo_private.email_worker_wake();');
commit;
