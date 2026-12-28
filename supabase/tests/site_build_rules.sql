-- =============================================================================
-- Site build and compliance gate tests (AW-11 to AW-15, migrations 0016, 0017).
-- Run after every migration against a scratch database. People as in wizard_rules.sql.
-- =============================================================================
\set ON_ERROR_STOP on

insert into clients (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Client A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Client B');
insert into brands (id, client_id, name, domain, business_type, profile) values
  ('aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Brand A1', 'brand-a-test.com', 'affiliate',
   '{"operator":"Operator A","address":"1 Street","email":"hello@brand-a-test.com"}'),
  ('aaaaaaaa-1111-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'Brand A3', 'brand-a3-test.com', 'dropshipping', '{}'),
  ('bbbbbbbb-1111-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'Brand B1', 'brand-b-test.com', 'affiliate', '{}');
insert into memberships (user_id, client_id, role) values
  ('00000000-0000-0000-0000-0000000000a0', null, 'owner'),
  ('00000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000000', 'client_admin'),
  ('00000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-000000000000', 'client_viewer'),
  ('00000000-0000-0000-0000-0000000000a3', 'aaaaaaaa-0000-0000-0000-000000000000', 'operator'),
  ('00000000-0000-0000-0000-0000000000b3', 'bbbbbbbb-0000-0000-0000-000000000000', 'operator');

-- Sign in with a live aal2 session (as after 0009).
create or replace function test_login(uid text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', uid, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'aal', 'aal2', 'session_id', auth.test_session(uid))::text, true);
  execute 'set local role authenticated';
end;
$$;
-- The same person with only a password (aal1).
create or replace function test_login_aal1(uid text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', uid, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'aal', 'aal1', 'session_id', auth.test_session(uid))::text, true);
  execute 'set local role authenticated';
end;
$$;
create or replace function test_superuser() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;
-- The server, with the service role key.
create or replace function test_service() returns void language plpgsql as $$
begin
  perform test_superuser();
  execute 'set local role service_role';
end;
$$;
create or replace function test_anon() returns void language plpgsql as $$
begin
  perform test_superuser();
  execute 'set local role anon';
end;
$$;
-- Runs a statement that must fail with one of the given messages.
create or replace function expect_refusal(p_sql text, p_codes text[]) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected refusal %, but this was allowed: %', p_codes, p_sql;
exception when others then
  if not (sqlerrm = any (p_codes)) then
    raise exception 'expected refusal % but got: % (for: %)', p_codes, sqlerrm, p_sql;
  end if;
end;
$$;
grant execute on function test_login(text), test_login_aal1(text), test_superuser(), test_service(), test_anon(),
  expect_refusal(text, text[]) to authenticated, anon, service_role;


-- Set up as the database owner: an approved product, a rival, a site with its
-- domain, and the legal pages, for brand A1.
update brands set domain = 'plain-ideas-test.com', profile = '{"operator":"Op","address":"Addr","email":"a@plain-ideas-test.com"}' where id = 'aaaaaaaa-1111-0000-0000-000000000001';
insert into offers (id, client_id, brand_id, name, network, seller_ref, status) values
  ('aaaaaaaa-5555-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'Sketch Maker', 'clickbank', 'sketchco', 'approved');
insert into offer_rules (offer_id, client_id, compliance_risk, seller_restrictions, approved) values ('aaaaaaaa-5555-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'low', 'low', true);
insert into aff_comparison_products (client_id, brand_id, offer_id, position, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-5555-0000-0000-000000000001', 1, 'Doodle Rival');
insert into aff_sites (brand_id, client_id) values ('aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000') on conflict do nothing;
insert into tracked_links (client_id, brand_id, offer_id, slug, destination, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-5555-0000-0000-000000000001', 'sketch', 'https://seller.example/x', 'site');
insert into site_pages (client_id, brand_id, kind, slug, title, template_key, draft_body)
  select 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'standard', key, title, key, 'Legal text' from compliance_templates on conflict do nothing;
update site_pages set draft_body = 'Legal text', status = 'draft' where brand_id = 'aaaaaaaa-1111-0000-0000-000000000001';
create or replace function check_site(p_findings jsonb default '[]') returns boolean language sql security definer as $$
  select record_compliance_run('aaaaaaaa-1111-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', md5(compliance_snapshot('aaaaaaaa-1111-0000-0000-000000000001')::text), p_findings) $$;
create or replace function all_pages() returns uuid[] language sql security definer as $$ select array_agg(id) from site_pages where brand_id = 'aaaaaaaa-1111-0000-0000-000000000001' $$;
create or replace function page_id(p text) returns uuid language sql security definer as $$ select id from site_pages where brand_id = 'aaaaaaaa-1111-0000-0000-000000000001' and slug = p $$;
grant execute on function check_site(jsonb), all_pages(), page_id(text) to authenticated;

-- ---------- AW-11: names ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
insert into aff_brand_names (client_id, brand_id, name, domain) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'Plain Ideas', 'plain-ideas-new.com');
select expect_refusal($$update aff_brand_names set availability = 'free'$$, array['new row for relation "aff_brand_names" violates check constraint "availability_has_source"']);
select expect_refusal($$insert into aff_brand_names (client_id, brand_id, name, domain) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'Bad', 'not a domain')$$, array['new row for relation "aff_brand_names" violates check constraint "aff_brand_names_domain_check"']);
do $$
declare d text;
begin
  -- The approved product, its seller, a rival, a platform; hyphens do not hide them.
  foreach d in array array['sketchmaker-reviews.com', 'best-sketch-maker.com', 'sketchco-guide.com', 'doodle-rival.net', 'myclickbankpicks.com'] loop
    perform expect_refusal(format('update brands set domain = %L where id = %L', d, 'aaaaaaaa-1111-0000-0000-000000000001'), array['brand_domain_uses_other_name']);
  end loop;
end $$;
update brands set domain = 'plain-ideas-new.com' where id = 'aaaaaaaa-1111-0000-0000-000000000001';
select test_login('00000000-0000-0000-0000-0000000000a2');
select expect_refusal($$insert into aff_brand_names (client_id, brand_id, name, domain) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'Viewer', 'viewer-idea.com')$$, array['new row violates row-level security policy for table "aff_brand_names"']);
select test_login('00000000-0000-0000-0000-0000000000b3');
do $$ begin if exists (select 1 from aff_brand_names) then raise exception 'T-02: client B reads client A''s name ideas'; end if; end $$;
rollback;
begin;
update aff_sites set status = 'live' where brand_id = 'aaaaaaaa-1111-0000-0000-000000000001';
select test_login('00000000-0000-0000-0000-0000000000a3');
select expect_refusal($$update brands set domain = 'plain-ideas-new.com' where id = 'aaaaaaaa-1111-0000-0000-000000000001'$$, array['brand_domain_site_live']);
rollback;

-- ---------- AW-12, AW-15: pages, pictures, notes ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
select expect_refusal($$insert into site_pages (client_id, brand_id, kind, slug, title, status, published_body) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'article', 'straight-in', 'X', 'published', 'x')$$, array['page_starts_as_draft']);
select expect_refusal($$insert into site_pages (client_id, brand_id, kind, slug, title, page_type) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'article', 'a-review', 'X', 'review')$$, array['new row for relation "site_pages" violates check constraint "page_type_fits_kind"']);
select expect_refusal($$insert into aff_images (client_id, brand_id, mime, data, width, height, alt, rights) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'image/svg+xml', repeat('A', 200), 10, 10, 'A drawing', 'own')$$, array['new row for relation "aff_images" violates check constraint "aff_images_mime_check"']);
select expect_refusal($$insert into aff_images (client_id, brand_id, mime, data, width, height, alt, rights) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'image/png', repeat('A', 200), 10, 10, 'A drawing', 'licensed')$$, array['new row for relation "aff_images" violates check constraint "licensed_image_has_source"']);
insert into aff_images (id, client_id, brand_id, mime, data, width, height, alt, rights) values
  ('aaaaaaaa-7777-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'image/png', repeat('A', 200), 10, 10, 'My desk with a sketch', 'own'),
  ('aaaaaaaa-7777-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'image/png', repeat('B', 200), 10, 10, 'A picture not used', 'own');
select expect_refusal($$insert into aff_original_notes (client_id, brand_id, kind, note, happened_on) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'test', repeat('We made one short film. ', 3), '2026-12-01')$$, array['new row for relation "aff_original_notes" violates check constraint "test_has_evidence"']);
select expect_refusal($$insert into aff_original_notes (client_id, brand_id, kind, note, happened_on) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'observation', repeat('A note of some length. ', 3), current_date + 9)$$, array['note_in_future']);
insert into aff_original_notes (id, client_id, brand_id, kind, note, happened_on, image_id) values
  ('aaaaaaaa-8888-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'test', repeat('We made one short film. ', 3), '2026-12-01', 'aaaaaaaa-7777-0000-0000-000000000001');
do $$ declare n int; begin update aff_original_notes set note = repeat('changed ', 10); get diagnostics n = row_count;
  if n <> 0 then raise exception 'AW-15: a note was changed after it was written'; end if; end $$;
insert into site_pages (client_id, brand_id, kind, slug, title, summary, page_type, offer_id, meta_title, meta_description, draft_body) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'offer', 'sketch-review', 'Sketch review', 'S', 'review', 'aaaaaaaa-5555-0000-0000-000000000001', 'Search title', 'Search text', 'Body [[note:aaaaaaaa-8888-0000-0000-000000000001]]');

-- ---------- AW-13: the gate ----------
select expect_refusal($$select publish_checked_pages('aaaaaaaa-1111-0000-0000-000000000001', all_pages())$$, array['page_not_checked']);
do $$ begin if check_site('[{"rule":"x"}]') then raise exception 'AW-13: a run with findings passed'; end if; end $$;
select expect_refusal($$select publish_checked_pages('aaaaaaaa-1111-0000-0000-000000000001', all_pages())$$, array['page_not_checked']);
select expect_refusal($$select record_compliance_run('aaaaaaaa-1111-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'x', '[]')$$, array['permission denied for function record_compliance_run']);
select expect_refusal($$insert into aff_compliance_runs (client_id, brand_id, fingerprint, findings, created_by) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'x', '[]', '00000000-0000-0000-0000-0000000000a3')$$, array['new row violates row-level security policy for table "aff_compliance_runs"']);
select test_superuser();
select expect_refusal($$select record_compliance_run('aaaaaaaa-1111-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'old', '[]')$$, array['compliance_content_changed']);
select test_login('00000000-0000-0000-0000-0000000000a3');
do $$ begin if not check_site() then raise exception 'AW-13: a clean run did not pass'; end if; end $$;
-- AW-14: a page nobody named as read stops everything.
select expect_refusal($$select publish_checked_pages('aaaaaaaa-1111-0000-0000-000000000001', array[page_id('sketch-review')])$$, array['pages_not_all_read']);
-- Text that was not checked cannot be published beside a pass.
select expect_refusal($$update site_pages set status = 'published', published_title = title, published_summary = summary, published_body = 'other text', published_meta_title = meta_title, published_meta_description = meta_description where slug = 'privacy' and brand_id = 'aaaaaaaa-1111-0000-0000-000000000001'$$, array['page_differs_from_checked']);
select expect_refusal($$update site_pages set status = 'published', draft_body = 'other text', published_title = title, published_summary = summary, published_body = 'other text', published_meta_title = meta_title, published_meta_description = meta_description where slug = 'privacy' and brand_id = 'aaaaaaaa-1111-0000-0000-000000000001'$$, array['page_differs_from_checked']);
-- Every kind of change ends the pass.
do $$
declare c text; i integer := 0;
begin
  foreach c in array array[
    $q$update site_pages set draft_body = draft_body || ' more' where slug = 'sketch-review'$q$,
    $q$update site_pages set meta_description = 'x' where slug = 'sketch-review'$q$,
    $q$update brands set name = 'Renamed' where id = 'aaaaaaaa-1111-0000-0000-000000000001'$q$,
    $q$update offer_rules set banned_claims = array['magic'] where offer_id = 'aaaaaaaa-5555-0000-0000-000000000001'$q$,
    $q$insert into aff_original_notes (client_id, brand_id, kind, note, happened_on) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'observation', repeat('A note of some length. ', 3), '2026-12-02')$q$] loop
    perform check_site();
    if not compliance_status('aaaaaaaa-1111-0000-0000-000000000001') then raise exception 'AW-13: no current pass before change %', i; end if;
    execute c;
    if compliance_status('aaaaaaaa-1111-0000-0000-000000000001') then raise exception 'AW-13: the pass survived: %', c; end if;
    i := i + 1;
  end loop;
end $$;
select expect_refusal($$select publish_checked_pages('aaaaaaaa-1111-0000-0000-000000000001', all_pages())$$, array['page_not_checked']);
-- A viewer and another client can do none of it.
select check_site();
select test_login('00000000-0000-0000-0000-0000000000a2');
select expect_refusal($$select publish_checked_pages('aaaaaaaa-1111-0000-0000-000000000001', all_pages())$$, array['compliance_not_allowed']);
select expect_refusal($$select read_compliance_snapshot('aaaaaaaa-1111-0000-0000-000000000001')$$, array['compliance_not_allowed']);
select expect_refusal($$select set_site_theme('aaaaaaaa-1111-0000-0000-000000000001', 'field')$$, array['site_not_allowed']);
do $$ begin if not exists (select 1 from aff_compliance_runs) then raise exception 'AW-13: a viewer cannot read the results'; end if; end $$;
select test_login('00000000-0000-0000-0000-0000000000b3');
do $$ begin
  if exists (select 1 from aff_compliance_runs) or exists (select 1 from aff_images) or exists (select 1 from aff_original_notes) then
    raise exception 'T-02: client B reads client A''s site records'; end if;
end $$;

select test_login('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  if (select passed from site_launch_checklist('aaaaaaaa-1111-0000-0000-000000000001') where key = 'compliance') then raise exception 'AW-14: ready to go live with unpublished pages'; end if;
  if publish_checked_pages('aaaaaaaa-1111-0000-0000-000000000001', all_pages()) <> 1 then raise exception 'AW-14: the review was not published'; end if;
  if not (select passed from site_launch_checklist('aaaaaaaa-1111-0000-0000-000000000001') where key = 'compliance') then raise exception 'AW-13: the checklist does not see the pass'; end if;
end $$;
-- What a published page shows cannot be removed; the rest can.
select expect_refusal($$delete from aff_original_notes where id = 'aaaaaaaa-8888-0000-0000-000000000001'$$, array['media_in_use']);
delete from aff_images where id = 'aaaaaaaa-7777-0000-0000-000000000002';
do $$ begin if (select count(*) from aff_images) <> 1 then raise exception 'AW-15: an unused picture could not be removed'; end if; end $$;
-- An edit after publishing leaves visitors' text alone and closes the gate.
update site_pages set draft_body = 'New draft' where slug = 'sketch-review';
do $$ begin if (select passed from site_launch_checklist('aaaaaaaa-1111-0000-0000-000000000001') where key = 'compliance') then raise exception 'AW-13: ready to go live after an unchecked edit'; end if; end $$;
update site_pages set draft_body = published_body where slug = 'sketch-review';

-- ---------- AW-14: what a visitor can read, before and after ----------
select test_superuser();
insert into brand_domains (client_id, brand_id, host, purpose) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'plain-ideas-test.com', 'site') on conflict do nothing;
update brand_domains set status = 'verified', verified_at = now() where host = 'plain-ideas-test.com';
select test_anon();
do $$ begin
  if exists (select 1 from public_pages('plain-ideas-test.com')) or exists (select 1 from public_site('plain-ideas-test.com'))
     or exists (select 1 from public_image('plain-ideas-test.com', 'aaaaaaaa-7777-0000-0000-000000000001')) then
    raise exception 'AW-14: something is public before going live'; end if;
end $$;
select test_login('00000000-0000-0000-0000-0000000000a3');
select check_site();
select go_live('aaaaaaaa-1111-0000-0000-000000000001');
select test_anon();
do $$ declare p record; begin
  select * into p from public_page('plain-ideas-test.com', 'sketch-review');
  if p.meta_title <> 'Search title' or p.offer_name <> 'Sketch Maker' or p.page_type <> 'review' or p.cta_link <> 'sketch' then raise exception 'AW-12: page fields are wrong'; end if;
  if jsonb_array_length(p.media -> 'notes') <> 1 or jsonb_array_length(p.media -> 'images') <> 1 then raise exception 'AW-15: the note and its picture are missing'; end if;
  if (select count(*) from public_pages('plain-ideas-test.com')) <> 5 then raise exception 'AW-12: expected 5 pages'; end if;
  if (select main_host from public_site('plain-ideas-test.com')) <> 'plain-ideas-test.com' then raise exception 'AW-12: wrong main address'; end if;
  if not exists (select 1 from public_image('plain-ideas-test.com', 'aaaaaaaa-7777-0000-0000-000000000001')) then raise exception 'AW-15: the picture is not served'; end if;
end $$;
do $$ begin if exists (select 1 from aff_images) then raise exception 'AW-15: visitors read the picture table'; end if; end $$;
-- A picture no published page shows stays private.
select test_superuser();
insert into aff_images (id, client_id, brand_id, mime, data, width, height, alt, rights) values ('aaaaaaaa-7777-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'image/png', repeat('C', 200), 10, 10, 'A picture not used', 'own');
select test_anon();
do $$ begin if exists (select 1 from public_image('plain-ideas-test.com', 'aaaaaaaa-7777-0000-0000-000000000003')) then raise exception 'AW-15: an unused picture is public'; end if; end $$;
rollback;

-- ---------- A site made by hand keeps its own rules ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
update site_pages set status = 'published', published_title = title, published_body = draft_body where brand_id = 'aaaaaaaa-1111-0000-0000-000000000001' and slug = 'privacy';
do $$ begin if exists (select 1 from site_launch_checklist('aaaaaaaa-1111-0000-0000-000000000001') where key = 'compliance') then raise exception 'S-01: a hand-made site got the wizard''s gate'; end if; end $$;
rollback;

select 'ALL SITE BUILD RULE TESTS PASSED';
