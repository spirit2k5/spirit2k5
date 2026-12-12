-- Private, administrator-managed booking contact and transactional email integration.
-- Apply after automatic.sql/invitations.sql. Does not open public client registration.
begin;
alter table public.isiyalo_email_history drop constraint isiyalo_email_history_category_check;
alter table public.isiyalo_email_history add constraint isiyalo_email_history_category_check check(category in (
 'test','practitioner_booking_requested','admin_booking_requested','admin_booking_accepted','admin_booking_declined',
 'appointment_assigned','practitioner_appointment_cancelled','practitioner_invitation','password_reset',
 'booking_requested','booking_declined','appointment_confirmed','appointment_rescheduled','appointment_cancelled',
 'appointment_reminder','practitioner_appointment_reminder'));
alter table isiyalo_private.email_outbox drop constraint email_outbox_recipient_kind_check;
alter table isiyalo_private.email_outbox add constraint email_outbox_recipient_kind_check check(recipient_kind in ('test','admin','practitioner','client'));

create table isiyalo_private.email_booking_contacts(
 id uuid primary key default gen_random_uuid(),
 request_id uuid unique references public.isiyalo_booking_requests(id) on delete cascade,
 event_id uuid unique references public.isiyalo_calendar_events(id) on delete cascade,
 name text not null check(length(trim(name)) between 2 and 120 and name !~ '[\r\n]'),
 email text not null check(email=lower(trim(email)) and length(email)<=254 and email ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
 notifications boolean not null default false,
 revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default clock_timestamp(),
 check(request_id is not null or event_id is not null)
);
alter table isiyalo_private.email_booking_contacts enable row level security;
revoke all on isiyalo_private.email_booking_contacts from public,anon,authenticated;
grant all on isiyalo_private.email_booking_contacts to service_role;

create function isiyalo_private.email_contact_version() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then new.revision:=1;
 else new.revision:=old.revision+case when row(new.email,new.notifications,new.request_id,new.event_id) is distinct from row(old.email,old.notifications,old.request_id,old.event_id) then 1 else 0 end; end if;
 new.updated_at:=clock_timestamp(); return new;
end $$;
revoke all on function isiyalo_private.email_contact_version() from public,anon,authenticated,service_role;
create trigger isiyalo_email_contact_version before insert or update on isiyalo_private.email_booking_contacts for each row execute function isiyalo_private.email_contact_version();

create function isiyalo_private.email_client_recipient(p_source_type text,p_source_id uuid) returns text
language sql stable security invoker set search_path='' as $$
 select c.email from isiyalo_private.email_booking_contacts c where c.notifications
 and ((p_source_type='request' and c.request_id=p_source_id) or (p_source_type='event' and c.event_id=p_source_id))
$$;
create function isiyalo_private.email_message_revision(p_source_type text,p_source_id uuid,p_recipient_kind text) returns text
language sql stable security invoker set search_path='' as $$
 select case when p_recipient_kind='client' then
  (select encode(extensions.digest(convert_to(jsonb_build_array(isiyalo_private.email_source_revision(p_source_type,p_source_id),c.id,c.revision)::text,'UTF8'),'sha256'),'hex')
   from isiyalo_private.email_booking_contacts c where (p_source_type='request' and c.request_id=p_source_id) or (p_source_type='event' and c.event_id=p_source_id))
 else isiyalo_private.email_source_revision(p_source_type,p_source_id) end
$$;
revoke all on function isiyalo_private.email_client_recipient(text,uuid),isiyalo_private.email_message_revision(text,uuid,text) from public,anon,authenticated;
grant execute on function isiyalo_private.email_client_recipient(text,uuid),isiyalo_private.email_message_revision(text,uuid,text) to service_role;
create or replace function isiyalo_private.email_outbox_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 new.source_revision:=isiyalo_private.email_message_revision(new.source_type,new.source_id,new.recipient_kind);
 if new.source_revision is null then raise exception 'Notification source unavailable' using errcode='22023'; end if;
 return new;
end $$;

create or replace function isiyalo_private.email_preference_enabled(p_category text,p_preferences jsonb) returns boolean
language sql immutable security invoker set search_path='' as $$
 select coalesce(case
 when p_category in ('test','password_reset') then true
 when p_category='appointment_reminder' then (p_preferences->>'reminders')::boolean and (p_preferences->>'booking')::boolean
 when p_category='practitioner_appointment_reminder' then (p_preferences->>'reminders')::boolean and (p_preferences->>'practitioner')::boolean
 when p_category in ('admin_booking_requested','admin_booking_accepted','admin_booking_declined') then (p_preferences->>'admin')::boolean
 when p_category in ('appointment_assigned','practitioner_appointment_cancelled','booking_requested','booking_declined','appointment_confirmed','appointment_rescheduled','appointment_cancelled') then (p_preferences->>'booking')::boolean
 when p_category in ('practitioner_booking_requested','practitioner_invitation') then (p_preferences->>'practitioner')::boolean
 else false end,false)
$$;

-- Internal fixed-category enqueuer: never accepts arbitrary recipient/body content.
create function isiyalo_private.email_client_enqueue(p_source_type text,p_source_id uuid,p_category text default null,p_recipient_kind text default 'client') returns uuid
language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare s public.isiyalo_email_settings; r public.isiyalo_booking_requests; e public.isiyalo_calendar_events; p public.isiyalo_practitioners;
 target text; category_name text; state_name text; starts timestamptz; revision_text text; key_text text; new_id uuid;
begin
 select * into s from public.isiyalo_email_settings where singleton for share;
 if not s.enabled or s.reply_to is null then return null; end if;
 if p_source_type='request' then
  select * into r from public.isiyalo_booking_requests where id=p_source_id;
  if not found or r.status not in ('pending','declined') or p_category is not null then return null; end if;
  select * into p from public.isiyalo_practitioners where id=r.practitioner_id and active;
  starts:=r.starts_at;state_name:=r.status;category_name:=case r.status when 'pending' then 'booking_requested' else 'booking_declined' end;
 elsif p_source_type='event' then
  select * into e from public.isiyalo_calendar_events where id=p_source_id and status in ('booked','cancelled');
  if not found then return null; end if;
  select * into p from public.isiyalo_practitioners where id=e.practitioner_id and active;
  starts:=e.starts_at;state_name:=e.status;
  if p_category in ('appointment_reminder','practitioner_appointment_reminder') then
   if e.status<>'booked' or e.starts_at<=clock_timestamp() or e.starts_at>clock_timestamp()+interval '24 hours' then return null; end if;
   category_name:=p_category;
  elsif p_category is not null then return null;
  else category_name:=case when e.status='cancelled' then 'appointment_cancelled' when e.email_revision>1 then 'appointment_rescheduled' else 'appointment_confirmed' end; end if;
 else return null; end if;
 if p.id is null or not isiyalo_private.email_preference_enabled(category_name,s.preferences) then return null; end if;
 if state_name in ('pending','booked') and starts<=clock_timestamp() then return null; end if;
 if p_recipient_kind='client' and category_name<>'practitioner_appointment_reminder' then target:=isiyalo_private.email_client_recipient(p_source_type,p_source_id);
 elsif p_recipient_kind='practitioner' and category_name='practitioner_appointment_reminder' then target:=isiyalo_private.email_practitioner_recipient(p.id);
 else return null; end if;
 if target is null or exists(select 1 from isiyalo_private.email_suppressions where recipient=target) then return null; end if;
 revision_text:=isiyalo_private.email_message_revision(p_source_type,p_source_id,p_recipient_kind);
 if revision_text is null then return null; end if;
 key_text:=p_source_type||'/'||p_source_id||'/'||revision_text||'/'||target||'/'||category_name;
 perform pg_advisory_xact_lock(hashtextextended(key_text,73432));
 select id into new_id from isiyalo_private.email_outbox where dedup_key=key_text;
 if new_id is not null then return new_id; end if;
 new_id:=gen_random_uuid();
 insert into public.isiyalo_email_history(id,recipient,category,idempotency_key) values(new_id,target,category_name,'isiyalo/'||new_id);
 insert into isiyalo_private.email_outbox(id,dedup_key,recipient_kind,source_type,source_id,source_state,template_data,reply_to)
 values(new_id,key_text,p_recipient_kind,p_source_type,p_source_id,state_name,jsonb_build_object('reference',p_source_id::text,'startsAt',starts,'practitionerName',p.display_name),s.reply_to);
 return new_id;
end $$;
revoke all on function isiyalo_private.email_client_enqueue(text,uuid,text,text) from public,anon,authenticated;
grant execute on function isiyalo_private.email_client_enqueue(text,uuid,text,text) to service_role;

create function isiyalo_private.set_booking_contact(p_source_type text,p_source_id uuid,p_name text,p_email text,p_notifications boolean) returns void
language plpgsql security definer set search_path='' as $$
declare req_id uuid;evt_id uuid;contact_id uuid;target_type text;target_id uuid;
begin
 if auth.uid() is null or isiyalo_private.calendar_role() is distinct from 'admin' then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_notifications is null or p_name is null or p_email is null then raise exception 'Check client contact fields' using errcode='22023'; end if;
 p_name:=trim(p_name);p_email:=lower(trim(p_email));
 if p_source_type='request' then
  select r.id,r.event_id into req_id,evt_id from public.isiyalo_booking_requests r where r.id=p_source_id for update;
  if req_id is null then raise exception 'Booking request not found' using errcode='22023'; end if;
 elsif p_source_type='event' then
  select e.id into evt_id from public.isiyalo_calendar_events e where e.id=p_source_id for update;
  if evt_id is null then raise exception 'Appointment not found' using errcode='22023'; end if;
  select r.id into req_id from public.isiyalo_booking_requests r where r.event_id=evt_id;
 else raise exception 'Unknown booking source' using errcode='22023'; end if;
 select c.id into contact_id from isiyalo_private.email_booking_contacts c where (req_id is not null and c.request_id=req_id) or (evt_id is not null and c.event_id=evt_id) for update;
 if p_name='' and p_email='' and not p_notifications then delete from isiyalo_private.email_booking_contacts where id=contact_id;return;end if;
 if length(p_name) not between 2 and 120 or p_name ~ '[[:cntrl:]]' or length(p_email)>254 or p_email !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then raise exception 'Enter a name and plain email address' using errcode='22023'; end if;
 if contact_id is null then insert into isiyalo_private.email_booking_contacts(request_id,event_id,name,email,notifications) values(req_id,evt_id,p_name,p_email,p_notifications);
 else update isiyalo_private.email_booking_contacts set request_id=coalesce(request_id,req_id),event_id=coalesce(event_id,evt_id),name=p_name,email=p_email,notifications=p_notifications where id=contact_id; end if;
 target_type:=case when evt_id is not null then 'event' else 'request' end;target_id:=coalesce(evt_id,req_id);
 perform isiyalo_private.email_client_enqueue(target_type,target_id);
end $$;
revoke all on function isiyalo_private.set_booking_contact(text,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function isiyalo_private.set_booking_contact(text,uuid,text,text,boolean) to authenticated;
create function public.isiyalo_set_booking_contact(p_source_type text,p_source_id uuid,p_name text,p_email text,p_notifications boolean) returns void
language sql security invoker set search_path='' as $$select isiyalo_private.set_booking_contact(p_source_type,p_source_id,p_name,p_email,p_notifications)$$;
revoke all on function public.isiyalo_set_booking_contact(text,uuid,text,text,boolean) from public,anon;
grant execute on function public.isiyalo_set_booking_contact(text,uuid,text,text,boolean) to authenticated;

create function isiyalo_private.get_booking_contact(p_source_type text,p_source_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or isiyalo_private.calendar_role() is distinct from 'admin' then raise exception 'Administrator access required' using errcode='42501'; end if;
 return (select jsonb_build_object('name',c.name,'email',c.email,'notifications',c.notifications) from isiyalo_private.email_booking_contacts c where (p_source_type='request' and c.request_id=p_source_id) or (p_source_type='event' and c.event_id=p_source_id));
end $$;
revoke all on function isiyalo_private.get_booking_contact(text,uuid) from public,anon,authenticated;
grant execute on function isiyalo_private.get_booking_contact(text,uuid) to authenticated;
create function public.isiyalo_get_booking_contact(p_source_type text,p_source_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select isiyalo_private.get_booking_contact(p_source_type,p_source_id)$$;
revoke all on function public.isiyalo_get_booking_contact(text,uuid) from public,anon;
grant execute on function public.isiyalo_get_booking_contact(text,uuid) to authenticated;

create function isiyalo_private.create_client_booking_request(p_practitioner_id uuid,p_room_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_service_label text,p_name text,p_email text,p_notifications boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare request_id uuid;
begin
 if auth.uid() is null or isiyalo_private.calendar_role() is distinct from 'admin' then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_starts_at<=clock_timestamp() or not exists(select 1 from public.isiyalo_practitioners where id=p_practitioner_id and active) or not exists(select 1 from public.isiyalo_rooms where id=p_room_id and active) then raise exception 'Choose an active practitioner, room and future time' using errcode='22023'; end if;
 insert into public.isiyalo_booking_requests(practitioner_id,room_id,starts_at,ends_at,service_label) values(p_practitioner_id,p_room_id,p_starts_at,p_ends_at,p_service_label) returning id into request_id;
 perform isiyalo_private.set_booking_contact('request',request_id,p_name,p_email,p_notifications);
 return request_id;
end $$;
revoke all on function isiyalo_private.create_client_booking_request(uuid,uuid,timestamptz,timestamptz,text,text,text,boolean) from public,anon,authenticated;
grant execute on function isiyalo_private.create_client_booking_request(uuid,uuid,timestamptz,timestamptz,text,text,text,boolean) to authenticated;
create function public.isiyalo_create_client_booking_request(p_practitioner_id uuid,p_room_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_service_label text,p_name text default '',p_email text default '',p_notifications boolean default false) returns uuid
language sql security invoker set search_path='' as $$select isiyalo_private.create_client_booking_request(p_practitioner_id,p_room_id,p_starts_at,p_ends_at,p_service_label,p_name,p_email,p_notifications)$$;
revoke all on function public.isiyalo_create_client_booking_request(uuid,uuid,timestamptz,timestamptz,text,text,text,boolean) from public,anon;
grant execute on function public.isiyalo_create_client_booking_request(uuid,uuid,timestamptz,timestamptz,text,text,text,boolean) to authenticated;

create function isiyalo_private.email_client_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='isiyalo_booking_requests' then
  if new.status='accepted' and new.event_id is not null then
   update isiyalo_private.email_booking_contacts set event_id=new.event_id where request_id=new.id and event_id is distinct from new.event_id;
   perform isiyalo_private.email_client_enqueue('event',new.event_id);
  elsif new.status in ('pending','declined') then perform isiyalo_private.email_client_enqueue('request',new.id); end if;
 elsif (new.status='booked' and row(new.practitioner_id,new.room_id,new.starts_at,new.ends_at,new.status) is distinct from row(old.practitioner_id,old.room_id,old.starts_at,old.ends_at,old.status)) or (old.status='booked' and new.status='cancelled') then
  perform isiyalo_private.email_client_enqueue('event',new.id);
 end if;
 return new;
end $$;
revoke all on function isiyalo_private.email_client_changed() from public,anon,authenticated,service_role;
create trigger isiyalo_email_client_request_changed after update of status,practitioner_id,room_id,starts_at,ends_at,event_id on public.isiyalo_booking_requests for each row execute function isiyalo_private.email_client_changed();
create trigger isiyalo_email_client_event_changed after update of status,practitioner_id,room_id,starts_at,ends_at on public.isiyalo_calendar_events for each row execute function isiyalo_private.email_client_changed();

create index isiyalo_email_reminder_due on public.isiyalo_calendar_events(starts_at) where status='booked';
create index isiyalo_email_outbox_source on isiyalo_private.email_outbox(source_type,source_id,recipient_kind);

create function public.isiyalo_email_queue_reminders() returns integer
language plpgsql security invoker set search_path='' as $$
declare e record;queued_id uuid;counted integer:=0;prefs jsonb;
begin
 if not exists(select 1 from public.isiyalo_email_settings where singleton and enabled and (preferences->>'reminders')::boolean) then return 0;end if;
 select preferences into prefs from public.isiyalo_email_settings where singleton;
 for e in select ev.id from public.isiyalo_calendar_events ev where ev.status='booked'
 and ev.starts_at>clock_timestamp() and ev.starts_at<=clock_timestamp()+interval '24 hours' and ev.created_at<=clock_timestamp()-interval '5 minutes'
 and ((coalesce((prefs->>'booking')::boolean,false) and exists(
  select 1 from isiyalo_private.email_booking_contacts c where c.event_id=ev.id and c.notifications
  and not exists(select 1 from isiyalo_private.email_suppressions x where x.recipient=c.email)
  and not exists(select 1 from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id
   where b.source_type='event' and b.source_id=ev.id and b.recipient_kind='client' and h.category='appointment_reminder'
   and h.recipient=c.email and b.source_revision=isiyalo_private.email_message_revision('event',ev.id,'client'))))
 or (coalesce((prefs->>'practitioner')::boolean,false) and exists(
  select 1 from (select isiyalo_private.email_practitioner_recipient(ev.practitioner_id) as email) recipient where recipient.email is not null
  and not exists(select 1 from isiyalo_private.email_suppressions x where x.recipient=recipient.email)
  and not exists(select 1 from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id
   where b.source_type='event' and b.source_id=ev.id and b.recipient_kind='practitioner' and h.category='practitioner_appointment_reminder'
   and h.recipient=recipient.email and b.source_revision=isiyalo_private.email_message_revision('event',ev.id,'practitioner')))))
 order by ev.starts_at limit 100 loop
  queued_id:=isiyalo_private.email_client_enqueue('event',e.id,'appointment_reminder','client');
  if queued_id is not null then counted:=counted+1;end if;
  queued_id:=isiyalo_private.email_client_enqueue('event',e.id,'practitioner_appointment_reminder','practitioner');
  if queued_id is not null then counted:=counted+1;end if;
 end loop;
 return counted;
end $$;
revoke all on function public.isiyalo_email_queue_reminders() from public,anon,authenticated;
grant execute on function public.isiyalo_email_queue_reminders() to service_role;

-- Remaining generated overrides: guarded claim/prepare and scheduler scan follow.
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
 source_ok:=source_ok and o.source_revision is not null and o.source_revision=isiyalo_private.email_message_revision(o.source_type,o.source_id,o.recipient_kind);
 if not source_ok then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=o.id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='source_changed' where id=o.id; return null;
 end if;
 if not isiyalo_private.email_preference_enabled(h.category,s.preferences) or
 exists(select 1 from isiyalo_private.email_suppressions where recipient=h.recipient) or
 (o.recipient_kind='test' and (not s.test_recipient_confirmed or s.test_recipient is distinct from h.recipient or s.reply_to is distinct from o.reply_to)) or
 (o.recipient_kind='admin' and h.recipient is distinct from isiyalo_private.email_admin_recipient()) or
 (o.recipient_kind='client' and h.recipient is distinct from isiyalo_private.email_client_recipient(o.source_type,o.source_id)) or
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
 if o.source_revision is null or o.source_revision is distinct from isiyalo_private.email_message_revision(o.source_type,o.source_id,o.recipient_kind)
 or (o.source_state in ('pending','booked') and (o.template_data->>'startsAt')::timestamptz<=clock_timestamp()) then
  update public.isiyalo_email_history set status='needs_review',updated_at=now() where id=p_id;
  update isiyalo_private.email_outbox set retryable=false,failure_code='source_changed',lease_until=null where id=p_id; return false;
 end if;
 if not (s.enabled or o.recipient_kind='test') or not isiyalo_private.email_preference_enabled(h.category,s.preferences) or
 exists(select 1 from isiyalo_private.email_suppressions where recipient=h.recipient) or
 (o.recipient_kind='test' and (not s.test_recipient_confirmed or s.test_recipient is distinct from h.recipient or s.reply_to is distinct from o.reply_to)) or
 (o.recipient_kind='admin' and h.recipient is distinct from isiyalo_private.email_admin_recipient()) or
 (o.recipient_kind='client' and h.recipient is distinct from isiyalo_private.email_client_recipient(o.source_type,o.source_id)) or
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


create or replace function isiyalo_private.email_worker_wake() returns void
language plpgsql security definer set search_path='' as $$
declare wake_token text; last_wake timestamptz;
begin
 perform pg_advisory_xact_lock(73433);
 delete from isiyalo_private.email_worker_tokens where expires_at<=clock_timestamp();
 if not exists(select 1 from public.isiyalo_email_settings where singleton and enabled) then return; end if;
 perform public.isiyalo_email_queue_reminders();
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

commit;
