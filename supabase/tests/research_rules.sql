-- =============================================================================
-- Product research tests (AW-08 to AW-10, migration 0015). Run after every
-- migration against a scratch database. People as in wizard_rules.sql.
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

-- Offer IDs by name, for the tests.
create or replace function offer_named(p text) returns uuid language sql security definer as $$ select id from offers where name = p $$;
create or replace function clear_checks(p text) returns void language sql as $$
  update aff_offer_checks set result = 'clear', source_url = 'https://seller.example/terms', checked_on = '2026-12-28' where offer_id = offer_named(p) $$;
grant execute on function offer_named(text), clear_checks(text) to authenticated;

-- ---------- C-08: two profiles, and weights that are complete ----------
do $$
begin
  -- The paid default comes from 0002, which these scratch databases do not run.
  if (select count(*) from scoring_configs where client_id is null and profile = 'search') <> 1 then raise exception 'C-08: expected one search default'; end if;
end $$;
select expect_refusal($$update scoring_configs set weights = '{"demand":100}' where profile = 'search'$$, array['new row for relation "scoring_configs" violates check constraint "search_weights_complete"']);
select expect_refusal($$update scoring_configs set weights = weights || '{"demand":21}' where profile = 'search'$$, array['new row for relation "scoring_configs" violates check constraint "weights_total_100"']);
select expect_refusal($$update scoring_configs set weights = weights || '{"demand":-5,"commission":45}' where profile = 'search'$$, array['new row for relation "scoring_configs" violates check constraint "search_weights_complete"']);
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
insert into scoring_configs (client_id, brand_id, profile, weights, scales, expected_cost_per_click)
select 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'search', weights, scales, 0.8 from scoring_configs where profile = 'search';
select test_login('00000000-0000-0000-0000-0000000000a2');
do $$ declare n int; begin update scoring_configs set minimum_score = 1; get diagnostics n = row_count;
  if n <> 0 then raise exception 'C-08: a viewer changed the weights'; end if; end $$;
rollback;

-- ---------- AW-08: candidates ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
do $$
declare n int;
begin
  n := save_candidates('aaaaaaaa-1111-0000-0000-000000000001', 'clickbank', 'https://market.example', '2026-12-28',
    '[{"name":"Alpha","seller_ref":"alpha","facts":{"payout":"40","gravity":"20"},"market":{"payout":"40","gravity":"20","epc":"2"}},{"name":"Beta","facts":{}},{"name":"Gamma"}]');
  if n <> 3 then raise exception 'AW-08: expected 3 new candidates, got %', n; end if;
  if (select count(*) from aff_offer_checks where result = 'unknown') <> 12 then raise exception 'AW-09: every candidate starts with 4 open checks'; end if;
  -- Pasted again: the same product is updated, and a figure not mentioned stays.
  n := save_candidates('aaaaaaaa-1111-0000-0000-000000000001', 'clickbank', 'https://market.example/2', '2026-12-28', '[{"name":" alpha ","facts":{"payout":"45"}}]');
  if n <> 0 or (select value from aff_facts where offer_id = offer_named('Alpha') and metric = 'payout') <> 45
     or (select value from aff_facts where offer_id = offer_named('Alpha') and metric = 'gravity') <> 20 then raise exception 'AW-08: the second paste was not an update'; end if;
  if (select epc from offer_metrics where offer_id = offer_named('Alpha')) <> 2 then raise exception 'O-02: the marketplace figures were not dated and kept'; end if;
end $$;
-- One bad figure refuses the whole paste.
select expect_refusal($$select save_candidates('aaaaaaaa-1111-0000-0000-000000000001', 'clickbank', 'https://m.example', '2026-12-28', '[{"name":"Delta"},{"name":"Eps","facts":{"refund_rate":"140"}}]')$$, array['new row for relation "aff_facts" violates check constraint "aff_fact_in_range"']);
do $$ begin if offer_named('Delta') is not null then raise exception 'AW-08: a refused paste was half saved'; end if; end $$;
-- No figure without its source.
select expect_refusal($$update aff_facts set source_url = null$$, array['new row for relation "aff_facts" violates check constraint "aff_fact_has_source"']);
select expect_refusal($$insert into aff_facts (offer_id, client_id, metric) values (offer_named('Beta'), 'aaaaaaaa-0000-0000-0000-000000000000', 'made_up')$$, array['new row for relation "aff_facts" violates check constraint "aff_fact_in_range"']);
-- A dropshipping brand, another client's brand, a viewer and a client admin are refused.
select expect_refusal($$select save_candidates('aaaaaaaa-1111-0000-0000-000000000003', 'clickbank', 'https://m.example', '2026-12-28', '[{"name":"X"}]')$$,
  array['Refused: Brand A3 is set up for dropshipping, which does not include affiliate marketing. Change the brand''s business type to use this feature.']);
select expect_refusal($$select save_candidates('bbbbbbbb-1111-0000-0000-000000000001', 'clickbank', 'https://m.example', '2026-12-28', '[{"name":"X"}]')$$, array['research_not_allowed']);
do $$
declare u text; n int; t text;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2'] loop
    perform test_login(u);
    perform expect_refusal($q$select save_candidates('aaaaaaaa-1111-0000-0000-000000000001', 'clickbank', 'https://m.example', '2026-12-28', '[{"name":"X"}]')$q$, array['research_not_allowed']);
    if (select count(*) from aff_facts) = 0 then raise exception 'AW-09: % cannot read the figures', u; end if;
    update aff_facts set value = 1; get diagnostics n = row_count;
    if n <> 0 then raise exception 'AW-09: % changed a figure', u; end if;
    update aff_offer_checks set result = 'clear', source_url = 'https://x.example', checked_on = '2026-12-28'; get diagnostics n = row_count;
    if n <> 0 then raise exception 'AW-09: % answered a rejection check', u; end if;
  end loop;
  perform test_login('00000000-0000-0000-0000-0000000000b3');
  if exists (select 1 from aff_facts) or exists (select 1 from aff_offer_checks) then raise exception 'T-02: client B reads client A''s research'; end if;
end $$;

-- ---------- AW-09: nothing outweighs a reason to reject ----------
select test_login('00000000-0000-0000-0000-0000000000a3');
select expect_refusal($$select approve_candidate(offer_named('Alpha'), 'https://seller.example/terms', 'low', 'low', '[]', 95, 'x')$$, array['offer_checks_open']);
-- Not through the Offers tab either, nor by removing the checks, nor by creating it approved.
insert into offer_rules (offer_id, client_id, compliance_risk, seller_restrictions, approved) values (offer_named('Beta'), 'aaaaaaaa-0000-0000-0000-000000000000', 'low', 'low', true);
select expect_refusal($$update offers set status = 'approved' where id = offer_named('Beta')$$, array['offer_checks_open']);
do $$ declare n int; begin delete from aff_offer_checks; get diagnostics n = row_count;
  if n <> 0 then raise exception 'AW-09: an operator deleted rejection checks'; end if; end $$;
select expect_refusal($$insert into offers (client_id, brand_id, name, network, status) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000001', 'Straight In', 'clickbank', 'approved')$$, array['offer_starts_unapproved']);
select clear_checks('Alpha');
select expect_refusal($$update aff_offer_checks set source_url = null where offer_id = offer_named('Alpha')$$, array['new row for relation "aff_offer_checks" violates check constraint "check_has_source"']);
update aff_offer_checks set result = 'found' where offer_id = offer_named('Alpha') and check_key = 'complaints';
select expect_refusal($$select approve_candidate(offer_named('Alpha'), 'https://seller.example/terms', 'low', 'low', '[]', 95, 'x')$$, array['offer_check_found']);
select clear_checks('Alpha');
select expect_refusal($$select approve_candidate(offer_named('Alpha'), null, 'low', 'low', '[]', 95, 'x')$$, array['offer_terms_missing']);
select approve_candidate(offer_named('Alpha'), 'https://seller.example/terms', 'low', 'medium', '[{"rule":"No brand bidding"}]', 71, 'Good');
do $$
begin
  if (select status::text || score from offers where id = offer_named('Alpha')) <> 'approved71' then raise exception 'AW-09: not approved'; end if;
  if (select approved_by from offer_rules where offer_id = offer_named('Alpha')) <> '00000000-0000-0000-0000-0000000000a3' then raise exception 'C-03: who approved the rules is not recorded'; end if;
end $$;
select test_login('00000000-0000-0000-0000-0000000000b3');
select expect_refusal($$select approve_candidate(offer_named('Beta'), 'https://seller.example/terms', 'low', 'low', '[]', 95, 'x')$$, array['research_not_allowed']);
select test_login('00000000-0000-0000-0000-0000000000a3');

-- ---------- AW-10: the comparison ----------
select expect_refusal($$select save_comparison(offer_named('Beta'), '[{"name":"Rival"}]')$$, array['comparison_needs_approved_offer']);
select save_comparison(offer_named('Alpha'), '[{"name":"ALPHA","facts":[{"criterion":"features","value":"a","source_url":"https://a.example","checked_on":"2026-12-28"}]},
  {"name":"R1"},{"name":"R2"},{"name":"R3"},{"name":"R4"},{"name":"R5"}]');
do $$
begin
  if (select string_agg(position || name, ',' order by position) from aff_comparison_products) <> '0ALPHA,1R1,2R2,3R3,4R4,5R5' then raise exception 'AW-10: wrong places'; end if;
end $$;
select expect_refusal($$select save_comparison(offer_named('Alpha'), '[{"name":"R6"}]')$$, array['comparison_full']);
select expect_refusal($$select save_comparison(offer_named('Alpha'), '[{"name":"R1","facts":[{"criterion":"features","value":"no source"}]}]')$$, array['new row for relation "aff_comparison_facts" violates check constraint "comparison_fact_has_source"']);
select expect_refusal($$select save_comparison(offer_named('Alpha'), '[{"name":"R1","facts":[{"criterion":"features","confirmed":"true"}]}]')$$, array['new row for relation "aff_comparison_facts" violates check constraint "comparison_unknown_not_confirmed"']);
do $$
declare n int;
begin
  -- A changed fact is no longer confirmed unless the person says so again.
  perform save_comparison(offer_named('Alpha'), '[{"name":"Alpha","facts":[{"criterion":"features","value":"a","source_url":"https://a.example","checked_on":"2026-12-28","confirmed":"true"}]}]');
  perform save_comparison(offer_named('Alpha'), '[{"name":"Alpha","facts":[{"criterion":"features","value":"b","source_url":"https://b.example","checked_on":"2026-12-28"}]}]');
  if (select bool_or(confirmed) from aff_comparison_facts) then raise exception 'AW-10: a changed fact stayed confirmed'; end if;
  perform test_login('00000000-0000-0000-0000-0000000000a2');
  if (select count(*) from aff_comparison_products) <> 6 then raise exception 'AW-10: the viewer cannot read the comparison'; end if;
  update aff_comparison_facts set value = 'x'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'AW-10: the viewer changed the comparison'; end if;
  perform test_login('00000000-0000-0000-0000-0000000000b3');
  if exists (select 1 from aff_comparison_products) or exists (select 1 from aff_comparison_facts) then raise exception 'AW-10: client B reads client A''s comparison'; end if;
end $$;

-- ---------- A reason found after approval withdraws it ----------
select test_login('00000000-0000-0000-0000-0000000000a3');
update aff_offer_checks set result = 'found' where offer_id = offer_named('Alpha') and check_key = 'unproven_claims';
do $$
begin
  if (select status from offers where id = offer_named('Alpha')) <> 'rejected' then raise exception 'AW-09: a reason found after approval did not withdraw it'; end if;
  perform test_superuser();
  if not exists (select 1 from audit_log where entity = 'aff_offer_checks' and action = 'update' and after ->> 'result' = 'found') then
    raise exception 'T-06: rejection checks are not audited'; end if;
end $$;
rollback;

select 'ALL RESEARCH RULE TESTS PASSED';
