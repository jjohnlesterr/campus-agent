-- OPTIONAL, MANUAL. Undo for supabase/manual/publish_reviewed_knowledge.sql.
-- Moves the listed sources from "General University Information" back to "Enrolled Student
-- Information", which makes them restricted again. Their sections, knowledge notes and
-- retrieval chunks follow automatically. Nothing is deleted or rewritten.
--
-- List the SAME titles that were approved and published (uncomment them). Only sources that
-- came from Enrolled Student Information should be listed: the public collection's own
-- sources (Admission, Enrollment, Tuition…) must not be moved.

begin;

create temp table unpublish_sources on commit drop as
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

with moved as (
  select d.id, row_number() over (order by d.title) as n
  from public.documents d
  join unpublish_sources u on u.title = d.title
  where d.collection_id = '2ab43341-83df-46e2-b399-732faad6be6d'
)
update public.documents d
   set collection_id = 'a959030e-4ae3-46f6-85e0-13d8d70a4c2b',
       sort_order = (select coalesce(max(o.sort_order), 0) from public.documents o
                      where o.collection_id = 'a959030e-4ae3-46f6-85e0-13d8d70a4c2b') + moved.n
  from moved
 where d.id = moved.id;

commit;

-- Check: listed sources are restricted again.
select d.title, d.visibility, c.name as collection
from public.documents d
join public.knowledge_collections c on c.id = d.collection_id
where d.collection_id = 'a959030e-4ae3-46f6-85e0-13d8d70a4c2b'
order by d.title;
