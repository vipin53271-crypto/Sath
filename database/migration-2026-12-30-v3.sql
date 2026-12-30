-- साथ v3 migration: per-room decoy, delivery/seen detail, host presence, message delete.

alter table public.items add column if not exists decoy_mode text default 'album';
alter table public.items add column if not exists decoy_link_url text;
alter table public.items add column if not exists host_last_seen timestamptz;
alter table public.items add column if not exists host_state text;
alter table public.messages add column if not exists delivered_at timestamptz;

create table if not exists public.room_decoy_cards (
  item_id  uuid   not null references public.items(id) on delete cascade,
  card_id  bigint not null references public.decoy_cards(id) on delete cascade,
  position integer not null default 10,
  primary key (item_id, card_id)
);
alter table public.room_decoy_cards enable row level security;
drop policy if exists room_decoy_admin on public.room_decoy_cards;
create policy room_decoy_admin on public.room_decoy_cards for all to authenticated using (true) with check (true);
grant select, insert, update, delete on public.room_decoy_cards to authenticated;

-- ---------- create_room with a per-room decoy ----------
create or replace function public.create_room(
  p_id uuid, p_kind text, p_room_name text, p_password text, p_max_views integer,
  p_media_path text, p_link_url text,
  p_decoy_mode text default 'album', p_decoy_link_url text default null, p_decoy_cards bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare tok text; nid uuid; m text; c bigint; i int := 0;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if p_kind not in ('photo','video','link') then raise exception 'bad kind'; end if;
  if coalesce(trim(p_password),'') = '' then raise exception 'password required'; end if;
  if coalesce(trim(p_room_name),'') = '' then raise exception 'room name required'; end if;
  m := coalesce(nullif(trim(p_decoy_mode),''), 'album');
  if m not in ('album','link') then raise exception 'bad decoy mode'; end if;
  if m = 'link' and coalesce(p_decoy_link_url,'') !~* '^https?://' then raise exception 'decoy link required'; end if;
  nid := coalesce(p_id, gen_random_uuid());
  if p_media_path is not null and split_part(p_media_path,'/',1) <> nid::text then
    raise exception 'bad path';
  end if;
  insert into public.items(id, kind, title, room_name, password, max_views, media_path, link_url,
                           created_by, decoy_mode, decoy_link_url)
  values (nid, p_kind, trim(p_room_name), trim(p_room_name), trim(p_password), p_max_views, p_media_path, p_link_url,
          auth.uid(), m, case when m = 'link' then trim(p_decoy_link_url) else null end)
  returning token into tok;
  if p_decoy_cards is not null then
    foreach c in array p_decoy_cards loop
      i := i + 10;
      insert into public.room_decoy_cards(item_id, card_id, position) values (nid, c, i)
      on conflict do nothing;
    end loop;
  end if;
  return jsonb_build_object('id', nid, 'token', tok);
end $function$;

-- ---------- change one room's decoy ----------
create or replace function public.room_set_decoy(p_id uuid, p_mode text, p_link_url text default null, p_card_ids bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare m text; c bigint; i int := 0;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  m := coalesce(nullif(trim(p_mode),''), 'album');
  if m not in ('album','link') then raise exception 'bad decoy mode'; end if;
  if m = 'link' and coalesce(p_link_url,'') !~* '^https?://' then raise exception 'decoy link required'; end if;
  update public.items
     set decoy_mode = m,
         decoy_link_url = case when m = 'link' then trim(p_link_url) else null end
   where id = p_id;
  delete from public.room_decoy_cards where item_id = p_id;
  if p_card_ids is not null then
    foreach c in array p_card_ids loop
      i := i + 10;
      insert into public.room_decoy_cards(item_id, card_id, position) values (p_id, c, i)
      on conflict do nothing;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end $function$;

-- ---------- open_item: per-room decoy on a wrong password ----------
create or replace function public.open_item(p_token text, p_password text, p_ua text default '', p_lat double precision default null, p_lon double precision default null, p_loc boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public','extensions','pg_temp' as $function$
declare it public.items; g text; v_left int; dev text; lg bigint; cards jsonb; mode text; picked boolean;
begin
  select * into it from public.items where token = p_token and active;
  if it.id is null then return jsonb_build_object('status','missing'); end if;
  dev := case
    when p_ua ilike '%android%' then 'Android'
    when p_ua ilike '%iphone%' then 'iPhone'
    when p_ua ilike '%ipad%' then 'iPad'
    when p_ua ilike '%macintosh%' then 'Mac'
    when p_ua ilike '%windows%' then 'Windows'
    else 'अनजान फ़ोन' end;
  if it.max_views is not null and it.views_used >= it.max_views then
    insert into public.logs(item_id,item_title,outcome,device,user_agent,lat,lon,location_granted)
      values (it.id, coalesce(it.room_name, it.title), 'exhausted', dev, left(coalesce(p_ua,''),300), p_lat, p_lon, p_loc);
    return jsonb_build_object('status','exhausted');
  end if;
  if coalesce(p_password,'') <> it.password then
    insert into public.logs(item_id,item_title,outcome,device,user_agent,lat,lon,location_granted)
      values (it.id, coalesce(it.room_name, it.title), 'wrong_password', dev, left(coalesce(p_ua,''),300), p_lat, p_lon, p_loc);
    mode := coalesce(it.decoy_mode, 'album');
    select exists(select 1 from public.room_decoy_cards r where r.item_id = it.id) into picked;
    select coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'path',c.path,'link_url',c.link_url,'caption',c.caption)
                              order by c.position, c.id), '[]'::jsonb)
      into cards
      from public.decoy_cards c
     where c.enabled
       and (not picked or exists (select 1 from public.room_decoy_cards r
                                   where r.item_id = it.id and r.card_id = c.id));
    return jsonb_build_object('status','decoy','mode',mode,'link_url',it.decoy_link_url,
      'cards',cards,'decoy_path',it.decoy_path,'decoy_caption',it.decoy_caption);
  end if;
  update public.items set views_used = views_used + 1
    where id = it.id and (max_views is null or views_used < max_views)
    returning (case when max_views is null then null else max_views - views_used end) into v_left;
  if v_left is null and it.max_views is not null then
    insert into public.logs(item_id,item_title,outcome,device,user_agent,lat,lon,location_granted)
      values (it.id, coalesce(it.room_name, it.title), 'exhausted', dev, left(coalesce(p_ua,''),300), p_lat, p_lon, p_loc);
    return jsonb_build_object('status','exhausted');
  end if;
  insert into public.logs(item_id,item_title,outcome,device,user_agent,lat,lon,location_granted)
    values (it.id, coalesce(it.room_name, it.title), 'opened', dev, left(coalesce(p_ua,''),300), p_lat, p_lon, p_loc)
    returning id into lg;
  insert into public.presence(item_id, last_seen, last_state) values (it.id, now(), 'open')
    on conflict (item_id) do update set last_seen = now(), last_state = 'open';
  g := encode(gen_random_bytes(18),'hex');
  insert into public.grants(secret,item_id,log_id) values (g,it.id,lg);
  return jsonb_build_object('status','ok','grant',g,'log_id',lg,
    'item',jsonb_build_object('kind',it.kind,'media_path',it.media_path,
      'link_url',it.link_url,'views_left',v_left,'unlimited',it.max_views is null));
end $function$;

-- ---------- presence both ways ----------
create or replace function public.host_ping(p_item uuid)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  update public.items set host_last_seen = now(), host_state = 'open' where id = p_item;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.viewer_ping(p_grant text, p_state text default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare g public.grants; hl timestamptz;
begin
  select * into g from public.grants where secret = p_grant and expires_at > now();
  if g.secret is null then return jsonb_build_object('error','no_access'); end if;
  update public.grants set expires_at = now() + interval '45 minutes' where secret = p_grant;
  insert into public.presence(item_id, last_seen, last_state) values (g.item_id, now(), p_state)
    on conflict (item_id) do update set last_seen = now(), last_state = excluded.last_state;
  update public.messages set delivered_at = now()
    where item_id = g.item_id and sender = 'host' and delivered_at is null;
  select host_last_seen into hl from public.items where id = g.item_id;
  return jsonb_build_object('ok', true, 'host_last_seen', hl);
end $function$;

-- ---------- chat: guest side ----------
create or replace function public.chat_list(p_grant text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare g public.grants; res jsonb; hl timestamptz;
begin
  select * into g from public.grants where secret = p_grant and expires_at > now();
  if g.secret is null then return jsonb_build_object('error','no_access'); end if;
  update public.grants set expires_at = now() + interval '45 minutes' where secret = p_grant;
  update public.messages set delivered_at = coalesce(delivered_at, now()), seen_at = now()
    where item_id = g.item_id and sender = 'host' and (seen_at is null or delivered_at is null);
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender',m.sender,'body',m.body,
    'media_path',m.media_path,'media_kind',m.media_kind,'at',m.created_at,
    'seen_at',m.seen_at,'delivered_at',m.delivered_at) order by m.id), '[]'::jsonb)
  into res from public.messages m where m.item_id = g.item_id;
  select host_last_seen into hl from public.items where id = g.item_id;
  return jsonb_build_object('messages', res, 'item_id', g.item_id, 'host_last_seen', hl);
end $function$;

-- ---------- chat: admin side ----------
create or replace function public.chat_host_pull(p_item uuid)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare res jsonb;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  update public.messages set delivered_at = coalesce(delivered_at, now()), seen_at = coalesce(seen_at, now())
    where item_id = p_item and sender = 'guest';
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender',m.sender,'body',m.body,
    'media_path',m.media_path,'media_kind',m.media_kind,'at',m.created_at,
    'seen_at',m.seen_at,'delivered_at',m.delivered_at) order by m.id), '[]'::jsonb)
  into res from public.messages m where m.item_id = p_item;
  return jsonb_build_object('messages', res);
end $function$;

create or replace function public.chat_host_delete(p_msg bigint)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare mp text;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  select media_path into mp from public.messages where id = p_msg;
  delete from public.messages where id = p_msg;
  return jsonb_build_object('ok', true, 'media_path', mp);
end $function$;

-- ---------- room list with decoy info ----------
create or replace function public.rooms_overview()
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare res jsonb;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  select coalesce(jsonb_agg(row_to_json(t) order by t.created_at desc), '[]'::jsonb) into res from (
    select i.id, i.room_name, i.token, i.kind, i.max_views, i.views_used, i.active, i.created_at,
      i.decoy_mode, i.decoy_link_url, i.host_last_seen,
      (select count(*) from public.messages m where m.item_id = i.id) as msg_count,
      (select count(*) from public.messages m where m.item_id = i.id and m.sender = 'guest' and m.seen_at is null) as unseen_guest_count,
      (select count(*) from public.messages m where m.item_id = i.id and m.sender = 'host' and m.seen_at is null) as unseen_host_count,
      (select max(m.created_at) from public.messages m where m.item_id = i.id) as last_msg_at,
      (select max(l.at) from public.logs l where l.item_id = i.id) as last_log_at,
      (select p.last_seen from public.presence p where p.item_id = i.id) as last_seen,
      (select count(*) from public.room_decoy_cards r where r.item_id = i.id) as decoy_card_count
    from public.items i) t;
  return res;
end $function$;

-- ---------- decoy card: edit + replace ----------
create or replace function public.decoy_card_update(p_id bigint, p_caption text default null, p_path text default null, p_link_url text default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if p_caption is not null then update public.decoy_cards set caption = p_caption where id = p_id; end if;
  if p_path is not null then update public.decoy_cards set path = p_path where id = p_id; end if;
  if p_link_url is not null then update public.decoy_cards set link_url = p_link_url where id = p_id; end if;
  return jsonb_build_object('ok', true);
end $function$;
