-- =============================================================================
-- 0013: The launch wizard's saved state, and brands without a domain
-- (AW-01 to AW-04; W-01, W-02, W-03)
--
-- Before this file a brand could be created only in SQL and needed a domain.
-- After it:
--   * a brand may exist without a domain until one is chosen. Nothing that
--     prints the domain can run before then: a site cannot be set up, and a
--     standard page cannot be created, for a brand without one. Once set, a
--     domain can be changed but not cleared;
--   * wizard_steps keeps one row per brand and step: the answers, the status,
--     the mode the step runs in, and the last failure. Members of the client
--     read it; the owner and operators write it.
--
-- wizard_steps is a core table and knows nothing about any module.
-- One transaction. Safe to run more than once.
-- =============================================================================
begin;

-- ----------------------------------------------------------------------------
-- 1. Brands without a domain (AW-04).
-- ----------------------------------------------------------------------------
alter table brands alter column domain drop not null;

create or replace function brands_keep_domain() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.domain is not null and nullif(btrim(new.domain), '') is null then
    raise exception 'brand_domain_cannot_be_cleared';
  end if;
  return new;
end;
$$;
drop trigger if exists brands_keep_domain on brands;
create trigger brands_keep_domain before update of domain on brands
  for each row execute function brands_keep_domain();

-- A page made from a template prints the domain in its legal text.
create or replace function site_pages_need_domain() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.template_key is not null and exists (
    select 1 from brands b where b.id = new.brand_id and b.domain is null and can_manage(b.client_id)
  ) then
    raise exception 'page_domain_missing';
  end if;
  return new;
end;
$$;
drop trigger if exists site_pages_need_domain on site_pages;
create trigger site_pages_need_domain before insert on site_pages
  for each row execute function site_pages_need_domain();

-- Unchanged from 0010 except for the site_domain_missing refusal.
create or replace function set_up_site(p_brand uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_brand brands;
begin
  select * into v_brand from brands where id = p_brand;
  if not found or not can_manage(v_brand.client_id) then raise exception 'site_not_allowed'; end if;
  if not brand_has_module(p_brand, 'affiliate') then raise exception 'site_module_off'; end if;
  if v_brand.domain is null then raise exception 'site_domain_missing'; end if;
  if exists (select 1 from site_launch_checklist(p_brand) c where c.key = 'details' and not c.passed) then
    raise exception 'site_details_missing';
  end if;
  insert into aff_sites (brand_id, client_id, status_changed_by)
  values (p_brand, v_brand.client_id, auth.uid())
  on conflict (brand_id) do nothing;
  if found then
    insert into audit_log (client_id, actor_id, actor_type, action, entity, entity_id, after)
    values (v_brand.client_id, auth.uid(), 'user', 'site_set_up', 'aff_sites', p_brand::text,
            jsonb_build_object('template', 'standard'));
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. wizard_steps (AW-01, AW-02, AW-03). No row means "not started".
-- ----------------------------------------------------------------------------
create table if not exists wizard_steps (
  brand_id uuid not null,
  client_id uuid not null,
  step_key text not null check (step_key ~ '^[a-z][a-z_]{1,39}$'),
  status text not null default 'in_progress' check (status in ('in_progress', 'done')),
  mode text not null default 'guided' check (mode in ('auto', 'assisted', 'guided')),
  answers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(answers) = 'object' and length(answers::text) <= 20000),
  last_error text check (length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  completed_at timestamptz,
  primary key (brand_id, step_key),
  constraint wizard_steps_brand_client_match
    foreign key (brand_id, client_id) references brands (id, client_id) on delete cascade
);
alter table wizard_steps enable row level security;

-- Who and when are the database's to say, not the request's.
create or replace function wizard_steps_stamp() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if new.status <> 'done' then
    new.completed_at := null;
  elsif tg_op = 'INSERT' or old.status <> 'done' then
    new.completed_at := now();
  else
    new.completed_at := old.completed_at;
  end if;
  return new;
end;
$$;
drop trigger if exists wizard_steps_stamp on wizard_steps;
create trigger wizard_steps_stamp before insert or update on wizard_steps
  for each row execute function wizard_steps_stamp();

drop policy if exists wizard_steps_read on wizard_steps;
create policy wizard_steps_read on wizard_steps for select using (has_client_access(client_id));
drop policy if exists wizard_steps_write on wizard_steps;
create policy wizard_steps_write on wizard_steps for all
  using (can_manage(client_id)) with check (can_manage(client_id));

-- ----------------------------------------------------------------------------
-- 3. Privileges.
-- ----------------------------------------------------------------------------
revoke all on wizard_steps from anon;
revoke all on function brands_keep_domain(), site_pages_need_domain(), wizard_steps_stamp() from public, anon, authenticated;
revoke all on function set_up_site(uuid) from public, anon;
grant execute on function set_up_site(uuid) to authenticated;

commit;
