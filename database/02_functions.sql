-- Saath: every database function (RPC) the app calls.
-- These are the only way the browser changes data. Most are SECURITY DEFINER
-- and check auth.uid() or a viewer grant inside.

-- chat_host_delete(p_msg bigint)
CREATE OR REPLACE FUNCTION public.chat_host_delete(p_msg bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare mp text;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  select media_path into mp from public.messages where id = p_msg;
  delete from public.messages where id = p_msg;
  return jsonb_build_object('ok', true, 'media_path', mp);
end $function$;

-- chat_host_pull(p_item uuid)
CREATE OR REPLACE FUNCTION public.chat_host_pull(p_item uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

-- chat_host_seen(p_item uuid)
CREATE OR REPLACE FUNCTION public.chat_host_seen(p_item uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  update public.messages set seen_at = now()
    where item_id = p_item and sender = 'guest' and seen_at is null;
  return jsonb_build_object('ok', true);
end $function$;

-- chat_list(p_grant text)
CREATE OR REPLACE FUNCTION public.chat_list(p_grant text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

-- chat_send(p_grant text, p_body text, p_media_path text, p_media_kind text)
CREATE OR REPLACE FUNCTION public.chat_send(p_grant text, p_body text, p_media_path text, p_media_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare g public.grants; mid bigint;
begin
  select * into g from public.grants where secret = p_grant and expires_at > now();
  if g.secret is null then return jsonb_build_object('error','no_access'); end if;
  if coalesce(trim(p_body),'') = '' and p_media_path is null then return jsonb_build_object('error','empty'); end if;
  if p_media_path is not null and p_media_path not like g.item_id::text || '/%' then return jsonb_build_object('error','bad_path'); end if;
  insert into public.messages(item_id, sender, body, media_path, media_kind)
  values (g.item_id, 'guest', nullif(trim(coalesce(p_body,'')),''), p_media_path, p_media_kind)
  returning id into mid;
  return jsonb_build_object('id', mid);
end $function$;

-- chat_send_host(p_item uuid, p_body text, p_media_path text, p_media_kind text)
CREATE OR REPLACE FUNCTION public.chat_send_host(p_item uuid, p_body text, p_media_path text, p_media_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare mid bigint;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if coalesce(trim(p_body),'') = '' and p_media_path is null then return jsonb_build_object('error','empty'); end if;
  insert into public.messages(item_id, sender, body, media_path, media_kind)
  values (p_item, 'host', nullif(trim(coalesce(p_body,'')),''), p_media_path, p_media_kind)
  returning id into mid;
  return jsonb_build_object('id', mid);
end $function$;

-- create_item(p_id uuid, p_kind text, p_title text, p_password text, p_max_views integer, p_media_path text, p_link_url text, p_decoy_path text, p_decoy_caption text)
CREATE OR REPLACE FUNCTION public.create_item(p_id uuid, p_kind text, p_title text, p_password text, p_max_views integer, p_media_path text, p_link_url text, p_decoy_path text, p_decoy_caption text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare tok text;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if coalesce(trim(p_password),'') = '' then raise exception 'password required'; end if;
  insert into public.items(id,kind,title,password,max_views,media_path,link_url,decoy_path,decoy_caption,created_by)
  values (coalesce(p_id, gen_random_uuid()), p_kind, coalesce(p_title,''), p_password, p_max_views,
          p_media_path, p_link_url, p_decoy_path, p_decoy_caption, auth.uid())
  returning token into tok;
  return jsonb_build_object('token', tok);
end $function$;

-- create_room(p_id uuid, p_kind text, p_room_name text, p_password text, p_max_views integer, p_media_path text, p_link_url text)
CREATE OR REPLACE FUNCTION public.create_room(p_id uuid, p_kind text, p_room_name text, p_password text, p_max_views integer, p_media_path text, p_link_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare tok text; nid uuid;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if p_kind not in ('photo','video','link') then raise exception 'bad kind'; end if;
  if coalesce(trim(p_password),'') = '' then raise exception 'password required'; end if;
  if coalesce(trim(p_room_name),'') = '' then raise exception 'room name required'; end if;
  nid := coalesce(p_id, gen_random_uuid());
  if p_media_path is not null and split_part(p_media_path,'/',1) <> nid::text then
    raise exception 'bad path';
  end if;
  insert into public.items(id, kind, title, room_name, password, max_views, media_path, link_url, created_by)
  values (nid, p_kind, trim(p_room_name), trim(p_room_name), trim(p_password), p_max_views, p_media_path, p_link_url, auth.uid())
  returning token into tok;
  return jsonb_build_object('id', nid, 'token', tok);
end $function$;

-- create_room(p_id uuid, p_kind text, p_room_name text, p_password text, p_max_views integer, p_media_path text, p_link_url text, p_decoy_mode text, p_decoy_link_url text, p_decoy_cards bigint[])
CREATE OR REPLACE FUNCTION public.create_room(p_id uuid, p_kind text, p_room_name text, p_password text, p_max_views integer, p_media_path text, p_link_url text, p_decoy_mode text DEFAULT 'album'::text, p_decoy_link_url text DEFAULT NULL::text, p_decoy_cards bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

-- decoy_card_update(p_id bigint, p_caption text, p_path text, p_link_url text)
CREATE OR REPLACE FUNCTION public.decoy_card_update(p_id bigint, p_caption text DEFAULT NULL::text, p_path text DEFAULT NULL::text, p_link_url text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if p_caption is not null then update public.decoy_cards set caption = p_caption where id = p_id; end if;
  if p_path is not null then update public.decoy_cards set path = p_path where id = p_id; end if;
  if p_link_url is not null then update public.decoy_cards set link_url = p_link_url where id = p_id; end if;
  return jsonb_build_object('ok', true);
end $function$;

-- delete_item(p_id uuid)
CREATE OR REPLACE FUNCTION public.delete_item(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  delete from public.items where id = p_id;
end $function$;

-- gallery_list()
CREATE OR REPLACE FUNCTION public.gallery_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare res jsonb;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  select coalesce(jsonb_agg(row_to_json(x) order by x.created_at desc), '[]'::jsonb) into res from (
    select i.media_path as path, i.kind, coalesce(i.room_name, i.title) as room_name, i.created_at, 'room' as src,
           (select c.id from public.decoy_cards c where c.source_path = i.media_path limit 1) as card_id
      from public.items i where i.media_path is not null
    union all
    select m.media_path as path, coalesce(m.media_kind,'photo') as kind, coalesce(i.room_name, i.title) as room_name,
           m.created_at, 'chat' as src,
           (select c.id from public.decoy_cards c where c.source_path = m.media_path limit 1) as card_id
      from public.messages m join public.items i on i.id = m.item_id
     where m.media_path is not null and m.media_kind is not null
  ) x;
  return res;
end $function$;

-- grant_allows(p_name text)
CREATE OR REPLACE FUNCTION public.grant_allows(p_name text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.grants g
    where g.secret = coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-saath-grant', '')
      and g.expires_at > now()
      and split_part(p_name, '/', 1) = g.item_id::text
  );
$function$;

-- host_ping(p_item uuid)
CREATE OR REPLACE FUNCTION public.host_ping(p_item uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  update public.items set host_last_seen = now(), host_state = 'open' where id = p_item;
  return jsonb_build_object('ok', true);
end $function$;

-- host_ping_all()
CREATE OR REPLACE FUNCTION public.host_ping_all()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  update public.items set host_last_seen = now(), host_state = 'open' where true;
  return jsonb_build_object('ok', true);
end $function$;

-- log_delete(p_id bigint)
CREATE OR REPLACE FUNCTION public.log_delete(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  delete from public.logs where id = p_id;
  return jsonb_build_object('ok', true);
end $function$;

-- log_video(p_grant text, p_pct integer)
CREATE OR REPLACE FUNCTION public.log_video(p_grant text, p_pct integer)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  update public.logs set video_pct = greatest(coalesce(video_pct,0), least(greatest(p_pct,0),100))
  where id = (select log_id from public.grants where secret = p_grant and expires_at > now());
$function$;

-- open_item(p_token text, p_password text, p_ua text, p_lat double precision, p_lon double precision, p_loc boolean)
CREATE OR REPLACE FUNCTION public.open_item(p_token text, p_password text, p_ua text DEFAULT ''::text, p_lat double precision DEFAULT NULL::double precision, p_lon double precision DEFAULT NULL::double precision, p_loc boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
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

-- room_delete(p_id uuid)
CREATE OR REPLACE FUNCTION public.room_delete(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  delete from public.messages where item_id = p_id;
  delete from public.logs where item_id = p_id;
  delete from public.grants where item_id = p_id;
  delete from public.items where id = p_id;
  return jsonb_build_object('ok', true);
end $function$;

-- room_reset_views(p_id uuid)
CREATE OR REPLACE FUNCTION public.room_reset_views(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  update public.items set views_used = 0 where id = p_id;
  return jsonb_build_object('ok', true);
end $function$;

-- room_rotate_token(p_id uuid)
CREATE OR REPLACE FUNCTION public.room_rotate_token(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare new_tok text;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  loop
    new_tok := encode(gen_random_bytes(6), 'hex');
    exit when not exists (select 1 from public.items where token = new_tok);
  end loop;
  update public.items set token = new_tok where id = p_id;
  if not found then
    raise exception 'room not found';
  end if;
  -- Revoke all active viewer grants so old copied links/sessions stop immediately
  delete from public.grants where item_id = p_id;
  return jsonb_build_object('ok', true, 'token', new_tok);
end $function$;

-- room_set_decoy(p_id uuid, p_mode text, p_link_url text, p_card_ids bigint[])
CREATE OR REPLACE FUNCTION public.room_set_decoy(p_id uuid, p_mode text, p_link_url text DEFAULT NULL::text, p_card_ids bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

-- room_update(p_id uuid, p_room_name text, p_password text, p_max_views integer, p_active boolean, p_link_url text)
CREATE OR REPLACE FUNCTION public.room_update(p_id uuid, p_room_name text DEFAULT NULL::text, p_password text DEFAULT NULL::text, p_max_views integer DEFAULT '-1'::integer, p_active boolean DEFAULT NULL::boolean, p_link_url text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if coalesce(trim(p_room_name),'') <> '' then
    update public.items set room_name = trim(p_room_name), title = trim(p_room_name) where id = p_id;
  end if;
  if coalesce(trim(p_password),'') <> '' then
    update public.items set password = trim(p_password) where id = p_id;
    -- Password change also revokes old active grants so everyone must re-enter the new password
    delete from public.grants where item_id = p_id;
  end if;
  if p_max_views is not null and p_max_views >= 0 then
    update public.items set max_views = case when p_max_views = 0 then null else p_max_views end where id = p_id;
  end if;
  if p_active is not null then
    update public.items set active = p_active where id = p_id;
    if p_active = false then
      delete from public.grants where item_id = p_id;
    end if;
  end if;
  if coalesce(trim(p_link_url),'') <> '' then
    if trim(p_link_url) !~* '^https?://' then raise exception 'valid link required'; end if;
    update public.items set link_url = trim(p_link_url) where id = p_id and kind = 'link';
  end if;
  return jsonb_build_object('ok', true);
end $function$;

-- rooms_overview()
CREATE OR REPLACE FUNCTION public.rooms_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

-- verify_admin_password(p_password text)
CREATE OR REPLACE FUNCTION public.verify_admin_password(p_password text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare u auth.users; ok boolean;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  select * into u from auth.users where id = auth.uid();
  if u.id is null then return false; end if;
  ok := (u.encrypted_password = crypt(coalesce(p_password,''), u.encrypted_password));
  if not ok then perform pg_sleep(0.8); end if;
  return ok;
end $function$;

-- viewer_ping(p_grant text, p_state text)
CREATE OR REPLACE FUNCTION public.viewer_ping(p_grant text, p_state text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

