-- Transactional synthetic fixtures only; always ROLLBACK. No Auth emails sent.
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,is_anonymous) values
 ('10000000-0000-4000-8000-000000000001','admin@calendar-test.invalid',now(),now(),now(),false),
 ('10000000-0000-4000-8000-000000000002','one@calendar-test.invalid',now(),now(),now(),false),
 ('10000000-0000-4000-8000-000000000003','two@calendar-test.invalid',now(),now(),now(),false),
 ('10000000-0000-4000-8000-000000000004','outsider@calendar-test.invalid',now(),now(),now(),false);
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now(),now()),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',now(),now()),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003',now(),now()),
 ('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004',now(),now());
insert into public.isiyalo_practitioners(id,display_name,profession,published) values
 ('30000000-0000-4000-8000-000000000001','Published Test Practitioner','Counsellor',true),
 ('30000000-0000-4000-8000-000000000002','Hidden Test Practitioner','Counsellor',false);
insert into public.isiyalo_team_members(user_id,role,practitioner_id) values
 ('10000000-0000-4000-8000-000000000001','admin',null),
 ('10000000-0000-4000-8000-000000000002','practitioner','30000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000003','practitioner','30000000-0000-4000-8000-000000000002');
insert into public.isiyalo_availability_windows(practitioner_id,room_id,starts_at,ends_at)
select '30000000-0000-4000-8000-000000000001',id,'2030-01-01T07:00:00Z','2030-01-01T09:00:00Z' from public.isiyalo_rooms where name='Room 1';
insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at,title,private_note)
select '30000000-0000-4000-8000-000000000001',id,'2030-01-01T07:00:00Z','2030-01-01T07:30:00Z','PRIVATE CLIENT','PRIVATE NOTE' from public.isiyalo_rooms where name='Room 1';
-- Back-to-back is allowed, while overlapping resources are not.
insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at)
select '30000000-0000-4000-8000-000000000001',id,'2030-01-01T07:30:00Z','2030-01-01T08:00:00Z' from public.isiyalo_rooms where name='Room 1';
insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at)
select '30000000-0000-4000-8000-000000000002',id,'2030-01-01T08:00:00Z','2030-01-01T08:30:00Z' from public.isiyalo_rooms where name='Room 1';
do $$ begin
  begin
    insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at)
    select '30000000-0000-4000-8000-000000000001',id,'2030-01-01T07:00:00Z','2030-01-01T07:15:00Z' from public.isiyalo_rooms where name='Room 2';
    raise exception 'FAIL practitioner double booking permitted';
  exception when exclusion_violation then null; end;
  begin
    insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at)
    select '30000000-0000-4000-8000-000000000002',id,'2030-01-01T07:00:00Z','2030-01-01T07:15:00Z' from public.isiyalo_rooms where name='Room 1';
    raise exception 'FAIL room double booking permitted';
  exception when exclusion_violation then null; end;
  begin
    insert into public.isiyalo_availability_windows(practitioner_id,room_id,starts_at,ends_at)
    select '30000000-0000-4000-8000-000000000001',id,'2030-01-01T08:00:00Z','2030-01-01T08:30:00Z' from public.isiyalo_rooms where name='Room 1';
    raise exception 'FAIL overlapping availability permitted';
  exception when exclusion_violation then null; end;
end $$;
set local role anon;
do $$ begin
  if has_table_privilege(current_user,'public.isiyalo_calendar_events','select,insert,update,delete') then raise exception 'FAIL anon event grants'; end if;
  if has_table_privilege(current_user,'public.isiyalo_team_members','select,insert,update,delete') then raise exception 'FAIL anon team grants'; end if;
  if (select count(*) from public.isiyalo_public_practitioners())<>1 then raise exception 'FAIL unpublished profile disclosed'; end if;
  if (select count(*) from public.isiyalo_public_availability('30000000-0000-4000-8000-000000000001','2030-01-01T07:00Z','2030-01-01T09:00Z'))<>4 then raise exception 'FAIL advertised slot count'; end if;
  if (select count(*) from public.isiyalo_public_availability('30000000-0000-4000-8000-000000000001','2030-01-01T07:00Z','2030-01-01T09:00Z') where status='Available')<>1 then raise exception 'FAIL practitioner/room conflicts not respected'; end if;
  if exists(select 1 from public.isiyalo_public_availability('30000000-0000-4000-8000-000000000001','2030-01-01T07:00Z','2030-01-01T09:00Z') s where to_jsonb(s) ?| array['title','private_note','email','user_id']) then raise exception 'FAIL public private data leak'; end if;
  if exists(select 1 from public.isiyalo_public_availability('30000000-0000-4000-8000-000000000002','2030-01-01T07:00Z','2030-01-01T09:00Z')) then raise exception 'FAIL hidden practitioner availability'; end if;
  if exists(select 1 from public.isiyalo_public_availability('30000000-0000-4000-8000-000000000001','2030-01-02T07:00Z','2030-01-02T09:00Z')) then raise exception 'FAIL unadvertised time available'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"20000000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $$ declare affected integer; begin
  if (select count(*) from public.isiyalo_calendar_events)<>2 then raise exception 'FAIL practitioner sees another calendar'; end if;
  update public.isiyalo_calendar_events set private_note='attempt' where practitioner_id='30000000-0000-4000-8000-000000000002';
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'FAIL practitioner updated another calendar'; end if;
  begin
    insert into public.isiyalo_calendar_events(practitioner_id,starts_at,ends_at,status)
    values('30000000-0000-4000-8000-000000000002','2030-01-02T07:00Z','2030-01-02T07:30Z','blocked');
    raise exception 'FAIL practitioner created another owner event';
  exception when insufficient_privilege then null; end;
  insert into public.isiyalo_calendar_events(practitioner_id,starts_at,ends_at,status)
  values('30000000-0000-4000-8000-000000000001','2030-01-02T07:00Z','2030-01-02T07:30Z','blocked');
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"20000000-0000-4000-8000-000000000001"}',true);
set local role authenticated;
do $$ begin if (select count(*) from public.isiyalo_calendar_events)<>4 then raise exception 'FAIL admin cannot monitor all'; end if; end $$;
update public.isiyalo_rooms set active=false where name='Room 1';
update public.isiyalo_calendar_events set status='cancelled' where starts_at='2030-01-01T07:00Z';
update public.isiyalo_availability_windows set published=false;
do $$ begin
 if (select count(*) from public.isiyalo_calendar_events where status='cancelled')<>1 then raise exception 'FAIL inactive-room cancellation'; end if;
 if has_table_privilege(current_user,'public.isiyalo_calendar_events','delete') then raise exception 'FAIL booking history deletion granted'; end if;
end $$;
reset role;
update public.isiyalo_team_members set active=false where user_id='10000000-0000-4000-8000-000000000002';
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"20000000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $$ begin if exists(select 1 from public.isiyalo_calendar_events) then raise exception 'FAIL revoked membership retains access'; end if; end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated","session_id":"20000000-0000-4000-8000-000000000004","user_metadata":{"role":"admin"}}',true);
set local role authenticated;
do $$ begin if exists(select 1 from public.isiyalo_calendar_events) then raise exception 'FAIL outsider/user metadata authorizes access'; end if; end $$;
reset role;
rollback;
