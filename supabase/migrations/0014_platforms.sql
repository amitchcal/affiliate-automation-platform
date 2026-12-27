-- =============================================================================
-- 0014: Affiliate platforms as data (AW-03, AW-05, AW-06, AW-07)
--
-- A platform (ClickBank, Amazon Associates, any other network) is a set of
-- rows, not code: what is known about it, what the app can do with it and in
-- which mode, its rules, and its account-opening guide. The owner adds or
-- updates one with a form (save_platform). Only a capability in mode "auto"
-- needs code, so a platform without an adapter in the code cannot claim one.
--
--   * A fact or rule without a value is "Unknown". A value always has a source
--     link and the date it was checked; the database refuses one without.
--   * aff_platform_accounts records how far a brand's application has got. It
--     has no place for a password, key, tax, bank or identity detail, and its
--     public name field refuses values that look like one.
--
-- One transaction. Safe to run more than once: figures already present,
-- including ones the owner has edited, are left alone.
-- =============================================================================
begin;

-- ----------------------------------------------------------------------------
-- 1. Platforms. Shared by all clients; written by the owner only.
-- ----------------------------------------------------------------------------
create table if not exists aff_platforms (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9][a-z0-9_]{1,59}$'),
  name text not null check (length(btrim(name)) between 2 and 80),
  adapter text not null default 'manual' check (adapter in ('clickbank', 'amazon', 'manual')),
  website_url text check (website_url ~ '^https://[^[:space:]]+$'),
  account_name_label text not null default 'Account name' check (length(account_name_label) <= 60),
  needs_live_site boolean,                       -- null = Unknown
  suggested boolean not null default true,       -- false = never recommended, only chosen by hand
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists aff_platform_facts (
  platform_id uuid not null references aff_platforms (id) on delete cascade,
  fact text not null check (fact in ('approval_difficulty', 'commission', 'cookie_period', 'payout_india', 'minimum_payout', 'api_access')),
  value text check (length(btrim(value)) between 1 and 300),
  rating smallint check (rating between 0 and 2),  -- our reading: 0 hard for a beginner, 1 fair, 2 good
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  checked_on date,
  note text check (length(note) <= 400),
  primary key (platform_id, fact),
  constraint fact_value_has_source check (value is null or (source_url is not null and checked_on is not null)),
  constraint fact_unknown_has_no_rating check (value is not null or rating is null)
);

create table if not exists aff_platform_capabilities (
  platform_id uuid not null references aff_platforms (id) on delete cascade,
  capability text not null check (capability in ('search_products', 'get_details', 'create_link', 'fetch_reports')),
  mode text not null default 'guided' check (mode in ('auto', 'assisted', 'guided')),
  note text check (length(note) <= 300),
  primary key (platform_id, capability)
);

create table if not exists aff_platform_rules (
  id uuid primary key default gen_random_uuid(),
  platform_id uuid not null references aff_platforms (id) on delete cascade,
  area text not null check (area in ('domain', 'trademark', 'image', 'price', 'disclosure', 'email', 'paid_ads')),
  rule text check (length(btrim(rule)) between 1 and 500),
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  last_checked date,
  unique (platform_id, area),
  constraint rule_has_source check (rule is null or (source_url is not null and last_checked is not null))
);

create table if not exists aff_platform_guide (
  platform_id uuid not null references aff_platforms (id) on delete cascade,
  position smallint not null check (position between 1 and 30),
  instruction text not null check (length(btrim(instruction)) between 3 and 500),
  link text check (link ~ '^https://[^[:space:]]+$'),
  expect text check (length(expect) <= 300),
  common_error text check (length(common_error) <= 400),
  primary key (platform_id, position)
);

-- "auto" means code exists. The manual adapter has none.
create or replace function aff_capability_needs_adapter() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.mode = 'auto' and exists (select 1 from aff_platforms p where p.id = new.platform_id and p.adapter = 'manual') then
    raise exception 'platform_auto_needs_adapter';
  end if;
  return new;
end;
$$;
drop trigger if exists aff_capability_needs_adapter on aff_platform_capabilities;
create trigger aff_capability_needs_adapter before insert or update on aff_platform_capabilities
  for each row execute function aff_capability_needs_adapter();

-- ----------------------------------------------------------------------------
-- 2. A brand's account with a platform (AW-06).
-- ----------------------------------------------------------------------------
create table if not exists aff_platform_accounts (
  brand_id uuid not null,
  client_id uuid not null,
  platform_id uuid not null references aff_platforms (id),
  status text not null default 'not_started' check (status in ('not_started', 'applied', 'approved', 'rejected')),
  public_name text,          -- a nickname or Associates ID, as shown in links
  rejection_reason text check (rejection_reason in ('content', 'trademark', 'links', 'details', 'country', 'other')),
  status_changed_at timestamptz not null default now(),
  updated_by uuid,
  primary key (brand_id, platform_id),
  constraint aff_platform_accounts_brand_client_match
    foreign key (brand_id, client_id) references brands (id, client_id) on delete cascade,
  -- Letters, digits, dot, dash, underscore; at most 40. No email, no long run
  -- of digits (bank, card, phone, tax numbers), no Indian PAN, no API key.
  constraint public_name_is_public check (
    public_name is null or (
      public_name ~ '^[A-Za-z0-9._-]{2,40}$'
      and public_name !~ '[0-9]{7,}'
      and public_name !~* '^[a-z]{5}[0-9]{4}[a-z]$'
      and public_name !~* '^(api|sk|pk|key|dev|clerk)[-_]'
    )
  ),
  constraint reason_only_when_rejected check (status = 'rejected' or rejection_reason is null)
);

create or replace function aff_platform_accounts_stamp() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_by := auth.uid();
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.status_changed_at := now();
  else
    new.status_changed_at := old.status_changed_at;
  end if;
  return new;
end;
$$;
drop trigger if exists aff_platform_accounts_stamp on aff_platform_accounts;
create trigger aff_platform_accounts_stamp before insert or update on aff_platform_accounts
  for each row execute function aff_platform_accounts_stamp();
drop trigger if exists aff_module_platform_accounts on aff_platform_accounts;
create trigger aff_module_platform_accounts before insert or update on aff_platform_accounts
  for each row execute function enforce_brand_module('affiliate');

-- ----------------------------------------------------------------------------
-- 3. Audit: what the app says about a platform, its rules, and accounts.
-- ----------------------------------------------------------------------------
drop trigger if exists audit_aff_platforms on aff_platforms;
create trigger audit_aff_platforms after insert or update or delete on aff_platforms
  for each row execute function audit_row();
drop trigger if exists audit_aff_platform_rules on aff_platform_rules;
create trigger audit_aff_platform_rules after insert or update or delete on aff_platform_rules
  for each row execute function audit_row();
drop trigger if exists audit_aff_platform_accounts on aff_platform_accounts;
create trigger audit_aff_platform_accounts after insert or update or delete on aff_platform_accounts
  for each row execute function audit_row();

-- ----------------------------------------------------------------------------
-- 4. Access. Any member with a full sign-in reads platforms (T-05): access_ok()
--    itself is internal, so a policy reaches it through this wrapper.
-- ----------------------------------------------------------------------------
create or replace function can_read_platforms() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select access_ok() and exists (select 1 from memberships where user_id = auth.uid());
$$;
revoke all on function can_read_platforms() from public, anon;
grant execute on function can_read_platforms() to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['aff_platforms', 'aff_platform_facts', 'aff_platform_capabilities', 'aff_platform_rules', 'aff_platform_guide'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select using (can_read_platforms())', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_write', t);
    execute format('create policy %I on %I for all using (is_owner()) with check (is_owner())', t || '_write', t);
  end loop;
end $$;

alter table aff_platform_accounts enable row level security;
revoke all on aff_platform_accounts from anon;
drop policy if exists aff_platform_accounts_read on aff_platform_accounts;
create policy aff_platform_accounts_read on aff_platform_accounts for select using (has_client_access(client_id));
drop policy if exists aff_platform_accounts_write on aff_platform_accounts;
create policy aff_platform_accounts_write on aff_platform_accounts for all
  using (can_manage(client_id)) with check (can_manage(client_id));

-- ----------------------------------------------------------------------------
-- 5. The "Add platform" form (AW-07): everything in one transaction. A new
--    platform gets the manual adapter with every capability GUIDED. Editing
--    never changes the adapter, the key or the capabilities.
-- ----------------------------------------------------------------------------
create or replace function save_platform(p_platform uuid, p jsonb) returns uuid
language plpgsql set search_path = public, pg_temp as $$
declare
  v_id uuid := p_platform;
  v_key text;
begin
  if not is_owner() then raise exception 'platform_not_allowed'; end if;
  if v_id is null then
    v_key := left(btrim(regexp_replace(lower(coalesce(p ->> 'name', '')), '[^a-z0-9]+', '_', 'g'), '_'), 60);
    if exists (select 1 from aff_platforms where key = v_key or lower(name) = lower(btrim(p ->> 'name'))) then
      raise exception 'platform_exists';
    end if;
    insert into aff_platforms (key, name, website_url, account_name_label, needs_live_site)
    values (v_key, btrim(p ->> 'name'), p ->> 'website_url', coalesce(p ->> 'account_name_label', 'Account name'),
            (p ->> 'needs_live_site')::boolean)
    returning id into v_id;
    insert into aff_platform_capabilities (platform_id, capability, mode, note)
    select v_id, c, 'guided', 'By hand, with instructions.'
    from unnest(array['search_products', 'get_details', 'create_link', 'fetch_reports']) c;
  else
    update aff_platforms
       set name = btrim(p ->> 'name'), website_url = p ->> 'website_url',
           account_name_label = coalesce(p ->> 'account_name_label', 'Account name'),
           needs_live_site = (p ->> 'needs_live_site')::boolean,
           active = coalesce((p ->> 'active')::boolean, true), updated_at = now()
     where id = v_id;
    if not found then raise exception 'platform_not_found'; end if;
  end if;

  insert into aff_platform_facts (platform_id, fact, value, rating, source_url, checked_on, note)
  select v_id, f ->> 'fact', f ->> 'value', (f ->> 'rating')::smallint, f ->> 'source_url', (f ->> 'checked_on')::date, f ->> 'note'
  from jsonb_array_elements(coalesce(p -> 'facts', '[]')) f
  on conflict (platform_id, fact) do update
    set value = excluded.value, rating = excluded.rating, source_url = excluded.source_url,
        checked_on = excluded.checked_on, note = excluded.note;

  insert into aff_platform_rules (platform_id, area, rule, source_url, last_checked)
  select v_id, r ->> 'area', r ->> 'rule', r ->> 'source_url', (r ->> 'last_checked')::date
  from jsonb_array_elements(coalesce(p -> 'rules', '[]')) r
  on conflict (platform_id, area) do update
    set rule = excluded.rule, source_url = excluded.source_url, last_checked = excluded.last_checked;

  if p ? 'guide' then
    delete from aff_platform_guide where platform_id = v_id;
    insert into aff_platform_guide (platform_id, position, instruction, link, expect, common_error)
    select v_id, g.ord::smallint, g.item ->> 'instruction', g.item ->> 'link', g.item ->> 'expect', g.item ->> 'common_error'
    from jsonb_array_elements(p -> 'guide') with ordinality g(item, ord);
  end if;
  return v_id;
end;
$$;
revoke all on function save_platform(uuid, jsonb) from public, anon;
grant execute on function save_platform(uuid, jsonb) to authenticated;
revoke all on function aff_capability_needs_adapter(), aff_platform_accounts_stamp() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. The first platforms, from official pages read on 27 December 2026.
--    An empty value is "Unknown", never a guess.
-- ----------------------------------------------------------------------------
insert into aff_platforms (key, name, adapter, website_url, account_name_label, needs_live_site, suggested) values
  ('clickbank', 'ClickBank', 'clickbank', 'https://www.clickbank.com', 'Account nickname', false, true),
  ('amazon_associates', 'Amazon Associates', 'amazon', 'https://affiliate-program.amazon.com', 'Associates ID', true, true),
  ('other_network', 'Another network (by hand)', 'manual', null, 'Account name', null, false)
on conflict (key) do nothing;

insert into aff_platform_facts (platform_id, fact, value, rating, source_url, checked_on, note)
select p.id, v.fact, v.value, v.rating::smallint, v.source_url, v.checked_on::date, v.note
from aff_platforms p join (values
  ('clickbank', 'approval_difficulty', 'Open sign-up with email confirmation. Some sellers approve affiliates one by one.', 2, 'https://support.clickbank.com/en/articles/10535073-faq', '2026-12-27', null),
  ('clickbank', 'commission', 'Set by each seller, as a percentage or a fixed amount per sale.', 2, 'https://support.clickbank.com/en/articles/10535292', '2026-12-27', 'Check the figure on each product before choosing it.'),
  ('clickbank', 'cookie_period', '60 days after the click.', 2, 'https://support.clickbank.com/en/articles/10535280', '2026-12-27', null),
  ('clickbank', 'payout_india', 'International direct deposit to an Indian bank account, about 4 to 5 days.', 2, 'https://intercom.help/clickbank-onboarding/en/articles/10535132', '2026-12-27', null),
  ('clickbank', 'minimum_payout', 'You choose from US$10 upwards. The first payment also needs five sales using at least two payment methods.', 1, 'https://support.clickbank.com/en/articles/10535135-how-is-my-payment-amount-determined', '2026-12-27', null),
  ('clickbank', 'api_access', 'Sales report available to affiliates. The products interface is for sellers only.', 1, 'https://intercom.help/clickbank-onboarding/en/articles/10535395', '2026-12-27', null),
  ('amazon_associates', 'approval_difficulty', 'Your own website with original content first, then three qualifying sales within 180 days. Your own orders do not count.', 0, 'https://affiliate-program.amazon.com/help/node/topic/G8TW5AE9XL2VX9VM', '2026-12-27', null),
  ('amazon_associates', 'commission', 'A percentage that depends on the product category.', 1, 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27', 'See the rate appendix linked from Amazon''s policy page.'),
  ('amazon_associates', 'cookie_period', '24 hours after the click. An item added to the cart in that time counts if ordered within 89 days.', 0, 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27', null),
  ('amazon_associates', 'payout_india', null::text, null::int, null::text, null::text, 'Amazon lists bank transfer, gift card and cheque. Whether a bank transfer reaches an Indian account was not confirmed. To find out: open Account Settings, then Change Payment Method, in your Associates account.'),
  ('amazon_associates', 'minimum_payout', 'US$10 by gift card or bank transfer. US$100 by cheque.', 2, 'https://affiliate-program.amazon.com/gp/associates/help/t3/a2', '2026-12-27', null),
  ('amazon_associates', 'api_access', 'Creators API, only after 10 qualifying sales in the past 30 days.', 0, 'https://affiliate-program.amazon.com/creatorsapi/docs/', '2026-12-27', null),
  ('other_network', 'approval_difficulty', null::text, null::int, null::text, null::text, 'Find this in the platform''s own help pages, then record it with its link.'),
  ('other_network', 'commission', null::text, null::int, null::text, null::text, 'Find this in the platform''s own help pages, then record it with its link.'),
  ('other_network', 'cookie_period', null::text, null::int, null::text, null::text, 'Find this in the platform''s own help pages, then record it with its link.'),
  ('other_network', 'payout_india', null::text, null::int, null::text, null::text, 'Find this in the platform''s own help pages, then record it with its link.'),
  ('other_network', 'minimum_payout', null::text, null::int, null::text, null::text, 'Find this in the platform''s own help pages, then record it with its link.'),
  ('other_network', 'api_access', null::text, null::int, null::text, null::text, 'Find this in the platform''s own help pages, then record it with its link.')
) v(key, fact, value, rating, source_url, checked_on, note) on v.key = p.key
on conflict (platform_id, fact) do nothing;

insert into aff_platform_capabilities (platform_id, capability, mode, note)
select p.id, v.capability, v.mode, v.note
from aff_platforms p join (values
  ('clickbank', 'search_products', 'assisted', 'You paste figures from the marketplace; ClickBank has no product search interface for affiliates.'),
  ('clickbank', 'get_details', 'assisted', 'You paste the details from the seller''s affiliate page.'),
  ('clickbank', 'create_link', 'assisted', 'You copy your HopLink from the marketplace and paste it.'),
  ('clickbank', 'fetch_reports', 'auto', 'Sales are read with your ClickBank key, which is kept on the server.'),
  ('amazon_associates', 'search_products', 'guided', 'By hand until the account qualifies for the Creators API.'),
  ('amazon_associates', 'get_details', 'guided', 'By hand until the account qualifies for the Creators API.'),
  ('amazon_associates', 'create_link', 'guided', 'By hand until the account qualifies for the Creators API.'),
  ('amazon_associates', 'fetch_reports', 'guided', 'By hand until the account qualifies for the Creators API.'),
  ('other_network', 'search_products', 'guided', 'By hand, with instructions.'),
  ('other_network', 'get_details', 'guided', 'By hand, with instructions.'),
  ('other_network', 'create_link', 'guided', 'By hand, with instructions.'),
  ('other_network', 'fetch_reports', 'guided', 'By hand, with instructions.')
) v(key, capability, mode, note) on v.key = p.key
on conflict (platform_id, capability) do nothing;

insert into aff_platform_rules (platform_id, area, rule, source_url, last_checked)
select p.id, v.area, v.rule, v.source_url, v.last_checked::date
from aff_platforms p join (values
  ('clickbank', 'domain', 'Do not use another company''s trademark, or a variation or misspelling of it, in a domain name or username.', 'https://intercom.help/clickbank-onboarding/en/articles/10535337', '2026-12-27'),
  ('clickbank', 'trademark', 'Use a seller''s marks only as its guidelines allow. Do not use the ClickBank logo without permission.', 'https://intercom.help/clickbank-onboarding/en/articles/10535354', '2026-12-27'),
  ('clickbank', 'image', null::text, null::text, null::text),
  ('clickbank', 'price', 'No invented or fake sale prices, false scarcity or countdown timers.', 'https://intercom.help/clickbank-onboarding/en/articles/10535354', '2026-12-27'),
  ('clickbank', 'disclosure', 'Disclose that you are paid, clearly and close to the claim. Never pose as a neutral third party comparing products.', 'https://intercom.help/clickbank-onboarding/en/articles/10535354', '2026-12-27'),
  ('clickbank', 'email', 'Follow the CAN-SPAM and COPPA laws. Never collect addresses by automated means.', 'https://intercom.help/clickbank-onboarding/en/articles/10535337', '2026-12-27'),
  ('clickbank', 'paid_ads', 'The contract restricts advertising on ClickBank''s own name. Check each seller''s terms before advertising on its name.', 'https://intercom.help/clickbank-onboarding/en/articles/10535337', '2026-12-27'),
  ('amazon_associates', 'domain', 'No Amazon trademark, or variant of one, in a domain, subdomain or social media username.', 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27'),
  ('amazon_associates', 'trademark', 'Follow Amazon''s Trademark Guidelines. Never imply that Amazon endorses you.', 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27'),
  ('amazon_associates', 'image', 'Use only images Amazon supplies. Do not store them; a link to an image may be kept for up to 24 hours.', 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27'),
  ('amazon_associates', 'price', 'Show a price only if Amazon serves it or it comes from the Creators API under the licence rules.', 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27'),
  ('amazon_associates', 'disclosure', 'State clearly on the site: "As an Amazon Associate I earn from qualifying purchases."', 'https://affiliate-program.amazon.com/help/operating/agreement', '2026-12-27'),
  ('amazon_associates', 'email', 'Links only to people who opted in. No printed material, ebooks or mailings.', 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27'),
  ('amazon_associates', 'paid_ads', 'Do not bid on Amazon''s names or misspellings. Advertisements must lead to your site, not straight to Amazon.', 'https://affiliate-program.amazon.com/help/operating/policies', '2026-12-27'),
  ('other_network', 'domain', null::text, null::text, null::text),
  ('other_network', 'trademark', null::text, null::text, null::text),
  ('other_network', 'image', null::text, null::text, null::text),
  ('other_network', 'price', null::text, null::text, null::text),
  ('other_network', 'disclosure', null::text, null::text, null::text),
  ('other_network', 'email', null::text, null::text, null::text),
  ('other_network', 'paid_ads', null::text, null::text, null::text)
) v(key, area, rule, source_url, last_checked) on v.key = p.key
on conflict (platform_id, area) do nothing;

-- Only for a platform with no guide yet, so an edited guide is never mixed with this one.
insert into aff_platform_guide (platform_id, position, instruction, link, expect, common_error)
select p.id, v.position::smallint, v.instruction, v.link, v.expect, v.common_error
from aff_platforms p join (values
  ('clickbank', 1, 'Open ClickBank and start the sign-up form. Use a current browser with cookies switched on.', 'https://www.clickbank.com', 'A form asking for country, name, phone, email and password.', 'A blocked form usually means cookies or JavaScript are off.'),
  ('clickbank', 2, 'Fill in the form, press Continue to Terms and Conditions, read them, then press Join ClickBank!', null::text, 'Your new ClickBank home page.', 'The password needs two lowercase letters, two capitals, two numbers and two special characters, with no spaces.'),
  ('clickbank', 3, 'Open the Profile tab and complete your profile on ClickBank''s own page.', null::text, 'The profile shows as saved.', 'ClickBank asks for a tax number here. Its help page describes only US numbers, so if you are outside the US, ask ClickBank support what to enter.'),
  ('clickbank', 4, 'Open the Accounts tab, press Create an Account, choose Affiliate as the account type, enter a nickname and press Sign Up.', null::text, 'Your nickname in the Nickname column.', 'A nickname cannot be changed later, and other people see it. Do not use a seller''s brand name.'),
  ('clickbank', 5, 'Open the confirmation email and press its link, in the same browser on a computer.', null::text, 'ClickBank confirms your email address.', 'Not received? Check spam, and use only the newest email.'),
  ('clickbank', 6, 'Select your nickname, open Account Settings, and enter your payment details on ClickBank''s page.', null::text, 'Your payment method and threshold are listed.', 'Payment starts only after five sales using at least two payment methods.'),
  ('clickbank', 7, 'Come back here, set the status to Approved and record your nickname.', null::text, 'Step 3 shows as done.', null::text),
  ('amazon_associates', 1, 'Publish your site first, with original content. Amazon suggests at least 10 posts, recent and open to everyone.', 'https://affiliate-program.amazon.com/help/node/topic/G8TW5AE9XL2VX9VM', 'Your site opens without a password.', 'Applying with too little original content is a listed reason for rejection.'),
  ('amazon_associates', 2, 'Open Amazon Associates for the country your readers shop in and press Sign up.', 'https://affiliate-program.amazon.com', 'A form asking about you and your website.', null::text),
  ('amazon_associates', 3, 'List every website you will use, then finish the form on Amazon''s own page.', null::text, 'Your Associates ID, which ends in a number such as -20.', 'Links used on a site that you did not list can cause rejection.'),
  ('amazon_associates', 4, 'Come back here and set the status to Applied. Record your Associates ID.', null::text, 'Step 3 shows Applied.', null::text),
  ('amazon_associates', 5, 'Add your tagged links to your pages. Amazon reviews the account after three qualifying sales within 180 days.', null::text, 'An email from Amazon with its decision.', 'Your own purchases do not count.'),
  ('amazon_associates', 6, 'When Amazon replies, set the status to Approved or Rejected here.', null::text, 'Step 3 shows the new status.', null::text),
  ('other_network', 1, 'Open the platform''s own website and find its affiliate or partner sign-up page.', null::text, 'A sign-up form on the platform''s own address.', 'Check the address carefully. Do not follow a sign-up link from an email or advertisement.'),
  ('other_network', 2, 'Read its terms on websites, brand names, advertising and payment to your country before you apply.', null::text, 'You know whether a live website is needed first.', null::text),
  ('other_network', 3, 'Complete the form on the platform''s site, then set the status to Applied here.', null::text, 'Step 3 shows Applied.', null::text),
  ('other_network', 4, 'When it replies, set the status to Approved or Rejected here.', null::text, 'Step 3 shows the new status.', null::text)
) v(key, position, instruction, link, expect, common_error) on v.key = p.key
where not exists (select 1 from aff_platform_guide g where g.platform_id = p.id);

commit;
