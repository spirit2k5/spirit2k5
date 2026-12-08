-- Public calendar disabled at client request. Staff continue via RLS-protected tables.
revoke execute on function public.isiyalo_public_availability(uuid,timestamptz,timestamptz) from public,anon,authenticated;
