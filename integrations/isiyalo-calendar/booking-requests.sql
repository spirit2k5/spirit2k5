-- Staff booking requests. No public intake or patient details.
create table public.isiyalo_booking_requests (
 id uuid primary key default gen_random_uuid(),
 practitioner_id uuid not null references public.isiyalo_practitioners(id) on delete restrict,
 room_id uuid not null references public.isiyalo_rooms(id) on delete restrict,
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 status text not null default 'pending' check (status in ('pending','accepted','declined')),
 created_at timestamptz not null default now(),
 responded_at timestamptz,
 event_id uuid unique references public.isiyalo_calendar_events(id) on delete restrict,
 check (ends_at>starts_at and ends_at<=starts_at+interval '1 day'),
 check ((status='pending' and responded_at is null and event_id is null) or (status='declined' and responded_at is not null and event_id is null) or (status='accepted' and responded_at is not null and event_id is not null))
);
create unique index isiyalo_requests_pending_unique on public.isiyalo_booking_requests(practitioner_id,room_id,starts_at,ends_at) where status='pending';
create index isiyalo_requests_owner_status on public.isiyalo_booking_requests(practitioner_id,status,starts_at);
alter table public.isiyalo_booking_requests enable row level security;
revoke all on public.isiyalo_booking_requests from public,anon,authenticated;
grant select on public.isiyalo_booking_requests to authenticated;
grant insert(practitioner_id,room_id,starts_at,ends_at) on public.isiyalo_booking_requests to authenticated;
grant all on public.isiyalo_booking_requests to service_role;
create policy isiyalo_requests_read on public.isiyalo_booking_requests for select to authenticated
using ((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()));
create policy isiyalo_requests_admin_insert on public.isiyalo_booking_requests for insert to authenticated
with check ((select isiyalo_private.calendar_role())='admin' and status='pending' and starts_at>now()
 and exists(select 1 from public.isiyalo_practitioners p where p.id=practitioner_id and p.active)
 and exists(select 1 from public.isiyalo_rooms r where r.id=room_id and r.active));
-- Private privileged function; the public invoker wrapper cannot bypass its owner checks.
create function isiyalo_private.respond_booking_request(p_id uuid,p_accept boolean)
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
   values(req.practitioner_id,req.room_id,req.starts_at,req.ends_at,'booked','Accepted appointment') returning id into booking_id;
   update public.isiyalo_booking_requests set status='accepted',responded_at=now(),event_id=booking_id where id=p_id;
 else
   update public.isiyalo_booking_requests set status='declined',responded_at=now() where id=p_id;
 end if;
 return booking_id;
end $$;
revoke all on function isiyalo_private.respond_booking_request(uuid,boolean) from public,anon,authenticated;
grant execute on function isiyalo_private.respond_booking_request(uuid,boolean) to authenticated;
create function public.isiyalo_respond_booking_request(p_id uuid,p_accept boolean)
returns uuid language sql security invoker set search_path='' as $$
 select isiyalo_private.respond_booking_request(p_id,p_accept)
$$;
revoke all on function public.isiyalo_respond_booking_request(uuid,boolean) from public,anon,authenticated;
grant execute on function public.isiyalo_respond_booking_request(uuid,boolean) to authenticated;
