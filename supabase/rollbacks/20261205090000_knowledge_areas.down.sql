-- Rollback for 20261205090000_knowledge_areas.sql.
-- Removes the knowledge areas and their triggers and functions. Visibility values already
-- stored on sources, sections and chunks are kept as they are (nothing is reclassified).

drop function if exists public.set_knowledge_collection_area(uuid, public.content_visibility, boolean);
drop function if exists public.move_knowledge_item(text, uuid, uuid, boolean);

drop trigger if exists enforce_area on public.guidelines;
drop function if exists private.enforce_section_area();

drop trigger if exists cascade_visibility on public.documents;
drop function if exists private.cascade_source_visibility();
drop trigger if exists enforce_area on public.documents;
drop function if exists private.enforce_source_area();

drop trigger if exists cascade_area on public.knowledge_collections;
drop function if exists private.cascade_collection_area();
drop trigger if exists enforce_area on public.knowledge_collections;
drop function if exists private.enforce_collection_area();

drop function if exists private.public_reclassification_confirmed();

drop index if exists public.knowledge_collections_access_area;
alter table public.knowledge_collections drop column if exists access_area;
