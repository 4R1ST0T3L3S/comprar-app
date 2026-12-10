-- Comprar!: database for the shared shopping list (Supabase / Postgres).
--
-- Phones never touch the tables directly: row level security is on with no policies, and the app
-- calls the four functions at the end with the list's secret key (the #k=... part of the link).
-- Every change broadcasts the whole list on the Realtime topic "list:<key>", so each open phone
-- updates at once. Bought items are deleted for good 24 h after being ticked.

create extension if not exists unaccent with schema extensions;

create table if not exists public.items (
  list_key   text not null check (list_key ~ '^[A-Za-z0-9_-]{20,64}$'),
  id         text not null check (id ~ '^[A-Za-z0-9_-]{8,64}$'),  -- made on the phone, so offline adds keep it
  name       text not null check (char_length(name) between 1 and 60),
  qty        int  not null check (qty between 1 and 99),
  store      text check (store in ('mercadona', 'lidl', 'consum', 'dia')),
  created_at timestamptz not null default now(),
  bought_at  timestamptz,
  primary key (list_key, id)
);

-- Products used before in each list: suggestions while typing, and categories fixed by hand.
create table if not exists public.products (
  list_key text not null,
  key      text not null,  -- product_key(name)
  name     text not null,
  qty      int,
  store    text,
  uses     int not null default 0,
  category text check (char_length(category) <= 40),
  last_at  timestamptz not null default now(),
  primary key (list_key, key)
);

alter table public.items enable row level security;
alter table public.products enable row level security;
revoke all on public.items, public.products from anon, authenticated;

-- Same as normalizeText() in the app: lower case, no accents, words separated by single spaces.
create or replace function public.product_key(p_name text) returns text
language sql stable set search_path = '' as $$
  select trim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, p_name)), '[^a-z0-9]+', ' ', 'g'))
$$;

-- The list as the app wants it: items and product history, times in milliseconds. "v" says when
-- this copy was made (microseconds); a phone that gets copies out of order keeps the newest.
create or replace function public.list_snapshot(p_key text) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'v', (extract(epoch from clock_timestamp()) * 1000000)::bigint,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'qty', i.qty, 'store', i.store,
        'createdAt', (extract(epoch from i.created_at) * 1000)::bigint,
        'boughtAt', (extract(epoch from i.bought_at) * 1000)::bigint
      ) order by i.created_at)
      from public.items i where i.list_key = p_key), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', p.key, 'name', p.name, 'qty', p.qty, 'store', p.store, 'uses', p.uses, 'category', p.category
      ) order by p.uses desc, p.name)
      from public.products p where p.list_key = p_key), '[]'::jsonb)
  )
$$;

-- Tell every phone with this list open. Returns the copy's "v" for the phone that made the change.
create or replace function public.list_changed(p_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_list jsonb := public.list_snapshot(p_key);
begin
  perform realtime.send(v_list, 'changed', 'list:' || p_key, false);
  return (v_list->>'v')::bigint;
end $$;

-- Remember a product for suggestions; p_use counts it as added once more.
create or replace function public.remember(p_key text, p_name text, p_qty int, p_store text, p_use boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.products as p (list_key, key, name, qty, store, uses, last_at)
  values (p_key, public.product_key(p_name), p_name, p_qty, p_store, case when p_use then 1 else 0 end, now())
  on conflict (list_key, key) do update
    set name = excluded.name, qty = excluded.qty, store = excluded.store, last_at = now(),
        uses = p.uses + case when p_use then 1 else 0 end;
  delete from public.products  -- keep the 300 most recently used
  where list_key = p_key and key in (
    select key from public.products where list_key = p_key order by last_at desc offset 300);
end $$;

create or replace function public.check_key(p_key text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{20,64}$' then raise exception 'bad list key'; end if;
end $$;

-- ---------- What the app calls ----------

create or replace function public.list_get(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_key(p_key);
  perform pg_advisory_xact_lock(hashtext(p_key)); -- one change at a time per list, so each broadcast includes the one before
  delete from public.items where list_key = p_key and bought_at < now() - interval '24 hours';
  if found then perform public.list_changed(p_key); end if;
  return public.list_snapshot(p_key);
end $$;

create or replace function public.item_add(p_key text, p_id text, p_name text, p_qty int, p_store text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name  text := left(trim(coalesce(p_name, '')), 60);
  v_qty   int  := least(99, greatest(1, coalesce(p_qty, 1)));
  v_store text := case when p_store in ('mercadona', 'lidl', 'consum', 'dia') then p_store end;
begin
  perform public.check_key(p_key);
  perform pg_advisory_xact_lock(hashtext(p_key)); -- one change at a time per list, so each broadcast includes the one before
  if public.product_key(v_name) = '' then raise exception 'name required'; end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{8,64}$' then raise exception 'bad item id'; end if;
  -- Sent twice (the answer got lost without coverage): it is already there.
  if exists (select 1 from public.items where list_key = p_key and id = p_id) then
    return jsonb_build_object('ok', true);
  end if;
  -- Limits so nobody can fill the free database by inventing list keys.
  if (select count(*) from public.items where list_key = p_key) >= 300 then raise exception 'list full'; end if;
  if not exists (select 1 from public.products where list_key = p_key)
     and (select count(distinct list_key) from public.products) >= 200 then
    -- Full: first forget lists nobody has added to or edited in 90 days, then count again.
    delete from public.items where list_key in (
      select list_key from public.products group by list_key having max(last_at) < now() - interval '90 days');
    delete from public.products where list_key in (
      select list_key from public.products group by list_key having max(last_at) < now() - interval '90 days');
    if (select count(distinct list_key) from public.products) >= 200 then raise exception 'too many lists'; end if;
  end if;
  insert into public.items (list_key, id, name, qty, store) values (p_key, p_id, v_name, v_qty, v_store);
  perform public.remember(p_key, v_name, v_qty, v_store, true);
  return jsonb_build_object('ok', true, 'v', public.list_changed(p_key));
end $$;

-- Tick / untick, or edit name, quantity, store and category: any subset of
-- {"bought": bool, "name": text, "qty": int, "store": text|null, "category": text|null}.
create or replace function public.item_edit(p_key text, p_id text, p_fields jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.items;
begin
  perform public.check_key(p_key);
  perform pg_advisory_xact_lock(hashtext(p_key)); -- one change at a time per list, so each broadcast includes the one before
  select * into v from public.items where list_key = p_key and id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not found'); end if;
  if p_fields ? 'name' then
    v.name := left(trim(coalesce(p_fields->>'name', '')), 60);
    if public.product_key(v.name) = '' then raise exception 'name required'; end if;
  end if;
  if p_fields ? 'qty' then v.qty := least(99, greatest(1, coalesce((p_fields->>'qty')::int, 1))); end if;
  if p_fields ? 'store' then
    v.store := case when p_fields->>'store' in ('mercadona', 'lidl', 'consum', 'dia') then p_fields->>'store' end;
  end if;
  if p_fields ? 'bought' then
    v.bought_at := case when (p_fields->>'bought')::boolean then coalesce(v.bought_at, now()) end;
  end if;
  update public.items set name = v.name, qty = v.qty, store = v.store, bought_at = v.bought_at
  where list_key = p_key and id = p_id;
  if p_fields ?| array['name', 'qty', 'store'] or p_fields ? 'category' then
    perform public.remember(p_key, v.name, v.qty, v.store, false);
  end if;
  if p_fields ? 'category' then
    update public.products set category = nullif(left(coalesce(p_fields->>'category', ''), 40), '')
    where list_key = p_key and key = public.product_key(v.name);
  end if;
  return jsonb_build_object('ok', true, 'v', public.list_changed(p_key));
end $$;

create or replace function public.item_delete(p_key text, p_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_key(p_key);
  perform pg_advisory_xact_lock(hashtext(p_key)); -- one change at a time per list, so each broadcast includes the one before
  delete from public.items where list_key = p_key and id = p_id;
  if found then return jsonb_build_object('ok', true, 'v', public.list_changed(p_key)); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Only the four functions above are reachable with the public key.
revoke execute on function public.product_key(text), public.list_snapshot(text), public.list_changed(text),
  public.remember(text, text, int, text, boolean), public.check_key(text) from public, anon, authenticated;
grant execute on function public.list_get(text), public.item_add(text, text, text, int, text),
  public.item_edit(text, text, jsonb), public.item_delete(text, text) to anon, authenticated;
