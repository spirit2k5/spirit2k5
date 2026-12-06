-- General service labels only; never include a diagnosis or a client name.
alter table public.isiyalo_booking_requests add column service_label text not null default 'General consultation' check (service_label in ('General consultation','Counselling','Clinical psychology','Family mediation','Social work','Occupational therapy','Educational psychology','Other consultation'));
grant insert(service_label) on public.isiyalo_booking_requests to authenticated;
create or replace function isiyalo_private.respond_booking_request(p_id uuid,p_accept boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare req public.isiyalo_booking_requests; booking_id uuid; owner_id uuid;
begin
 owner_id:=isiyalo_private.calendar_practitioner_id();
 if auth.uid() is null or owner_id is null or p_accept is null then raise exception 'Practitioner access required' using errcode='42501'; end if;
 select * into req from public.isiyalo_booking_requests where id=p_id and practitioner_id=owner_id for update;
 if not found then raise exception 'Request not found' using errcode='42501'; end if;
 if req.status<>'pending' then raise exception 'Request already answered' using errcode='22023'; end if;
 if p_accept then
   if req.starts_at<=now() then raise exception 'This appointment time has passed' using errcode='22023'; end if;
   perform 1 from public.isiyalo_rooms where id=req.room_id and active for share;
   if not found then raise exception 'Room no longer available' using errcode='22023'; end if;
   perform 1 from public.isiyalo_practitioners where id=owner_id and active for share;
   if not found then raise exception 'Practitioner inactive' using errcode='42501'; end if;
   insert into public.isiyalo_calendar_events(practitioner_id,room_id,starts_at,ends_at,status,title)
   values(req.practitioner_id,req.room_id,req.starts_at,req.ends_at,'booked',req.service_label) returning id into booking_id;
   update public.isiyalo_booking_requests set status='accepted',responded_at=now(),event_id=booking_id where id=p_id;
 else
   update public.isiyalo_booking_requests set status='declined',responded_at=now() where id=p_id;
 end if;
 return booking_id;
end $$;
