-- Rollback for 20261204140000_verification_enrollment_and_avatars.sql. Not a migration: run it
-- manually (SQL editor) only if the update has to be undone, BEFORE rolling back
-- 20261204120000. It clears profile picture paths and drops the department/program stored
-- on verification requests. Avatar files are not deleted here: remove the 'avatars' bucket
-- objects from the Storage dashboard first if the bucket should go too.

revoke update (avatar_url) on public.profiles from authenticated;
update public.profiles set avatar_url = null where avatar_url is not null;
alter table public.profiles drop constraint profiles_avatar_url_own_path;

drop policy "Users delete own avatar" on storage.objects;
drop policy "Users replace own avatar" on storage.objects;
drop policy "Users upload own avatar" on storage.objects;
drop policy "Users read own avatar; admins read all" on storage.objects;
-- delete from storage.buckets where id = 'avatars';  -- only once the bucket is empty

drop function public.admin_list_users(text, text, uuid, uuid, text, text, integer, integer);

-- Restore the previous request function (identifiers only) and review function (reason optional).
drop function public.request_student_verification(text, text, uuid, uuid);

create function public.request_student_verification(p_school_email text, p_student_id text)
returns public.student_verifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  email text := nullif(lower(btrim(p_school_email)), '');
  sid text := nullif(upper(btrim(p_student_id)), '');
  current_row public.student_verifications;
  result public.student_verifications;
begin
  if uid is null then
    raise exception 'Sign in to request student verification.' using errcode = '28000';
  end if;
  if exists (select 1 from public.profiles where id = uid and deactivated_at is not null) then
    raise exception 'This account is deactivated.' using errcode = '42501';
  end if;
  if email is null and sid is null then
    raise exception 'Enter your school email or your student ID.' using errcode = '22023';
  end if;
  if email is not null and (length(email) > 254 or email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Enter a valid school email address.' using errcode = '22023';
  end if;
  if sid is not null and (length(sid) not between 3 and 40 or sid !~ '^[A-Z0-9-]+$') then
    raise exception 'Enter your student ID using letters, numbers and dashes only.' using errcode = '22023';
  end if;
  select * into current_row from public.student_verifications where user_id = uid for update;
  if found and current_row.status = 'pending' then
    raise exception 'Your verification request is already pending review.' using errcode = 'P0001';
  end if;
  if found and current_row.status = 'verified'
     and current_row.school_email is not distinct from email and current_row.student_id is not distinct from sid then
    raise exception 'Your account is already verified with these details.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.student_verifications v
    where v.user_id <> uid and v.status in ('pending', 'verified')
      and ((email is not null and v.school_email = email) or (sid is not null and v.student_id = sid))
  ) then
    raise exception 'These details are already linked to another account. Contact the university if this is a mistake.' using errcode = '23505';
  end if;
  insert into public.student_verifications (user_id, school_email, student_id, status, submitted_at)
  values (uid, email, sid, 'pending', now())
  on conflict (user_id) do update set
    school_email = excluded.school_email, student_id = excluded.student_id, status = 'pending',
    rejection_reason = null, submitted_at = now(), reviewed_at = null, reviewed_by = null,
    verified_at = null, expires_at = null
  returning * into result;
  return result;
end;
$$;

revoke all on function public.request_student_verification(text, text) from public, anon;
grant execute on function public.request_student_verification(text, text) to authenticated;

alter table public.student_verifications drop column program_id, drop column department_id;
-- review_student_verification keeps the required-reason check; it is harmless after rollback
-- and is dropped by the 20261204120000 rollback if that is run too.
