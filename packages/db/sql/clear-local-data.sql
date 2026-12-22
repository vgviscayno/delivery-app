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

  if to_regclass('app.ordering_hours') is not null then
    delete from app.ordering_hours;
    insert into app.ordering_hours (weekday, opens_at, closes_at)
    select weekday, '08:00', '16:00' from generate_series(1, 7) as weekday;
  end if;

  if to_regclass('app.shop_settings') is not null then
    update app.shop_settings
       set same_day_cutoff_buffer_minutes = default,
           delivery_radius_meters = 5000,
           delivery_fee_centavos = 5000,
           shop_phone = null,
           qr_ph_image_path = null,
           end_of_day = default,
           dark_threshold_minutes = default,
           time_confirmation_cutoff = '10:00';
  end if;

  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects;
end
$$;
