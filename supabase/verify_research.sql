-- Product research (AW-08 to AW-10), migration 0015. Run the whole file after
-- applying it. Every row should read "ok"; the last row is information.
select 'both scoring profiles have a default' as check,
       case when (select count(distinct profile) from scoring_configs where client_id is null) = 2 then 'ok' else 'missing: run 0015_research.sql' end as result
union all
select 'search weights must be complete and total 100',
       case when (select count(*) from pg_constraint where conname in ('search_weights_complete', 'weights_total_100')) = 2 then 'ok' else 'missing' end
union all
select 'all 4 new tables have row-level security',
       case when (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity
                  and relname in ('aff_facts', 'aff_offer_checks', 'aff_comparison_products', 'aff_comparison_facts')) = 4 then 'ok' else 'no' end
union all
select 'visitors have no access to any of them',
       case when not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                  and table_name in ('aff_facts', 'aff_offer_checks', 'aff_comparison_products', 'aff_comparison_facts')) then 'ok' else 'no' end
union all
select 'every figure needs a source',
       case when (select count(*) from pg_constraint where conname in ('aff_fact_has_source', 'check_has_source', 'comparison_fact_has_source')) = 3 then 'ok' else 'missing' end
union all
select 'a reason to reject blocks approval, and withdraws it later',
       case when (select count(*) from pg_trigger where tgname in ('offers_checks_before_approval', 'aff_offer_check_withdraws')) = 2 then 'ok' else 'missing' end
union all
select 'rejection checks cannot be deleted',
       case when not exists (select 1 from pg_policies where tablename = 'aff_offer_checks' and cmd in ('DELETE', 'ALL')) then 'ok' else 'no' end
union all
select 'search weights (information)', (select weights::text from scoring_configs where client_id is null and profile = 'search');
