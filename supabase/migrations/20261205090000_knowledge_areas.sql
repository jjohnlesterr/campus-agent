-- Knowledge areas: every new collection belongs to exactly one access area, and its sources,
-- sections and retrieval chunks inherit that area's access classification.
--
--   access_area = 'public'        → Visitor Information (guests, visitors, every signed-in user)
--   access_area = 'authenticated' → Enrolled Student Information (verified students, admins)
--   access_area is null           → legacy collection, not yet reviewed (admins only manage it)
--
-- The area reuses public.content_visibility, so the existing read policies (documents,
-- guidelines, knowledge_chunks; document_chunks follow their document) and the security
-- invoker searches enforce it unchanged. Triggers keep visibility in step with the area:
--
-- 1. A new collection must name its area; a classified collection cannot become legacy again.
-- 2. A source in a classified collection always has the area's visibility. Changing it
--    directly is refused; it changes only with the collection's area or by moving the source.
-- 3. Source sections always have their source's visibility; manual entries in a classified
--    collection have the area's. Knowledge notes and their chunks follow their source.
-- 4. Restricted content can enter Visitor Information only through move_knowledge_item() or
--    set_knowledge_collection_area() called with p_confirm_public = true (admin only).
--
-- Existing records are preserved: legacy collections stay unclassified (null), and no
-- existing visibility is changed. Nothing is deleted.
--
-- Rollback: supabase/rollbacks/20261205090000_knowledge_areas.down.sql

alter table public.knowledge_collections add column access_area public.content_visibility;

comment on column public.knowledge_collections.access_area is
  'Knowledge area: public = Visitor Information, authenticated = Enrolled Student Information, null = legacy (unreviewed).';

create index knowledge_collections_access_area on public.knowledge_collections (access_area);

-- True only inside move_knowledge_item() / set_knowledge_collection_area() called with
-- p_confirm_public = true (the setting is transaction-local).
create function private.public_reclassification_confirmed()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('wupagent.confirm_public', true), '') = 'on';
$$;

revoke all on function private.public_reclassification_confirmed() from public;
grant execute on function private.public_reclassification_confirmed() to authenticated;

-- 1. Collections ----------------------------------------------------------------------------

create function private.enforce_collection_area()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.access_area is null then
      raise exception 'Choose the knowledge area for this collection.' using errcode = '23502';
    end if;
    return new;
  end if;
  if old.access_area is not null and new.access_area is null then
    raise exception 'A collection cannot be removed from its knowledge area.' using errcode = 'P0001';
  end if;
  if new.access_area = 'public' and old.access_area is distinct from 'public'
     and not private.public_reclassification_confirmed() then
    raise exception 'Moving a collection into Visitor Information must be confirmed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger enforce_area before insert or update of access_area on public.knowledge_collections
  for each row execute function private.enforce_collection_area();

-- A collection's sources and manual entries follow a change of its area. Security definer
-- so the cascade is complete regardless of the caller's read policies; only admins can
-- update collections in the first place.
create function private.cascade_collection_area()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.access_area is not null and new.access_area is distinct from old.access_area then
    update public.documents set visibility = new.access_area
     where collection_id = new.id and visibility is distinct from new.access_area;
    update public.guidelines set visibility = new.access_area
     where collection_id = new.id and source_document_id is null and visibility is distinct from new.access_area;
  end if;
  return null;
end;
$$;

create trigger cascade_area after update of access_area on public.knowledge_collections
  for each row execute function private.cascade_collection_area();

-- 2. Sources ----------------------------------------------------------------------------------

create function private.enforce_source_area()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  area public.content_visibility;
begin
  if new.collection_id is null then
    return new;
  end if;
  select c.access_area into area from public.knowledge_collections c where c.id = new.collection_id;
  if area is null then
    return new; -- legacy collection: unchanged behavior
  end if;
  if tg_op = 'UPDATE' then
    if new.collection_id is not distinct from old.collection_id
       and new.visibility is distinct from old.visibility and new.visibility <> area then
      raise exception 'This source''s access is set by its knowledge area.' using errcode = 'P0001';
    end if;
    if area = 'public' and old.visibility = 'authenticated' and not private.public_reclassification_confirmed() then
      raise exception 'Moving restricted information into Visitor Information must be confirmed.' using errcode = '42501';
    end if;
  end if;
  new.visibility := area;
  return new;
end;
$$;

create trigger enforce_area before insert or update of collection_id, visibility on public.documents
  for each row execute function private.enforce_source_area();

-- Sections, knowledge notes and their retrieval chunks follow their source.
create function private.cascade_source_visibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility is distinct from old.visibility then
    update public.guidelines set visibility = new.visibility
     where source_document_id = new.id and visibility is distinct from new.visibility;
    update public.knowledge_notes set visibility = new.visibility
     where source_document_id = new.id and visibility is distinct from new.visibility;
    update public.knowledge_chunks set visibility = new.visibility
     where source_document_id = new.id and visibility is distinct from new.visibility;
  end if;
  return null;
end;
$$;

-- Any update (a move changes visibility without naming it), only when visibility changed.
create trigger cascade_visibility after update on public.documents
  for each row when (old.visibility is distinct from new.visibility)
  execute function private.cascade_source_visibility();

-- 3. Sections -------------------------------------------------------------------------------

create function private.enforce_section_area()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  inherited public.content_visibility;
begin
  if new.source_document_id is not null then
    -- A source's section always has its source's access.
    select d.visibility into inherited from public.documents d where d.id = new.source_document_id;
    if inherited is not null then
      new.visibility := inherited;
    end if;
    return new;
  end if;
  if new.collection_id is null then
    return new;
  end if;
  select c.access_area into inherited from public.knowledge_collections c where c.id = new.collection_id;
  if inherited is null then
    return new; -- legacy collection: unchanged behavior
  end if;
  if tg_op = 'UPDATE' then
    if new.collection_id is not distinct from old.collection_id
       and new.visibility is distinct from old.visibility and new.visibility <> inherited then
      raise exception 'This entry''s access is set by its knowledge area.' using errcode = 'P0001';
    end if;
    if inherited = 'public' and old.visibility = 'authenticated' and not private.public_reclassification_confirmed() then
      raise exception 'Moving restricted information into Visitor Information must be confirmed.' using errcode = '42501';
    end if;
  end if;
  new.visibility := inherited;
  return new;
end;
$$;

create trigger enforce_area before insert or update of source_document_id, collection_id, visibility on public.guidelines
  for each row execute function private.enforce_section_area();

-- 4. Confirmed actions --------------------------------------------------------------------

-- Moves an uploaded source (p_kind = 'source') or a manual entry ('manual') into another
-- collection. Moving restricted content into Visitor Information needs p_confirm_public.
-- Security invoker: the admin-only write policies apply as well.
create function public.move_knowledge_item(p_kind text, p_id uuid, p_collection_id uuid, p_confirm_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  moved uuid;
begin
  if not (select private.is_admin()) then
    raise exception 'Only administrators can organize the Knowledge Library.' using errcode = '42501';
  end if;
  if p_collection_id is not null and not exists (select 1 from public.knowledge_collections where id = p_collection_id) then
    raise exception 'That collection no longer exists. Refresh the page and try again.' using errcode = '23503';
  end if;
  if p_confirm_public then
    perform set_config('wupagent.confirm_public', 'on', true);
  end if;

  if p_kind = 'source' then
    update public.documents d set
      collection_id = p_collection_id,
      -- A moved source goes to the end of its new collection.
      sort_order = (
        select greatest(count(*), coalesce(max(o.sort_order), 0)) + 1
        from public.documents o
        where o.collection_id is not distinct from p_collection_id and o.document_type <> 'campus_map' and o.id <> d.id
      )
    where d.id = p_id and d.document_type <> 'campus_map'
    returning d.id into moved;
  elsif p_kind = 'manual' then
    update public.guidelines g set collection_id = p_collection_id
    where g.id = p_id and g.source_document_id is null
    returning g.id into moved;
  else
    raise exception 'Unknown item type.' using errcode = '22023';
  end if;

  perform set_config('wupagent.confirm_public', '', true);
  if moved is null then
    raise exception 'The item could not be found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.move_knowledge_item(text, uuid, uuid, boolean) from public, anon;
grant execute on function public.move_knowledge_item(text, uuid, uuid, boolean) to authenticated;

-- Assigns a collection (typically a legacy one) to a knowledge area; its sources, sections
-- and chunks follow. Making it Visitor Information needs p_confirm_public.
create function public.set_knowledge_collection_area(p_collection_id uuid, p_area public.content_visibility, p_confirm_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  updated integer;
begin
  if not (select private.is_admin()) then
    raise exception 'Only administrators can organize the Knowledge Library.' using errcode = '42501';
  end if;
  if p_area is null then
    raise exception 'Choose a knowledge area.' using errcode = '22023';
  end if;
  if p_confirm_public then
    perform set_config('wupagent.confirm_public', 'on', true);
  end if;
  update public.knowledge_collections set access_area = p_area where id = p_collection_id;
  get diagnostics updated = row_count;
  perform set_config('wupagent.confirm_public', '', true);
  if updated = 0 then
    raise exception 'The collection could not be found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.set_knowledge_collection_area(uuid, public.content_visibility, boolean) from public, anon;
grant execute on function public.set_knowledge_collection_area(uuid, public.content_visibility, boolean) to authenticated;
