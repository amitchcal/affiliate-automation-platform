-- =============================================================================
-- Affiliate platform tests (AW-03, AW-05 to AW-07, migration 0014). Run after
-- every migration against a scratch database. People as in wizard_rules.sql.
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

-- ---------- The seeded platforms ----------
do $$
begin
  if (select count(*) from aff_platforms) <> 3 then raise exception 'AW-05: expected 3 platforms'; end if;
  if (select count(*) from aff_platform_facts) <> 18 then raise exception 'AW-05: every platform needs all 6 facts, known or Unknown'; end if;
  if (select count(*) from aff_platform_rules) <> 21 then raise exception 'AW-05: every platform needs all 7 rule areas'; end if;
  if (select count(*) from aff_platform_capabilities) <> 12 then raise exception 'AW-03: every platform needs all 4 capabilities'; end if;
  if exists (select 1 from aff_platforms p where not exists (select 1 from aff_platform_guide g where g.platform_id = p.id)) then
    raise exception 'AW-06: a platform has no account guide';
  end if;
end $$;

-- ---------- No figure without its source; auto only with code ----------
select expect_refusal($$update aff_platform_facts set source_url = null where value is not null$$,
  array['new row for relation "aff_platform_facts" violates check constraint "fact_value_has_source"']);
select expect_refusal($$update aff_platform_rules set last_checked = null where rule is not null$$,
  array['new row for relation "aff_platform_rules" violates check constraint "rule_has_source"']);
select expect_refusal($$update aff_platform_facts set rating = 2 where value is null$$,
  array['new row for relation "aff_platform_facts" violates check constraint "fact_unknown_has_no_rating"']);
select expect_refusal($$update aff_platform_capabilities set mode = 'auto'
  where platform_id = (select id from aff_platforms where key = 'other_network')$$, array['platform_auto_needs_adapter']);

-- ---------- AW-07: the Add platform form ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a0');
do $$
declare v uuid;
begin
  v := save_platform(null, '{"name":"Test Network!","website_url":"https://net.example","needs_live_site":"true",
    "facts":[{"fact":"commission","value":"10%","rating":"1","source_url":"https://net.example/terms","checked_on":"2026-12-27"},{"fact":"cookie_period"}],
    "rules":[{"area":"domain"}],"guide":[{"instruction":"Open it"},{"instruction":"Apply there"}]}');
  if (select key from aff_platforms where id = v) <> 'test_network' or (select adapter from aff_platforms where id = v) <> 'manual' then
    raise exception 'AW-07: wrong key or adapter'; end if;
  if (select count(*) from aff_platform_capabilities where platform_id = v and mode = 'guided') <> 4 then raise exception 'AW-07: not GUIDED'; end if;
  if (select string_agg(instruction, '|' order by position) from aff_platform_guide where platform_id = v) <> 'Open it|Apply there' then
    raise exception 'AW-07: guide order'; end if;
  -- Editing replaces the figures and never the adapter.
  perform save_platform(v, '{"name":"Test Network","website_url":"https://net.example","adapter":"clickbank","guide":[{"instruction":"Only step"}],
    "facts":[{"fact":"commission"}]}');
  if (select count(*) from aff_platform_guide where platform_id = v) <> 1 or (select adapter from aff_platforms where id = v) <> 'manual'
     or (select value from aff_platform_facts where platform_id = v and fact = 'commission') is not null then
    raise exception 'AW-07: the edit was not applied as sent'; end if;
end $$;
select expect_refusal($$select save_platform(null, '{"name":"clickbank"}')$$, array['platform_exists']);
-- A figure without a source refuses the whole platform: nothing is left behind.
select expect_refusal($$select save_platform(null, '{"name":"Half Saved","facts":[{"fact":"commission","value":"10%"}]}')$$,
  array['new row for relation "aff_platform_facts" violates check constraint "fact_value_has_source"']);
do $$ begin if exists (select 1 from aff_platforms where name = 'Half Saved') then raise exception 'AW-07: a refused platform was half saved'; end if; end $$;
-- Only the owner adds or changes platforms; everyone signed in reads them.
do $$
declare u text; n int;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3'] loop
    perform test_login(u);
    perform expect_refusal($q$select save_platform(null, '{"name":"Mine"}')$q$, array['platform_not_allowed']);
    if (select count(*) from aff_platforms) < 3 then raise exception 'AW-05: % cannot read platforms', u; end if;
    update aff_platform_rules set rule = null, source_url = null, last_checked = null; get diagnostics n = row_count;
    if n <> 0 then raise exception 'AW-07: % changed the rule pack', u; end if;
  end loop;
  perform test_login_aal1('00000000-0000-0000-0000-0000000000a3');
  if exists (select 1 from aff_platforms) then raise exception 'T-05: a password-only session reads platforms'; end if;
end $$;
rollback;

-- ---------- AW-06: accounts ----------
begin;
select test_login('00000000-0000-0000-0000-0000000000a3');
insert into aff_platform_accounts (brand_id, client_id, platform_id, status, public_name)
select 'aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', id, 'approved', 'vividham' from aff_platforms where key = 'clickbank';
-- Nothing that looks like an email, bank, card, phone or tax number, or a key.
do $$
declare v text;
begin
  foreach v in array array['me@example.com', '12345678901', '4111111111111111', 'acct-9876543', 'ABCDE1234F', 'API-ABCDEF', 'two words', repeat('a', 41)] loop
    perform expect_refusal(format('update aff_platform_accounts set public_name = %L', v),
      array['new row for relation "aff_platform_accounts" violates check constraint "public_name_is_public"']);
  end loop;
  foreach v in array array['vividham', 'mystore-20', 'a.b_c'] loop
    update aff_platform_accounts set public_name = v;
  end loop;
end $$;
select expect_refusal($$update aff_platform_accounts set rejection_reason = 'content'$$,
  array['new row for relation "aff_platform_accounts" violates check constraint "reason_only_when_rejected"']);
-- A brand without the affiliate module is refused (T-07).
select expect_refusal($$insert into aff_platform_accounts (brand_id, client_id, platform_id)
  select 'aaaaaaaa-1111-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', id from aff_platforms limit 1$$,
  array['Refused: Brand A3 is set up for dropshipping, which does not include affiliate marketing. Change the brand''s business type to use this feature.']);
-- Another client's brand, by naming one's own client.
select expect_refusal($$insert into aff_platform_accounts (brand_id, client_id, platform_id)
  select 'bbbbbbbb-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', id from aff_platforms limit 1$$,
  array['insert or update on table "aff_platform_accounts" violates foreign key constraint "aff_platform_accounts_brand_client_match"']);
do $$
declare n int;
begin
  perform test_login('00000000-0000-0000-0000-0000000000a2');
  if (select count(*) from aff_platform_accounts) <> 1 then raise exception 'AW-06: the viewer cannot read the status'; end if;
  update aff_platform_accounts set status = 'not_started'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'AW-06: the viewer changed the status'; end if;
  perform test_login('00000000-0000-0000-0000-0000000000b3');
  if exists (select 1 from aff_platform_accounts) then raise exception 'AW-06: client B reads client A''s accounts'; end if;
  perform test_superuser();
  if (select count(*) from audit_log where entity = 'aff_platform_accounts' and actor_id = '00000000-0000-0000-0000-0000000000a3') < 2 then
    raise exception 'T-06: account changes are not audited'; end if;
end $$;
rollback;

select 'ALL PLATFORM RULE TESTS PASSED';
