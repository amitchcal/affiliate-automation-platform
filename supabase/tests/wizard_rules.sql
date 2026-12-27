-- =============================================================================
-- Launch wizard tests (AW-01 to AW-04, migration 0013). Run after every
-- migration against a scratch database.
--   Client A: A1 (affiliate), A3 (dropshipping). Client B: B1 (affiliate).
--   Users: owner a0; client A admin a1, viewer a2, operator a3; client B operator b3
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

-- ---------- AW-04: a brand without a domain ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
insert into brands (id, client_id, name, business_type, profile) values
  ('aaaaaaaa-1111-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000000', 'No Domain Yet', 'affiliate',
   '{"operator":"O","address":"A","email":"e@x.com"}');
select expect_refusal($$select set_up_site('aaaaaaaa-1111-0000-0000-000000000009')$$, array['site_domain_missing']);
select expect_refusal($$insert into site_pages (client_id, brand_id, kind, slug, title, template_key, draft_body)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000009', 'standard', 'privacy', 'Privacy', 'privacy', 'x')$$,
  array['page_domain_missing']);
-- With a domain, the site can be set up; and the domain cannot then be cleared.
update brands set domain = 'chosen-later-test.com' where id = 'aaaaaaaa-1111-0000-0000-000000000009';
select set_up_site('aaaaaaaa-1111-0000-0000-000000000009');
select expect_refusal($$update brands set domain = null where id = 'aaaaaaaa-1111-0000-0000-000000000009'$$, array['brand_domain_cannot_be_cleared']);
select expect_refusal($$update brands set domain = ' ' where id = 'aaaaaaaa-1111-0000-0000-000000000009'$$, array['brand_domain_cannot_be_cleared']);
update brands set domain = 'changed-test.com' where id = 'aaaaaaaa-1111-0000-0000-000000000009';
-- An operator cannot start a brand for another client; a viewer or client admin cannot start one at all.
select expect_refusal($$insert into brands (client_id, name, business_type) values ('bbbbbbbb-0000-0000-0000-000000000000', 'X', 'affiliate')$$, array['new row violates row-level security policy for table "brands"']);
select test_login('00000000-0000-0000-0000-0000000000a2');
select expect_refusal($$insert into brands (client_id, name, business_type) values ('aaaaaaaa-0000-0000-0000-000000000000', 'X', 'affiliate')$$, array['new row violates row-level security policy for table "brands"']);
select test_login('00000000-0000-0000-0000-0000000000a1');
select expect_refusal($$insert into brands (client_id, name, business_type) values ('aaaaaaaa-0000-0000-0000-000000000000', 'X', 'affiliate')$$, array['new row violates row-level security policy for table "brands"']);
rollback;

-- ---------- AW-02: saved state, and who may read and write it ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
insert into wizard_steps (brand_id, client_id, step_key, mode, answers, updated_by, completed_at) values
  ('aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'profile', 'auto', '{"hours":"5"}',
   '00000000-0000-0000-0000-0000000000a0', '2020-01-01');
do $$
declare r wizard_steps;
begin
  select * into r from wizard_steps;
  if r.updated_by <> '00000000-0000-0000-0000-0000000000a3' then raise exception 'AW-02: the request named who saved: %', r.updated_by; end if;
  if r.completed_at is not null then raise exception 'AW-02: an unfinished step has a completion time'; end if;
  update wizard_steps set status = 'done';
  select * into r from wizard_steps;
  if r.completed_at is null then raise exception 'AW-02: a finished step has no completion time'; end if;
  update wizard_steps set status = 'in_progress', last_error = 'failed', mode = 'guided';
  select * into r from wizard_steps;
  if r.completed_at is not null or r.answers ->> 'hours' <> '5' then raise exception 'AW-03: falling back lost the answers'; end if;
end $$;
-- The row's client must be the brand's client.
select expect_refusal($$insert into wizard_steps (brand_id, client_id, step_key) values
  ('bbbbbbbb-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'profile')$$,
  array['insert or update on table "wizard_steps" violates foreign key constraint "wizard_steps_brand_client_match"']);
select expect_refusal($$insert into wizard_steps (brand_id, client_id, step_key) values
  ('bbbbbbbb-1111-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'profile')$$, array['new row violates row-level security policy for table "wizard_steps"']);
-- Client A's admin and viewer read, and cannot write.
do $$
declare u text; n int;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2'] loop
    perform test_login(u);
    if (select count(*) from wizard_steps) <> 1 then raise exception 'AW-02: % cannot read the wizard', u; end if;
    update wizard_steps set answers = '{}'; get diagnostics n = row_count;
    if n <> 0 then raise exception 'AW-02: % changed the wizard', u; end if;
    delete from wizard_steps; get diagnostics n = row_count;
    if n <> 0 then raise exception 'AW-02: % deleted from the wizard', u; end if;
  end loop;
  -- Another client sees nothing, nor does a password-only session (T-05).
  perform test_login('00000000-0000-0000-0000-0000000000b3');
  if exists (select 1 from wizard_steps) then raise exception 'AW-02: client B reads client A''s wizard'; end if;
  perform test_login_aal1('00000000-0000-0000-0000-0000000000a3');
  if exists (select 1 from wizard_steps) then raise exception 'AW-02: a password-only session reads the wizard'; end if;
end $$;
select test_superuser();
select expect_refusal($$update wizard_steps set answers = '[]'$$, array['new row for relation "wizard_steps" violates check constraint "wizard_steps_answers_check"']);
rollback;

select 'ALL WIZARD RULE TESTS PASSED';
