-- Staff may withdraw hours/cancel an entry even after its room is deactivated.
begin;
drop policy isiyalo_windows_owner on public.isiyalo_availability_windows;
create policy isiyalo_windows_owner on public.isiyalo_availability_windows for all to authenticated
 using ((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
 with check (((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
  and (not published or exists(select 1 from public.isiyalo_rooms r where r.id=room_id and r.active)));
drop policy isiyalo_events_owner on public.isiyalo_calendar_events;
create policy isiyalo_events_owner on public.isiyalo_calendar_events for all to authenticated
 using ((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
 with check (((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
  and (status='cancelled' or room_id is null or exists(select 1 from public.isiyalo_rooms r where r.id=room_id and r.active)));
revoke delete on public.isiyalo_calendar_events from authenticated;
commit;
