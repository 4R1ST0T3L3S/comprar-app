-- Checks the list functions on the real database without touching real lists: it works on a test key,
-- stops at the first failure (nothing is kept then) and deletes the test rows when everything passes.
-- Run it whole in the Supabase SQL editor; the last line answers 'ALL PASS'.
do $$
declare
  k text := 'testKey_abcdefghijklmnop';
  s jsonb;
  r jsonb;
begin
  delete from public.items where list_key = k;
  delete from public.products where list_key = k;

  assert public.product_key('  Judías Verdes, Ñ! ') = 'judias verdes n', 'product key like normalizeText() in the app';

  insert into public.items (list_key, id, name, qty, bought_at) values
    (k, 'old-item-01', 'Viejo', 1, now() - interval '25 hours'),
    (k, 'new-item-01', 'Reciente', 1, now() - interval '1 hour');
  s := public.list_get(k);
  assert jsonb_array_length(s->'items') = 1 and s->'items'->0->>'name' = 'Reciente', 'ticked more than 24 h ago is deleted';

  perform public.item_add(k, 'leche-id-01', '  Leche ', 3, 'lidl');
  perform public.item_add(k, 'leche-id-01', '  Leche ', 3, 'lidl'); -- sent again after a lost answer
  s := public.list_get(k);
  assert (select count(*) from jsonb_array_elements(s->'items') i where i->>'id' = 'leche-id-01') = 1, 'repeated add not duplicated';
  r := (select i from jsonb_array_elements(s->'items') i where i->>'id' = 'leche-id-01');
  assert r->>'name' = 'Leche' and (r->>'qty')::int = 3 and r->>'store' = 'lidl' and r->'boughtAt' = 'null', 'add';
  r := (select p from jsonb_array_elements(s->'history') p where p->>'key' = 'leche');
  assert (r->>'uses')::int = 1 and (r->>'qty')::int = 3 and r->'category' = 'null', 'history entry';

  perform public.item_add(k, 'x-item-0001', 'X', 500, 'carrefour');
  r := (select i from jsonb_array_elements(public.list_get(k)->'items') i where i->>'id' = 'x-item-0001');
  assert (r->>'qty')::int = 99 and r->'store' = 'null', 'quantity capped, unknown store dropped';
  begin
    perform public.item_add(k, 'blank-item1', '   ', 1, null);
    assert false, 'empty name refused';
  exception when raise_exception then null;
  end;
  begin
    perform public.item_add(k, 'punct-item1', '!!!', 1, null);
    assert false, 'punctuation-only name refused';
  exception when raise_exception then null;
  end;
  begin
    perform public.item_add(k, 'bad id!', 'Sal', 1, null);
    assert false, 'bad item id refused';
  exception when raise_exception then null;
  end;

  perform public.item_edit(k, 'leche-id-01', '{"bought": true}');
  r := (select i from jsonb_array_elements(public.list_get(k)->'items') i where i->>'id' = 'leche-id-01');
  assert r->'boughtAt' <> 'null' and (r->>'qty')::int = 3, 'tick keeps the other fields';
  perform public.item_edit(k, 'leche-id-01', '{"bought": false}');
  r := (select i from jsonb_array_elements(public.list_get(k)->'items') i where i->>'id' = 'leche-id-01');
  assert r->'boughtAt' = 'null', 'untick';

  perform public.item_edit(k, 'leche-id-01', '{"name": "Leche sin lactosa", "qty": 6, "store": "mercadona"}');
  r := (select i from jsonb_array_elements(public.list_get(k)->'items') i where i->>'id' = 'leche-id-01');
  assert r->>'name' = 'Leche sin lactosa' and (r->>'qty')::int = 6 and r->>'store' = 'mercadona', 'edit name, qty, store';
  begin
    perform public.item_edit(k, 'leche-id-01', '{"name": "  "}');
    assert false, 'empty name refused on edit';
  exception when raise_exception then null;
  end;
  begin
    perform public.item_edit(k, 'leche-id-01', '{"name": "!!!"}');
    assert false, 'punctuation-only name refused on edit';
  exception when raise_exception then null;
  end;
  assert public.item_edit(k, 'missing-item', '{"bought": true}')->>'ok' = 'false', 'edit of a deleted item answers not found';

  perform public.item_edit(k, 'leche-id-01', '{"category": "Bebidas"}');
  assert (select category = 'Bebidas' and uses = 0 from public.products where list_key = k and key = 'leche sin lactosa'),
    'category fix saved, edits do not count as a use';
  perform public.item_edit(k, 'leche-id-01', '{"category": null}');
  assert (select category is null from public.products where list_key = k and key = 'leche sin lactosa'), 'category fix cleared';

  perform public.item_delete(k, 'leche-id-01');
  perform public.item_delete(k, 'leche-id-01');
  assert not exists (select 1 from public.items where list_key = k and id = 'leche-id-01'), 'delete';
  assert exists (select 1 from public.products where list_key = k and key = 'leche'), 'history kept after delete';

  perform public.item_add(k, 'leche-id-02', 'leche', 2, null);
  assert (select uses = 2 and qty = 2 from public.products where list_key = k and key = 'leche'), 're-adding counts a use';

  assert public.list_get('otherKey_abcdefghijklmn') - 'v' = '{"items": [], "history": []}', 'lists are separate';
  begin
    perform public.list_get('short');
    assert false, 'short key refused';
  exception when raise_exception then null;
  end;

  -- What a phone can do with the public key: only the four list functions.
  set local role anon;
  begin
    perform 1 from public.items limit 1;
    assert false, 'phones cannot read the tables';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.remember(k, 'x', 1, null, true);
    assert false, 'phones cannot call the inner functions';
  exception when insufficient_privilege then null;
  end;
  perform public.list_get(k);
  reset role;

  delete from public.items where list_key = k;
  delete from public.products where list_key = k;
end $$;

select 'ALL PASS' as result;
