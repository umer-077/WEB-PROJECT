-- Brew House Cafe: run this whole file in Supabase SQL Editor.
-- Public customer writes go through validated Next.js API routes using the
-- service role key; the service key is never sent to the browser.
create extension if not exists pgcrypto;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete restrict,
  name text not null,
  description text not null default '',
  base_price int not null check (base_price >= 0),
  photo_url text,
  is_available boolean not null default true,
  is_active boolean not null default true,
  option_config jsonb not null default '{"sizes":{"Regular":0,"Large":150},"milk":{"Regular":0,"Oat":100,"Almond":100,"Soy":80},"extraShot":150,"syrup":80,"addOns":{"Cheese":120,"Extra sauce":50}}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category_id, name)
);

create table if not exists public.cafe_tables (
  id uuid primary key default gen_random_uuid(),
  table_number int not null unique check (table_number > 0),
  area text not null default 'Indoor' check (area in ('Indoor','Outdoor','Window')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  email text,
  tags text[] not null default '{}',
  staff_notes text not null default '',
  created_at timestamptz not null default now(),
  last_visit_at timestamptz
);

create table if not exists public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null check (role in ('owner','manager','cashier','kitchen')),
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  table_id uuid references public.cafe_tables(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  order_type text not null default 'table' check (order_type in ('table','walk_in','phone')),
  status text not null default 'received' check (status in ('received','preparing','ready','served','cancelled')),
  payment_method text not null check (payment_method in ('pay_at_counter','online_placeholder')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded')),
  subtotal int not null check (subtotal >= 0),
  tax_amount int not null default 0 check (tax_amount >= 0),
  total int not null check (total >= 0),
  order_note text not null default '',
  access_token_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  item_name text not null,
  quantity int not null check (quantity between 1 and 30),
  unit_price int not null check (unit_price >= 0),
  line_total int not null check (line_total >= 0),
  selected_options jsonb not null default '{}'::jsonb,
  item_note text not null default ''
);

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  booking_code text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  reservation_date date not null,
  reservation_time time not null,
  guests int not null check (guests between 1 and 20),
  preferred_area text check (preferred_area is null or preferred_area in ('Indoor','Outdoor','Window')),
  preferred_table_id uuid references public.cafe_tables(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','confirmed','arrived','cancelled','no_show')),
  customer_note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.cafe_tables(id) on delete cascade,
  request_type text not null check (request_type in ('waiter','bill')),
  status text not null default 'open' check (status in ('open','done','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.cafe_settings (
  id int primary key default 1 check (id = 1),
  cafe_name text not null default 'Brew House Cafe',
  logo_url text,
  currency text not null default 'PKR',
  tax_percent numeric(5,2) not null default 0 check (tax_percent between 0 and 100),
  opening_hours jsonb not null default '{"mon":"09:00-22:00","tue":"09:00-22:00","wed":"09:00-22:00","thu":"09:00-22:00","fri":"09:00-23:00","sat":"09:00-23:00","sun":"09:00-22:00"}'::jsonb,
  reservation_rules jsonb not null default '{"max_days_ahead":30,"slot_minutes":30,"max_guests_per_slot":30}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists menu_items_category_active_idx on public.menu_items(category_id, is_active, is_available);
create index if not exists orders_status_created_idx on public.orders(status, created_at desc);
create index if not exists orders_table_created_idx on public.orders(table_id, created_at desc);
create index if not exists orders_customer_idx on public.orders(customer_id, created_at desc);
create index if not exists order_items_order_idx on public.order_items(order_id);
create index if not exists reservations_slot_idx on public.reservations(reservation_date, reservation_time, status);
create index if not exists reservations_phone_idx on public.reservations(customer_phone);
create index if not exists service_requests_open_idx on public.service_requests(status, created_at desc);

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.staff_profiles where user_id = auth.uid()); $$;

create or replace function public.staff_has_role(allowed text[])
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.staff_profiles where user_id = auth.uid() and role = any(allowed)); $$;

alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.cafe_tables enable row level security;
alter table public.customers enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.reservations enable row level security;
alter table public.service_requests enable row level security;
alter table public.cafe_settings enable row level security;

drop policy if exists "Public reads categories" on public.categories;
create policy "Public reads categories" on public.categories for select using (true);
drop policy if exists "Staff manages categories" on public.categories;
create policy "Staff manages categories" on public.categories for all using (public.staff_has_role(array['owner','manager'])) with check (public.staff_has_role(array['owner','manager']));

drop policy if exists "Public reads active menu" on public.menu_items;
create policy "Public reads active menu" on public.menu_items for select using (is_active);
drop policy if exists "Staff manages menu" on public.menu_items;
create policy "Staff manages menu" on public.menu_items for all using (public.staff_has_role(array['owner','manager'])) with check (public.staff_has_role(array['owner','manager']));

drop policy if exists "Staff reads tables" on public.cafe_tables;
create policy "Staff reads tables" on public.cafe_tables for select using (public.is_staff());
drop policy if exists "Managers manage tables" on public.cafe_tables;
create policy "Managers manage tables" on public.cafe_tables for all using (public.staff_has_role(array['owner','manager'])) with check (public.staff_has_role(array['owner','manager']));

drop policy if exists "Staff manage customers" on public.customers;
create policy "Staff manage customers" on public.customers for all using (public.staff_has_role(array['owner','manager','cashier'])) with check (public.staff_has_role(array['owner','manager','cashier']));
drop policy if exists "Staff reads own profile" on public.staff_profiles;
create policy "Staff reads own profile" on public.staff_profiles for select using (user_id = auth.uid() or public.staff_has_role(array['owner']));
drop policy if exists "Owners manage profiles" on public.staff_profiles;
create policy "Owners manage profiles" on public.staff_profiles for all using (public.staff_has_role(array['owner'])) with check (public.staff_has_role(array['owner']));

create or replace function public.guard_order_update()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  staff_role text;
begin
  select role into staff_role from public.staff_profiles where user_id = auth.uid();
  if staff_role in ('owner','manager') then
    return new;
  elsif staff_role = 'kitchen' then
    if (to_jsonb(new) - array['status','updated_at']) <> (to_jsonb(old) - array['status','updated_at']) then
      raise exception 'Kitchen staff may only advance an order status.';
    end if;
    if not ((old.status='received' and new.status='preparing') or (old.status='preparing' and new.status='ready')) then
      raise exception 'Kitchen staff may only move orders from Received to Preparing or Preparing to Ready.';
    end if;
  elsif staff_role = 'cashier' then
    if (to_jsonb(new) - array['status','updated_at','payment_status']) <> (to_jsonb(old) - array['status','updated_at','payment_status']) then
      raise exception 'Cashiers may update order status and payment status only.';
    end if;
  else
    raise exception 'A staff role is required to update orders.';
  end if;
  return new;
end $$;

drop trigger if exists guard_order_update on public.orders;
create trigger guard_order_update before update on public.orders
for each row execute function public.guard_order_update();

drop policy if exists "Staff reads orders" on public.orders;
create policy "Staff reads orders" on public.orders for select using (public.is_staff());
drop policy if exists "Staff updates orders" on public.orders;
create policy "Staff updates orders" on public.orders for update using (public.is_staff()) with check (public.is_staff());
drop policy if exists "Staff reads order items" on public.order_items;
create policy "Staff reads order items" on public.order_items for select using (public.is_staff());
drop policy if exists "Staff manages order items" on public.order_items;
create policy "Staff manages order items" on public.order_items for all using (public.staff_has_role(array['owner','manager','cashier'])) with check (public.staff_has_role(array['owner','manager','cashier']));

drop policy if exists "Staff manages reservations" on public.reservations;
create policy "Staff manages reservations" on public.reservations for all using (public.staff_has_role(array['owner','manager','cashier'])) with check (public.staff_has_role(array['owner','manager','cashier']));
drop policy if exists "Staff reads service requests" on public.service_requests;
create policy "Staff reads service requests" on public.service_requests for select using (public.is_staff());
drop policy if exists "Staff updates service requests" on public.service_requests;
create policy "Staff updates service requests" on public.service_requests for update using (public.is_staff()) with check (public.is_staff());
drop policy if exists "Public reads cafe settings" on public.cafe_settings;
create policy "Public reads cafe settings" on public.cafe_settings for select using (true);
drop policy if exists "Managers update cafe settings" on public.cafe_settings;
create policy "Managers update cafe settings" on public.cafe_settings for all using (public.staff_has_role(array['owner','manager'])) with check (public.staff_has_role(array['owner','manager']));

-- Seed categories, eight menu items per category, twelve tables, and defaults.
do $$
declare
  cats text[] := array['Hot coffee','Iced coffee','Milk based coffee','Specialty coffee','Tea and chai','Sandwiches','Burgers','Wraps and paninis','Pasta','Breakfast','Desserts and bakery','Cold drinks and shakes','Sides'];
  names text[][] := array[
    array['Espresso','Americano','Long Black','Cortado','Cappuccino','Flat White','Mocha','Filter Coffee'],
    array['Iced Americano','Iced Latte','Iced Mocha','Cold Brew','Iced Caramel Latte','Iced Vanilla Latte','Espresso Tonic','Iced Spanish Latte'],
    array['Cafe Latte','Cappuccino','Flat White','Cafe Mocha','Spanish Latte','Caramel Macchiato','Hazelnut Latte','Vanilla Latte'],
    array['Affogato','Dirty Chai Latte','Honey Cinnamon Latte','Pistachio Latte','Rose Cardamom Latte','Turkish Coffee','Vietnamese Coffee','Maple Sea Salt Latte'],
    array['Doodh Patti Chai','Karak Chai','Masala Chai','Kashmiri Chai','English Breakfast Tea','Earl Grey','Mint Green Tea','Lemon Ginger Tea'],
    array['Classic Club Sandwich','Chicken Mayo Sandwich','Grilled Cheese Sandwich','Smoked Chicken Sandwich','Tuna Melt','Egg Salad Sandwich','Peri Peri Chicken Sandwich','Caprese Sandwich'],
    array['Classic Beef Burger','Crispy Chicken Burger','Smash Cheeseburger','BBQ Beef Burger','Mushroom Swiss Burger','Zinger Burger','Double Decker Burger','Peri Peri Chicken Burger'],
    array['Chicken Caesar Wrap','Peri Peri Chicken Wrap','Falafel Hummus Wrap','Beef Shawarma Wrap','Grilled Chicken Panini','Pesto Veg Panini','BBQ Chicken Panini','Tuna Melt Panini'],
    array['Creamy Alfredo Pasta','Chicken Arrabbiata','Penne Pink Sauce','Beef Bolognese','Mushroom Truffle Pasta','Chicken Pesto Pasta','Mac and Cheese','Spicy Garlic Aglio e Olio'],
    array['Avocado Toast','Classic Pancakes','French Toast','Shakshuka','Omelette and Toast','Granola Yogurt Bowl','Eggs Benedict','Paratha Breakfast Plate'],
    array['Chocolate Brownie','New York Cheesecake','Butter Croissant','Chocolate Croissant','Carrot Cake','Lotus Biscoff Cake','Blueberry Muffin','Cinnamon Roll'],
    array['Mango Lassi','Chocolate Milkshake','Strawberry Milkshake','Fresh Lemonade','Mint Margarita','Peach Iced Tea','Oreo Shake','Salted Caramel Shake'],
    array['French Fries','Loaded Cheese Fries','Onion Rings','Garlic Bread','Chicken Nuggets','Masala Fries','Coleslaw','Side Garden Salad']
  ];
  blurbs text[] := array[
    'Freshly ground beans, extracted to order and served just right.',
    'Chilled coffee, poured over ice for a smooth, refreshing finish.',
    'Espresso and silky steamed milk, balanced for an easy-going cup.',
    'A house favourite with a little twist, made fresh by our baristas.',
    'Comforting tea brewed with aromatic spices and quality leaves.',
    'Toasted or freshly assembled with crisp produce and house fillings.',
    'A juicy, freshly grilled patty stacked with house-made toppings.',
    'Rolled or pressed to order with a generous, flavourful filling.',
    'Cooked al dente and tossed in our rich, freshly made sauce.',
    'A hearty morning plate made fresh with locally sourced ingredients.',
    'Baked fresh or made in-house, best enjoyed with a cup of coffee.',
    'A cold, creamy treat blended fresh when you order.',
    'A freshly prepared side, perfect for sharing or adding to your meal.'
  ];
  bases int[] := array[350,420,480,550,250,550,650,550,700,450,250,350,180];
  steps int[] := array[45,55,55,65,35,65,75,65,80,60,45,50,35];
  photo text[] := array[
    'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1570968915860-54d5c301fa9f?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=900&q=80'
  ];
  c int;
  j int;
  v_category_id uuid;
begin
  insert into public.cafe_settings(id) values (1) on conflict (id) do nothing;
  for c in 1..array_length(cats,1) loop
    insert into public.categories(name,sort_order) values (cats[c],c)
      on conflict (name) do update set sort_order=excluded.sort_order returning id into v_category_id;
    for j in 1..8 loop
      insert into public.menu_items(category_id,name,description,base_price,photo_url)
      values (v_category_id,names[c][j],blurbs[c],bases[c]+(j-1)*steps[c],photo[c])
      on conflict (category_id,name) do nothing;
    end loop;
  end loop;
  for j in 1..12 loop
    insert into public.cafe_tables(table_number,area)
    values (j, case when j in (1,2,3) then 'Window' when j in (10,11,12) then 'Outdoor' else 'Indoor' end)
    on conflict (table_number) do nothing;
  end loop;
end $$;

-- Realtime feeds for new orders and table service requests. Safe to rerun.
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='orders') then
    alter publication supabase_realtime add table public.orders;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='service_requests') then
    alter publication supabase_realtime add table public.service_requests;
  end if;
end $$;
