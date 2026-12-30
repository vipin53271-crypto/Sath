-- Saath v4 migration (2026-12-30)
-- Adds:
--   1. public.log_delete(p_id bigint) — admin delete for notification/activity log rows
--   2. public.room_rotate_token(p_id uuid) — generate a new share link token & revoke old grants
--   3. public.room_update(...) — optional p_link_url support for editing link rooms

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

CREATE OR REPLACE FUNCTION public.room_update(
  p_id uuid,
  p_room_name text DEFAULT NULL::text,
  p_password text DEFAULT NULL::text,
  p_max_views integer DEFAULT '-1'::integer,
  p_active boolean DEFAULT NULL::boolean,
  p_link_url text DEFAULT NULL::text
)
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

grant execute on function public.log_delete(bigint) to authenticated;
grant execute on function public.room_rotate_token(uuid) to authenticated;
grant execute on function public.room_update(uuid, text, text, integer, boolean, text) to authenticated;
