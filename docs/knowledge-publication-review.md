# Knowledge Base — Public Release Review (Dec 2026)

Prepared for the thesis panel revision: WUP Agent is now **public-first**. Visitors use it
without an account, and only the **Visitor Information** area (access `public`) is shown on
the public site and used by the public assistant. Restricted information is never read for
visitors: the public assistant uses an anonymous database client, so RLS hides it.

This review lists every existing knowledge source as of 2026-12-15 (read from the live
Supabase project) and what to check before releasing it publicly. **Nothing has been
published or changed in the live database.** Publishing is a manual decision.

## Current state

| Area | Collection | Sources | Published sections |
| --- | --- | --- | --- |
| Visitor Information (public) | General University Information | 12 | 57 |
| Enrolled Student Information (restricted) | Enrolled Student Information | 10 | 47 |

There are no legacy (unclassified) collections, no manual entries outside sources, and no
knowledge notes. 140 retrieval chunks belong to the 22 sources.

## How to publish approved items

Either, per source, in the app (preferred):
Admin › Knowledge Library › Enrolled Student Information › source › **Move** → General
University Information, then confirm making it public.

Or in bulk with SQL (reviewable, reversible):

1. Open `supabase/manual/publish_reviewed_knowledge.sql`, run step 1 (preview).
2. Uncomment only the approved titles in step 2, run it.
3. Undo at any time with `supabase/manual/publish_reviewed_knowledge.rollback.sql` (same titles).

Moving a source changes only its collection and access. Records, sections, chunks, files,
metadata and source references are kept; drafts stay drafts.

## Restricted sources: recommendation per source

All ten come from the **Student Handbook**. Releasing handbook content publicly should be
cleared with the office that owns the handbook (Office of Student Affairs / Registrar), even
where the content itself is general policy.

| Source | Sections | Suggested | Notes |
| --- | --- | --- | --- |
| Grading System and Academic Honors | 5 | Likely public | General policy (grading scale, Dean's List, Latin honors). Frequently asked by applicants and parents. |
| Incomplete Grades and Academic Concerns | 6 | Likely public | General procedure and completion fee. Confirm the fee is current. |
| Attendance, Adding, Dropping, and Changing Subjects | 5 | Likely public | General academic procedure. |
| Examination Permits and Student Clearance | 3 | Likely public | General procedure. |
| School Uniform, Dress Code, and Student Identification | 4 | Likely public | Useful to incoming freshmen. Uniform prices are already public under Tuition Fees. |
| University Facilities and Student Services | 4 | Likely public | Library hours, clinic services, parking, facility rules. |
| Student Organizations and Activities | 6 | Review | Internal procedures for recognized organizations (bulletin posting, activity permits). Mostly relevant to enrolled students. |
| Tuition Balance and Student Financial Concerns | 3 | Review | General policy on balances, withdrawal and refunds. Confirm amounts and percentages with the Accounting Office. |
| Student Accounts and WUP Automate | 2 | Needs authorization | Student-number lookup and WUP Automate password recovery. Account-recovery steps should be confirmed with the office that runs WUP Automate before publishing. |
| Student Conduct and Disciplinary Policies | 9 | Needs authorization | Offense classifications, sanctions, complaint and due-process procedures. Internal disciplinary policy: publish only with the Office of Student Affairs' approval. |

## Public sources: items to double-check

These are already public. The automated scan found contact details that should be confirmed
as official and current (no personal student data was found):

| Source › section | Finding |
| --- | --- |
| University Offices and Personnel › offices, functions and contact information | Office emails and a mobile number. Confirm the number is an official office line, not a personal phone. |
| University Offices and Personnel › designated officials, deans and department heads | Names of university officials. Public by nature, but confirm the list is current for A.Y. 2026–2027. |
| Admission and Application › who to contact | Office email addresses. |
| Campus Life and Student Support › guidance and counseling | Office email address. |
| Document Requests › checking request status | Office email address. |
| General University Information › official contact numbers | Office emails and numbers. |
| Scholarships › office handling scholarships | Office email address. |
| Tuition Fees › official assessment | Office email address. |

## Suggested next steps for the researcher

1. Decide on each restricted source above (with the handbook owner where noted).
2. Publish approved sources (app Move, or the SQL script).
3. Trim or archive information that newcomers and inquirers do not need; focus the public
   knowledge base on frequently asked questions (admission, enrollment, fees, scholarships,
   programs, offices, campus).
4. Re-run the demo questions on the home page after each change.
