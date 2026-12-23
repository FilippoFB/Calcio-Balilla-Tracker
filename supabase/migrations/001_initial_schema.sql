create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  rosso_att text not null,
  rosso_dif text not null,
  blu_att text not null,
  blu_dif text not null,
  gol_rosso integer not null default 0 check (gol_rosso >= 0),
  gol_blu integer not null default 0 check (gol_blu >= 0),
  data_partita timestamptz not null default now()
);

create table if not exists public.championship (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  data_inizio date not null,
  data_fine date,
  attivo boolean not null default true,
  constraint championship_date_order check (
    data_fine is null or data_fine >= data_inizio
  )
);

alter table public.matches enable row level security;
alter table public.championship enable row level security;

create policy "Public read matches"
on public.matches
for select
to anon, authenticated
using (true);

create policy "Public insert matches"
on public.matches
for insert
to anon, authenticated
with check (true);

create policy "Public update matches"
on public.matches
for update
to anon, authenticated
using (true)
with check (true);

create policy "Public delete matches"
on public.matches
for delete
to anon, authenticated
using (true);

create policy "Public read championships"
on public.championship
for select
to anon, authenticated
using (true);

create policy "Public insert championships"
on public.championship
for insert
to anon, authenticated
with check (true);

create policy "Public update championships"
on public.championship
for update
to anon, authenticated
using (true)
with check (true);

create policy "Public delete championships"
on public.championship
for delete
to anon, authenticated
using (true);

grant select, insert, update, delete
on public.matches, public.championship
to anon, authenticated;
