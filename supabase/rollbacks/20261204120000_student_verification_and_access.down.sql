-- Rollback for 20261204120000_student_verification_and_access.sql. Not a migration: run it
-- manually (SQL editor) only if the update has to be undone. It restores the previous read
-- policies (every signed-in user reads 'authenticated' content again) and the 'public'
-- default for new sources, and DROPS the verification records and conversation pins.
drop policy "Signed-in users read knowledge chunks" on public.knowledge_chunks;
create policy "Signed-in users read knowledge chunks" on public.knowledge_chunks
  for select to authenticated using (true);

drop policy "Signed-in users read guidelines" on public.guidelines;
create policy "Signed-in users read guidelines" on public.guidelines
  for select to authenticated using ((status = 'published') or (select private.is_admin()));

drop policy "Signed-in users read documents" on public.documents;
create policy "Signed-in users read documents" on public.documents
  for select to authenticated using ((status = 'ready') or (select private.is_admin()));

alter table public.documents alter column visibility set default 'public';

drop function public.review_student_verification(uuid, public.verification_status, text, timestamptz);
drop function public.request_student_verification(text, text);
drop function private.is_verified_student();
drop table public.student_verifications;
drop type public.verification_status;

drop trigger set_updated_at on public.conversations;
create trigger set_updated_at before update on public.conversations
  for each row execute function private.set_updated_at();
drop function private.set_conversation_updated_at();
alter table public.conversations drop column pinned_at;
