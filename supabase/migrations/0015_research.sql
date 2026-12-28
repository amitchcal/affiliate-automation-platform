-- =============================================================================
-- 0015: Finding, scoring and comparing products (AW-08 to AW-10; C-08, O-03)
--
--   * scoring_configs gains a profile. "paid" is the existing one, for paid
--     advertisements. "search" is the owner's eight weights for a review site.
--   * aff_facts holds each figure behind the search score. No value means
--     "Unknown"; a value always has a source link and the date it was checked.
--   * aff_offer_checks holds the four reasons to reject a product outright.
--     A product with one of them found, or not yet looked into, cannot be
--     approved, whatever its score. Finding one later withdraws the approval.
--   * aff_comparison_products and aff_comparison_facts hold the chosen product
--     beside its rivals, each fact with its source.
--
-- One transaction. Safe to run more than once.
-- =============================================================================
begin;

-- ----------------------------------------------------------------------------
-- 1. Two scoring profiles (AW-09, C-08).
-- ----------------------------------------------------------------------------
alter table scoring_configs add column if not exists profile text not null default 'paid';

create or replace function search_weights_valid(p jsonb) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select p ?& array['demand','commission','refund','ranking','reputation','trend','terms','support']
     and (select count(*) = 8 and bool_and(jsonb_typeof(value) = 'number' and value::numeric >= 0) from jsonb_each(p));
$$;
alter table scoring_configs drop constraint if exists scoring_profile_known;
alter table scoring_configs add constraint scoring_profile_known check (profile in ('paid', 'search'));
alter table scoring_configs drop constraint if exists search_weights_complete;
alter table scoring_configs add constraint search_weights_complete
  check (profile <> 'search' or coalesce(search_weights_valid(weights), false));

drop index if exists scoring_configs_scope_idx;
create unique index scoring_configs_scope_idx on scoring_configs (
  coalesce(client_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(brand_id, '00000000-0000-0000-0000-000000000000'::uuid),
  profile
);

-- The owner's starting weights, 27 December 2026. The scales say which figure
-- earns nothing and which earns full marks; they are starting values too.
insert into scoring_configs (client_id, brand_id, profile, weights, scales, minimum_score, minimum_gravity, expected_cost_per_click)
select null, null, 'search',
  '{"demand":20,"commission":20,"refund":15,"ranking":15,"reputation":10,"trend":10,"terms":5,"support":5}'::jsonb,
  '{"gravity":{"zero":0,"full":50},"monthly_searches":{"zero":0,"full":5000},"payout":{"zero":0,"full":60},
    "refund_rate":{"zero":20,"full":0},"strong_results":{"zero":10,"full":0},"buyer_rating":{"zero":2.5,"full":4.5},
    "trend_change":{"zero":-50,"full":50},"cookie_days":{"zero":0,"full":60},"recurring":{"zero":0,"full":1},
    "support_items":{"zero":0,"full":4}}'::jsonb,
  40, 1, 0.80
where not exists (select 1 from scoring_configs where client_id is null and brand_id is null and profile = 'search');

-- ----------------------------------------------------------------------------
-- 2. Figures with their sources (AW-08, AW-09).
-- ----------------------------------------------------------------------------
create table if not exists aff_facts (
  offer_id uuid not null,
  client_id uuid not null,
  metric text not null,
  value numeric,
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  checked_on date,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (offer_id, metric),
  constraint aff_facts_offer_client_match foreign key (offer_id, client_id) references offers (id, client_id) on delete cascade,
  constraint aff_fact_has_source check (value is null or (source_url is not null and checked_on is not null)),
  constraint aff_fact_in_range check (case metric
    when 'gravity'          then coalesce(value, 0) between 0 and 5000
    when 'monthly_searches' then coalesce(value, 0) between 0 and 100000000
    when 'payout'           then coalesce(value, 0) between 0 and 100000
    when 'refund_rate'      then coalesce(value, 0) between 0 and 100
    when 'strong_results'   then coalesce(value, 0) between 0 and 10
    when 'buyer_rating'     then coalesce(value, 0) between 0 and 5
    when 'trend_change'     then coalesce(value, 0) between -100 and 10000
    when 'cookie_days'      then coalesce(value, 0) between 0 and 3650
    when 'recurring'        then coalesce(value, 0) in (0, 1)
    when 'support_items'    then coalesce(value, 0) between 0 and 4
    else false end)
);

-- ----------------------------------------------------------------------------
-- 3. Reasons to reject outright (AW-09). They run beside the score and cannot
--    be outweighed by it.
-- ----------------------------------------------------------------------------
create table if not exists aff_offer_checks (
  offer_id uuid not null,
  client_id uuid not null,
  check_key text not null check (check_key in ('bans_traffic', 'unproven_claims', 'counterfeit', 'complaints')),
  result text not null default 'unknown' check (result in ('unknown', 'clear', 'found')),
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  checked_on date,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (offer_id, check_key),
  constraint aff_offer_checks_offer_client_match foreign key (offer_id, client_id) references offers (id, client_id) on delete cascade,
  constraint check_has_source check (result = 'unknown' or (source_url is not null and checked_on is not null))
);

create or replace function aff_research_stamp() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- Approval asks these checks first. A product recorded only on the Offers tab
-- has no checks and follows the existing rules (O-05).
create or replace function aff_offer_checks_before_approval() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status <> 'approved' then return new; end if;
  if tg_op = 'INSERT' then
    -- Nobody signed in can create a product that is already approved.
    if auth.uid() is not null then raise exception 'offer_starts_unapproved'; end if;
    return new;
  end if;
  if old.status = 'approved' then return new; end if;
  if exists (select 1 from aff_offer_checks where offer_id = new.id and result = 'found') then
    raise exception 'offer_check_found';
  end if;
  if exists (select 1 from aff_offer_checks where offer_id = new.id)
     and (select count(*) from aff_offer_checks where offer_id = new.id and result = 'clear') < 4 then
    raise exception 'offer_checks_open';
  end if;
  return new;
end;
$$;
drop trigger if exists offers_checks_before_approval on offers;
create trigger offers_checks_before_approval before insert or update of status on offers
  for each row execute function aff_offer_checks_before_approval();

-- A reason found after approval withdraws the approval at once.
create or replace function aff_offer_check_withdraws() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.result = 'found' then
    update offers set status = 'rejected' where id = new.offer_id and status = 'approved';
  end if;
  return null;
end;
$$;
drop trigger if exists aff_offer_check_withdraws on aff_offer_checks;
create trigger aff_offer_check_withdraws after insert or update on aff_offer_checks
  for each row execute function aff_offer_check_withdraws();

-- ----------------------------------------------------------------------------
-- 4. The comparison (AW-10). Position 0 is the chosen product, 1 to 5 rivals.
-- ----------------------------------------------------------------------------
create table if not exists aff_comparison_products (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  brand_id uuid not null,
  offer_id uuid not null,
  position smallint not null check (position between 0 and 5),
  name text not null check (length(btrim(name)) between 1 and 120),
  website_url text check (website_url ~ '^https://[^[:space:]]+$'),
  created_at timestamptz not null default now(),
  constraint aff_comparison_place unique (offer_id, position),
  constraint aff_comparison_products_id_client_key unique (id, client_id),
  constraint aff_comparison_offer_match foreign key (offer_id, brand_id, client_id)
    references offers (id, brand_id, client_id) on delete cascade
);
create unique index if not exists aff_comparison_name_idx on aff_comparison_products (offer_id, lower(btrim(name)));

create table if not exists aff_comparison_facts (
  product_id uuid not null,
  client_id uuid not null,
  criterion text not null check (criterion in ('price_range', 'features', 'strengths', 'weaknesses', 'best_for', 'commission')),
  value text check (length(btrim(value)) between 1 and 600),
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  checked_on date,
  confirmed boolean not null default false,   -- a person opened the source and it says so
  primary key (product_id, criterion),
  constraint aff_comparison_fact_client_match foreign key (product_id, client_id)
    references aff_comparison_products (id, client_id) on delete cascade,
  constraint comparison_fact_has_source check (value is null or (source_url is not null and checked_on is not null)),
  constraint comparison_unknown_not_confirmed check (value is not null or not confirmed)
);

-- ----------------------------------------------------------------------------
-- 5. Triggers and access, the same for all four tables.
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['aff_facts', 'aff_offer_checks'] loop
    execute format('drop trigger if exists %I on %I', t || '_stamp', t);
    execute format('create trigger %I before insert or update on %I for each row execute function aff_research_stamp()', t || '_stamp', t);
  end loop;
  foreach t in array array['aff_facts', 'aff_offer_checks', 'aff_comparison_products'] loop
    execute format('drop trigger if exists %I on %I', 'aff_module_' || t, t);
    execute format('create trigger %I before insert or update on %I for each row execute function enforce_brand_module(''affiliate'')', 'aff_module_' || t, t);
  end loop;
  foreach t in array array['aff_facts', 'aff_offer_checks', 'aff_comparison_products', 'aff_comparison_facts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select using (has_client_access(client_id))', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_insert', t);
    execute format('create policy %I on %I for insert with check (can_manage(client_id))', t || '_insert', t);
    execute format('drop policy if exists %I on %I', t || '_update', t);
    execute format('create policy %I on %I for update using (can_manage(client_id)) with check (can_manage(client_id))', t || '_update', t);
    execute format('drop policy if exists %I on %I', t || '_delete', t);
  end loop;
  -- Checks have no delete policy: removing one would open the way to approval.
  foreach t in array array['aff_facts', 'aff_comparison_products', 'aff_comparison_facts'] loop
    execute format('create policy %I on %I for delete using (can_manage(client_id))', t || '_delete', t);
  end loop;
end $$;

drop trigger if exists audit_aff_offer_checks on aff_offer_checks;
create trigger audit_aff_offer_checks after insert or update or delete on aff_offer_checks
  for each row execute function audit_row();

-- ----------------------------------------------------------------------------
-- 6. Saves that must be all or nothing.
-- ----------------------------------------------------------------------------

-- AW-08: adds candidates, or updates the figures of those already listed. A
-- figure the row does not mention is left as it was. Returns how many were new.
create or replace function save_candidates(p_brand uuid, p_network text, p_source text, p_checked date, p_rows jsonb)
returns integer
language plpgsql set search_path = public, pg_temp as $$
declare
  v_client uuid;
  v_offer uuid;
  v_new integer := 0;
  r jsonb;
  f record;
begin
  select client_id into v_client from brands where id = p_brand;
  if v_client is null or not can_manage(v_client) then raise exception 'research_not_allowed'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select id into v_offer from offers
     where brand_id = p_brand and lower(btrim(name)) = lower(btrim(r ->> 'name'))
     order by created_at limit 1;
    if v_offer is null then
      insert into offers (client_id, brand_id, name, network, seller_ref, sales_page_url, source, status)
      values (v_client, p_brand, btrim(r ->> 'name'), p_network, r ->> 'seller_ref', r ->> 'sales_page_url', 'suggested', 'draft')
      returning id into v_offer;
      v_new := v_new + 1;
    else
      -- A candidate removed earlier comes back; an approved or rejected one keeps its status.
      update offers set status = 'draft' where id = v_offer and status = 'retired';
      update offers set seller_ref = coalesce(r ->> 'seller_ref', seller_ref), sales_page_url = coalesce(r ->> 'sales_page_url', sales_page_url)
       where id = v_offer;
    end if;
    insert into aff_offer_checks (offer_id, client_id, check_key)
    select v_offer, v_client, k from unnest(array['bans_traffic', 'unproven_claims', 'counterfeit', 'complaints']) k
    on conflict (offer_id, check_key) do nothing;
    for f in select key, value from jsonb_each_text(coalesce(r -> 'facts', '{}')) loop
      insert into aff_facts (offer_id, client_id, metric, value, source_url, checked_on)
      values (v_offer, v_client, f.key, f.value::numeric, p_source, p_checked)
      on conflict (offer_id, metric) do update
        set value = excluded.value, source_url = excluded.source_url, checked_on = excluded.checked_on;
    end loop;
    -- The dated marketplace figures the Offers tab uses (O-02).
    if r ? 'market' then
      insert into offer_metrics (offer_id, client_id, captured_on, payout, conversion_rate, epc, gravity, refund_rate, recurring)
      values (v_offer, v_client, p_checked, (r -> 'market' ->> 'payout')::numeric, (r -> 'market' ->> 'conversion_rate')::numeric,
              (r -> 'market' ->> 'epc')::numeric, (r -> 'market' ->> 'gravity')::numeric, (r -> 'market' ->> 'refund_rate')::numeric,
              (r -> 'market' ->> 'recurring')::boolean)
      on conflict (offer_id, captured_on) do update set
        payout = coalesce(excluded.payout, offer_metrics.payout), conversion_rate = coalesce(excluded.conversion_rate, offer_metrics.conversion_rate),
        epc = coalesce(excluded.epc, offer_metrics.epc), gravity = coalesce(excluded.gravity, offer_metrics.gravity),
        refund_rate = coalesce(excluded.refund_rate, offer_metrics.refund_rate), recurring = coalesce(excluded.recurring, offer_metrics.recurring);
    end if;
  end loop;
  return v_new;
end;
$$;

-- AW-09: one decision that records the seller's rules, approves them, and
-- approves the product. The existing rules (C-03) and the checks above still apply.
create or replace function approve_candidate(
  p_offer uuid, p_terms_url text, p_compliance risk_level, p_restrictions risk_level, p_rules jsonb, p_score integer, p_explanation text
) returns void
language plpgsql set search_path = public, pg_temp as $$
declare
  v_client uuid;
begin
  select client_id into v_client from offers where id = p_offer;
  if v_client is null or not can_manage(v_client) then raise exception 'research_not_allowed'; end if;
  if p_terms_url is null or p_terms_url !~ '^https://[^[:space:]]+$' or p_compliance is null or p_restrictions is null then
    raise exception 'offer_terms_missing';
  end if;
  insert into offer_rules (offer_id, client_id, terms_url, compliance_risk, seller_restrictions, rules, approved, approved_by, approved_at)
  values (p_offer, v_client, p_terms_url, p_compliance, p_restrictions, coalesce(p_rules, '[]'), true, auth.uid(), now())
  on conflict (offer_id) do update set terms_url = excluded.terms_url, compliance_risk = excluded.compliance_risk,
    seller_restrictions = excluded.seller_restrictions, rules = excluded.rules, approved = true, approved_by = auth.uid(), approved_at = now();
  update offers set status = 'approved', score = p_score, channel = 'organic', explanation = p_explanation, provisional = false
   where id = p_offer;
end;
$$;

-- AW-10: adds products to a comparison, or updates the facts given for them.
create or replace function save_comparison(p_offer uuid, p_products jsonb) returns void
language plpgsql set search_path = public, pg_temp as $$
declare
  v_offer offers;
  v_product uuid;
  v_position smallint;
  p jsonb;
  f jsonb;
begin
  select * into v_offer from offers where id = p_offer;
  if v_offer.id is null or not can_manage(v_offer.client_id) then raise exception 'research_not_allowed'; end if;
  if v_offer.status <> 'approved' then raise exception 'comparison_needs_approved_offer'; end if;
  for p in select * from jsonb_array_elements(p_products) loop
    select id into v_product from aff_comparison_products
     where offer_id = p_offer and lower(btrim(name)) = lower(btrim(p ->> 'name'));
    if v_product is null then
      if lower(btrim(p ->> 'name')) = lower(btrim(v_offer.name)) then
        v_position := 0;
      else
        select n into v_position from generate_series(1, 5) n
         where not exists (select 1 from aff_comparison_products c where c.offer_id = p_offer and c.position = n) order by n limit 1;
        if v_position is null then raise exception 'comparison_full'; end if;
      end if;
      insert into aff_comparison_products (client_id, brand_id, offer_id, position, name, website_url)
      values (v_offer.client_id, v_offer.brand_id, p_offer, v_position, btrim(p ->> 'name'), p ->> 'website_url')
      returning id into v_product;
    elsif p ? 'website_url' then
      update aff_comparison_products set website_url = p ->> 'website_url' where id = v_product;
    end if;
    for f in select * from jsonb_array_elements(coalesce(p -> 'facts', '[]')) loop
      insert into aff_comparison_facts (product_id, client_id, criterion, value, source_url, checked_on, confirmed)
      values (v_product, v_offer.client_id, f ->> 'criterion', f ->> 'value', f ->> 'source_url', (f ->> 'checked_on')::date,
              coalesce((f ->> 'confirmed')::boolean, false))
      on conflict (product_id, criterion) do update set value = excluded.value, source_url = excluded.source_url,
        checked_on = excluded.checked_on, confirmed = excluded.confirmed;
    end loop;
  end loop;
end;
$$;

revoke all on function save_candidates(uuid, text, text, date, jsonb), save_comparison(uuid, jsonb),
  approve_candidate(uuid, text, risk_level, risk_level, jsonb, integer, text) from public, anon;
grant execute on function save_candidates(uuid, text, text, date, jsonb), save_comparison(uuid, jsonb),
  approve_candidate(uuid, text, risk_level, risk_level, jsonb, integer, text) to authenticated;
revoke all on function aff_research_stamp(), aff_offer_checks_before_approval(), aff_offer_check_withdraws() from public, anon, authenticated;

commit;
