update app.shop_settings
   set delivery_fee_centavos = coalesce(delivery_fee_centavos, 5000)
 where id;

alter table app.shop_settings
  alter column delivery_fee_centavos set not null;

comment on column app.shop_settings.delivery_fee_centavos is
  'The flat Delivery fee every Order is charged, in whole centavos. Always set: the business agreed ₱50 (#126).';
