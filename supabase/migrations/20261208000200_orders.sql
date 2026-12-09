create type app.prep_status as enum ('received', 'preparing', 'ready');

create type app.courier_status as enum (
  'unassigned', 'assigned', 'picked_up', 'delivered', 'disputed', 'closed', 'cancelled'
);

create table app.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references app.profiles (id),
  idempotency_key uuid not null,
  delivery_day date not null,
  delivery_fee_centavos integer not null
    constraint orders_delivery_fee_not_negative check (delivery_fee_centavos >= 0),
  prep_status app.prep_status not null default 'received',
  address_id uuid references app.addresses (id),
  address_label text not null,
  address_pin extensions.geography(point, 4326) not null,
  formatted_address text,
  unit text,
  landmark text,
  arrival_contact_name text,
  arrival_contact_phone text,
  created_at timestamptz not null default app.now(),
  constraint orders_one_per_idempotency_key unique (customer_id, idempotency_key),
  constraint orders_arrival_contact_whole
    check ((arrival_contact_name is null) = (arrival_contact_phone is null))
);

comment on table app.orders is
  'What a customer submitted: the Delivery address and Delivery fee as they stood then. Totals are derived from its line items.';
comment on column app.orders.idempotency_key is
  'Minted by the customer app per cart. A second submission with it returns this Order.';
comment on column app.orders.address_id is
  'The saved Address it was copied from. A reference only: the Order reads its own copy.';

create index orders_customer_idx on app.orders (customer_id, created_at desc);

create table app.deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references app.orders (id),
  courier_status app.courier_status not null default 'unassigned',
  created_at timestamptz not null default app.now()
);

comment on table app.deliveries is
  'Getting one Order to its Delivery address. Created with the Order, one to one.';

create table app.line_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references app.orders (id),
  line_number integer not null,
  product_id uuid not null references app.products (id),
  name text not null,
  price_type app.price_type not null,
  unit_price_centavos integer,
  price_per_kg_centavos integer,
  tolerance_grams integer,
  quantity integer constraint line_items_quantity_positive check (quantity > 0),
  estimated_weight_grams integer
    constraint line_items_estimate_positive check (estimated_weight_grams > 0),
  packed_weight_grams integer
    constraint line_items_packed_positive check (packed_weight_grams > 0),
  constraint line_items_line_number_unique unique (order_id, line_number),
  constraint line_items_inputs_match_type check (
    case price_type
      when 'per_unit' then
        unit_price_centavos is not null
        and quantity is not null
        and price_per_kg_centavos is null
        and tolerance_grams is null
        and estimated_weight_grams is null
        and packed_weight_grams is null
      when 'per_weight' then
        price_per_kg_centavos is not null
        and tolerance_grams is not null
        and estimated_weight_grams is not null
        and unit_price_centavos is null
        and quantity is null
    end
  )
);

comment on table app.line_items is
  'An Order''s line items: the inputs to its price as they stood at submission. Totals are derived by app.priced_lines.';
comment on column app.line_items.product_id is
  'The Product it was copied from. A reference only: the line reads its own copy.';

alter table app.orders enable row level security;
alter table app.deliveries enable row level security;
alter table app.line_items enable row level security;

revoke all on table app.orders, app.deliveries, app.line_items from public;
grant select, insert, update, delete on table app.orders, app.deliveries, app.line_items to service_role;

create or replace function app.priced_lines(order_id uuid)
returns table (
  id uuid,
  line_number integer,
  product_id uuid,
  name text,
  price_type text,
  unit_price_centavos integer,
  price_per_kg_centavos integer,
  tolerance_grams integer,
  quantity integer,
  estimated_weight_grams integer,
  packed_weight_grams integer,
  provisional_total_centavos integer,
  final_total_centavos integer,
  money_delta_centavos integer,
  weight_delta_grams integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id,
    l.line_number,
    l.product_id,
    l.name,
    l.price_type::text,
    l.unit_price_centavos,
    l.price_per_kg_centavos,
    l.tolerance_grams,
    l.quantity,
    l.estimated_weight_grams,
    l.packed_weight_grams,
    t.provisional,
    t.final,
    t.final - t.provisional,
    l.packed_weight_grams - l.estimated_weight_grams
  from app.line_items l
  cross join lateral (
    select
      case l.price_type
        when 'per_unit' then l.unit_price_centavos * l.quantity
        else round(l.price_per_kg_centavos::numeric * l.estimated_weight_grams / 1000)::integer
      end as provisional,
      case l.price_type
        when 'per_unit' then l.unit_price_centavos * l.quantity
        else round(l.price_per_kg_centavos::numeric * l.packed_weight_grams / 1000)::integer
      end as final
  ) t
  where l.order_id = priced_lines.order_id
  order by l.line_number
$$;

comment on function app.priced_lines(uuid) is
  'An Order''s line items with their totals, each rounded to the centavo once. The only way lines are read.';

revoke execute on function app.priced_lines(uuid) from public;

create or replace function app.submitted_lines(lines jsonb)
returns table (
  line_number integer,
  product_id uuid,
  price_type text,
  amount integer,
  rate_centavos integer
)
language sql
immutable
set search_path = ''
as $$
  select
    line.line_number::integer, line.product_id, line.price_type, line.amount,
    line.rate_centavos
  from rows from (
    jsonb_to_recordset(submitted_lines.lines)
      as (product_id uuid, price_type text, amount integer, rate_centavos integer)
  ) with ordinality as line (product_id, price_type, amount, rate_centavos, line_number)
$$;

revoke execute on function app.submitted_lines(jsonb) from public;

create or replace function app.today_closed()
returns boolean
language sql
stable
set search_path = ''
as $$
  select
    exists (select 1 from app.shop_closures c where c.closed_on = app.today())
    or not exists (
      select 1
      from app.ordering_hours h
      cross join app.shop_settings s
      where h.weekday = extract(isodow from app.today())::integer
        and app.now_local()::time
          <= h.closes_at - pg_catalog.make_interval(mins => s.same_day_cutoff_buffer_minutes)
    )
$$;

comment on function app.today_closed() is
  'Whether today can no longer be an Order''s delivery day: a Shop closure, a weekday outside the Ordering window, or past the Same-day cutoff.';

revoke execute on function app.today_closed() from public;

create or replace function public.submit_order(
  customer_id uuid,
  idempotency_key uuid,
  address_id uuid,
  lines jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  placed uuid;
  failures jsonb;
begin
  select o.id into placed
  from app.orders o
  where o.customer_id = submit_order.customer_id
    and o.idempotency_key = submit_order.idempotency_key;

  if found then
    return jsonb_build_object('order_id', placed);
  end if;

  if not exists (
    select 1 from app.addresses a
    where a.id = submit_order.address_id
      and a.customer_id = submit_order.customer_id
      and a.deleted_at is null
  ) then
    raise exception 'Address not found' using errcode = 'no_data_found';
  end if;

  select coalesce(jsonb_agg(f.failure order by f.line_number), '[]'::jsonb) into failures
  from (
    select
      line.line_number,
      case
        when p.id is null or p.deleted_at is not null or not p.available
          or p.price_type::text is distinct from line.price_type then
          jsonb_build_object('kind', 'unavailable', 'product_id', line.product_id)
        when coalesce(p.unit_price_centavos, p.price_per_kg_centavos) > line.rate_centavos then
          jsonb_build_object(
            'kind', 'price_rose',
            'product_id', line.product_id,
            'rate_centavos', coalesce(p.unit_price_centavos, p.price_per_kg_centavos)
          )
      end as failure
    from app.submitted_lines(submit_order.lines) line
    left join app.products p on p.id = line.product_id
  ) f
  where f.failure is not null;

  if app.today_closed() then
    failures := jsonb_build_array(jsonb_build_object('kind', 'today_closed')) || failures;
  end if;

  if jsonb_array_length(failures) > 0 then
    return jsonb_build_object('failures', failures);
  end if;

  insert into app.orders as o (
    customer_id, idempotency_key, delivery_day, delivery_fee_centavos, address_id,
    address_label, address_pin, formatted_address, unit, landmark,
    arrival_contact_name, arrival_contact_phone
  )
  select
    submit_order.customer_id, submit_order.idempotency_key, app.today(),
    s.delivery_fee_centavos, a.id, a.label, a.pin, a.formatted_address, a.unit,
    a.landmark, a.arrival_contact_name, a.arrival_contact_phone
  from app.addresses a
  cross join app.shop_settings s
  where a.id = submit_order.address_id
  on conflict on constraint orders_one_per_idempotency_key do nothing
  returning o.id into placed;

  if placed is null then
    select o.id into placed
    from app.orders o
    where o.customer_id = submit_order.customer_id
      and o.idempotency_key = submit_order.idempotency_key;
    return jsonb_build_object('order_id', placed);
  end if;

  insert into app.deliveries (order_id) values (placed);

  insert into app.line_items (
    order_id, line_number, product_id, name, price_type, unit_price_centavos,
    price_per_kg_centavos, tolerance_grams, quantity, estimated_weight_grams
  )
  select
    placed, line.line_number, p.id, p.name, p.price_type, p.unit_price_centavos,
    p.price_per_kg_centavos, p.tolerance_grams,
    case p.price_type when 'per_unit' then line.amount end,
    case p.price_type when 'per_weight' then line.amount end
  from app.submitted_lines(submit_order.lines) line
  join app.products p on p.id = line.product_id;

  return jsonb_build_object('order_id', placed);
end
$$;

comment on function public.submit_order(uuid, uuid, uuid, jsonb) is
  'Places a customer''s Order and its Delivery in one transaction. Called by the submit-order Edge Function only, after it has checked who is asking.';

revoke execute on function public.submit_order(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_order(uuid, uuid, uuid, jsonb) to service_role;

create or replace function app.customer_order(customer_id uuid, order_id uuid)
returns table (
  id uuid,
  delivery_day date,
  prep_status text,
  courier_status text,
  delivery_fee_centavos integer,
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
      o.id, o.delivery_day, o.prep_status::text, d.courier_status::text, o.delivery_fee_centavos,
      o.address_label, o.formatted_address, o.unit, o.landmark, o.arrival_contact_name,
      o.arrival_contact_phone, o.created_at
    from app.orders o
    join app.deliveries d on d.order_id = o.id
    where o.id = customer_order.order_id and o.customer_id = customer_order.customer_id;

  if not found then
    raise exception 'Order not found' using errcode = 'no_data_found';
  end if;
end
$$;

revoke execute on function app.customer_order(uuid, uuid) from public;

create or replace function public.customer_order(order_id uuid)
returns table (
  id uuid,
  delivery_day date,
  prep_status text,
  courier_status text,
  delivery_fee_centavos integer,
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
  'One of the signed-in customer''s own Orders with its Delivery''s Courier status. Another''s is not found. Active customers only.';

revoke execute on function public.customer_order(uuid) from public, anon;
grant execute on function public.customer_order(uuid) to authenticated, service_role;

insert into app.access_matrix (object_name, object_kind, actor, allowed, note) values
  ('customer_order', 'function', 'anon', false,
   'Nobody is signed in, so there is no Order of theirs to read. Not granted.'),
  ('customer_order', 'function', 'customer', true,
   'A customer reads their own Orders. Another''s is not found.'),
  ('customer_order', 'function', 'driver', false,
   'Drivers place no Orders. Raises PT403.'),
  ('customer_order', 'function', 'dispatcher', false,
   'The console reads Orders through its own RPCs. Raises PT403.');

create or replace function app.customer_line_items(customer_id uuid, order_id uuid)
returns table (
  id uuid,
  line_number integer,
  product_id uuid,
  name text,
  price_type text,
  unit_price_centavos integer,
  price_per_kg_centavos integer,
  tolerance_grams integer,
  quantity integer,
  estimated_weight_grams integer,
  packed_weight_grams integer,
  provisional_total_centavos integer,
  final_total_centavos integer,
  money_delta_centavos integer,
  weight_delta_grams integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from app.orders o
    where o.id = customer_line_items.order_id
      and o.customer_id = customer_line_items.customer_id
  ) then
    raise exception 'Order not found' using errcode = 'no_data_found';
  end if;

  return query select * from app.priced_lines(customer_line_items.order_id);
end
$$;

revoke execute on function app.customer_line_items(uuid, uuid) from public;

create or replace function public.customer_line_items(order_id uuid)
returns table (
  id uuid,
  line_number integer,
  product_id uuid,
  name text,
  price_type text,
  unit_price_centavos integer,
  price_per_kg_centavos integer,
  tolerance_grams integer,
  quantity integer,
  estimated_weight_grams integer,
  packed_weight_grams integer,
  provisional_total_centavos integer,
  final_total_centavos integer,
  money_delta_centavos integer,
  weight_delta_grams integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select * from app.customer_line_items(app.require_active_customer(), customer_line_items.order_id);
end
$$;

comment on function public.customer_line_items(uuid) is
  'The line items of one of the signed-in customer''s own Orders, with their totals. Another''s is not found. Active customers only.';

revoke execute on function public.customer_line_items(uuid) from public, anon;
grant execute on function public.customer_line_items(uuid) to authenticated, service_role;

insert into app.access_matrix (object_name, object_kind, actor, allowed, note) values
  ('customer_line_items', 'function', 'anon', false,
   'Nobody is signed in, so there is no Order of theirs to read. Not granted.'),
  ('customer_line_items', 'function', 'customer', true,
   'A customer reads the line items of their own Orders. Another''s is not found.'),
  ('customer_line_items', 'function', 'driver', false,
   'Drivers place no Orders. Raises PT403.'),
  ('customer_line_items', 'function', 'dispatcher', false,
   'The console reads Orders through its own RPCs. Raises PT403.');
