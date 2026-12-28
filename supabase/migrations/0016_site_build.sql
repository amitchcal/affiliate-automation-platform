-- =============================================================================
-- 0016: Brand names and the review site (AW-11, AW-12, AW-15)
--
--   * aff_brand_names holds name ideas with the registry's answer about each
--     domain, or "unknown". A domain that contains the approved product's, its
--     seller's or a rival's name is refused, and a live site's domain is fixed.
--   * site_pages gains a page type (review, comparison...) and search fields.
--     Nobody signed in can create a page that is already published.
--   * aff_images holds the owner's own or licensed pictures, small enough to
--     keep in the database; aff_original_notes holds dated notes of what a
--     person really did or saw. Both are never edited, and cannot be removed
--     while a published page shows them, so a published page never changes
--     unseen.
--   * Visitors read them only through functions, for published pages of live
--     sites. The four public and preview functions return the new fields.
--
-- No legal text is changed. One transaction. Safe to run more than once.
-- =============================================================================
begin;

-- ----------------------------------------------------------------------------
-- 1. Brand names (AW-11).
-- ----------------------------------------------------------------------------
create table if not exists aff_brand_names (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  brand_id uuid not null,
  name text not null check (length(btrim(name)) between 2 and 40),
  domain text not null check (host_is_valid(domain)),
  reason text check (length(reason) <= 300),
  availability text not null default 'unknown' check (availability in ('unknown', 'free', 'taken')),
  availability_source text check (availability_source ~ '^https://[^[:space:]]+$'),
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint aff_brand_names_brand_match foreign key (brand_id, client_id) references brands (id, client_id) on delete cascade,
  constraint availability_has_source check (availability = 'unknown' or (availability_source is not null and checked_at is not null))
);
create unique index if not exists aff_brand_names_domain_idx on aff_brand_names (brand_id, domain);

-- The names a brand's domain must not contain: its approved products, their
-- sellers, the rivals compared, and the platforms.
create or replace function aff_protected_names(p_brand uuid) returns table (name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct regexp_replace(lower(x.n), '[^a-z0-9]', '', 'g') from (
    select o.name as n from offers o where o.brand_id = p_brand and o.status = 'approved'
    union all select o.seller_ref from offers o where o.brand_id = p_brand and o.status = 'approved'
    union all select c.name from aff_comparison_products c where c.brand_id = p_brand
    union all select p.name from aff_platforms p where p.key <> 'other_network'
  ) x where length(regexp_replace(lower(x.n), '[^a-z0-9]', '', 'g')) >= 5;
$$;

create or replace function aff_brand_domain_rules() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.domain is null or new.domain is not distinct from old.domain then return new; end if;
  if old.domain is not null and exists (select 1 from aff_sites where brand_id = new.id and status = 'live') then
    raise exception 'brand_domain_site_live';
  end if;
  if exists (
    select 1 from aff_protected_names(new.id) p
    where position(p.name in regexp_replace(lower(new.domain), '[^a-z0-9]', '', 'g')) > 0
  ) then
    raise exception 'brand_domain_uses_other_name';
  end if;
  return new;
end;
$$;
drop trigger if exists aff_brand_domain_rules on brands;
create trigger aff_brand_domain_rules before update of domain on brands
  for each row execute function aff_brand_domain_rules();

-- ----------------------------------------------------------------------------
-- 2. Page types and search fields (AW-12).
-- ----------------------------------------------------------------------------
alter table site_pages add column if not exists page_type text;
alter table site_pages add column if not exists meta_title text not null default '';
alter table site_pages add column if not exists meta_description text not null default '';
alter table site_pages add column if not exists published_meta_title text;
alter table site_pages add column if not exists published_meta_description text;
alter table site_pages drop constraint if exists page_type_fits_kind;
alter table site_pages add constraint page_type_fits_kind check (
  page_type is null
  or (page_type in ('review', 'comparison', 'best_for') and kind = 'offer')
  or (page_type in ('buying_guide', 'faq', 'about') and kind = 'article')
);
create unique index if not exists site_pages_type_idx on site_pages
  (brand_id, page_type, coalesce(offer_id, '00000000-0000-0000-0000-000000000000'::uuid)) where page_type is not null;

create or replace function site_pages_start_as_draft() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'published' and auth.uid() is not null then raise exception 'page_starts_as_draft'; end if;
  return new;
end;
$$;
drop trigger if exists site_pages_start_as_draft on site_pages;
create trigger site_pages_start_as_draft before insert on site_pages
  for each row execute function site_pages_start_as_draft();

-- The look of the site: a theme the application knows, or none for the plain one.
alter table aff_sites add column if not exists theme text check (theme ~ '^[a-z]{3,20}$');
create or replace function set_site_theme(p_brand uuid, p_theme text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update aff_sites set theme = p_theme where brand_id = p_brand and can_manage(client_id);
  if not found then raise exception 'site_not_allowed'; end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Pictures and original notes (AW-15).
-- ----------------------------------------------------------------------------
create table if not exists aff_images (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  brand_id uuid not null,
  mime text not null check (mime in ('image/webp', 'image/jpeg', 'image/png')),
  data text not null check (length(data) between 100 and 700000 and data ~ '^[A-Za-z0-9+/]+={0,2}$'),
  width integer not null check (width between 1 and 4000),
  height integer not null check (height between 1 and 4000),
  alt text not null check (length(btrim(alt)) between 5 and 200),
  rights text not null check (rights in ('own', 'licensed')),
  credit text check (length(credit) <= 200),
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint aff_images_brand_match foreign key (brand_id, client_id) references brands (id, client_id) on delete cascade,
  constraint aff_images_id_client_key unique (id, brand_id, client_id),
  constraint licensed_image_has_source check (rights = 'own' or (source_url is not null and btrim(coalesce(credit, '')) <> ''))
);

create table if not exists aff_original_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  brand_id uuid not null,
  kind text not null check (kind in ('test', 'observation')),
  note text not null check (length(btrim(note)) between 40 and 1500),
  happened_on date not null,
  image_id uuid,
  evidence_url text check (evidence_url ~ '^https://[^[:space:]]+$'),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint aff_notes_brand_match foreign key (brand_id, client_id) references brands (id, client_id) on delete cascade,
  constraint aff_notes_image_match foreign key (image_id, brand_id, client_id) references aff_images (id, brand_id, client_id),
  constraint test_has_evidence check (kind <> 'test' or image_id is not null or evidence_url is not null)
);

create or replace function aff_note_before_insert() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  -- One day of grace: the person's date can be ahead of the server's.
  if new.happened_on > current_date + 1 then raise exception 'note_in_future'; end if;
  return new;
end;
$$;
drop trigger if exists aff_note_before_insert on aff_original_notes;
create trigger aff_note_before_insert before insert on aff_original_notes
  for each row execute function aff_note_before_insert();

create or replace function aff_media_in_use() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from site_pages p where p.brand_id = old.brand_id and p.status = 'published'
             and position(old.id::text in p.published_body) > 0) then
    raise exception 'media_in_use';
  end if;
  return old;
end;
$$;
drop trigger if exists aff_images_in_use on aff_images;
create trigger aff_images_in_use before delete on aff_images for each row execute function aff_media_in_use();
drop trigger if exists aff_notes_in_use on aff_original_notes;
create trigger aff_notes_in_use before delete on aff_original_notes for each row execute function aff_media_in_use();

do $$
declare
  t text;
begin
  foreach t in array array['aff_brand_names', 'aff_images', 'aff_original_notes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('drop trigger if exists %I on %I', 'aff_module_' || t, t);
    execute format('create trigger %I before insert on %I for each row execute function enforce_brand_module(''affiliate'')', 'aff_module_' || t, t);
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select using (has_client_access(client_id))', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_insert', t);
    execute format('create policy %I on %I for insert with check (can_manage(client_id))', t || '_insert', t);
    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format('create policy %I on %I for delete using (can_manage(client_id))', t || '_delete', t);
  end loop;
end $$;
-- Only name ideas may be updated (their availability). Notes and pictures never change.
drop policy if exists aff_brand_names_update on aff_brand_names;
create policy aff_brand_names_update on aff_brand_names for update using (can_manage(client_id)) with check (can_manage(client_id));
revoke update, truncate on aff_images, aff_original_notes from authenticated;

-- ----------------------------------------------------------------------------
-- 4. What visitors read. The brand comes from the host, as in 0010.
-- ----------------------------------------------------------------------------
drop function if exists public_pages(text);
create function public_pages(p_host text)
returns table (slug text, kind page_kind, title text, summary text, published_at timestamptz, sort_order integer, page_type text)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.slug, p.kind, p.published_title, p.published_summary, p.published_at, coalesce(t.sort_order, 0), p.page_type
  from site_pages p
  left join compliance_templates t on t.key = p.template_key
  where p.brand_id = site_brand_for_host(p_host) and p.status = 'published'
  order by p.kind, coalesce(t.sort_order, 0), p.published_at desc, p.slug;
$$;

drop function if exists preview_pages(text);
create function preview_pages(p_domain text)
returns table (slug text, kind page_kind, title text, summary text, published_at timestamptz, sort_order integer, page_type text)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.slug, p.kind, p.published_title, p.published_summary, p.published_at, coalesce(t.sort_order, 0), p.page_type
  from site_pages p
  join brands b on b.id = p.brand_id
  left join compliance_templates t on t.key = p.template_key
  where b.domain = request_host(p_domain) and has_client_access(b.client_id)
    and brand_has_module(b.id, 'affiliate') and p.status = 'published'
  order by p.kind, coalesce(t.sort_order, 0), p.published_at desc, p.slug;
$$;

-- The notes and pictures a published body names, for the page that shows them.
create or replace function aff_page_media(p_brand uuid, p_body text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with notes as (
    select n.* from aff_original_notes n where n.brand_id = p_brand and position('[[note:' || n.id || ']]' in p_body) > 0
  )
  select jsonb_build_object(
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'note', n.note, 'happened_on', n.happened_on,
                       'image_id', n.image_id, 'evidence_url', n.evidence_url) order by n.id) from notes n), '[]'),
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'alt', i.alt, 'credit', i.credit, 'source_url', i.source_url,
                       'width', i.width, 'height', i.height) order by i.id) from aff_images i
                       where i.brand_id = p_brand and (position('[[image:' || i.id || ']]' in p_body) > 0
                         or i.id in (select image_id from notes))), '[]'));
$$;

drop function if exists public_page(text, text);
create function public_page(p_host text, p_slug text)
returns table (slug text, kind page_kind, title text, summary text, body text, cta_link text, page_type text,
               meta_title text, meta_description text, published_at timestamptz, offer_name text, media jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.slug, p.kind, p.published_title, p.published_summary, p.published_body,
         (select l.slug from tracked_links l where l.offer_id = p.offer_id and l.channel = 'site' order by l.created_at limit 1),
         p.page_type, p.published_meta_title, p.published_meta_description, p.published_at,
         (select o.name from offers o where o.id = p.offer_id), aff_page_media(p.brand_id, p.published_body)
  from site_pages p
  where p.brand_id = site_brand_for_host(p_host) and p.slug = p_slug and p.status = 'published';
$$;

drop function if exists preview_page(text, text);
create function preview_page(p_domain text, p_slug text)
returns table (slug text, kind page_kind, title text, summary text, body text, cta_link text, page_type text,
               meta_title text, meta_description text, published_at timestamptz, offer_name text, media jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.slug, p.kind, p.published_title, p.published_summary, p.published_body,
         (select l.slug from tracked_links l where l.offer_id = p.offer_id and l.channel = 'site' order by l.created_at limit 1),
         p.page_type, p.published_meta_title, p.published_meta_description, p.published_at,
         (select o.name from offers o where o.id = p.offer_id), aff_page_media(p.brand_id, p.published_body)
  from site_pages p
  join brands b on b.id = p.brand_id
  where b.domain = request_host(p_domain) and has_client_access(b.client_id)
    and brand_has_module(b.id, 'affiliate') and p.slug = p_slug and p.status = 'published';
$$;

-- The theme, and the one address search engines should index: the brand's own
-- domain when it is proven, otherwise its first proven Site host.
create or replace function public_site(p_host text) returns table (theme text, main_host text)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.theme, (select d.host from brand_domains d where d.brand_id = b.id and d.purpose = 'site' and d.status = 'verified'
                   order by (d.host = b.domain) desc, d.created_at limit 1)
  from brands b join aff_sites s on s.brand_id = b.id
  where b.id = site_brand_for_host(p_host);
$$;
create or replace function preview_site(p_domain text) returns table (theme text, main_host text)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.theme, b.domain from brands b join aff_sites s on s.brand_id = b.id
  where b.domain = request_host(p_domain) and has_client_access(b.client_id) and brand_has_module(b.id, 'affiliate');
$$;

create or replace function public_image(p_host text, p_id uuid) returns table (mime text, data text)
language sql stable security definer set search_path = public, pg_temp as $$
  select i.mime, i.data from aff_images i
  where i.id = p_id and i.brand_id = site_brand_for_host(p_host)
    and exists (select 1 from site_pages p where p.brand_id = i.brand_id and p.status = 'published'
                and aff_page_media(p.brand_id, p.published_body) -> 'images' @> jsonb_build_array(jsonb_build_object('id', i.id)));
$$;
create or replace function preview_image(p_domain text, p_id uuid) returns table (mime text, data text)
language sql stable security definer set search_path = public, pg_temp as $$
  select i.mime, i.data from aff_images i join brands b on b.id = i.brand_id
  where i.id = p_id and b.domain = request_host(p_domain) and has_client_access(b.client_id);
$$;

-- ----------------------------------------------------------------------------
-- 5. Privileges.
-- ----------------------------------------------------------------------------
revoke all on function public_pages(text), public_page(text, text), public_site(text), public_image(text, uuid),
  preview_pages(text), preview_page(text, text), preview_site(text), preview_image(text, uuid), set_site_theme(uuid, text),
  aff_protected_names(uuid), aff_page_media(uuid, text), aff_brand_domain_rules(), site_pages_start_as_draft(),
  aff_note_before_insert(), aff_media_in_use() from public, anon, authenticated;
grant execute on function public_pages(text), public_page(text, text), public_site(text), public_image(text, uuid) to anon, authenticated;
grant execute on function preview_pages(text), preview_page(text, text), preview_site(text), preview_image(text, uuid),
  set_site_theme(uuid, text) to authenticated;

commit;
