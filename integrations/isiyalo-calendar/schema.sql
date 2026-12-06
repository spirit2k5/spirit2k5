-- Additive Isiyalo scheduling schema. Review/apply only to zshpbytvptwqhbsdxftg.
begin;
create extension if not exists btree_gist with schema extensions;
create schema if not exists isiyalo_private;
revoke all on schema isiyalo_private from public, anon;
grant usage on schema isiyalo_private to authenticated;

create table public.isiyalo_practitioners (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (length(trim(display_name)) between 2 and 120),
  profession text not null check (length(trim(profession)) between 2 and 160),
  published boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.isiyalo_team_members (
  user_id uuid primary key references auth.users(id) on delete restrict,
  role text not null check (role in ('admin','practitioner')),
  practitioner_id uuid unique references public.isiyalo_practitioners(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint isiyalo_role_profile check ((role='admin' and practitioner_id is null) or (role='practitioner' and practitioner_id is not null))
);
create table public.isiyalo_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check(length(trim(name)) between 2 and 80),
  active boolean not null default true
);
insert into public.isiyalo_rooms(name) values ('Room 1'),('Room 2');
create table public.isiyalo_availability_windows (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.isiyalo_practitioners(id) on delete restrict,
  room_id uuid not null references public.isiyalo_rooms(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  published boolean not null default true,
  constraint isiyalo_window_duration check(ends_at>starts_at and ends_at<=starts_at+interval '31 days'),
  constraint isiyalo_window_no_duplicate_time exclude using gist
    (practitioner_id with =,room_id with =,tstzrange(starts_at,ends_at,'[)') with &&)
);
create table public.isiyalo_calendar_events (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.isiyalo_practitioners(id) on delete restrict,
  room_id uuid references public.isiyalo_rooms(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'booked' check(status in ('booked','blocked','cancelled')),
  title text not null default 'Appointment' check(length(title)<=140),
  private_note text not null default '' check(length(private_note)<=1000),
  created_at timestamptz not null default now(),
  constraint isiyalo_event_duration check(ends_at>starts_at and ends_at<=starts_at+interval '31 days'),
  constraint isiyalo_booked_room_required check(status<>'booked' or room_id is not null),
  constraint isiyalo_practitioner_no_overlap exclude using gist
    (practitioner_id with =,tstzrange(starts_at,ends_at,'[)') with &&)
    where (status in ('booked','blocked')),
  constraint isiyalo_room_no_overlap exclude using gist
    (room_id with =,tstzrange(starts_at,ends_at,'[)') with &&)
    where (status in ('booked','blocked') and room_id is not null)
);
create table public.isiyalo_team_invitations (
  id uuid primary key,
  email text not null unique check(email=lower(trim(email))),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  user_id uuid unique references auth.users(id) on delete restrict
);

-- Authoritative memberships and sessions, not user-editable JWT metadata.
create function isiyalo_private.calendar_role() returns text
language sql stable security definer set search_path='' as $$
  select m.role from public.isiyalo_team_members m
  join auth.users u on u.id=m.user_id
  where m.user_id=(select auth.uid()) and m.active
    and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
    and (m.role='admin' or exists(select 1 from public.isiyalo_practitioners p where p.id=m.practitioner_id and p.active))
    and exists(select 1 from auth.sessions s where s.user_id=u.id
      and s.id::text=(select auth.jwt()->>'session_id')
      and (s.not_after is null or s.not_after>now()))
$$;
create function isiyalo_private.calendar_practitioner_id() returns uuid
language sql stable security definer set search_path='' as $$
  select m.practitioner_id from public.isiyalo_team_members m
  join public.isiyalo_practitioners p on p.id=m.practitioner_id and p.active
  where m.user_id=(select auth.uid()) and m.active
    and (select isiyalo_private.calendar_role())='practitioner'
$$;
revoke all on function isiyalo_private.calendar_role(), isiyalo_private.calendar_practitioner_id() from public,anon;
grant execute on function isiyalo_private.calendar_role(), isiyalo_private.calendar_practitioner_id() to authenticated;

alter table public.isiyalo_practitioners enable row level security;
alter table public.isiyalo_team_members enable row level security;
alter table public.isiyalo_rooms enable row level security;
alter table public.isiyalo_availability_windows enable row level security;
alter table public.isiyalo_calendar_events enable row level security;
alter table public.isiyalo_team_invitations enable row level security;
revoke all on public.isiyalo_practitioners,public.isiyalo_team_members,public.isiyalo_rooms,public.isiyalo_availability_windows,public.isiyalo_calendar_events,public.isiyalo_team_invitations from public,anon,authenticated;
grant select,insert,update,delete on public.isiyalo_practitioners,public.isiyalo_rooms,public.isiyalo_availability_windows,public.isiyalo_calendar_events to authenticated;
grant select on public.isiyalo_team_members to authenticated;
grant all on public.isiyalo_practitioners,public.isiyalo_team_members,public.isiyalo_rooms,public.isiyalo_availability_windows,public.isiyalo_calendar_events,public.isiyalo_team_invitations to service_role;

create policy isiyalo_profiles_read on public.isiyalo_practitioners for select to authenticated
 using ((select isiyalo_private.calendar_role())='admin' or id=(select isiyalo_private.calendar_practitioner_id()));
create policy isiyalo_profiles_admin_write on public.isiyalo_practitioners for all to authenticated
 using ((select isiyalo_private.calendar_role())='admin') with check ((select isiyalo_private.calendar_role())='admin');
create policy isiyalo_members_read on public.isiyalo_team_members for select to authenticated
 using ((select isiyalo_private.calendar_role())='admin' or (user_id=(select auth.uid()) and (select isiyalo_private.calendar_role()) is not null));
create policy isiyalo_rooms_read on public.isiyalo_rooms for select to authenticated
 using ((select isiyalo_private.calendar_role()) is not null);
create policy isiyalo_rooms_admin_write on public.isiyalo_rooms for all to authenticated
 using ((select isiyalo_private.calendar_role())='admin') with check ((select isiyalo_private.calendar_role())='admin');
create policy isiyalo_windows_owner on public.isiyalo_availability_windows for all to authenticated
 using ((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
 with check (((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
   and exists(select 1 from public.isiyalo_rooms r where r.id=room_id and r.active));
create policy isiyalo_events_owner on public.isiyalo_calendar_events for all to authenticated
 using ((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
 with check (((select isiyalo_private.calendar_role())='admin' or practitioner_id=(select isiyalo_private.calendar_practitioner_id()))
   and (room_id is null or exists(select 1 from public.isiyalo_rooms r where r.id=room_id and r.active)));

create function public.isiyalo_public_practitioners()
returns table(id uuid,display_name text,profession text)
language sql stable security definer set search_path='' as $$
  select p.id,p.display_name,p.profession from public.isiyalo_practitioners p
  where p.active and p.published order by p.display_name,p.id
$$;
create type public.isiyalo_public_calendar_slot as
 (practitioner_id uuid,room_id uuid,room_name text,starts_at timestamptz,ends_at timestamptz,status text);
create function public.isiyalo_public_availability(practitioner_id uuid,date_from timestamptz,date_to timestamptz)
returns setof public.isiyalo_public_calendar_slot
language plpgsql stable security definer set search_path='' as $$
begin
  if $2 is null or $3 is null or $3<=$2 or $3>$2+interval '31 days' then
    raise exception 'Choose a date range of at most 31 days.' using errcode='22023';
  end if;
  return query
  select w.practitioner_id,w.room_id,r.name,slot.time,slot.time+interval '30 minutes',
    case when exists(select 1 from public.isiyalo_calendar_events e
      where e.status in ('booked','blocked')
        and (e.practitioner_id=w.practitioner_id or e.room_id=w.room_id)
        and tstzrange(e.starts_at,e.ends_at,'[)') && tstzrange(slot.time,slot.time+interval '30 minutes','[)'))
      then 'Booked'::text else 'Available'::text end
  from public.isiyalo_availability_windows w
  join public.isiyalo_practitioners p on p.id=w.practitioner_id and p.active and p.published
  join public.isiyalo_rooms r on r.id=w.room_id and r.active
  cross join lateral generate_series(w.starts_at,w.ends_at-interval '30 minutes',interval '30 minutes') slot(time)
  where w.published and w.practitioner_id=$1
    and w.ends_at>$2 and w.starts_at<$3
    and slot.time>=$2 and slot.time+interval '30 minutes'<=$3
  order by slot.time,r.name,w.room_id;
end $$;
revoke all on function public.isiyalo_public_practitioners(),public.isiyalo_public_availability(uuid,timestamptz,timestamptz) from public;
grant execute on function public.isiyalo_public_practitioners(),public.isiyalo_public_availability(uuid,timestamptz,timestamptz) to anon,authenticated,service_role;

-- Server-only finalizer makes profile + membership + invitation completion atomic.
create function public.isiyalo_complete_team_invitation(invitation_id uuid,new_user_id uuid,member_role text,member_display_name text,member_profession text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare profile_id uuid; reservation public.isiyalo_team_invitations;
begin
  select * into reservation from public.isiyalo_team_invitations where id=$1 for update;
  if not found or reservation.completed_at is not null then raise exception 'Invitation reservation unavailable' using errcode='23505'; end if;
  if exists(select 1 from public.isiyalo_team_members where user_id=$2) then raise exception 'Member already exists' using errcode='23505'; end if;
  if $3 not in ('admin','practitioner') then raise exception 'Invalid role' using errcode='22023'; end if;
  if $3='practitioner' then
    insert into public.isiyalo_practitioners(display_name,profession) values($4,$5) returning id into profile_id;
  end if;
  insert into public.isiyalo_team_members(user_id,role,practitioner_id) values($2,$3,profile_id);
  update public.isiyalo_team_invitations set completed_at=now(),user_id=$2 where id=$1;
  return profile_id;
end $$;
revoke all on function public.isiyalo_complete_team_invitation(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.isiyalo_complete_team_invitation(uuid,uuid,text,text,text) to service_role;
create index isiyalo_events_time on public.isiyalo_calendar_events(starts_at,ends_at);
create index isiyalo_windows_time on public.isiyalo_availability_windows(starts_at,ends_at);
commit;
