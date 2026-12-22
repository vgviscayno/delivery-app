alter table app.deliveries
  add column driver_id uuid references app.profiles (id),
  add constraint deliveries_driver_matches_courier_status check (
    case courier_status
      when 'unassigned' then driver_id is null
      when 'assigned' then driver_id is not null
      when 'picked_up' then driver_id is not null
      when 'delivered' then driver_id is not null
      when 'disputed' then driver_id is not null
      when 'closed' then driver_id is not null
      when 'cancelled' then true
      else false
    end
  );

comment on column app.deliveries.driver_id is
  'The driver carrying it. Empty while Unassigned; a Cancelled Delivery keeps the driver it had, if any.';

create or replace function app.status_label(
  prep_status app.prep_status,
  courier_status app.courier_status
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case status_label.courier_status
    when 'unassigned' then prep.label
    when 'assigned' then prep.label || ', driver assigned'
    when 'picked_up' then 'On its way to you'
    when 'delivered' then 'Delivered'
    when 'disputed' then 'Problem reported'
    when 'closed' then 'Completed'
    when 'cancelled' then 'Cancelled'
  end
  from (
    select case status_label.prep_status
      when 'received' then 'Order received'
      when 'preparing' then 'Getting your order ready'
      when 'ready' then 'Packed'
    end as label
  ) prep
$$;

comment on function app.status_label(app.prep_status, app.courier_status) is
  'What a customer is told about an Order, ready to display. The only place the words are chosen.';

revoke execute on function app.status_label(app.prep_status, app.courier_status) from public;

create or replace function app.order_section(courier_status app.courier_status)
returns text
language sql
immutable
set search_path = ''
as $$
  select case order_section.courier_status
    when 'unassigned' then 'active'
    when 'assigned' then 'active'
    when 'picked_up' then 'active'
    when 'delivered' then 'past'
    when 'disputed' then 'past'
    when 'closed' then 'past'
    when 'cancelled' then 'past'
  end
$$;

comment on function app.order_section(app.courier_status) is
  'Whether an Order is Active or Past in the customer''s Orders list.';

revoke execute on function app.order_section(app.courier_status) from public;

create or replace function app.order_price(order_id uuid)
returns table (
  line_count integer,
  price_status text,
  goods_centavos integer,
  provisional_goods_centavos integer,
  money_delta_centavos integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.line_count,
    case when t.weighed then 'final' else 'provisional' end,
    case when t.weighed then t.final else t.provisional end,
    t.provisional,
    case when t.weighed then t.final - t.provisional end
  from (
    select
      count(*)::integer as line_count,
      bool_and(l.final_total_centavos is not null) as weighed,
      sum(l.provisional_total_centavos)::integer as provisional,
      sum(l.final_total_centavos)::integer as final
    from app.priced_lines(order_price.order_id) l
  ) t
$$;

comment on function app.order_price(uuid) is
  'An Order''s goods, without the Delivery fee: provisional, at the price agreed, until every line has its final total.';

revoke execute on function app.order_price(uuid) from public;

drop function public.customer_order(uuid);
drop function app.customer_order(uuid, uuid);

create function app.customer_order(customer_id uuid, order_id uuid)
returns table (
  id uuid,
  delivery_day date,
  prep_status text,
  courier_status text,
  section text,
  status_label text,
  price_status text,
  total_centavos integer,
  provisional_total_centavos integer,
  money_delta_centavos integer,
  delivery_fee_centavos integer,
  driver_name text,
  address_label text,
  formatted_address text,
  unit text,
  landmark text,
  arrival_contact_name text,
  arrival_contact_phone text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select
      o.id, o.delivery_day, o.prep_status::text, d.courier_status::text,
      app.order_section(d.courier_status), app.status_label(o.prep_status, d.courier_status),
      p.price_status, p.goods_centavos + o.delivery_fee_centavos,
      p.provisional_goods_centavos + o.delivery_fee_centavos, p.money_delta_centavos,
      o.delivery_fee_centavos, driver.display_name, o.address_label, o.formatted_address,
      o.unit, o.landmark, o.arrival_contact_name, o.arrival_contact_phone, o.created_at
    from app.orders o
    join app.deliveries d on d.order_id = o.id
    left join app.profiles driver on driver.id = d.driver_id
    cross join lateral app.order_price(o.id) p
    where o.id = customer_order.order_id and o.customer_id = customer_order.customer_id;

  if not found then
    raise exception 'Order not found' using errcode = 'no_data_found';
  end if;
end
$$;

revoke execute on function app.customer_order(uuid, uuid) from public;

create function public.customer_order(order_id uuid)
returns table (
  id uuid,
  delivery_day date,
  prep_status text,
  courier_status text,
  section text,
  status_label text,
  price_status text,
  total_centavos integer,
  provisional_total_centavos integer,
  money_delta_centavos integer,
  delivery_fee_centavos integer,
  driver_name text,
  address_label text,
  formatted_address text,
  unit text,
  landmark text,
  arrival_contact_name text,
  arrival_contact_phone text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query select * from app.customer_order(app.require_active_customer(), customer_order.order_id);
end
$$;

comment on function public.customer_order(uuid) is
  'One of the signed-in customer''s own Orders: its status label, its price so far and, once there is a driver, their name only. Another''s is not found. Active customers only.';

revoke execute on function public.customer_order(uuid) from public, anon;
grant execute on function public.customer_order(uuid) to authenticated, service_role;

create function app.customer_orders(customer_id uuid, before uuid)
returns table (
  id uuid,
  delivery_day date,
  courier_status text,
  section text,
  status_label text,
  line_count integer,
  price_status text,
  total_centavos integer,
  next_before uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  page_size constant integer := 20;
  before_created_at timestamptz;
begin
  if customer_orders.before is not null then
    select o.created_at into before_created_at
    from app.orders o
    where o.id = customer_orders.before and o.customer_id = customer_orders.customer_id;

    if not found then
      raise exception 'Order not found' using errcode = 'no_data_found';
    end if;
  end if;

  return query
    with own as (
      select
        o.id, o.delivery_day, o.delivery_fee_centavos, o.created_at, d.courier_status,
        app.order_section(d.courier_status) as section,
        app.status_label(o.prep_status, d.courier_status) as status_label
      from app.orders o
      join app.deliveries d on d.order_id = o.id
      where o.customer_id = customer_orders.customer_id
    ),
    past as (
      select own.id, row_number() over (order by own.created_at desc, own.id desc) as place
      from own
      where own.section = 'past'
        and (
          customer_orders.before is null
          or (own.created_at, own.id) < (before_created_at, customer_orders.before)
        )
      order by own.created_at desc, own.id desc
      limit page_size + 1
    ),
    page as (
      select own.id, 1 as section_place
      from own
      where own.section = 'active' and customer_orders.before is null
      union all
      select past.id, 2
      from past
      where past.place <= page_size
    )
    select
      own.id, own.delivery_day, own.courier_status::text, own.section, own.status_label,
      p.line_count, p.price_status, p.goods_centavos + own.delivery_fee_centavos,
      (
        select last.id from past last
        where last.place = page_size
          and exists (select 1 from past older where older.place > page_size)
      )
    from page
    join own on own.id = page.id
    cross join lateral app.order_price(own.id) p
    order by page.section_place, own.created_at desc, own.id desc;
end
$$;

revoke execute on function app.customer_orders(uuid, uuid) from public;

create function public.customer_orders(before uuid default null)
returns table (
  id uuid,
  delivery_day date,
  courier_status text,
  section text,
  status_label text,
  line_count integer,
  price_status text,
  total_centavos integer,
  next_before uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select * from app.customer_orders(app.require_active_customer(), customer_orders.before);
end
$$;

comment on function public.customer_orders(uuid) is
  'The signed-in customer''s own Orders: every Active one, then the 20 newest Past ones. next_before, the same on every row, is what to pass as before for the next Past page; null when there is none. Active customers only.';

revoke execute on function public.customer_orders(uuid) from public, anon;
grant execute on function public.customer_orders(uuid) to authenticated, service_role;

insert into app.access_matrix (object_name, object_kind, actor, allowed, note) values
  ('customer_orders', 'function', 'anon', false,
   'Nobody is signed in, so there are no Orders of theirs to list. Not granted.'),
  ('customer_orders', 'function', 'customer', true,
   'A customer lists their own Orders and nobody else''s.'),
  ('customer_orders', 'function', 'driver', false,
   'Drivers place no Orders. Raises PT403.'),
  ('customer_orders', 'function', 'dispatcher', false,
   'A dispatcher places no Orders, so there are none of theirs to read here. Raises PT403.');

update app.access_matrix
   set note = 'A customer learns only the name of the driver on their own Order, through customer_order. Raises PT403.'
 where object_name = 'dispatcher_drivers' and actor = 'customer';

update app.access_matrix
   set note = 'A customer reads their own Orders, with the driver''s name and nothing else about them. Another''s is not found.'
 where object_name = 'customer_order' and actor = 'customer';

update app.access_matrix
   set note = 'A dispatcher places no Orders, so there are none of theirs to read here. Raises PT403.'
 where object_name in ('customer_order', 'customer_line_items') and actor = 'dispatcher';
