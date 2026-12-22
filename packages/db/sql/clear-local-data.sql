do $$
declare
  emptied text;
begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ')
    into emptied
    from pg_catalog.pg_tables
   where schemaname = 'app'
     and tablename not in ('access_matrix', 'ordering_hours', 'profiles', 'shop_settings');

  if emptied is not null then
    execute 'truncate ' || emptied;
  end if;

  if to_regclass('app.profiles') is not null then
    delete from auth.users;
  end if;

  if to_regclass('app.shop_settings') is not null then
    update app.shop_settings set shop_phone = null, qr_ph_image_path = null;
  end if;
end
$$;
