-- Saath: table grants for the client roles.
-- Supabase gives these by default; they are listed so a rebuilt database behaves the same.
-- Row access is still governed by the policies in 03_policies.sql.

grant usage on schema public to anon, authenticated;

grant delete, insert, references, select, trigger, truncate, update on public."decoy_cards" to authenticated;
grant references, trigger, truncate on public."grants" to anon;
grant references, select, trigger, truncate on public."grants" to authenticated;
grant references, trigger, truncate on public."items" to anon;
grant delete, insert, references, select, trigger, truncate, update on public."items" to authenticated;
grant references, trigger, truncate on public."logs" to anon;
grant references, select, trigger, truncate on public."logs" to authenticated;
grant references, trigger, truncate on public."messages" to anon;
grant insert, references, select, trigger, truncate on public."messages" to authenticated;
grant references, select, trigger, truncate on public."presence" to authenticated;
grant references, trigger, truncate on public."room_decoy_cards" to anon;
grant delete, insert, references, select, trigger, truncate, update on public."room_decoy_cards" to authenticated;

grant usage, select on all sequences in schema public to anon, authenticated;

