-- Additive: existing announcements and Knowledge Library sources are preserved.
create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (label ~ '^20[0-9]{2}-20[0-9]{2}$'),
  active boolean not null default false,
  archived boolean not null default false,
  published boolean not null default false,
  content text not null default '',
  revision integer not null default 0,
  indexed_chunks integer not null default 0,
  embedded_chunks integer not null default 0,
  image_path text,
  image_updated_at timestamptz,
  updated_at timestamptz not null default now(),
  check (not (active and archived))
);
create unique index academic_year_one_active on public.academic_years(active) where active;
create table public.academic_calendar_chunks (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  content text not null,
  section text not null,
  embedding extensions.vector(1536),
  search_vector tsvector generated always as (to_tsvector('english', content)) stored
);
create index academic_calendar_search on public.academic_calendar_chunks using gin(search_vector);
alter table public.academic_years enable row level security;
alter table public.academic_calendar_chunks enable row level security;
create policy "Read published academic years" on public.academic_years for select to anon, authenticated
  using (published or (select private.is_admin()));
create policy "Admins manage academic years" on public.academic_years for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Read published calendar chunks" on public.academic_calendar_chunks for select to anon, authenticated
  using (exists(select 1 from public.academic_years y where y.id = academic_year_id and y.published));
create policy "Admins manage calendar chunks" on public.academic_calendar_chunks for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select on public.academic_years, public.academic_calendar_chunks to anon, authenticated;
grant insert, update, delete on public.academic_years, public.academic_calendar_chunks to authenticated;
-- Reuse private documents storage. Only a published year's exact image is readable.
create policy "Read published academic calendar images" on storage.objects for select to anon, authenticated
  using (bucket_id = 'documents' and exists (select 1 from public.academic_years y where y.published and y.image_path = name));

-- Optimistic revision checks and row locking make text/index replacement atomic.
create function public.save_academic_calendar(year_id uuid, expected_revision integer, original_text text, publish boolean, chunks jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  perform 1 from public.academic_years where id = year_id and revision = expected_revision for update;
  if not found then raise exception 'Calendar changed. Refresh before saving.'; end if;
  if publish and (length(trim(original_text)) = 0 or jsonb_array_length(chunks) = 0) then raise exception 'Calendar text is required'; end if;
  delete from public.academic_calendar_chunks where academic_year_id = year_id;
  if publish then
    insert into public.academic_calendar_chunks(academic_year_id, content, section, embedding)
    select year_id, c->>'content', c->>'section', (c->>'embedding')::extensions.vector
    from jsonb_array_elements(chunks) c;
  end if;
  update public.academic_years set content = original_text, published = publish,
    revision = revision + 1, updated_at = now(),
    indexed_chunks = case when publish then jsonb_array_length(chunks) else 0 end,
    embedded_chunks = case when publish then (select count(*) from jsonb_array_elements(chunks) c where c->>'embedding' is not null) else 0 end
  where id = year_id;
end; $$;
create function public.set_active_academic_year(year_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  -- Serialize switches, including two administrators selecting different years.
  perform pg_advisory_xact_lock(20261130);
  if not exists(select 1 from public.academic_years where id = year_id and not archived) then raise exception 'Choose an unarchived academic year'; end if;
  update public.academic_years set active = false where active;
  update public.academic_years set active = true where id = year_id;
end; $$;
create function public.search_academic_calendar(query_text text, requested_year text default null, query_vector extensions.vector(1536) default null)
returns table(chunk_id uuid, label text, section text, content text, rank real)
language sql stable security invoker set search_path = '' as $$
  with q as (select to_tsquery('english', array_to_string(tsvector_to_array(to_tsvector('english', coalesce(query_text,''))), ' | ')) as terms)
  select c.id, y.label, c.section, c.content,
    (ts_rank_cd(c.search_vector,q.terms) + case when query_vector is not null and c.embedding is not null then greatest(0, 1 - (c.embedding operator(extensions.<=>) query_vector)) else 0 end)::real as rank
  from public.academic_calendar_chunks c join public.academic_years y on y.id = c.academic_year_id cross join q
  where y.published and (case when requested_year is null then y.active and not y.archived
    when requested_year = 'previous' then y.label = (select (split_part(a.label,'-',1)::integer-1)::text || '-' || (split_part(a.label,'-',2)::integer-1)::text from public.academic_years a where a.active)
    else y.label = requested_year or (length(requested_year) = 4 and y.label like requested_year || '-%') end)
    and (c.search_vector @@ q.terms or (query_vector is not null and c.embedding is not null and 1 - (c.embedding operator(extensions.<=>) query_vector) > 0.3))
  order by rank desc, c.id limit 12;
$$;
revoke all on function public.save_academic_calendar(uuid,integer,text,boolean,jsonb), public.set_active_academic_year(uuid) from public, anon;
grant execute on function public.save_academic_calendar(uuid,integer,text,boolean,jsonb), public.set_active_academic_year(uuid) to authenticated;
revoke all on function public.search_academic_calendar(text,text,extensions.vector) from public;
grant execute on function public.search_academic_calendar(text,text,extensions.vector) to anon, authenticated;

-- A deliberate, verified handover. Originals remain in the Library and Storage.
alter table public.knowledge_collections add column calendar_retrieval_retired boolean not null default false;
create function private.calendar_collection_retired(collection_uuid uuid, document_uuid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.knowledge_collections c
    where c.calendar_retrieval_retired and (c.id = collection_uuid or c.id = (select d.collection_id from public.documents d where d.id = document_uuid)));
$$;
revoke all on function private.calendar_collection_retired(uuid,uuid) from public;
grant execute on function private.calendar_collection_retired(uuid,uuid) to anon, authenticated;

create function public.retire_calendar_collection(collection_uuid uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare preserved text;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists(select 1 from public.knowledge_collections where id=collection_uuid and lower(trim(name))='academic calendar') then raise exception 'Only the Academic Calendar collection can be transitioned'; end if;
  if not exists(select 1 from public.academic_years where active and published and indexed_chunks > 0) then raise exception 'Publish and verify the active academic calendar first'; end if;
  select regexp_replace(lower(string_agg(content, E'\n')), '\s+', '', 'g') into preserved from public.academic_years where published and indexed_chunks > 0;
  -- Every extracted source chunk and manual entry must survive in the new text.
  if exists(
    select 1 from public.documents d where d.collection_id=collection_uuid
      and not exists(select 1 from public.document_chunks c where c.document_id=d.id)
  ) then raise exception 'A legacy source has no extracted text. Verify and preserve its full text before transition'; end if;
  if exists(
    select 1 from (
      select c.content from public.document_chunks c join public.documents d on d.id=c.document_id where d.collection_id=collection_uuid
      union all
      select coalesce(nullif(g.content,''),g.description,'') from public.guidelines g where g.collection_id=collection_uuid
    ) original where length(trim(original.content)) > 0 and position(regexp_replace(lower(original.content),'\s+','','g') in coalesce(preserved,''))=0
  ) then raise exception 'Legacy calendar text is not fully preserved in published academic years. Copy the complete original text before transition'; end if;
  update public.knowledge_collections set calendar_retrieval_retired=true where id=collection_uuid;
end; $$;
revoke all on function public.retire_calendar_collection(uuid) from public, anon;
grant execute on function public.retire_calendar_collection(uuid) to authenticated;

create or replace function public.search_knowledge(query_text text, match_count integer default 5)
returns table(section_id uuid,title text,source_id uuid,source_title text,source_reference text,content text,rank real)
language sql stable security invoker set search_path = '' as $$
  with q as (select to_tsquery('english', array_to_string(tsvector_to_array(to_tsvector('english', coalesce(query_text,''))), ' | ')) as query)
  select g.id,g.title,g.source_document_id,s.title,g.source_reference,
    coalesce(nullif(g.content,''),g.description,''),ts_rank_cd(g.search_vector || s.terms,q.query) as rank
  from public.guidelines g cross join q
  left join lateral (select private.knowledge_source_title(g.source_document_id) as title) s0 on true
  cross join lateral (select s0.title,setweight(to_tsvector('english',coalesce(s0.title,'')),'B') as terms) s
  where g.status='published' and numnode(q.query)>0
    and (g.source_document_id is null or s.title is not null)
    and not private.calendar_collection_retired(g.collection_id,g.source_document_id)
    and (g.search_vector || s.terms) @@ q.query
  order by rank desc,g.title limit least(greatest(match_count,1),20);
$$;
