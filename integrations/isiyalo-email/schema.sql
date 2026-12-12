-- Additive, disabled-by-default email foundation for zshpbytvptwqhbsdxftg.
-- Requires the existing calendar schema + booking-requests.sql. No triggers or cron.
begin;
create table public.isiyalo_email_settings (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  reply_to text,
  admin_recipient text,
  test_recipient text,
  test_recipient_confirmed boolean not null default false,
  delivery_verified_at timestamptz,
  preferences jsonb not null default '{"booking":true,"practitioner":true,"admin":true,"reminders":false}',
  updated_at timestamptz not null default now(),
  check(reply_to is null or (reply_to=lower(trim(reply_to)) and length(reply_to)<=254 and reply_to ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')),
  check(admin_recipient is null or (admin_recipient=lower(trim(admin_recipient)) and length(admin_recipient)<=254 and admin_recipient ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')),
  check(test_recipient is null or (test_recipient=lower(trim(test_recipient)) and length(test_recipient)<=254 and test_recipient ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')),
  check(jsonb_typeof(preferences)='object' and preferences ?& array['booking','practitioner','admin','reminders'] and preferences - array['booking','practitioner','admin','reminders']='{}'::jsonb
    and jsonb_typeof(preferences->'booking')='boolean' and jsonb_typeof(preferences->'practitioner')='boolean' and jsonb_typeof(preferences->'admin')='boolean' and jsonb_typeof(preferences->'reminders')='boolean'),
  check(not enabled or (reply_to is not null and test_recipient_confirmed and delivery_verified_at is not null)),
  check(not test_recipient_confirmed or test_recipient is not null)
);
insert into public.isiyalo_email_settings(singleton) values(true);
create table public.isiyalo_email_history (
  id uuid primary key default gen_random_uuid(),
  recipient text not null,
  category text not null check(category in ('test','practitioner_booking_requested','admin_booking_requested','appointment_assigned','practitioner_appointment_cancelled')),
  subject text not null default 'Isiyalo Wellness Centre notification' check(length(subject) between 1 and 200 and subject !~ '[\r\n]'),
  status text not null default 'queued' check(status in ('queued','sending','sent','delivered','delayed','failed','bounced','complained','suppressed','needs_review')),
  provider_id text unique,
  idempotency_key text not null unique,
  attempts integer not null default 0 check(attempts between 0 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index isiyalo_email_history_recent on public.isiyalo_email_history(created_at desc);
-- Private outbox holds only fixed, nonclinical template variables, never HTML/text,
-- client names, appointment title/private_note, or request service_label.
create table isiyalo_private.email_outbox (
  id uuid primary key references public.isiyalo_email_history(id) on delete restrict,
  dedup_key text not null unique,
  recipient_kind text not null check(recipient_kind in ('test','practitioner','admin')),
  source_type text not null check(source_type in ('test','request','event')),
  source_id uuid,
  source_state text,
  template_data jsonb not null check(jsonb_typeof(template_data)='object' and template_data - array['reference','startsAt','practitionerName']='{}'::jsonb),
  reply_to text,
  payload_hash text check(payload_hash is null or payload_hash ~ '^[a-f0-9]{64}$'),
  first_attempt_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  lease_id uuid,
  lease_until timestamptz,
  retryable boolean not null default true,
  failure_code text check(failure_code is null or failure_code in ('network','rate_limited','provider_temporary','provider_rejected','payload_changed','idempotency_expired','recipient_unavailable','source_changed','attempt_limit'))
);
create table isiyalo_private.email_webhook_events (
  event_id text primary key check(length(event_id) between 1 and 200),
  provider_id text not null check(length(provider_id) between 1 and 200),
  event_type text not null,
  received_at timestamptz not null default now()
);
create table isiyalo_private.email_suppressions (
  recipient text primary key,
  reason text not null check(reason in ('bounced','complained','suppressed')),
  created_at timestamptz not null default now()
);
create table isiyalo_private.email_admin_rate (
  user_id uuid not null,
  created_at timestamptz not null default clock_timestamp()
);
create index isiyalo_email_rate_user_time on isiyalo_private.email_admin_rate(user_id,created_at);
alter table public.isiyalo_email_settings enable row level security;
alter table public.isiyalo_email_history enable row level security;
revoke all on public.isiyalo_email_settings,public.isiyalo_email_history from public,anon,authenticated;
grant select on public.isiyalo_email_settings,public.isiyalo_email_history to authenticated;
grant all on public.isiyalo_email_settings,public.isiyalo_email_history to service_role;
create policy isiyalo_email_admin_settings on public.isiyalo_email_settings for select to authenticated using ((select isiyalo_private.calendar_role())='admin');
create policy isiyalo_email_admin_history on public.isiyalo_email_history for select to authenticated using ((select isiyalo_private.calendar_role())='admin');
revoke all on isiyalo_private.email_outbox,isiyalo_private.email_webhook_events,isiyalo_private.email_suppressions,isiyalo_private.email_admin_rate from public,anon,authenticated;
grant usage on schema isiyalo_private to service_role;
grant all on isiyalo_private.email_outbox,isiyalo_private.email_webhook_events,isiyalo_private.email_suppressions,isiyalo_private.email_admin_rate to service_role;

-- service_role intentionally receives no direct auth.users SELECT privilege.
create function isiyalo_private.email_practitioner_recipient(p_practitioner_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select lower(u.email) from auth.users u
 join public.isiyalo_team_members m on m.user_id=u.id and m.role='practitioner' and m.active
 join public.isiyalo_practitioners p on p.id=m.practitioner_id and p.active
 where p.id=p_practitioner_id and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
$$;
create function isiyalo_private.email_admin_recipient() returns text
language sql stable security definer set search_path='' as $$
 select lower(u.email) from auth.users u
 join public.isiyalo_team_members m on m.user_id=u.id and m.role='admin' and m.active
 join public.isiyalo_email_settings s on s.singleton and s.admin_recipient=lower(u.email)
 where u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
$$;
revoke all on function isiyalo_private.email_practitioner_recipient(uuid),isiyalo_private.email_admin_recipient() from public,anon,authenticated;
grant execute on function isiyalo_private.email_practitioner_recipient(uuid),isiyalo_private.email_admin_recipient() to service_role;

create function public.isiyalo_email_allow_action(p_user_id uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if p_user_id is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,73431));
 delete from isiyalo_private.email_admin_rate where created_at<clock_timestamp()-interval '1 day';
 if (select count(*) from isiyalo_private.email_admin_rate where user_id=p_user_id and created_at>clock_timestamp()-interval '1 minute')>=5 then return false; end if;
 insert into isiyalo_private.email_admin_rate(user_id) values(p_user_id);
 return true;
end $$;

create function public.isiyalo_email_update_settings(p_reply_to text,p_admin_recipient text,p_test_recipient text,p_preferences jsonb,p_enabled boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare s public.isiyalo_email_settings;
begin
 select * into s from public.isiyalo_email_settings where singleton for update;
 if p_enabled and (s.delivery_verified_at is null or not s.test_recipient_confirmed or p_reply_to is distinct from s.reply_to or p_test_recipient is distinct from s.test_recipient) then
  raise exception 'A verified delivery test is required' using errcode='22023';
 end if;
 update public.isiyalo_email_settings set reply_to=p_reply_to,admin_recipient=p_admin_recipient,test_recipient=p_test_recipient,preferences=p_preferences,enabled=p_enabled,
 test_recipient_confirmed=case when p_test_recipient is distinct from s.test_recipient then false else s.test_recipient_confirmed end,
 delivery_verified_at=case when p_test_recipient is distinct from s.test_recipient or p_reply_to is distinct from s.reply_to then null else s.delivery_verified_at end,updated_at=now() where singleton;
end $$;

-- An administrator can request only known source IDs; addresses are resolved here.
create function public.isiyalo_email_enqueue(p_source_type text,p_source_id uuid,p_recipient_kind text) returns uuid
language plpgsql security invoker set search_path='' as $$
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
   if not found or r.status<>'pending' then raise exception 'Pending request required' using errcode='22023'; end if;
   select * into p from public.isiyalo_practitioners where id=r.practitioner_id and active;
   starts:=r.starts_at; state_name:=r.status;
   if p_recipient_kind='practitioner' and (s.preferences->>'practitioner')::boolean then category_name:='practitioner_booking_requested';
   elsif p_recipient_kind='admin' and (s.preferences->>'admin')::boolean then category_name:='admin_booking_requested';
   else raise exception 'Notification preference disabled' using errcode='22023'; end if;
  elsif p_source_type='event' and p_recipient_kind='practitioner' and (s.preferences->>'booking')::boolean then
   select * into e from public.isiyalo_calendar_events where id=p_source_id and status in ('booked','cancelled');
   if not found then raise exception 'Appointment required' using errcode='22023'; end if;
   select * into p from public.isiyalo_practitioners where id=e.practitioner_id and active;
   starts:=e.starts_at; state_name:=e.status;
   category_name:=case when e.status='cancelled' then 'practitioner_appointment_cancelled' else 'appointment_assigned' end;
  else raise exception 'Unsupported notification source' using errcode='22023'; end if;
  if p.id is null then raise exception 'Active practitioner required' using errcode='22023'; end if;
  if p_recipient_kind='practitioner' then
   recipient_email:=isiyalo_private.email_practitioner_recipient(p.id);
  elsif p_recipient_kind='admin' then
   recipient_email:=isiyalo_private.email_admin_recipient();
  end if;
  if recipient_email is null then raise exception 'Verified staff recipient required' using errcode='22023'; end if;
  template_vars:=jsonb_build_object('reference',p_source_id::text,'startsAt',starts,'practitionerName',p.display_name);
  key_text:=p_source_type||'/'||p_source_id||'/'||state_name||'/'||starts::text||'/'||recipient_email||'/'||category_name;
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

create function public.isiyalo_email_claim(p_id uuid default null) returns jsonb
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
 if not source_ok then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=o.id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='source_changed' where id=o.id; return null;
 end if;
 if exists(select 1 from isiyalo_private.email_suppressions where recipient=h.recipient) or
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

create function public.isiyalo_email_prepare(p_id uuid,p_lease_id uuid,p_hash text,p_subject text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare previous_hash text;
begin
 select payload_hash into previous_hash from isiyalo_private.email_outbox where id=p_id and lease_id=p_lease_id and lease_until>now() for update;
 if not found then return false; end if;
 if previous_hash is not null and previous_hash<>p_hash then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=p_id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='payload_changed',lease_until=null where id=p_id; return false;
 end if;
 update isiyalo_private.email_outbox set payload_hash=p_hash where id=p_id;
 update public.isiyalo_email_history set subject=p_subject where id=p_id;
 return true;
end $$;

create function public.isiyalo_email_finish(p_id uuid,p_lease_id uuid,p_provider_id text,p_failure text,p_retryable boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare o isiyalo_private.email_outbox;
begin
 select * into o from isiyalo_private.email_outbox where id=p_id and lease_id=p_lease_id for update;
 if not found then return; end if;
 -- A webhook may arrive before the send response. Never downgrade terminal status.
 update public.isiyalo_email_history set provider_id=coalesce(provider_id,p_provider_id),
 status=case when status in ('delivered','bounced','complained','suppressed') then status when p_provider_id is not null then 'sent' when p_retryable then 'queued' else 'failed' end,updated_at=now() where id=p_id;
 update isiyalo_private.email_outbox set retryable=p_provider_id is null and p_retryable,failure_code=p_failure,lease_until=null,
 next_attempt_at=now()+interval '1 minute' where id=p_id;
end $$;

create function public.isiyalo_email_retry(p_id uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 -- Permanent failures/known sends/bounces are never resent. Ambiguous retries use
 -- the original frozen body and key within a conservative 23-hour provider window.
 update isiyalo_private.email_outbox b set next_attempt_at=now()
 from public.isiyalo_email_history h where b.id=p_id and h.id=b.id and h.status='queued' and b.retryable and h.attempts<5
 and b.first_attempt_at>now()-interval '23 hours' and (b.lease_until is null or b.lease_until<now());
 return found;
end $$;

create function public.isiyalo_email_webhook(p_event_id text,p_provider_id text,p_event_type text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare h public.isiyalo_email_history; incoming text; old_rank integer; new_rank integer;
begin
 incoming:=case p_event_type when 'email.sent' then 'sent' when 'email.delivered' then 'delivered' when 'email.delivery_delayed' then 'delayed' when 'email.failed' then 'failed' when 'email.bounced' then 'bounced' when 'email.complained' then 'complained' when 'email.suppressed' then 'suppressed' else null end;
 if incoming is null then return false; end if;
 insert into isiyalo_private.email_webhook_events(event_id,provider_id,event_type) values(p_event_id,p_provider_id,p_event_type) on conflict do nothing;
 if not found then return false; end if;
 select * into h from public.isiyalo_email_history where provider_id=p_provider_id for update;
 if not found then
  -- Response may still be in flight; rollback replay reservation and ask provider
  -- to retry rather than acknowledging an event we cannot yet associate safely.
  delete from isiyalo_private.email_webhook_events where event_id=p_event_id;
  raise exception 'Provider message not yet associated' using errcode='P0002';
 end if;
 old_rank:=case h.status when 'complained' then 70 when 'bounced' then 60 when 'suppressed' then 55 when 'delivered' then 40 when 'failed' then 30 when 'delayed' then 20 when 'sent' then 10 else 0 end;
 new_rank:=case incoming when 'complained' then 70 when 'bounced' then 60 when 'suppressed' then 55 when 'delivered' then 40 when 'failed' then 30 when 'delayed' then 20 else 10 end;
 if new_rank>old_rank then update public.isiyalo_email_history set status=incoming,updated_at=now() where id=h.id; end if;
 if incoming in ('bounced','complained','suppressed') then
  insert into isiyalo_private.email_suppressions(recipient,reason) values(h.recipient,incoming) on conflict(recipient) do update set reason=case when excluded.reason='complained' then 'complained' else isiyalo_private.email_suppressions.reason end;
  update isiyalo_private.email_outbox set retryable=false where id=h.id;
 end if;
 if incoming='delivered' and h.category='test' and old_rank<55 then
  update public.isiyalo_email_settings s set delivery_verified_at=now(),updated_at=now()
  from isiyalo_private.email_outbox b where b.id=h.id and s.singleton and s.test_recipient_confirmed and s.test_recipient=h.recipient and s.reply_to is not distinct from b.reply_to;
 elsif incoming in ('bounced','complained','suppressed') and h.category='test' then
  update public.isiyalo_email_settings set enabled=false,delivery_verified_at=null,updated_at=now() where singleton and test_recipient=h.recipient;
 end if;
 return true;
end $$;

revoke all on function public.isiyalo_email_allow_action(uuid),public.isiyalo_email_update_settings(text,text,text,jsonb,boolean),public.isiyalo_email_enqueue(text,uuid,text),public.isiyalo_email_claim(uuid),public.isiyalo_email_prepare(uuid,uuid,text,text),public.isiyalo_email_finish(uuid,uuid,text,text,boolean),public.isiyalo_email_retry(uuid),public.isiyalo_email_webhook(text,text,text) from public,anon,authenticated;
grant execute on function public.isiyalo_email_allow_action(uuid),public.isiyalo_email_update_settings(text,text,text,jsonb,boolean),public.isiyalo_email_enqueue(text,uuid,text),public.isiyalo_email_claim(uuid),public.isiyalo_email_prepare(uuid,uuid,text,text),public.isiyalo_email_finish(uuid,uuid,text,text,boolean),public.isiyalo_email_retry(uuid),public.isiyalo_email_webhook(text,text,text) to service_role;
commit;
