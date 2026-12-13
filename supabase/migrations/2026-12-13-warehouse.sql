-- Warehouse storage tables. New tables only: no existing table is changed.
-- Owner: the keystone-worker job `warehouse` (daily) reads them and writes its
-- findings to open_items. Admin-only: row level security on, policy is_admin().
--
--   wh_locations          every physical spot: rack shelf, floor pallet spot, pallet rack bay, desk
--   wh_inventory          what sits in a spot: one row per client lot in a location
--   wh_movements          the history: in, move, out, count, adjust, seed
--   client_storage_terms  per-client storage terms; the job only prices a line when confirmed = true
--
-- Positions: a location's capacity and a lot's positions use the same unit
-- (one standard pallet position or one rack). Halves are allowed.
-- Safe to re-run.

create table if not exists wh_locations (
  code text primary key,                       -- floor board id: R1, F10, PR1, ...
  zone text,                                   -- Racks, Floor, Pallet racks, KT racks, Work areas
  kind text not null default 'pallet'
    check (kind in ('shelf','pallet','rack','desk','floor')),
  capacity_positions numeric not null default 1 check (capacity_positions >= 0),
  levels int,
  planned boolean not null default false,      -- drawn on the plan, not built yet: not counted as free
  active boolean not null default true,
  x numeric, y numeric, w numeric, d numeric, h numeric,   -- floor board layout, feet
  sort int,
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists wh_inventory (
  id uuid primary key default gen_random_uuid(),
  location_code text references wh_locations(code) on update cascade,
  client_id uuid references clients(id),       -- null when the owner is not in clients yet
  client_label text not null,                  -- name as written on the floor board
  account_code text,
  description text,
  items jsonb not null default '[]'::jsonb,    -- [{"name":..., "qty":..., "counted":"YYYY-MM-DD"}]
  positions numeric not null default 1 check (positions >= 0),
  arrived_on date,
  counted_on date,
  free_until date,                             -- last free day; null = use client_storage_terms.free_days
  status text not null default 'stored'
    check (status in ('stored','hold','gone')),
  note text,
  source text,                                 -- 'floor_board', 'manual', ...
  source_ref text unique,                      -- e.g. floor_board:F10
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists wh_inventory_location_idx on wh_inventory (location_code);
create index if not exists wh_inventory_client_idx on wh_inventory (client_id);
create index if not exists wh_inventory_status_idx on wh_inventory (status, free_until);

create table if not exists wh_movements (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  kind text not null check (kind in ('in','move','out','count','adjust','seed')),
  inventory_id uuid references wh_inventory(id) on delete set null,
  client_id uuid references clients(id),
  from_location text references wh_locations(code) on update cascade,
  to_location text references wh_locations(code) on update cascade,
  qty int,
  positions numeric,
  note text,
  by text default 'yusuf'
);
create index if not exists wh_movements_inventory_idx on wh_movements (inventory_id, at);

create table if not exists client_storage_terms (
  id uuid primary key default gen_random_uuid(),
  client text not null unique,                 -- name or account code, as Yusuf writes it
  client_id uuid references clients(id),
  free_days int not null default 30 check (free_days >= 0),
  rate numeric check (rate >= 0),              -- dollars per unit per period
  unit text not null default 'position'
    check (unit in ('position','pallet','shelf','cubic_ft','unit')),
  period text not null default 'month' check (period in ('week','month')),
  confirmed boolean not null default false,    -- false: the job lists the lot but states no amount
  note text,
  updated_at timestamptz default now()
);

alter table wh_locations enable row level security;
alter table wh_inventory enable row level security;
alter table wh_movements enable row level security;
alter table client_storage_terms enable row level security;

drop policy if exists "admin wh_locations all" on wh_locations;
create policy "admin wh_locations all" on wh_locations for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin wh_inventory all" on wh_inventory;
create policy "admin wh_inventory all" on wh_inventory for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin wh_movements all" on wh_movements;
create policy "admin wh_movements all" on wh_movements for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin client_storage_terms all" on client_storage_terms;
create policy "admin client_storage_terms all" on client_storage_terms for all using (public.is_admin()) with check (public.is_admin());
