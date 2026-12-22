-- Lets someone delete their own account, and everything in it.
--
-- Rows go with the account (they reference it with "on delete cascade"). Photo
-- files don't, so the app removes those first and this checks that it has.
create function public.delete_account() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in';
  end if;
  if exists (
    select 1 from storage.objects
    where bucket_id = 'photos' and name like me::text || '/%'
  ) then
    raise exception 'Remove the photos first';
  end if;
  delete from auth.users where id = me;
end;
$$;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
