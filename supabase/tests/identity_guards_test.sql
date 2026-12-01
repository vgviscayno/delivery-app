begin;
select plan(4);

select is_empty(
  $$ select * from app.unapproved_privilege_mentions() $$,
  'only the identity guards raise insufficient_privilege'
);

create function public.privilege_probe() returns void language plpgsql as $probe$
begin
  raise exception 'you may not cancel this order' using errcode = 'insufficient_privilege';
end
$probe$;

select results_eq(
  $$ select function_name from app.unapproved_privilege_mentions() $$,
  $$ values ('public.privilege_probe()') $$,
  'a function outside the guards that raises insufficient_privilege is flagged'
);

create function app.sqlstate_probe() returns void language plpgsql as $probe$
begin
  raise exception 'no' using errcode = '42501';
end
$probe$;

create function app.condition_probe() returns void language plpgsql as $probe$
begin
  RAISE Insufficient_Privilege;
end
$probe$;

select results_eq(
  $$ select function_name from app.unapproved_privilege_mentions() $$,
  $$ values ('app.condition_probe()'), ('app.sqlstate_probe()'), ('public.privilege_probe()') $$,
  'the gate catches the SQLSTATE and the bare condition name, in any case, in app as well'
);

select is_empty(
  $$ select guard from unnest(app.identity_guards()) as g(guard)
     where to_regprocedure(guard) is null $$,
  'every approved guard names a function that exists'
);

select * from finish();
rollback;
