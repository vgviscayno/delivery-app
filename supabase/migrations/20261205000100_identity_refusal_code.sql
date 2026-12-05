create or replace function public.console_profile()
returns table (id uuid, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select p.id, u.email::text
    from app.profiles p
    join auth.users u on u.id = p.id
    where p.id = auth.uid()
      and p.role = 'dispatcher'
      and p.active;

  if not found then
    raise exception 'only an active dispatcher may use the console'
      using errcode = 'PT403';
  end if;
end
$$;

create or replace function app.require_active_dispatcher()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not policies.is_active_dispatcher() then
    raise exception 'only an active dispatcher may change the shop settings'
      using errcode = 'PT403';
  end if;

  return auth.uid();
end
$$;

create or replace function app.require_active_driver()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from app.profiles p
    where p.id = auth.uid() and p.role = 'driver' and p.active
  ) then
    raise exception 'only an active driver may use the driver app'
      using errcode = 'PT403';
  end if;

  return auth.uid();
end
$$;

create or replace function app.require_active_customer()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from app.profiles p
    where p.id = auth.uid() and p.role = 'customer' and p.active
  ) then
    raise exception 'only an active customer may use the customer app'
      using errcode = 'PT403';
  end if;

  return auth.uid();
end
$$;

comment on function public.console_profile() is
  'The signed-in dispatcher. Raises PT403 for any other account, active or not.';
comment on function public.update_shop_settings(integer, integer, integer, text, time, integer, time) is
  'Replaces every scalar shop setting but the QR Ph image. Active dispatchers only; raises PT403 otherwise.';
comment on function public.go_on_duty() is
  'Puts the signed-in driver On duty and returns them. Raises PT403 for anyone but an active driver.';
comment on function public.go_off_duty() is
  'Takes the signed-in driver off duty and returns them. Raises PT403 for anyone but an active driver.';
comment on function public.driver_profile() is
  'The signed-in driver. Raises PT403 for anyone but an active driver.';

update app.access_matrix
   set note = replace(note, 'insufficient_privilege', 'PT403')
 where note like '%insufficient_privilege%';

comment on function app.identity_guards() is
  'The only functions that may raise PT403. Every client signs out on that code, and Postgres never raises it itself (ADR 0015).';

drop function app.unapproved_privilege_mentions();

create function app.unapproved_refusal_mentions()
returns table (function_name text)
language sql
stable
set search_path = ''
as $$
  select p.oid::pg_catalog.regprocedure::text
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app', 'policies')
    and p.prosrc ~* 'PT403'
    and p.oid <> 'app.unapproved_refusal_mentions()'::pg_catalog.regprocedure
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

comment on function app.unapproved_refusal_mentions() is
  'The identity-guard gate. Any row is a function outside app.identity_guards() whose body names PT403; CI fails on it.';
