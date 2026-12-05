begin;
select plan(6);

select is_empty(
  $$ select * from app.unapproved_refusal_mentions() $$,
  'only the identity guards raise PT403'
);

create function public.refusal_probe() returns void language plpgsql as $probe$
begin
  raise exception 'you may not cancel this order' using errcode = 'PT403';
end
$probe$;

select results_eq(
  $$ select function_name from app.unapproved_refusal_mentions() $$,
  $$ values ('public.refusal_probe()') $$,
  'a function outside the guards that raises PT403 is flagged'
);

create function app.lowercase_probe() returns void language plpgsql as $probe$
begin
  raise exception 'no' using errcode = 'pt403';
end
$probe$;

select results_eq(
  $$ select function_name from app.unapproved_refusal_mentions() $$,
  $$ values ('app.lowercase_probe()'), ('public.refusal_probe()') $$,
  'the gate catches PT403 in any case, in app as well'
);

create function public.privilege_probe() returns void language plpgsql as $probe$
begin
  raise exception 'not granted' using errcode = 'insufficient_privilege';
end
$probe$;

select results_eq(
  $$ select function_name from app.unapproved_refusal_mentions() $$,
  $$ values ('app.lowercase_probe()'), ('public.refusal_probe()') $$,
  'insufficient_privilege no longer signs anyone out, so the gate lets it be'
);

select is_empty(
  $$ select guard from unnest(app.identity_guards()) as g(guard)
     where to_regprocedure(guard) is null $$,
  'every approved guard names a function that exists'
);

select is_empty(
  $$ select object_name, actor from app.access_matrix where note ~* 'insufficient_privilege' $$,
  'no access matrix note names the code the guards no longer raise'
);

select * from finish();
rollback;
