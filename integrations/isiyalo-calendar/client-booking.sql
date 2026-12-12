-- Signed-in client requests reuse staff acceptance and the existing email queue.
begin;
create table isiyalo_private.booking_reservations(
 source_type text not null check(source_type in ('request','event')),
 source_id uuid not null,
 practitioner_id uuid not null,
 room_id uuid,
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>starts_at),
 primary key(source_type,source_id),
 exclude using gist(practitioner_id with =,tstzrange(starts_at,ends_at,'[)') with &&),
 exclude using gist(room_id with =,tstzrange(starts_at,ends_at,'[)') with &&) where(room_id is not null)
);
alter table isiyalo_private.booking_reservations enable row level security;
revoke all on isiyalo_private.booking_reservations from public,anon,authenticated,service_role;
insert into isiyalo_private.booking_reservations select 'event',id,practitioner_id,room_id,starts_at,ends_at from public.isiyalo_calendar_events where status in ('booked','blocked');
insert into isiyalo_private.booking_reservations select 'request',id,practitioner_id,room_id,starts_at,ends_at from public.isiyalo_booking_requests where status='pending';
create function isiyalo_private.sync_booking_reservation() returns trigger
language plpgsql security definer set search_path='' as $$
declare kind text:=case when tg_table_name='isiyalo_booking_requests' then 'request' else 'event' end;
begin
 if tg_op='DELETE' then delete from isiyalo_private.booking_reservations where source_type=kind and source_id=old.id;return old;end if;
 if tg_op='UPDATE' and old.id is distinct from new.id then delete from isiyalo_private.booking_reservations where source_type=kind and source_id=old.id;end if;
 if (kind='request' and new.status='pending') or (kind='event' and new.status in ('booked','blocked')) then
  insert into isiyalo_private.booking_reservations values(kind,new.id,new.practitioner_id,new.room_id,new.starts_at,new.ends_at)
  on conflict(source_type,source_id) do update set practitioner_id=excluded.practitioner_id,room_id=excluded.room_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at;
 else delete from isiyalo_private.booking_reservations where source_type=kind and source_id=new.id;end if;
 return new;
end $$;
revoke all on function isiyalo_private.sync_booking_reservation() from public,anon,authenticated,service_role;
create trigger isiyalo_reserve_request after insert or update or delete on public.isiyalo_booking_requests for each row execute function isiyalo_private.sync_booking_reservation();
create trigger isiyalo_reserve_event after insert or update or delete on public.isiyalo_calendar_events for each row execute function isiyalo_private.sync_booking_reservation();

create table isiyalo_private.client_booking_owners(
 request_id uuid primary key references public.isiyalo_booking_requests(id) on delete cascade,
 user_id uuid references auth.users(id) on delete set null,
 policy_version text not null check(policy_version='appointment-policy-v1-2026-12-12'),
 policy_acknowledged_at timestamptz not null default clock_timestamp()
);
create index isiyalo_client_booking_owner on isiyalo_private.client_booking_owners(user_id);
alter table isiyalo_private.client_booking_owners enable row level security;
revoke all on isiyalo_private.client_booking_owners from public,anon,authenticated,service_role;

create function isiyalo_private.booking_client() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare owner_id uuid:=isiyalo_private.client_account_owner();
begin
 if owner_id is null or not exists(select 1 from public.isiyalo_client_profiles where user_id=owner_id and adult_acknowledged_at is not null and privacy_notice_version='client-privacy-v2-2026-12-12') then raise exception 'A completed verified client account is required' using errcode='42501';end if;
 return owner_id;
end $$;
create function isiyalo_private.client_booking_practitioners() returns table(id uuid,display_name text,profession text)
language plpgsql stable security definer set search_path='' as $$
begin
 perform isiyalo_private.booking_client();
 return query select p.id,p.display_name,p.profession from public.isiyalo_practitioners p where p.active and p.published
 and isiyalo_private.email_practitioner_recipient(p.id) is not null
 and exists(select 1 from public.isiyalo_availability_windows w join public.isiyalo_rooms r on r.id=w.room_id and r.active where w.practitioner_id=p.id and w.published and w.ends_at>now()) order by p.display_name,p.id;
end $$;
create function isiyalo_private.client_booking_slots(p_practitioner_id uuid,p_date date) returns table(room_id uuid,starts_at timestamptz,ends_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare day_start timestamptz;day_end timestamptz;
begin
 perform isiyalo_private.booking_client();
 if p_date is null or p_date<(now() at time zone 'Africa/Johannesburg')::date or p_date>(now() at time zone 'Africa/Johannesburg')::date+90 then raise exception 'Choose a date within the next 90 days' using errcode='22023';end if;
 day_start:=p_date::timestamp at time zone 'Africa/Johannesburg';day_end:=(p_date+1)::timestamp at time zone 'Africa/Johannesburg';
 return query select distinct on (slot.time) w.room_id,slot.time,slot.time+interval '30 minutes'
 from public.isiyalo_availability_windows w
 join public.isiyalo_practitioners p on p.id=w.practitioner_id and p.active and p.published
 join public.isiyalo_rooms r on r.id=w.room_id and r.active
 cross join lateral generate_series(greatest(w.starts_at,w.starts_at+ceil(extract(epoch from(day_start-w.starts_at))/1800.0)*interval '30 minutes'),least(w.ends_at-interval '30 minutes',day_end-interval '30 minutes'),interval '30 minutes') slot(time)
 where w.practitioner_id=p_practitioner_id and w.published and w.starts_at<day_end and w.ends_at>day_start and slot.time>now()
 and isiyalo_private.email_practitioner_recipient(p.id) is not null
 and not exists(select 1 from isiyalo_private.booking_reservations b where (b.practitioner_id=w.practitioner_id or b.room_id=w.room_id) and tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(slot.time,slot.time+interval '30 minutes','[)'))
 order by slot.time,w.room_id;
end $$;
create function isiyalo_private.client_request_booking(p_practitioner_id uuid,p_room_id uuid,p_starts_at timestamptz,p_accept_policy boolean,p_policy_version text,p_notifications boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=isiyalo_private.booking_client();request_id uuid;profile_name text;target_email text;slot_found boolean;
begin
 if p_accept_policy is distinct from true or p_policy_version is distinct from 'appointment-policy-v1-2026-12-12' or p_notifications is null or p_starts_at is null then raise exception 'Read and accept the appointment policy' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,73440));
 select r.id into request_id from public.isiyalo_booking_requests r join isiyalo_private.client_booking_owners o on o.request_id=r.id where o.user_id=owner_id and r.status='pending' and r.practitioner_id=p_practitioner_id and r.room_id=p_room_id and r.starts_at=p_starts_at;
 if request_id is not null then return request_id;end if;
 if (select count(*) from public.isiyalo_booking_requests r join isiyalo_private.client_booking_owners o on o.request_id=r.id where o.user_id=owner_id and r.created_at>clock_timestamp()-interval '1 hour')>=5 or
 (select count(*) from public.isiyalo_booking_requests r join isiyalo_private.client_booking_owners o on o.request_id=r.id where o.user_id=owner_id and r.status='pending' and r.starts_at>clock_timestamp())>=3 then raise exception 'Please contact the centre before requesting more appointments' using errcode='54000';end if;
 -- Share locks prevent offered hours/provider/room changes while committing.
 perform 1 from public.isiyalo_availability_windows w join public.isiyalo_practitioners p on p.id=w.practitioner_id and p.active and p.published join public.isiyalo_rooms r on r.id=w.room_id and r.active
 where w.practitioner_id=p_practitioner_id and w.room_id=p_room_id and w.published and w.starts_at<=p_starts_at and w.ends_at>=p_starts_at+interval '30 minutes' and mod(extract(epoch from(p_starts_at-w.starts_at)),1800)=0 for share of w,p,r;
 if not found then raise exception 'This time is no longer available' using errcode='23P01';end if;
 select exists(select 1 from isiyalo_private.client_booking_slots(p_practitioner_id,(p_starts_at at time zone 'Africa/Johannesburg')::date) s where s.room_id=p_room_id and s.starts_at=p_starts_at) into slot_found;
 if not slot_found then raise exception 'This time is no longer available' using errcode='23P01';end if;
 select c.full_name,lower(u.email) into profile_name,target_email from public.isiyalo_client_profiles c join auth.users u on u.id=c.user_id where c.user_id=owner_id;
 insert into public.isiyalo_booking_requests(practitioner_id,room_id,starts_at,ends_at,service_label) values(p_practitioner_id,p_room_id,p_starts_at,p_starts_at+interval '30 minutes','General consultation') returning id into request_id;
 insert into isiyalo_private.client_booking_owners(request_id,user_id,policy_version) values(request_id,owner_id,'appointment-policy-v1-2026-12-12');
 insert into isiyalo_private.email_booking_contacts(request_id,name,email,notifications) values(request_id,profile_name,target_email,p_notifications);
 perform isiyalo_private.email_client_enqueue('request',request_id);
 return request_id;
end $$;
create function isiyalo_private.client_booking_history() returns table(request_id uuid,practitioner_name text,profession text,starts_at timestamptz,ends_at timestamptz,status text)
language plpgsql stable security definer set search_path='' as $$
declare owner_id uuid:=isiyalo_private.booking_client();
begin
 return query select r.id,p.display_name,p.profession,coalesce(e.starts_at,r.starts_at),coalesce(e.ends_at,r.ends_at),case when e.status='cancelled' then 'cancelled' else r.status end
 from isiyalo_private.client_booking_owners o join public.isiyalo_booking_requests r on r.id=o.request_id left join public.isiyalo_calendar_events e on e.id=r.event_id
 join public.isiyalo_practitioners p on p.id=coalesce(e.practitioner_id,r.practitioner_id) where o.user_id=owner_id order by coalesce(e.starts_at,r.starts_at) desc limit 100;
end $$;
revoke all on function isiyalo_private.booking_client(),isiyalo_private.client_booking_practitioners(),isiyalo_private.client_booking_slots(uuid,date),isiyalo_private.client_request_booking(uuid,uuid,timestamptz,boolean,text,boolean),isiyalo_private.client_booking_history() from public,anon,authenticated,service_role;
grant execute on function isiyalo_private.client_booking_practitioners(),isiyalo_private.client_booking_slots(uuid,date),isiyalo_private.client_request_booking(uuid,uuid,timestamptz,boolean,text,boolean),isiyalo_private.client_booking_history() to authenticated;
create function public.isiyalo_client_booking_practitioners() returns table(id uuid,display_name text,profession text) language sql security invoker set search_path='' as $$select * from isiyalo_private.client_booking_practitioners()$$;
create function public.isiyalo_client_booking_slots(p_practitioner_id uuid,p_date date) returns table(room_id uuid,starts_at timestamptz,ends_at timestamptz) language sql security invoker set search_path='' as $$select * from isiyalo_private.client_booking_slots(p_practitioner_id,p_date)$$;
create function public.isiyalo_client_request_booking(p_practitioner_id uuid,p_room_id uuid,p_starts_at timestamptz,p_accept_policy boolean,p_policy_version text,p_notifications boolean) returns uuid language sql security invoker set search_path='' as $$select isiyalo_private.client_request_booking(p_practitioner_id,p_room_id,p_starts_at,p_accept_policy,p_policy_version,p_notifications)$$;
create function public.isiyalo_client_booking_history() returns table(request_id uuid,practitioner_name text,profession text,starts_at timestamptz,ends_at timestamptz,status text) language sql security invoker set search_path='' as $$select * from isiyalo_private.client_booking_history()$$;
revoke all on function public.isiyalo_client_booking_practitioners(),public.isiyalo_client_booking_slots(uuid,date),public.isiyalo_client_request_booking(uuid,uuid,timestamptz,boolean,text,boolean),public.isiyalo_client_booking_history() from public,anon,service_role;
grant execute on function public.isiyalo_client_booking_practitioners(),public.isiyalo_client_booking_slots(uuid,date),public.isiyalo_client_request_booking(uuid,uuid,timestamptz,boolean,text,boolean),public.isiyalo_client_booking_history() to authenticated;

-- Acceptance atomically replaces its pending reservation with the booked event.
create or replace function isiyalo_private.respond_booking_request(p_id uuid,p_accept boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare req public.isiyalo_booking_requests;booking_id uuid;owner_id uuid;
begin
 owner_id:=isiyalo_private.calendar_practitioner_id();
 if auth.uid() is null or owner_id is null or p_accept is null then raise exception 'Practitioner access required' using errcode='42501';end if;
 select * into req from public.isiyalo_booking_requests where id=p_id and practitioner_id=owner_id for update;
 if not found then raise exception 'Request not found' using errcode='42501';end if;
 if req.status<>'pending' then raise exception 'Request already answered' using errcode='22023';end if;
 if p_accept then
  if req.starts_at<=now() then raise exception 'This appointment time has passed' using errcode='22023';end if;
  perform 1 from public.isiyalo_rooms where id=req.room_id and active for share;if not found then raise exception 'Room no longer available' using errcode='22023';end if;
  perform 1 from public.isiyalo_practitioners where id=owner_id and active for share;if not found then raise exception 'Practitioner inactive' using errcode='42501';end if;
  delete from isiyalo_private.booking_reservations where source_type='request' and source_id=req.id;
  insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at,status,title) values(req.practitioner_id,req.room_id,req.starts_at,req.ends_at,'booked',req.service_label) returning id into booking_id;
  update public.isiyalo_booking_requests set status='accepted',responded_at=now(),event_id=booking_id where id=p_id;
 else update public.isiyalo_booking_requests set status='declined',responded_at=now() where id=p_id;end if;
 return booking_id;
end $$;
commit;
