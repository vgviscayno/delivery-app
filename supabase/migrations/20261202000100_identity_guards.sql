create or replace function app.identity_guards()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select array[
    'app.require_active_customer()',
    'app.require_active_driver()',
    'app.require_active_dispatcher()',
    'public.console_profile()'
  ]::text[]
$$;

comment on function app.identity_guards() is
  'The only functions that may raise insufficient_privilege (42501). Every client signs out on that code (ADR 0015).';

create or replace function app.unapproved_privilege_mentions()
returns table (function_name text)
language sql
stable
set search_path = ''
as $$
  select p.oid::pg_catalog.regprocedure::text
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app', 'policies')
    and p.prosrc ~* 'insufficient_privilege|42501'
    and p.oid <> 'app.unapproved_privilege_mentions()'::pg_catalog.regprocedure
    and p.oid::pg_catalog.regprocedure::text <> all (app.identity_guards())
    and not exists (
      select 1
      from pg_catalog.pg_depend d
      where d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass
        and d.objid = p.oid
        and d.deptype = 'e'
    )
  order by 1
$$;

comment on function app.unapproved_privilege_mentions() is
  'The identity-guard gate. Any row is a function outside app.identity_guards() whose body names insufficient_privilege or 42501; CI fails on it.';
