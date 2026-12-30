-- Saath: storage buckets and their rules.
-- items = private (room media, chat attachments). decoy = public (decoy album photos).

insert into storage.buckets (id, name, public) values ('decoy','decoy',true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('items','items',false) on conflict (id) do nothing;

drop policy if exists "decoy_admin_all" on storage.objects;
create policy "decoy_admin_all" on storage.objects to authenticated using ((bucket_id = 'decoy'::text)) with check ((bucket_id = 'decoy'::text));
drop policy if exists "items_admin_all" on storage.objects;
create policy "items_admin_all" on storage.objects to authenticated using ((bucket_id = 'items'::text)) with check ((bucket_id = 'items'::text));
drop policy if exists "items_grant_read" on storage.objects;
create policy "items_grant_read" on storage.objects for select to anon, authenticated using (((bucket_id = 'items'::text) AND grant_allows(name)));
drop policy if exists "items_grant_write" on storage.objects;
create policy "items_grant_write" on storage.objects for insert to anon, authenticated with check (((bucket_id = 'items'::text) AND grant_allows(name) AND (split_part(name, '/'::text, 2) = 'chat'::text)));

