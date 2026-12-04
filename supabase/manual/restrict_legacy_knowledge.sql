-- OPTIONAL, MANUAL corrective SQL. Not a migration: it is never applied automatically.
-- Run it in the Supabase SQL Editor only after reviewing the preview below.
--
-- Purpose: the legacy "Student Handbook" and "CECT Agent — Frequently Asked Questions"
-- collections were uploaded before access classification and are currently Public, so
-- guests and unverified users can read and retrieve them. This restricts them to verified
-- enrolled students and administrators until they are reviewed and replaced. It keeps every
-- record, file, section and chunk, and keeps both collections in the Legacy knowledge view
-- (it does not assign them to a knowledge area). The legacy "Academic Calendar" collection
-- is left unchanged (calendar information is public and is served by Admin › Academic Year).
--
-- Undo (makes them Public again): run the same updates with 'public' instead of
-- 'authenticated'.

-- 1. Preview: what will change.
select c.name as collection, d.title as source, d.visibility as source_access,
       count(g.id) filter (where g.status = 'published') as published_sections
from public.knowledge_collections c
join public.documents d on d.collection_id = c.id
left join public.guidelines g on g.source_document_id = d.id
where c.id in ('b17d2119-8f4b-4143-a804-10079d325720',   -- Student Handbook
               '956f6b07-8257-418a-8e9d-1565535b35fb')   -- CECT Agent — Frequently Asked Questions
group by c.name, d.title, d.visibility
order by c.name, d.title;

-- 2. Restrict (one transaction).
begin;

update public.documents
   set visibility = 'authenticated'
 where collection_id in ('b17d2119-8f4b-4143-a804-10079d325720', '956f6b07-8257-418a-8e9d-1565535b35fb')
   and visibility <> 'authenticated';

-- Sections, knowledge notes and chunks follow their source (the knowledge-areas migration
-- also does this automatically; repeated here so the result is the same either way).
update public.guidelines g
   set visibility = 'authenticated'
  from public.documents d
 where g.source_document_id = d.id
   and d.collection_id in ('b17d2119-8f4b-4143-a804-10079d325720', '956f6b07-8257-418a-8e9d-1565535b35fb')
   and g.visibility <> 'authenticated';

update public.knowledge_notes n
   set visibility = 'authenticated'
  from public.documents d
 where n.source_document_id = d.id
   and d.collection_id in ('b17d2119-8f4b-4143-a804-10079d325720', '956f6b07-8257-418a-8e9d-1565535b35fb')
   and n.visibility <> 'authenticated';

update public.knowledge_chunks k
   set visibility = 'authenticated'
  from public.documents d
 where k.source_document_id = d.id
   and d.collection_id in ('b17d2119-8f4b-4143-a804-10079d325720', '956f6b07-8257-418a-8e9d-1565535b35fb')
   and k.visibility <> 'authenticated';

commit;

-- 3. Check: should return 0 public rows for these collections.
select count(*) as still_public
from public.guidelines g
join public.documents d on d.id = g.source_document_id
where d.collection_id in ('b17d2119-8f4b-4143-a804-10079d325720', '956f6b07-8257-418a-8e9d-1565535b35fb')
  and (g.visibility = 'public' or d.visibility = 'public');
