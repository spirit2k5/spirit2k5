-- Rollback-only synthetic calendar and accounts; sends no real email.
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,is_anonymous) values
 ('d1000000-0000-4000-8000-000000000001','client-one@booking-test.invalid',now(),now(),now(),false),
 ('d1000000-0000-4000-8000-000000000002','client-two@booking-test.invalid',now(),now(),now(),false),
 ('d1000000-0000-4000-8000-000000000003','pract-one@booking-test.invalid',now(),now(),now(),false),
 ('d1000000-0000-4000-8000-000000000004','pract-two@booking-test.invalid',now(),now(),now(),false);
insert into auth.sessions(id,user_id,created_at,updated_at) select ('d2000000-0000-4000-8000-00000000000'||n)::uuid,('d1000000-0000-4000-8000-00000000000'||n)::uuid,now(),now() from generate_series(1,4)n;
insert into public.isiyalo_client_profiles(user_id,full_name,adult_acknowledged_at) values('d1000000-0000-4000-8000-000000000001','Client one',now()),('d1000000-0000-4000-8000-000000000002','Client two',now());
insert into public.isiyalo_practitioners(id,display_name,profession,published,active) values('d3000000-0000-4000-8000-000000000001','Booking test practitioner one','Counsellor',true,true),('d3000000-0000-4000-8000-000000000002','Booking test practitioner two','Counsellor',true,true);
insert into public.isiyalo_team_members(user_id,role,practitioner_id) values('d1000000-0000-4000-8000-000000000003','practitioner','d3000000-0000-4000-8000-000000000001'),('d1000000-0000-4000-8000-000000000004','practitioner','d3000000-0000-4000-8000-000000000002');
insert into public.isiyalo_rooms(id,name) values('d4000000-0000-4000-8000-000000000001','Booking rollback room one'),('d4000000-0000-4000-8000-000000000002','Booking rollback room two');
do $$declare day date:=(now() at time zone 'Africa/Johannesburg')::date+2;start_time timestamptz;req uuid;other_req uuid;ev uuid;slots integer;other_profile uuid;
begin
 start_time:=(day::timestamp+interval '10 hours') at time zone 'Africa/Johannesburg';
 insert into public.isiyalo_availability_windows(practitioner_id,room_id,starts_at,ends_at) values('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time,start_time+interval '2 hours'),('d3000000-0000-4000-8000-000000000002','d4000000-0000-4000-8000-000000000001',start_time,start_time+interval '2 hours');
 if has_function_privilege('anon','public.isiyalo_client_booking_slots(uuid,date)','execute') or has_table_privilege('authenticated','isiyalo_private.client_booking_owners','select') or has_table_privilege('authenticated','isiyalo_private.booking_reservations','insert') then raise exception 'FAIL client booking grants';end if;
 perform set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"d2000000-0000-4000-8000-000000000001"}',true);
 select count(*) into slots from public.isiyalo_client_booking_slots('d3000000-0000-4000-8000-000000000001',day);if slots<>4 then raise exception 'FAIL available slot count %',slots;end if;
 begin perform public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time,false,'appointment-policy-v1-2026-12-12',true);raise exception 'FAIL policy bypass';exception when invalid_parameter_value then null;end;
 begin perform public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time+interval '5 minutes',true,'appointment-policy-v1-2026-12-12',true);raise exception 'FAIL unaligned slot';exception when exclusion_violation then null;end;
 req:=public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time,true,'appointment-policy-v1-2026-12-12',true);
 if req is null or public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time,true,'appointment-policy-v1-2026-12-12',true)<>req then raise exception 'FAIL idempotent client request';end if;
 if (select count(*) from public.isiyalo_client_booking_history())<>1 then raise exception 'FAIL own request history';end if;
 if not exists(select 1 from isiyalo_private.email_booking_contacts where request_id=req and email='client-one@booking-test.invalid' and name='Client one' and notifications) then raise exception 'FAIL authoritative client contact';end if;
 if not exists(select 1 from public.isiyalo_email_history h join isiyalo_private.email_outbox b on b.id=h.id where b.source_id=req and h.category='booking_requested' and h.recipient='client-one@booking-test.invalid') then raise exception 'FAIL client acknowledgement queued';end if;
 if (select count(*) from public.isiyalo_client_booking_slots('d3000000-0000-4000-8000-000000000001',day))<>3 or (select count(*) from public.isiyalo_client_booking_slots('d3000000-0000-4000-8000-000000000002',day))<>3 then raise exception 'FAIL practitioner/room pending hold';end if;
 begin insert into public.isiyalo_booking_requests(practitioner_id,room_id,starts_at,ends_at) values('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000002',start_time,start_time+interval '30 minutes');raise exception 'FAIL admin bypass practitioner hold';exception when exclusion_violation then null;end;
 begin insert into public.isiyalo_booking_requests(practitioner_id,room_id,starts_at,ends_at) values('d3000000-0000-4000-8000-000000000002','d4000000-0000-4000-8000-000000000001',start_time,start_time+interval '30 minutes');raise exception 'FAIL admin bypass room hold';exception when exclusion_violation then null;end;
 begin insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at,status) values('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000002',start_time,start_time+interval '30 minutes','blocked');raise exception 'FAIL calendar bypass pending hold';exception when exclusion_violation then null;end;
 perform set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"d2000000-0000-4000-8000-000000000002"}',true);
 if exists(select 1 from public.isiyalo_client_booking_history()) then raise exception 'FAIL another client history';end if;
 begin perform public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time,true,'appointment-policy-v1-2026-12-12',true);raise exception 'FAIL second client booked hold';exception when exclusion_violation then null;end;
 perform set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000003","role":"authenticated","session_id":"d2000000-0000-4000-8000-000000000003"}',true);
 begin perform public.isiyalo_client_booking_practitioners();raise exception 'FAIL staff client access';exception when insufficient_privilege then null;end;
 ev:=public.isiyalo_respond_booking_request(req,true);
 if ev is null or exists(select 1 from isiyalo_private.booking_reservations where source_type='request' and source_id=req) or not exists(select 1 from isiyalo_private.booking_reservations where source_type='event' and source_id=ev) then raise exception 'FAIL atomic acceptance reservation';end if;
 if not exists(select 1 from isiyalo_private.email_booking_contacts where request_id=req and event_id=ev) then raise exception 'FAIL client contact transfer';end if;
 if not exists(select 1 from public.isiyalo_email_history h join isiyalo_private.email_outbox b on b.id=h.id where b.source_id=ev and h.category='appointment_confirmed' and h.recipient='client-one@booking-test.invalid') then raise exception 'FAIL confirmation queued';end if;
 update public.isiyalo_calendar_events set starts_at=start_time+interval '1 hour',ends_at=start_time+interval '90 minutes',title='PRIVATE CLINICAL LABEL',private_note='PRIVATE CLINICAL NOTE' where id=ev;
 perform set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"d2000000-0000-4000-8000-000000000001"}',true);
 if not exists(select 1 from public.isiyalo_client_booking_history() h where h.request_id=req and h.status='accepted' and h.starts_at=start_time+interval '1 hour') then raise exception 'FAIL live rescheduled history';end if;
 if exists(select 1 from public.isiyalo_client_booking_history() h where to_jsonb(h)::text like '%PRIVATE CLINICAL%') then raise exception 'FAIL private calendar data exposed';end if;
 update public.isiyalo_calendar_events set status='cancelled' where id=ev;
 if not exists(select 1 from public.isiyalo_client_booking_history() h where h.request_id=req and h.status='cancelled') or (select count(*) from public.isiyalo_client_booking_slots('d3000000-0000-4000-8000-000000000001',day))<>4 then raise exception 'FAIL cancellation availability';end if;
 other_req:=public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000002','d4000000-0000-4000-8000-000000000001',start_time,true,'appointment-policy-v1-2026-12-12',false);
 if exists(select 1 from public.isiyalo_email_history h join isiyalo_private.email_outbox b on b.id=h.id where b.source_id=other_req and b.recipient_kind='client') then raise exception 'FAIL email opt-out';end if;
 perform set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000004","role":"authenticated","session_id":"d2000000-0000-4000-8000-000000000004"}',true);
 perform public.isiyalo_respond_booking_request(other_req,false);
 if exists(select 1 from isiyalo_private.booking_reservations where source_type='request' and source_id=other_req) then raise exception 'FAIL decline released hold';end if;
 perform set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"d2000000-0000-4000-8000-000000000001"}',true);
 update public.isiyalo_practitioners set published=false where id='d3000000-0000-4000-8000-000000000002';
 if exists(select 1 from public.isiyalo_client_booking_slots('d3000000-0000-4000-8000-000000000002',day)) then raise exception 'FAIL unpublished slots';end if;
 perform public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time,true,'appointment-policy-v1-2026-12-12',false);
 perform public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time+interval '30 minutes',true,'appointment-policy-v1-2026-12-12',false);
 perform public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time+interval '1 hour',true,'appointment-policy-v1-2026-12-12',false);
 begin perform public.isiyalo_client_request_booking('d3000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000001',start_time+interval '90 minutes',true,'appointment-policy-v1-2026-12-12',false);raise exception 'FAIL pending request limit';exception when program_limit_exceeded then null;end;
 update auth.users set email_confirmed_at=null where id='d1000000-0000-4000-8000-000000000001';
 begin perform public.isiyalo_client_booking_history();raise exception 'FAIL unverified client';exception when insufficient_privilege then null;end;
end $$;
rollback;
