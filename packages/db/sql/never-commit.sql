create temporary table never_commit (id integer);

create function pg_temp.refuse_commit()
returns trigger
language plpgsql
as $$
begin
  raise exception 'this transaction is only ever rolled back' using errcode = 'NOCMT';
end
$$;

create constraint trigger refuse_commit
  after insert on never_commit
  deferrable initially deferred
  for each row execute function pg_temp.refuse_commit();

insert into never_commit values (1);
