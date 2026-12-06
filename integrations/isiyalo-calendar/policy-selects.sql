-- Separate mutation policies avoid evaluating duplicate SELECT policies.
begin;
drop policy isiyalo_profiles_admin_write on public.isiyalo_practitioners;
create policy isiyalo_profiles_admin_insert on public.isiyalo_practitioners for insert to authenticated
 with check ((select isiyalo_private.calendar_role())='admin');
create policy isiyalo_profiles_admin_update on public.isiyalo_practitioners for update to authenticated
 using ((select isiyalo_private.calendar_role())='admin') with check ((select isiyalo_private.calendar_role())='admin');
create policy isiyalo_profiles_admin_delete on public.isiyalo_practitioners for delete to authenticated
 using ((select isiyalo_private.calendar_role())='admin');
drop policy isiyalo_rooms_admin_write on public.isiyalo_rooms;
create policy isiyalo_rooms_admin_insert on public.isiyalo_rooms for insert to authenticated
 with check ((select isiyalo_private.calendar_role())='admin');
create policy isiyalo_rooms_admin_update on public.isiyalo_rooms for update to authenticated
 using ((select isiyalo_private.calendar_role())='admin') with check ((select isiyalo_private.calendar_role())='admin');
create policy isiyalo_rooms_admin_delete on public.isiyalo_rooms for delete to authenticated
 using ((select isiyalo_private.calendar_role())='admin');
commit;
