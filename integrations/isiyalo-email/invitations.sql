-- Follow automatic.sql. Invitation tokens remain only in Edge memory/provider body.
begin;
create or replace function isiyalo_private.isiyalo_email_invitation_start(p_invitation_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.isiyalo_email_settings; target text; member_role text; new_id uuid; key_text text;
begin
 select * into s from public.isiyalo_email_settings where singleton for share;
 if not s.enabled then return null; end if;
 select lower(u.email),m.role into target,member_role from public.isiyalo_team_invitations i
 join auth.users u on u.id=i.user_id and lower(u.email)=i.email
 join public.isiyalo_team_members m on m.user_id=u.id and m.active
 left join public.isiyalo_practitioners p on p.id=m.practitioner_id
 where i.id=p_invitation_id and i.completed_at is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
 and u.created_at>now()-interval '10 minutes'
 and (m.role='admin' or (m.role='practitioner' and p.active));
 if target is null or not coalesce((s.preferences->>member_role)::boolean,false)
 or exists(select 1 from isiyalo_private.email_suppressions where recipient=target) then return null; end if;
 key_text:='isiyalo/invite/'||p_invitation_id::text;
 perform pg_advisory_xact_lock(hashtextextended(key_text,73432));
 if exists(select 1 from public.isiyalo_email_history where idempotency_key=key_text) then return null; end if;
 new_id:=gen_random_uuid();
 insert into public.isiyalo_email_history(id,recipient,category,subject,status,idempotency_key,attempts)
 values(new_id,target,'practitioner_invitation','Your staff login invitation | Isiyalo','sending',key_text,1);
 return jsonb_build_object('id',new_id,'recipient',target,'reply_to',s.reply_to,'idempotency_key',key_text);
end $$;
-- Narrow Auth lookup is required because service_role cannot read auth.users directly.
-- Keep it private, fixed-path and server-only; public wrapper is an invoker.
revoke all on function isiyalo_private.isiyalo_email_invitation_start(uuid) from public,anon,authenticated;
grant execute on function isiyalo_private.isiyalo_email_invitation_start(uuid) to service_role;
create function public.isiyalo_email_invitation_start(p_invitation_id uuid) returns jsonb
language sql security invoker set search_path='' as $$select isiyalo_private.isiyalo_email_invitation_start(p_invitation_id)$$;
revoke all on function public.isiyalo_email_invitation_start(uuid) from public,anon,authenticated;
grant execute on function public.isiyalo_email_invitation_start(uuid) to service_role;
commit;
