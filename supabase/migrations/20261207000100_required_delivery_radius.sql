update app.shop_settings
   set delivery_radius_meters = coalesce(delivery_radius_meters, 5000)
 where id;

alter table app.shop_settings
  alter column delivery_radius_meters set not null;

comment on column app.shop_settings.delivery_radius_meters is
  'How far by road from the Shop pin the Delivery area reaches, in meters. Always set: the business agreed 5 km (#126).';
