-- OPTIONAL, MANUAL, REVIEWABLE. Not a migration: it is never applied automatically.
-- Run it in the Supabase SQL Editor only after the researcher (and, where noted, the
-- responsible university office) has approved each source for public release.
-- Review notes for every source: docs/knowledge-publication-review.md
-- Undo: supabase/manual/publish_reviewed_knowledge.rollback.sql (same approved list).
--
-- Purpose (thesis panel revision, Dec 2026): WUP Agent is now public-first, so only the
-- "Visitor Information" area is shown to visitors and used by the public assistant. This
-- publishes APPROVED sources from "Enrolled Student Information" by moving them into the
-- public collection "General University Information". Their sections, knowledge notes and
-- retrieval chunks follow automatically (20261205090000_knowledge_areas.sql triggers).
--
-- Safe by design:
--   * Nothing is published unless its exact title is listed (uncommented) in step 2.
--   * Nothing is deleted, rewritten or renamed: records, files, sections, chunks, metadata,
--     source references and status stay as they are. Only the collection (and therefore the
--     access classification) of the approved sources changes.
--   * Drafts stay drafts: moving a source does not publish unpublished sections.
--   * Reversible with the rollback script.
--
-- Alternative without SQL: Admin › Knowledge Library › Enrolled Student Information › a
-- source › Move → General University Information (confirm "make public"). Same effect.

-- Collections (live project, verified 2026-12-15):
--   a959030e-4ae3-46f6-85e0-13d8d70a4c2b  Enrolled Student Information (access_area = authenticated)
--   2ab43341-83df-46e2-b399-732faad6be6d  General University Information (access_area = public)

-- 1. Preview: every restricted source, its sections and how many are Published. -------------
select d.title as source, d.visibility as access, d.status,
       count(g.id) as sections,
       count(g.id) filter (where g.status = 'published') as published_sections
from public.documents d
left join public.guidelines g on g.source_document_id = d.id
where d.collection_id = 'a959030e-4ae3-46f6-85e0-13d8d70a4c2b'
group by d.id, d.title, d.visibility, d.status
order by d.title;

-- 2. Publish the approved sources (one transaction). -----------------------------------------
-- Uncomment ONLY the approved titles (remove the leading "--"). Keep each line's trailing
-- comma, and keep the final null. With nothing uncommented this changes nothing.
begin;

create temp table approved_sources on commit drop as
select title from unnest(array[
  -- 'Attendance, Adding, Dropping, and Changing Subjects',
  -- 'Examination Permits and Student Clearance',
  -- 'Grading System and Academic Honors',
  -- 'Incomplete Grades and Academic Concerns',
  -- 'School Uniform, Dress Code, and Student Identification',
  -- 'Student Accounts and WUP Automate',
  -- 'Student Conduct and Disciplinary Policies',
  -- 'Student Organizations and Activities',
  -- 'Tuition Balance and Student Financial Concerns',
  -- 'University Facilities and Student Services',
  null
]::text[]) as title
where title is not null;

-- Moving restricted content into Visitor Information must be confirmed (transaction-local).
select set_config('wupagent.confirm_public', 'on', true);

with moved as (
  select d.id, row_number() over (order by d.title) as n
  from public.documents d
  join approved_sources a on a.title = d.title
  where d.collection_id = 'a959030e-4ae3-46f6-85e0-13d8d70a4c2b'
    and d.visibility = 'authenticated'
)
update public.documents d
   set collection_id = '2ab43341-83df-46e2-b399-732faad6be6d',
       -- Moved sources go to the end of the public collection, in title order.
       sort_order = (select coalesce(max(o.sort_order), 0) from public.documents o
                      where o.collection_id = '2ab43341-83df-46e2-b399-732faad6be6d') + moved.n
  from moved
 where d.id = moved.id;

select set_config('wupagent.confirm_public', '', true);

commit;

-- 3. Check: the approved sources and their sections are now public. --------------------------
select d.title as source, d.visibility as source_access,
       count(g.id) filter (where g.visibility = 'public') as public_sections,
       count(g.id) filter (where g.visibility <> 'public') as restricted_sections
from public.documents d
left join public.guidelines g on g.source_document_id = d.id
where d.collection_id = '2ab43341-83df-46e2-b399-732faad6be6d'
group by d.title, d.visibility
order by d.title;
