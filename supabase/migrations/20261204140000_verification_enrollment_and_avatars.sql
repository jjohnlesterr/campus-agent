-- Follow-up to 20261204120000_student_verification_and_access.sql (apply that one first).
--
-- 1. Enrollment details on verification requests: the department and program a user asks
--    to be verified for are stored on the verification record itself, separate from the
--    self-selected Department / Program on their profile. Changing the profile never
--    changes a verified record; submitting different details sends it back to 'pending'.
-- 2. request_student_verification() now requires a department and one of its programs.
--    The two-argument version is dropped so a request without them is impossible.
-- 3. review_student_verification() now requires a reason to reject or revoke.
-- 4. admin_list_users(): search, filters and pagination for Admin › Users. Security
--    invoker (RLS still applies) and refused for non-admins. Student identifiers are
--    returned only in the verification views, never in the general user list.
-- 5. Profile pictures: a private 'avatars' bucket. Users write only inside their own
--    folder (<user id>/...); users read their own, admins read all. profiles.avatar_url
--    (an existing, unused column) holds the storage path and may only point into the
--    owner's own folder.
--
-- Additive: no existing rows are changed or deleted.
-- Rollback: supabase/rollbacks/20261204140000_verification_enrollment_and_avatars.down.sql

-- 1. Enrollment details -------------------------------------------------------------------

alter table public.student_verifications
  add column department_id uuid references public.departments (id) on delete set null,
  add column program_id    uuid references public.programs (id) on delete set null;

comment on column public.student_verifications.department_id is
  'Department submitted for verification. Independent of profiles.intended_department_id.';
comment on column public.student_verifications.program_id is
  'Program submitted for verification. Independent of profiles.intended_program_id.';

-- 2. Requests require a department and program -------------------------------------------

drop function public.request_student_verification(text, text);

create function public.request_student_verification(
  p_school_email  text,
  p_student_id    text,
  p_department_id uuid,
  p_program_id    uuid
)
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
  if p_department_id is null or p_program_id is null then
    raise exception 'Choose your department and program.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.departments where id = p_department_id and is_published) then
    raise exception 'Choose a department from the list.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.programs where id = p_program_id and department_id = p_department_id) then
    raise exception 'Choose a program offered by the selected department.' using errcode = '22023';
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
     and current_row.school_email is not distinct from email
     and current_row.student_id is not distinct from sid
     and current_row.department_id is not distinct from p_department_id
     and current_row.program_id is not distinct from p_program_id then
    raise exception 'Your account is already verified with these details.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.student_verifications v
    where v.user_id <> uid and v.status in ('pending', 'verified')
      and ((email is not null and v.school_email = email) or (sid is not null and v.student_id = sid))
  ) then
    raise exception 'These details are already linked to another account. Contact the university if this is a mistake.' using errcode = '23505';
  end if;

  insert into public.student_verifications (user_id, school_email, student_id, department_id, program_id, status, submitted_at)
  values (uid, email, sid, p_department_id, p_program_id, 'pending', now())
  on conflict (user_id) do update set
    school_email = excluded.school_email,
    student_id = excluded.student_id,
    department_id = excluded.department_id,
    program_id = excluded.program_id,
    status = 'pending',
    rejection_reason = null,
    submitted_at = now(),
    reviewed_at = null,
    reviewed_by = null,
    verified_at = null,
    expires_at = null
  returning * into result;
  return result;
end;
$$;

revoke all on function public.request_student_verification(text, text, uuid, uuid) from public, anon;
grant execute on function public.request_student_verification(text, text, uuid, uuid) to authenticated;

-- 3. Reasons are required to reject or revoke --------------------------------------------

create or replace function public.review_student_verification(
  p_user_id uuid,
  p_decision public.verification_status,
  p_reason text default null,
  p_expires_at timestamptz default null
)
returns public.student_verifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_row public.student_verifications;
  result public.student_verifications;
  reason text := nullif(btrim(p_reason), '');
begin
  if not (select private.is_admin()) then
    raise exception 'Only administrators can review student verification.' using errcode = '42501';
  end if;
  if reason is not null and length(reason) > 500 then
    raise exception 'Keep the reason under 500 characters.' using errcode = '22023';
  end if;
  if p_decision in ('rejected', 'revoked') and reason is null then
    raise exception 'Enter a reason.' using errcode = '22023';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'The verification end date must be in the future.' using errcode = '22023';
  end if;

  select * into current_row from public.student_verifications where user_id = p_user_id for update;
  if not found then
    raise exception 'This user has not requested verification.' using errcode = 'P0002';
  end if;

  if p_decision = 'verified' and current_row.status = 'pending' then
    update public.student_verifications set
      status = 'verified', rejection_reason = null, reviewed_at = now(), reviewed_by = auth.uid(),
      verified_at = now(), expires_at = p_expires_at
    where user_id = p_user_id returning * into result;
  elsif p_decision = 'rejected' and current_row.status = 'pending' then
    update public.student_verifications set
      status = 'rejected', rejection_reason = reason, reviewed_at = now(), reviewed_by = auth.uid(),
      verified_at = null, expires_at = null
    where user_id = p_user_id returning * into result;
  elsif p_decision = 'revoked' and current_row.status = 'verified' then
    update public.student_verifications set
      status = 'revoked', rejection_reason = reason, reviewed_at = now(), reviewed_by = auth.uid(),
      expires_at = null
    where user_id = p_user_id returning * into result;
  else
    raise exception 'This request can no longer be % (it is %).', p_decision, current_row.status using errcode = 'P0001';
  end if;
  return result;
end;
$$;

-- 4. Admin › Users listing -----------------------------------------------------------------
--
-- p_view: 'all' (every regular account), 'requests' (every verification request, pending
-- first) or 'verified' (approved students). Department / program filter the profile's
-- self-selected values in 'all' and the submitted values in the verification views.
-- p_account_status: 'active' | 'invited' | 'deactivated'. p_verification_status: 'none' |
-- 'pending' | 'verified' | 'rejected' | 'revoked'. total_count is the filtered total.

create function public.admin_list_users(
  p_view text default 'all',
  p_search text default null,
  p_department_id uuid default null,
  p_program_id uuid default null,
  p_account_status text default null,
  p_verification_status text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  full_name text,
  email text,
  avatar_url text,
  account_status text,
  created_at timestamptz,
  department_name text,
  program_name text,
  verification_status text,
  verification_expires_at timestamptz,
  school_email text,
  student_id text,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  verified_at timestamptz,
  rejection_reason text,
  reviewer_name text,
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  q text := nullif(lower(btrim(p_search)), '');
begin
  if not (select private.is_admin()) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_view not in ('all', 'requests', 'verified') then
    raise exception 'Unknown view.' using errcode = '22023';
  end if;

  return query
  with listed as (
    select
      p.id,
      p.full_name,
      p.email,
      p.avatar_url,
      case when p.deactivated_at is not null then 'deactivated' when p.must_change_password then 'invited' else 'active' end as account_status,
      p.created_at,
      -- Profile department/program in 'all'; the submitted ones in the verification views.
      case when p_view = 'all' then coalesce(p.intended_department_id, p.department_id) else v.department_id end as dept_id,
      case when p_view = 'all' then coalesce(p.intended_program_id, p.program_id) else v.program_id end as prog_id,
      coalesce(v.status::text, 'none') as verification_status,
      v.expires_at,
      v.school_email,
      v.student_id,
      v.submitted_at,
      v.reviewed_at,
      v.verified_at,
      v.rejection_reason,
      v.reviewed_by
    from public.profiles p
    left join public.student_verifications v on v.user_id = p.id
    where p.role = 'user'
      and (p_view = 'all' or v.user_id is not null)
      and (p_view <> 'verified' or v.status = 'verified')
  )
  select
    r.id,
    r.full_name,
    r.email,
    r.avatar_url,
    r.account_status,
    r.created_at,
    d.name,
    pr.name,
    r.verification_status,
    r.expires_at,
    case when p_view = 'all' then null else r.school_email end,
    case when p_view = 'all' then null else r.student_id end,
    r.submitted_at,
    r.reviewed_at,
    r.verified_at,
    r.rejection_reason,
    rv.full_name,
    count(*) over ()
  from listed r
  left join public.departments d on d.id = r.dept_id
  left join public.programs pr on pr.id = r.prog_id
  left join public.profiles rv on rv.id = r.reviewed_by
  where (p_department_id is null or r.dept_id = p_department_id)
    and (p_program_id is null or r.prog_id = p_program_id)
    and (p_account_status is null or r.account_status = p_account_status)
    and (p_verification_status is null or r.verification_status = p_verification_status)
    and (
      q is null
      or position(q in lower(coalesce(r.full_name, ''))) > 0
      or position(q in lower(coalesce(r.email, ''))) > 0
      or (p_view <> 'all' and position(q in lower(coalesce(r.school_email, ''))) > 0)
      or (p_view <> 'all' and position(q in lower(coalesce(r.student_id, ''))) > 0)
    )
  order by
    case when p_view = 'requests' and r.verification_status = 'pending' then 0 else 1 end,
    case when p_view = 'all' then r.created_at when p_view = 'verified' then r.verified_at else r.submitted_at end desc nulls last,
    r.id
  limit greatest(1, least(coalesce(p_limit, 25), 100))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

revoke all on function public.admin_list_users(text, text, uuid, uuid, text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, text, uuid, uuid, text, text, integer, integer) to authenticated;

-- 5. Profile pictures ----------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/webp'])
on conflict (id) do nothing;

-- Objects are named <user id>/<random id>.webp: the folder is the owner.
create policy "Users read own avatar; admins read all" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (split_part(name, '/', 1) = (select auth.uid())::text or (select private.is_admin())));

create policy "Users upload own avatar" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid())::text);

create policy "Users replace own avatar" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid())::text);

create policy "Users delete own avatar" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid())::text);

-- avatar_url is a storage path in the owner's own folder, never a URL or someone else's file.
alter table public.profiles
  add constraint profiles_avatar_url_own_path
  check (avatar_url is null or avatar_url ~ ('^' || id::text || '/[a-f0-9-]{36}\.webp$'));

grant update (avatar_url) on public.profiles to authenticated;
