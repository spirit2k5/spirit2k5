-- Apply after schema.sql. A preferred room never publishes availability or locks
-- a practitioner to that room; each calendar window/appointment keeps its own room.
begin;
alter table public.isiyalo_practitioners
 add column default_room_id uuid references public.isiyalo_rooms(id) on delete set null;
comment on column public.isiyalo_practitioners.default_room_id is
 'Optional room preselection for staff forms. No availability is created; staff can choose another active room.';
-- Existing practitioner RLS permits room-default changes only to administrators.
commit;
