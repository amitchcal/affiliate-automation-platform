-- =============================================================================
-- 0017: The compliance gate (AW-13, AW-14; K-05)
--
-- A site built by the launch wizard (it has at least one typed page, 0016)
-- cannot publish a page or go live without a current pass:
--   * the server reads the whole site as one snapshot, checks it, and records
--     the findings with the snapshot's fingerprint. Only the server, with the
--     service role, can record a run;
--   * a run has passed only if it found nothing. Changing any page, note,
--     picture, brand detail, seller rule or platform rule changes the
--     fingerprint, and the pass no longer counts;
--   * what is published is exactly the draft that was checked;
--   * all pages of the site are published together, and only when the person
--     has named every one of them as read.
-- Sites made by hand on the Site and links tab keep their existing rules.
--
-- CHANGES PUBLISHING RULES: the owner reviews this file before it is applied.
-- One transaction. Safe to run more than once.
-- =============================================================================
begin;

create table if not exists aff_compliance_runs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  brand_id uuid not null,
  fingerprint text not null,
  findings jsonb not null check (jsonb_typeof(findings) = 'array'),
  passed boolean generated always as (jsonb_array_length(findings) = 0) stored,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null,
  constraint aff_compliance_runs_brand_match foreign key (brand_id, client_id) references brands (id, client_id) on delete cascade
);
create index if not exists aff_compliance_runs_latest_idx on aff_compliance_runs (brand_id, created_at desc);
alter table aff_compliance_runs enable row level security;
drop policy if exists aff_compliance_runs_read on aff_compliance_runs;
create policy aff_compliance_runs_read on aff_compliance_runs for select using (has_client_access(client_id));
-- No insert, update or delete policy: only record_compliance_run writes.
revoke all on aff_compliance_runs from anon;
revoke insert, update, delete, truncate on aff_compliance_runs from authenticated;

-- Whether the gate applies to this brand.
create or replace function site_is_checked(p_brand uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from site_pages where brand_id = p_brand and page_type is not null);
$$;

-- Everything the check looks at, in a fixed order. No picture data.
create or replace function compliance_snapshot(p_brand uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'brand', jsonb_build_object('name', b.name, 'domain', b.domain, 'operator', b.profile ->> 'operator',
             'address', b.profile ->> 'address', 'email', b.profile ->> 'email', 'tagline', b.profile ->> 'tagline'),
    'theme', (select s.theme from aff_sites s where s.brand_id = b.id),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'page_type', p.page_type, 'slug', p.slug,
             'title', p.title, 'summary', p.summary, 'body', p.draft_body, 'meta_title', p.meta_title,
             'meta_description', p.meta_description, 'offer_id', p.offer_id, 'template_key', p.template_key) order by p.id)
             from site_pages p where p.brand_id = b.id), '[]'),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'status', o.status, 'network', o.network,
              'seller_ref', o.seller_ref, 'affiliate_link', o.affiliate_link, 'sales_page_url', o.sales_page_url,
              'rules', r.rules, 'banned_claims', r.banned_claims,
              'site_link', (select l.destination from tracked_links l where l.offer_id = o.id and l.channel = 'site' order by l.created_at limit 1))
              order by o.id)
              from offers o left join offer_rules r on r.offer_id = o.id
              where o.brand_id = b.id and (o.status = 'approved' or exists (select 1 from site_pages p where p.offer_id = o.id))), '[]'),
    'rivals', coalesce((select jsonb_agg(c.name order by c.name) from aff_comparison_products c where c.brand_id = b.id and c.position > 0), '[]'),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'note', n.note, 'happened_on', n.happened_on,
             'image_id', n.image_id, 'evidence_url', n.evidence_url) order by n.id) from aff_original_notes n where n.brand_id = b.id), '[]'),
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'alt', i.alt, 'rights', i.rights, 'credit', i.credit,
              'source_url', i.source_url) order by i.id) from aff_images i where i.brand_id = b.id), '[]'),
    'platform_rules', coalesce((select jsonb_agg(jsonb_build_object('platform', f.key, 'area', x.area, 'rule', x.rule,
              'source_url', x.source_url, 'last_checked', x.last_checked) order by f.key, x.area)
              from aff_platforms f join aff_platform_rules x on x.platform_id = f.id
              where f.key in (select o.network from offers o where o.brand_id = b.id and o.status = 'approved')), '[]')
  )
  from brands b where b.id = p_brand;
$$;

create or replace function site_fingerprint(p_brand uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select md5(compliance_snapshot(p_brand)::text);
$$;

-- The latest run passed, and nothing has changed since.
create or replace function compliance_current(p_brand uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select r.passed and r.fingerprint = site_fingerprint(p_brand) from aff_compliance_runs r
                   where r.brand_id = p_brand order by r.created_at desc limit 1), false);
$$;

-- For the screens: the snapshot to check, for the owner and operators.
create or replace function read_compliance_snapshot(p_brand uuid) returns table (snapshot jsonb, fingerprint text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from brands where id = p_brand and can_manage(client_id)) then raise exception 'compliance_not_allowed'; end if;
  return query select compliance_snapshot(p_brand), site_fingerprint(p_brand);
end;
$$;
-- And whether the last pass still counts, for the client's members.
create or replace function compliance_status(p_brand uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select compliance_current(b.id) from brands b where b.id = p_brand and has_client_access(b.client_id);
$$;

-- The server's result. The fingerprint must still be the site's: a page changed
-- while the check ran is not covered by it.
create or replace function record_compliance_run(p_brand uuid, p_actor uuid, p_fingerprint text, p_findings jsonb) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_client uuid;
  v_passed boolean;
begin
  select client_id into v_client from brands where id = p_brand;
  if v_client is null then raise exception 'compliance_not_allowed'; end if;
  if p_fingerprint is distinct from site_fingerprint(p_brand) then raise exception 'compliance_content_changed'; end if;
  insert into aff_compliance_runs (client_id, brand_id, fingerprint, findings, created_by)
  values (v_client, p_brand, p_fingerprint, p_findings, p_actor) returning passed into v_passed;
  insert into audit_log (client_id, actor_id, actor_type, action, entity, entity_id, after)
  values (v_client, p_actor, 'user', 'compliance_check', 'aff_compliance_runs', p_brand::text,
          jsonb_build_object('passed', v_passed, 'findings', jsonb_array_length(p_findings)));
  return v_passed;
end;
$$;

-- The gate itself, for people, agents and scripts alike.
create or replace function site_pages_compliance_gate() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status <> 'published' or not site_is_checked(new.brand_id) then return new; end if;
  if old.status = 'published'
     and (new.published_title, new.published_summary, new.published_body, new.published_meta_title, new.published_meta_description)
         is not distinct from
         (old.published_title, old.published_summary, old.published_body, old.published_meta_title, old.published_meta_description) then
    return new; -- a draft being edited; visitors see no change
  end if;
  if (new.title, new.summary, new.draft_body, new.meta_title, new.meta_description)
       is distinct from (old.title, old.summary, old.draft_body, old.meta_title, old.meta_description)
     or (new.published_title, new.published_summary, new.published_body, new.published_meta_title, new.published_meta_description)
       is distinct from (new.title, new.summary, new.draft_body, new.meta_title, new.meta_description) then
    raise exception 'page_differs_from_checked';
  end if;
  if not compliance_current(new.brand_id) then raise exception 'page_not_checked'; end if;
  return new;
end;
$$;
drop trigger if exists site_pages_compliance_gate on site_pages;
create trigger site_pages_compliance_gate before update on site_pages
  for each row execute function site_pages_compliance_gate();

-- AW-14: every page at once, after each has been named as read. The legal pages
-- go first, because the others need them (S-04).
create or replace function publish_checked_pages(p_brand uuid, p_read uuid[]) returns integer
language plpgsql set search_path = public, pg_temp as $$
declare
  v_client uuid;
  v_count integer;
begin
  select client_id into v_client from brands where id = p_brand for update;
  if v_client is null or not can_manage(v_client) then raise exception 'compliance_not_allowed'; end if;
  if exists (select 1 from site_pages where brand_id = p_brand and id <> all (p_read)) then raise exception 'pages_not_all_read'; end if;
  update site_pages set status = 'published', published_title = title, published_summary = summary, published_body = draft_body,
         published_meta_title = meta_title, published_meta_description = meta_description
   where brand_id = p_brand and kind = 'standard';
  update site_pages set status = 'published', published_title = title, published_summary = summary, published_body = draft_body,
         published_meta_title = meta_title, published_meta_description = meta_description
   where brand_id = p_brand and kind <> 'standard';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The launch checklist (0010, 0011) with one more item. go_live() enforces it.
create or replace function site_launch_checklist(p_brand uuid)
returns table (key text, passed boolean, detail text)
language sql stable security definer set search_path = public, pg_temp as $$
  with b as (
    select br.* from brands br where br.id = p_brand and has_client_access(br.client_id)
  ),
  missing_details as (
    select string_agg(label, ', ' order by ord) as list
    from b, (values (1, 'operator name', 'operator'), (2, 'address', 'address'), (3, 'contact email', 'email')) v(ord, label, field)
    where coalesce(btrim(b.profile ->> v.field), '') = ''
  ),
  missing_pages as (
    select string_agg(t.title, ', ' order by t.sort_order) as list
    from b, compliance_templates t
    where not exists (
      select 1 from site_pages p
      where p.brand_id = b.id and p.template_key = t.key and p.status = 'published'
    )
  ),
  hosts as (
    select d.* from brand_domains d, b where d.brand_id = b.id and d.purpose = 'site'
  )
  select 'module', brand_has_module(b.id, 'affiliate'), null::text from b
  union all
  select 'details', (select list from missing_details) is null, (select list from missing_details) from b
  union all
  select 'standard_pages', (select list from missing_pages) is null, (select list from missing_pages) from b
  union all
  select 'privacy_current',
         not coalesce((select s.signup_enabled from aff_sites s where s.brand_id = b.id), false)
         or privacy_page_current(b.id),
         null::text
  from b
  union all
  select 'domain',
         exists (select 1 from hosts h where h.status = 'verified' and h.failed_since is null
                 and h.verified_at > now() - interval '30 days')
         and not exists (select 1 from hosts h where h.failed_since is not null),
         (select string_agg(h.host, ', ' order by h.host) from hosts h where h.failed_since is not null)
  from b
  union all
  -- Only for a site the launch wizard built (AW-13).
  select 'compliance', compliance_current(b.id) and not exists (
           select 1 from site_pages p where p.brand_id = b.id and p.page_type is not null and p.status <> 'published'),
         null::text
  from b where site_is_checked(b.id);
$$;

revoke all on function site_is_checked(uuid), compliance_snapshot(uuid), site_fingerprint(uuid), compliance_current(uuid),
  site_pages_compliance_gate(), read_compliance_snapshot(uuid), compliance_status(uuid), publish_checked_pages(uuid, uuid[]),
  record_compliance_run(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function read_compliance_snapshot(uuid), compliance_status(uuid), publish_checked_pages(uuid, uuid[]) to authenticated;
grant execute on function record_compliance_run(uuid, uuid, text, jsonb) to service_role;
revoke all on function site_launch_checklist(uuid) from public, anon;
grant execute on function site_launch_checklist(uuid) to authenticated;

commit;
