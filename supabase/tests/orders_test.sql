begin;
select plan(20);

select set_config('t.lia', tests.create_user('customer')::text, true);
select set_config('t.ben', tests.create_user('customer')::text, true);

insert into app.products (id, name, price_type, unit_price_centavos)
values ('00000000-0000-0000-0000-00000000000a', 'Beef tapa 500 g', 'per_unit', 28000);

insert into app.products (id, name, price_type, price_per_kg_centavos, weight_step_grams, tolerance_grams)
values ('00000000-0000-0000-0000-00000000000b', 'Ribeye', 'per_weight', 115033, 250, 50);

insert into app.products (id, name, price_type, unit_price_centavos, available)
values ('00000000-0000-0000-0000-00000000000c', 'Longganisa', 'per_unit', 18000, false),
       ('00000000-0000-0000-0000-00000000000d', 'Tocino', 'per_unit', 20000, true),
       ('00000000-0000-0000-0000-00000000000e', 'Liempo', 'per_unit', 35000, true);

select tests.authenticate_as_at(current_setting('t.lia')::uuid, '2026-12-08 09:00:00+08');
select set_config('t.home', public.save_address(
  id => null, label => 'Home', latitude => 14.5547, longitude => 121.0244,
  formatted_address => '12 Jupiter Street, Bel-Air, Makati City', unit => 'Unit 4B',
  landmark => 'Green gate', arrival_contact_name => 'Rosa Santos',
  arrival_contact_phone => '+639181112222'
)::text, true);
reset role;

set local role service_role;
select set_config('t.first', public.submit_order(
  customer_id => current_setting('t.lia')::uuid,
  idempotency_key => '11111111-1111-1111-1111-111111111111',
  address_id => current_setting('t.home')::uuid,
  lines => '[
    {"product_id": "00000000-0000-0000-0000-00000000000a", "price_type": "per_unit", "amount": 2, "rate_centavos": 28000},
    {"product_id": "00000000-0000-0000-0000-00000000000b", "price_type": "per_weight", "amount": 333, "rate_centavos": 115033}
  ]'
)->>'order_id', true);
reset role;

select tests.authenticate_as(current_setting('t.lia')::uuid);
select results_eq(
  $$ select id, delivery_day, prep_status, courier_status, delivery_fee_centavos
       from public.customer_order(current_setting('t.first')::uuid) $$,
  $$ values (current_setting('t.first')::uuid, '2026-12-08'::date, 'received'::text,
             'unassigned'::text, 5000) $$,
  'a submitted Order is Received with its Delivery Unassigned, for today, carrying the Delivery fee'
);
reset role;

update app.products
   set name = 'Beef tapa 1 kg', unit_price_centavos = 30000, deleted_at = app.now()
 where id = '00000000-0000-0000-0000-00000000000a';
update app.products
   set price_per_kg_centavos = 130000, tolerance_grams = 80
 where id = '00000000-0000-0000-0000-00000000000b';

select tests.authenticate_as(current_setting('t.lia')::uuid);
select public.save_address(
  id => current_setting('t.home')::uuid, label => 'Old home', latitude => 14.6,
  longitude => 121.1, formatted_address => null, unit => null, landmark => null,
  arrival_contact_name => null, arrival_contact_phone => null
);
select public.delete_address(current_setting('t.home')::uuid);

select results_eq(
  $$ select product_id, name, price_type, unit_price_centavos, price_per_kg_centavos,
            tolerance_grams, quantity, estimated_weight_grams, packed_weight_grams
       from public.customer_line_items(current_setting('t.first')::uuid) $$,
  $$ values
       ('00000000-0000-0000-0000-00000000000a'::uuid, 'Beef tapa 500 g'::text, 'per_unit'::text,
        28000, null::integer, null::integer, 2, null::integer, null::integer),
       ('00000000-0000-0000-0000-00000000000b'::uuid, 'Ribeye'::text, 'per_weight'::text,
        null::integer, 115033, 50, null::integer, 333, null::integer) $$,
  'line items keep the name, price type, rate and tolerance they were submitted with'
);

select results_eq(
  $$ select provisional_total_centavos, final_total_centavos, money_delta_centavos,
            weight_delta_grams
       from public.customer_line_items(current_setting('t.first')::uuid) $$,
  $$ values (56000, 56000, 0, null::integer),
            (38306, null::integer, null::integer, null::integer) $$,
  'a per-unit line is final at submission; a per-weight one is estimated, rounded to the centavo once'
);

select results_eq(
  $$ select address_label, formatted_address, unit, landmark, arrival_contact_name,
            arrival_contact_phone
       from public.customer_order(current_setting('t.first')::uuid) $$,
  $$ values ('Home'::text, '12 Jupiter Street, Bel-Air, Makati City'::text, 'Unit 4B'::text,
             'Green gate'::text, 'Rosa Santos'::text, '+639181112222'::text) $$,
  'the Delivery address is the one submitted, whatever happens to the saved Address'
);
reset role;

select tests.authenticate_as_at(current_setting('t.ben')::uuid, '2026-12-08 09:30:00+08');
select set_config('t.ben_home', public.save_address(
  id => null, label => 'Home', latitude => 14.56, longitude => 121.03,
  formatted_address => null, unit => null, landmark => null,
  arrival_contact_name => null, arrival_contact_phone => null
)::text, true);
reset role;

create function pg_temp.submit(customer text, key uuid, address uuid, lines jsonb)
returns jsonb language sql as $submit$
  select public.submit_order(current_setting(customer)::uuid, key, address, lines)
$submit$;
grant execute on function pg_temp.submit(text, uuid, uuid, jsonb) to service_role;

set local role service_role;
select throws_ok(
  $$ select pg_temp.submit('t.lia', '22222222-2222-2222-2222-222222222222',
       current_setting('t.ben_home')::uuid,
       '[{"product_id": "00000000-0000-0000-0000-00000000000b", "price_type": "per_weight", "amount": 250, "rate_centavos": 130000}]') $$,
  'P0002', 'Address not found',
  'an Order cannot be sent to another customer''s Address'
);
select throws_ok(
  $$ select pg_temp.submit('t.lia', '22222222-2222-2222-2222-222222222222',
       current_setting('t.home')::uuid,
       '[{"product_id": "00000000-0000-0000-0000-00000000000b", "price_type": "per_weight", "amount": 250, "rate_centavos": 130000}]') $$,
  'P0002', 'Address not found',
  'an Order cannot be sent to a deleted Address'
);

select is(
  pg_temp.submit('t.lia', '11111111-1111-1111-1111-111111111111',
    current_setting('t.home')::uuid,
    '[{"product_id": "00000000-0000-0000-0000-00000000000b", "price_type": "per_weight", "amount": 500, "rate_centavos": 130000}]'),
  jsonb_build_object('order_id', current_setting('t.first')::uuid),
  'submitting again with the same idempotency key returns the Order it already placed'
);

select is(
  pg_temp.submit('t.ben', '44444444-4444-4444-4444-444444444444',
    current_setting('t.ben_home')::uuid,
    '[{"product_id": "00000000-0000-0000-0000-00000000000d", "price_type": "per_weight", "amount": 250, "rate_centavos": 20000}]'),
  '{"failures": [{"kind": "unavailable", "product_id": "00000000-0000-0000-0000-00000000000d"}]}'::jsonb,
  'a line whose Product changed price type is refused as unavailable, its amount in the wrong unit'
);
reset role;

select is(
  (select count(*)::integer from app.orders
    where idempotency_key = '44444444-4444-4444-4444-444444444444'),
  0,
  'a refused submission places no Order'
);

select app.pin_clock('2026-12-08 15:31:00+08');
set local role service_role;
select is(
  pg_temp.submit('t.ben', '33333333-3333-3333-3333-333333333333',
    current_setting('t.ben_home')::uuid,
    '[
      {"product_id": "00000000-0000-0000-0000-00000000000a", "price_type": "per_unit", "amount": 1, "rate_centavos": 28000},
      {"product_id": "00000000-0000-0000-0000-00000000000b", "price_type": "per_weight", "amount": 500, "rate_centavos": 115033},
      {"product_id": "00000000-0000-0000-0000-00000000000c", "price_type": "per_unit", "amount": 1, "rate_centavos": 18000},
      {"product_id": "00000000-0000-0000-0000-00000000000d", "price_type": "per_unit", "amount": 1, "rate_centavos": 25000}
    ]'),
  '{"failures": [
    {"kind": "today_closed"},
    {"kind": "unavailable", "product_id": "00000000-0000-0000-0000-00000000000a"},
    {"kind": "price_rose", "product_id": "00000000-0000-0000-0000-00000000000b", "rate_centavos": 130000},
    {"kind": "unavailable", "product_id": "00000000-0000-0000-0000-00000000000c"}
  ]}'::jsonb,
  'past the Same-day cutoff, deleted, sold-out and dearer lines are all refused at once'
);
reset role;

insert into app.shop_closures (closed_on) values ('2026-12-09');
select app.pin_clock('2026-12-09 09:00:00+08');
set local role service_role;
select is(
  pg_temp.submit('t.ben', '33333333-3333-3333-3333-333333333333',
    current_setting('t.ben_home')::uuid,
    '[{"product_id": "00000000-0000-0000-0000-00000000000d", "price_type": "per_unit", "amount": 1, "rate_centavos": 20000}]'),
  '{"failures": [{"kind": "today_closed"}]}'::jsonb,
  'nothing is delivered on a Shop closure'
);
reset role;

delete from app.ordering_hours where weekday = 4;
select app.pin_clock('2026-12-10 09:00:00+08');
set local role service_role;
select is(
  pg_temp.submit('t.ben', '33333333-3333-3333-3333-333333333333',
    current_setting('t.ben_home')::uuid,
    '[{"product_id": "00000000-0000-0000-0000-00000000000d", "price_type": "per_unit", "amount": 1, "rate_centavos": 20000}]'),
  '{"failures": [{"kind": "today_closed"}]}'::jsonb,
  'nothing is delivered on a weekday the Ordering window leaves out'
);
reset role;

select app.pin_clock('2026-12-11 15:30:00+08');
set local role service_role;
select set_config('t.second', pg_temp.submit('t.ben', '33333333-3333-3333-3333-333333333333',
  current_setting('t.ben_home')::uuid,
  '[{"product_id": "00000000-0000-0000-0000-00000000000d", "price_type": "per_unit", "amount": 1, "rate_centavos": 25000}]'
)->>'order_id', true);
reset role;

update app.products
   set price_type = 'per_weight', unit_price_centavos = null, price_per_kg_centavos = 35000,
       weight_step_grams = 250, tolerance_grams = 50
 where id = '00000000-0000-0000-0000-00000000000e';
set local role service_role;
select is(
  pg_temp.submit('t.ben', '44444444-4444-4444-4444-444444444444',
    current_setting('t.ben_home')::uuid,
    '[{"product_id": "00000000-0000-0000-0000-00000000000e", "price_type": "per_unit", "amount": 2, "rate_centavos": 35000}]'),
  '{"failures": [{"kind": "unavailable", "product_id": "00000000-0000-0000-0000-00000000000e"}]}'::jsonb,
  'a Product now sold another way is refused, not read as grams at a per-kg rate'
);
reset role;

select tests.authenticate_as_at(current_setting('t.ben')::uuid, '2026-12-11 15:30:00+08');
select results_eq(
  $$ select o.delivery_day, l.unit_price_centavos
       from public.customer_order(current_setting('t.second')::uuid) o
       cross join public.customer_line_items(current_setting('t.second')::uuid) l $$,
  $$ values ('2026-12-11'::date, 20000) $$,
  'a refused key places nothing, so it is free for the next attempt, which pays a lower price as it stands'
);
reset role;

select tests.authenticate_as(current_setting('t.ben')::uuid);
select throws_ok(
  $$ select * from public.customer_order(current_setting('t.first')::uuid) $$,
  'P0002', 'Order not found',
  'a customer cannot read another customer''s Order'
);
select throws_ok(
  $$ select * from public.customer_line_items(current_setting('t.first')::uuid) $$,
  'P0002', 'Order not found',
  'a customer cannot read another customer''s line items'
);
reset role;

select set_config('t.driver', tests.create_user('driver')::text, true);
select tests.authenticate_as(current_setting('t.driver')::uuid);
select throws_ok(
  $$ select * from public.customer_order(current_setting('t.first')::uuid) $$,
  'PT403', null,
  'a driver is refused the customer''s Order'
);
select throws_ok(
  $$ select * from public.customer_line_items(current_setting('t.first')::uuid) $$,
  'PT403', null,
  'a driver is refused the customer''s line items'
);
reset role;

select is(
  (select array_agg(p.grantee::text order by p.grantee) from information_schema.routine_privileges p
   where p.routine_schema = 'public' and p.routine_name = 'submit_order'),
  array['postgres', 'service_role'],
  'only the submit-order Edge Function, holding the service role, places Orders'
);

insert into app.line_items (order_id, line_number, product_id, name, price_type,
                            price_per_kg_centavos, tolerance_grams, estimated_weight_grams,
                            packed_weight_grams)
values (current_setting('t.first')::uuid, 3, '00000000-0000-0000-0000-00000000000b', 'Ribeye',
        'per_weight', 1234, 50, 250, 250);
select results_eq(
  $$ select provisional_total_centavos, final_total_centavos from app.priced_lines(current_setting('t.first')::uuid)
      where line_number = 3 $$,
  $$ values (309, 309) $$,
  'a half centavo rounds up, as lineTotalCentavos rounds it on the client'
);

select * from finish();
rollback;
