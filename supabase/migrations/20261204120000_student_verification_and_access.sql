-- Student verification, conversation pinning and enrolled-student knowledge access.
--
-- 1. conversations.pinned_at: a user's pinned conversations (owner-only via existing RLS;
--    the table-level grants to authenticated already cover the new column).
-- 2. student_verifications: one verification record per user. Users never write it
--    directly: they submit through request_student_verification(), and only admins
--    decide through review_student_verification(). Submitting identifiers never grants
--    access; only an admin's approval does.
-- 3. private.is_verified_student(): true only for the caller's own approved, unexpired
--    verification on an active account. Re-checked on every query, so revoking or
--    expiring a verification removes access immediately.
-- 4. Knowledge access: content marked visibility = 'authenticated' ("Enrolled Student
--    Information") is now readable only by verified students and admins, instead of by
--    every signed-in user. 'public' content is unchanged. The searches (search_knowledge,
--    search_document_chunks, match_document_chunks) are security invoker, so they inherit
--    these policies; document_chunks follows its document through its existing policy.
-- 5. New sources default to restricted until an admin marks them Public. Existing rows
--    keep their visibility; nothing is reclassified or deleted.
--
-- Rollback: supabase/rollbacks/20261204120000_student_verification_and_access.down.sql

-- 1. Pinned conversations ----------------------------------------------------------------

alter table public.conversations add column pinned_at timestamptz;

-- Renaming or pinning organizes a conversation without making it "recent": only activity
-- (a new message, via private.touch_conversation, which sets updated_at itself) or other
-- changes move it up Recent conversations.
create function private.set_conversation_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_at is distinct from old.updated_at then
    new.updated_at := now();
  elsif new.title is distinct from old.title or new.pinned_at is distinct from old.pinned_at then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger set_updated_at on public.conversations;
create trigger set_updated_at before update on public.conversations
  for each row execute function private.set_conversation_updated_at();

-- 2. Student verification ----------------------------------------------------------------

create type public.verification_status as enum ('pending', 'verified', 'rejected', 'revoked');

create table public.student_verifications (
  user_id          uuid primary key references public.profiles (id) on delete cascade,
  -- Stored normalized: school_email lower-case, student_id upper-case.
  school_email     text check (school_email is null or (length(school_email) <= 254 and school_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  student_id       text check (student_id is null or (length(student_id) between 3 and 40 and student_id ~ '^[A-Z0-9-]+$')),
  status           public.verification_status not null default 'pending',
  rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 500),
  submitted_at     timestamptz not null default now(),
  reviewed_at      timestamptz,
  reviewed_by      uuid references public.profiles (id) on delete set null,
  verified_at      timestamptz,
  -- Optional end of the verified period (e.g. the end of the academic year).
  expires_at       timestamptz,
  updated_at       timestamptz not null default now(),
  constraint student_verifications_has_identifier check (school_email is not null or student_id is not null)
);

comment on table public.student_verifications is
  'Manual student verification requests. Written only through request_student_verification() and review_student_verification().';

-- One account per identifier while a request is pending or approved.
create unique index student_verifications_active_school_email
  on public.student_verifications (school_email) where status in ('pending', 'verified') and school_email is not null;
create unique index student_verifications_active_student_id
  on public.student_verifications (student_id) where status in ('pending', 'verified') and student_id is not null;
create index student_verifications_status on public.student_verifications (status, submitted_at desc);

create trigger set_updated_at before update on public.student_verifications
  for each row execute function private.set_updated_at();

alter table public.student_verifications enable row level security;

create policy "Users read own verification; admins read all" on public.student_verifications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- Read-only for API roles: every change goes through the functions below.
revoke all on public.student_verifications from anon, authenticated;
grant select on public.student_verifications to authenticated;

create function private.is_verified_student()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.student_verifications v
    join public.profiles p on p.id = v.user_id
    where v.user_id = (select auth.uid())
      and v.status = 'verified'
      and (v.expires_at is null or v.expires_at > now())
      and p.deactivated_at is null
  );
$$;

revoke all on function private.is_verified_student() from public;
grant execute on function private.is_verified_student() to anon, authenticated;

-- The caller requests (or re-requests) verification of their own account. Validates and
-- normalizes the identifiers, refuses a second pending request, refuses identifiers already
-- claimed by another account, and always lands in 'pending'. Changing the identifiers of a
-- verified account sends it back to 'pending', which removes enrolled-student access until
-- an admin approves again.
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
    school_email = excluded.school_email,
    student_id = excluded.student_id,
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

revoke all on function public.request_student_verification(text, text) from public, anon;
grant execute on function public.request_student_verification(text, text) to authenticated;

-- An admin decides a request: approve or reject a pending one, or revoke an approved one.
-- Records the reviewing admin and timestamps.
create function public.review_student_verification(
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

revoke all on function public.review_student_verification(uuid, public.verification_status, text, timestamptz) from public, anon;
grant execute on function public.review_student_verification(uuid, public.verification_status, text, timestamptz) to authenticated;

-- 4. Enrolled-student knowledge access ------------------------------------------------------

drop policy "Signed-in users read documents" on public.documents;
create policy "Signed-in users read documents" on public.documents
  for select to authenticated
  using (
    (status = 'ready' and (visibility = 'public' or (select private.is_verified_student())))
    or (select private.is_admin())
  );

drop policy "Signed-in users read guidelines" on public.guidelines;
create policy "Signed-in users read guidelines" on public.guidelines
  for select to authenticated
  using (
    (status = 'published' and (visibility = 'public' or (select private.is_verified_student())))
    or (select private.is_admin())
  );

drop policy "Signed-in users read knowledge chunks" on public.knowledge_chunks;
create policy "Signed-in users read knowledge chunks" on public.knowledge_chunks
  for select to authenticated
  using (visibility = 'public' or (select private.is_verified_student()) or (select private.is_admin()));

-- 5. New sources start restricted --------------------------------------------------------

alter table public.documents alter column visibility set default 'authenticated';
