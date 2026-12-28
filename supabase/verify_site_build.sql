-- Site build and compliance gate (AW-11 to AW-15), migrations 0016 and 0017.
-- Run the whole file after applying both. Every row should read "ok".
select 'all 4 new tables have row-level security' as check,
       case when (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity
                  and relname in ('aff_brand_names', 'aff_images', 'aff_original_notes', 'aff_compliance_runs')) = 4 then 'ok' else 'missing' end as result
union all
select 'visitors have no access to any of them',
       case when not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                  and table_name in ('aff_brand_names', 'aff_images', 'aff_original_notes', 'aff_compliance_runs')) then 'ok' else 'no' end
union all
select 'a domain cannot use a seller''s or rival''s name',
       case when exists (select 1 from pg_trigger where tgname = 'aff_brand_domain_rules') then 'ok' else 'missing' end
union all
select 'notes and pictures cannot be edited, or removed while shown',
       case when not exists (select 1 from pg_policies where tablename in ('aff_original_notes', 'aff_images') and cmd in ('UPDATE', 'ALL'))
             and (select count(*) from pg_trigger where tgname in ('aff_images_in_use', 'aff_notes_in_use')) = 2 then 'ok' else 'no' end
union all
select 'publishing needs a current compliance pass',
       case when exists (select 1 from pg_trigger where tgname = 'site_pages_compliance_gate') then 'ok' else 'missing: run 0017' end
union all
select 'only the server can record a compliance result',
       case when has_function_privilege('service_role', 'record_compliance_run(uuid, uuid, text, jsonb)', 'execute')
             and not has_function_privilege('authenticated', 'record_compliance_run(uuid, uuid, text, jsonb)', 'execute')
             and not has_function_privilege('anon', 'record_compliance_run(uuid, uuid, text, jsonb)', 'execute') then 'ok' else 'no' end
union all
select 'visitors can read published pages',
       case when has_function_privilege('anon', 'public_page(text, text)', 'execute') and has_function_privilege('anon', 'public_site(text)', 'execute') then 'ok' else 'no' end
union all
select 'the compliance check''s own functions are private',
       case when not has_function_privilege('authenticated', 'compliance_snapshot(uuid)', 'execute')
             and not has_function_privilege('anon', 'compliance_snapshot(uuid)', 'execute') then 'ok' else 'no' end;
