-- Narrow Auth recipient access and exact timestamp source-check repair.
begin;
-- service_role intentionally receives no direct auth.users SELECT privilege.
create or replace function isiyalo_private.email_practitioner_recipient(p_practitioner_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select lower(u.email) from auth.users u
 join public.isiyalo_team_members m on m.user_id=u.id and m.role='practitioner' and m.active
 join public.isiyalo_practitioners p on p.id=m.practitioner_id and p.active
 where p.id=p_practitioner_id and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
$$;
create or replace function isiyalo_private.email_admin_recipient() returns text
language sql stable security definer set search_path='' as $$
 select lower(u.email) from auth.users u
 join public.isiyalo_team_members m on m.user_id=u.id and m.role='admin' and m.active
 join public.isiyalo_email_settings s on s.singleton and s.admin_recipient=lower(u.email)
 where u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
$$;
revoke all on function isiyalo_private.email_practitioner_recipient(uuid),isiyalo_private.email_admin_recipient() from public,anon,authenticated;
grant execute on function isiyalo_private.email_practitioner_recipient(uuid),isiyalo_private.email_admin_recipient() to service_role;

create or replace function public.isiyalo_email_enqueue(p_source_type text,p_source_id uuid,p_recipient_kind text) returns uuid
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

commit;

