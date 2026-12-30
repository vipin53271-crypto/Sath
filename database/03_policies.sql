-- Saath: row level security on the public tables.

alter table public."decoy_cards" enable row level security;
alter table public."grants" enable row level security;
alter table public."items" enable row level security;
alter table public."logs" enable row level security;
alter table public."messages" enable row level security;
alter table public."presence" enable row level security;
alter table public."room_decoy_cards" enable row level security;

drop policy if exists "decoy_cards_admin" on public."decoy_cards";
create policy "decoy_cards_admin" on public."decoy_cards" to authenticated using (true) with check (true);
drop policy if exists "items_admin" on public."items";
create policy "items_admin" on public."items" to authenticated using (true) with check (true);
drop policy if exists "logs_admin" on public."logs";
create policy "logs_admin" on public."logs" to authenticated using (true) with check (true);
drop policy if exists "messages_host" on public."messages";
create policy "messages_host" on public."messages" to authenticated using (true) with check (true);
drop policy if exists "presence_admin_read" on public."presence";
create policy "presence_admin_read" on public."presence" for select to authenticated using (true);
drop policy if exists "room_decoy_admin" on public."room_decoy_cards";
create policy "room_decoy_admin" on public."room_decoy_cards" to authenticated using (true) with check (true);

