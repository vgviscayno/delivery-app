begin;
select plan(16);

select set_config('t.lia', tests.create_user('customer')::text, true);
select set_config('t.ben', tests.create_user('customer')::text, true);
select set_config('t.dario', tests.create_user('driver', null, 'Dario Cruz')::text, true);

insert into app.products (id, name, price_type, unit_price_centavos)
values ('00000000-0000-0000-0000-00000000000a', 'Beef tapa 500 g', 'per_unit', 28000);
insert into app.products (id, name, price_type, price_per_kg_centavos, weight_step_grams, tolerance_grams)
values ('00000000-0000-0000-0000-00000000000b', 'Ribeye', 'per_weight', 115033, 250, 50);

create function pg_temp.place(
  customer text,
  courier app.courier_status default 'unassigned',
  prep app.prep_status default 'received',
  driver text default null,
  placed_at timestamptz default '2026-12-08 09:00:00+08',
  order_id uuid default gen_random_uuid()
)
returns uuid language sql as $place$
  insert into app.orders (
    id, customer_id, idempotency_key, delivery_day, delivery_fee_centavos, prep_status,
    address_label, address_pin, created_at
  ) values (
    order_id, current_setting(customer)::uuid, gen_random_uuid(),
    (placed_at at time zone 'Asia/Manila')::date, 5000, prep, 'Home',
    'SRID=4326;POINT(121.0244 14.5547)', placed_at
  );
  insert into app.deliveries (order_id, courier_status, driver_id)
  values (order_id, courier, current_setting(driver)::uuid);
  insert into app.line_items (
    order_id, line_number, product_id, name, price_type, unit_price_centavos, quantity
  ) values (
    order_id, 1, '00000000-0000-0000-0000-00000000000a', 'Beef tapa 500 g', 'per_unit', 28000, 2
  );
  select order_id;
$place$;

create function pg_temp.accepted(courier app.courier_status, driver text)
returns boolean language plpgsql as $accepted$
begin
  perform pg_temp.place('t.ben', courier, 'ready', driver);
  return true;
exception when check_violation then
  return false;
end
$accepted$;

select results_eq(
  $$ select courier::text, pg_temp.accepted(courier, null), pg_temp.accepted(courier, 't.dario')
       from unnest(enum_range(null::app.courier_status)) courier $$,
  $$ values ('unassigned', true, false),
            ('assigned', false, true),
            ('picked_up', false, true),
            ('delivered', false, true),
            ('disputed', false, true),
            ('closed', false, true),
            ('cancelled', true, true) $$,
  'an Unassigned Delivery has no driver, a Cancelled one may have had one, every other has one'
);

create temp table expected (
  courier app.courier_status, prep app.prep_status, label text, section text,
  order_id uuid default gen_random_uuid()
);
grant select on expected to authenticated;
insert into expected (courier, prep, label, section) values
  ('unassigned', 'received', 'Order received', 'active'),
  ('unassigned', 'preparing', 'Getting your order ready', 'active'),
  ('unassigned', 'ready', 'Packed', 'active'),
  ('assigned', 'received', 'Order received, driver assigned', 'active'),
  ('assigned', 'preparing', 'Getting your order ready, driver assigned', 'active'),
  ('assigned', 'ready', 'Packed, driver assigned', 'active'),
  ('picked_up', 'received', 'On its way to you', 'active'),
  ('picked_up', 'preparing', 'On its way to you', 'active'),
  ('picked_up', 'ready', 'On its way to you', 'active'),
  ('delivered', 'received', 'Delivered', 'past'),
  ('delivered', 'preparing', 'Delivered', 'past'),
  ('delivered', 'ready', 'Delivered', 'past'),
  ('disputed', 'received', 'Problem reported', 'past'),
  ('disputed', 'preparing', 'Problem reported', 'past'),
  ('disputed', 'ready', 'Problem reported', 'past'),
  ('closed', 'received', 'Completed', 'past'),
  ('closed', 'preparing', 'Completed', 'past'),
  ('closed', 'ready', 'Completed', 'past'),
  ('cancelled', 'received', 'Cancelled', 'past'),
  ('cancelled', 'preparing', 'Cancelled', 'past'),
  ('cancelled', 'ready', 'Cancelled', 'past');
select pg_temp.place(
  't.lia', courier, prep, case when courier not in ('unassigned', 'cancelled') then 't.dario' end,
  order_id => order_id
) from expected;

select tests.authenticate_as(current_setting('t.lia')::uuid);
select set_eq(
  $$ select id, courier_status, status_label, section from public.customer_orders() $$,
  $$ select order_id, courier::text, label, section from expected $$,
  'the list labels and sections every combination of Courier and Prep status'
);
select set_eq(
  $$ select o.id, o.status_label, o.section
       from expected e cross join lateral public.customer_order(e.order_id) o $$,
  $$ select id, status_label, section from public.customer_orders() $$,
  'the detail gives each Order the same label and section as the list'
);
select is(
  (select array_agg(section order by place) from (
     select section, min(place) as place
     from (select section, row_number() over () as place from public.customer_orders()) listed
     group by section) s),
  array['active', 'past'],
  'Active Orders come before Past ones'
);
reset role;

create function pg_temp.add_ribeye(order_id uuid, line_number integer, estimate integer)
returns void language sql as $add$
  insert into app.line_items (
    order_id, line_number, product_id, name, price_type, price_per_kg_centavos,
    tolerance_grams, estimated_weight_grams
  ) values (
    order_id, line_number, '00000000-0000-0000-0000-00000000000b', 'Ribeye', 'per_weight',
    115033, 50, estimate
  );
$add$;

select set_config('t.eva', tests.create_user('customer')::text, true);
select set_config('t.order', pg_temp.place('t.eva')::text, true);

create function pg_temp.money()
returns table (
  listed_status text, listed_total integer, line_count integer,
  detail_status text, detail_total integer, provisional_total integer, money_delta integer
) language sql as $money$
  select l.price_status, l.total_centavos, l.line_count,
         o.price_status, o.total_centavos, o.provisional_total_centavos, o.money_delta_centavos
  from public.customer_orders() l
  cross join lateral public.customer_order(l.id) o
$money$;
grant execute on function pg_temp.money() to authenticated;

select tests.authenticate_as(current_setting('t.eva')::uuid);
select results_eq(
  $$ select * from pg_temp.money() $$,
  $$ values ('final', 61000, 1, 'final', 61000, 61000, 0) $$,
  'an Order of per-unit lines has its final price at once, the Delivery fee included'
);
reset role;

select pg_temp.add_ribeye(current_setting('t.order')::uuid, 2, 333);
select pg_temp.add_ribeye(current_setting('t.order')::uuid, 3, 500);
select tests.authenticate_as(current_setting('t.eva')::uuid);
select results_eq(
  $$ select * from pg_temp.money() $$,
  $$ values ('provisional', 156823, 3, 'provisional', 156823, 156823, null::integer) $$,
  'an Order with nothing weighed is provisional, at the price agreed'
);
reset role;

update app.line_items set packed_weight_grams = 300
 where order_id = current_setting('t.order')::uuid and line_number = 2;
select tests.authenticate_as(current_setting('t.eva')::uuid);
select results_eq(
  $$ select * from pg_temp.money() $$,
  $$ values ('provisional', 156823, 3, 'provisional', 156823, 156823, null::integer) $$,
  'an Order with one line still to weigh stays provisional, at the price agreed'
);
reset role;

update app.line_items set packed_weight_grams = 600
 where order_id = current_setting('t.order')::uuid and line_number = 3;
select tests.authenticate_as(current_setting('t.eva')::uuid);
select results_eq(
  $$ select * from pg_temp.money() $$,
  $$ values ('final', 164530, 3, 'final', 164530, 156823, 7707) $$,
  'once every line is weighed the price is final, beside what was agreed and the difference'
);
select is(
  (select driver_name from public.customer_order(current_setting('t.order')::uuid)),
  null,
  'an Unassigned Delivery names no driver'
);
reset role;

update app.deliveries set courier_status = 'assigned', driver_id = current_setting('t.dario')::uuid
 where order_id = current_setting('t.order')::uuid;
select tests.authenticate_as(current_setting('t.eva')::uuid);
select results_eq(
  $$ select key, value from public.customer_order(current_setting('t.order')::uuid) o
      cross join lateral jsonb_each_text(to_jsonb(o)) where key ~ 'driver|phone' order by key $$,
  $$ values ('arrival_contact_phone', null), ('driver_name', 'Dario Cruz') $$,
  'the driver''s name is all the customer learns about them'
);
reset role;

select set_config('t.cory', tests.create_user('customer')::text, true);
select pg_temp.place('t.cory', placed_at => '2026-11-01 09:00:00+08') from generate_series(1, 22);
select pg_temp.place('t.cory', 'cancelled', placed_at => '2026-12-01 09:00:00+08')
  from generate_series(1, 25);
select pg_temp.place('t.cory', 'cancelled',
  placed_at => '2026-12-02 09:00:00+08'::timestamptz + n * interval '1 microsecond')
  from generate_series(1, 15) n;

select tests.authenticate_as(current_setting('t.cory')::uuid);
create temp table first_page as
  select row_number() over () as place, * from public.customer_orders();
select results_eq(
  $$ select section, count(*)::integer, bool_and(next_before is not null)
       from first_page group by section order by section $$,
  $$ values ('active', 22, true), ('past', 20, true) $$,
  'the first page holds every Active Order and the 20 newest Past ones, and says there are more'
);
create temp table second_page as
  select * from public.customer_orders(before => (select min(next_before::text)::uuid from first_page));
select results_eq(
  $$ select section, count(*)::integer, bool_and(next_before is null) from second_page group by section $$,
  $$ values ('past', 20, true) $$,
  'the next page holds only Past Orders, and a last page that is exactly full says it is the last'
);
reset role;
select results_eq(
  $$ select count(distinct id)::integer,
            (select array_agg(o.created_at order by f.place) = array_agg(o.created_at order by o.created_at desc)
               from first_page f join app.orders o on o.id = f.id where f.section = 'past')
       from (select id from first_page union all select id from second_page) seen $$,
  $$ values (62, true) $$,
  'no Order is skipped or repeated between pages, though many were placed at the same instant'
);

select tests.authenticate_as(current_setting('t.eva')::uuid);
select throws_ok(
  $$ select * from public.customer_orders(before => (select order_id from expected limit 1)) $$,
  'P0002', 'Order not found',
  'a page cannot start from another customer''s Order'
);
reset role;

select tests.authenticate_as(current_setting('t.dario')::uuid);
select throws_ok(
  $$ select * from public.customer_orders() $$, 'PT403', null,
  'a driver is refused the customer''s Orders'
);
reset role;
select set_config('t.dispatcher', tests.create_user('dispatcher')::text, true);
select tests.authenticate_as(current_setting('t.dispatcher')::uuid);
select throws_ok(
  $$ select * from public.customer_orders() $$, 'PT403', null,
  'a dispatcher is refused the customer''s Orders'
);
reset role;

select * from finish();
rollback;
