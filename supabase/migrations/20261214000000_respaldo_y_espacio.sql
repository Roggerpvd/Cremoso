-- =====================================================================
--  Aviso de espacio usado y respaldo descargable desde «Ajustes».
--  Ejecutar UNA vez en Supabase → SQL Editor. No modifica ni borra datos (se puede repetir).
-- =====================================================================

-- Tamaño de la base de datos (como lo mide Supabase) y de las fotos subidas a Storage
create or replace function public.system_usage()
returns json language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare
  v_db    bigint;
  v_files bigint;
begin
  if not private.has_perm('settings.manage') then raise exception 'FORBIDDEN'; end if;
  begin
    select sum(pg_database_size(datname)) into v_db from pg_database;
  exception when insufficient_privilege then
    v_db := pg_database_size(current_database());
  end;
  begin
    execute $q$select coalesce(sum((to_jsonb(o) -> 'metadata' ->> 'size')::bigint), 0) from storage.objects o$q$ into v_files;
  exception when others then
    v_files := null;
  end;
  return json_build_object('db_bytes', v_db, 'files_bytes', v_files);
end $$;

-- Entrega una tabla por partes para armar el respaldo. SOLO el administrador (incluye ventas y datos de clientes).
create or replace function public.backup_export(p_table text, p_after text default null, p_limit int default 500)
returns json language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare
  v_key  text;
  v_type text;
  v_rows json;
begin
  if not private.has_perm('*') then raise exception 'FORBIDDEN'; end if;
  if p_table is null or p_table <> all (array['roles', 'users', 'restaurant_settings', 'tables', 'categories', 'products',
       'promotions', 'delivery_customers', 'orders', 'order_items', 'payments', 'receipts']) then
    raise exception 'INVALID_REQUEST';
  end if;

  select a.attname, format_type(a.atttypid, a.atttypmod) into v_key, v_type
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
   where i.indrelid = format('public.%I', p_table)::regclass and i.indisprimary;

  execute format(
    'select coalesce(json_agg(t order by t.%1$I), ''[]''::json) from
       (select * from public.%2$I where $1 is null or %1$I > $1::%3$s order by %1$I limit $2) t', v_key, p_table, v_type)
    into v_rows using p_after, least(greatest(coalesce(p_limit, 500), 1), 1000);
  return v_rows;
end $$;

revoke all on function public.system_usage()                 from public, anon, authenticated;
revoke all on function public.backup_export(text, text, int) from public, anon, authenticated;
grant execute on function public.system_usage()                 to authenticated;
grant execute on function public.backup_export(text, text, int) to authenticated;
