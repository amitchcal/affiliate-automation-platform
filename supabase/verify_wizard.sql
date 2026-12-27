-- Launch wizard and platforms (AW-01 to AW-07), migrations 0013 and 0014.
-- Run the whole file after applying both. Every row should read "ok"; the last
-- row is information.
select 'a brand can exist without a domain' as check,
       case when (select is_nullable from information_schema.columns
                  where table_schema = 'public' and table_name = 'brands' and column_name = 'domain') = 'YES'
            then 'ok' else 'missing: run 0013_wizard.sql' end as result
union all
select 'a brand''s domain cannot be cleared, and legal pages need one',
       case when (select count(*) from pg_trigger where tgname in ('brands_keep_domain', 'site_pages_need_domain')) = 2
             and pg_get_functiondef(to_regprocedure('public.set_up_site(uuid)')) like '%site_domain_missing%'
            then 'ok' else 'missing' end
union all
select 'all 7 new tables have row-level security and rules',
       case when (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relrowsecurity
                  and c.relname in ('wizard_steps', 'aff_platforms', 'aff_platform_facts', 'aff_platform_capabilities',
                                    'aff_platform_rules', 'aff_platform_guide', 'aff_platform_accounts')
                  and (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) = 2) = 7
            then 'ok' else 'no' end
union all
select 'visitors have no access to any of them',
       case when not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                  and (table_name = 'wizard_steps' or table_name like 'aff\_platform%'))
            then 'ok' else 'no' end
union all
select 'only the owner can add or change a platform',
       case when pg_get_functiondef(to_regprocedure('public.save_platform(uuid, jsonb)')) like '%is_owner()%'
             and not has_function_privilege('anon', 'public.save_platform(uuid, jsonb)', 'execute')
            then 'ok' else 'no' end
union all
select 'every known figure and rule has a source and a date',
       case when exists (select 1 from pg_constraint where conname = 'fact_value_has_source')
             and exists (select 1 from pg_constraint where conname = 'rule_has_source')
            then 'ok' else 'missing: run 0014_platforms.sql' end
union all
select 'the three first platforms are loaded with their guides',
       case when (select count(distinct p.key) from aff_platforms p join aff_platform_guide g on g.platform_id = p.id
                  where p.key in ('clickbank', 'amazon_associates', 'other_network')) = 3
            then 'ok' else 'no' end
union all
select 'account changes are audited',
       case when exists (select 1 from pg_trigger where tgname = 'audit_aff_platform_accounts') then 'ok' else 'missing' end
union all
select 'platforms (information)', (select string_agg(name, ', ' order by name) from aff_platforms);
