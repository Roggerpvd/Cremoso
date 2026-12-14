// Arma el archivo SQL que restaura un respaldo. Sin dependencias: se prueba contra un PostgreSQL real.

export type Row = Record<string, unknown>

/** Orden de restauración: primero las tablas de las que dependen las demás. */
export const BACKUP_TABLES = ['roles', 'users', 'restaurant_settings', 'tables', 'categories', 'products',
  'promotions', 'delivery_customers', 'orders', 'order_items', 'payments', 'receipts'] as const
export type BackupTable = (typeof BACKUP_TABLES)[number]

/** Columna por la que se pagina cada tabla (su clave primaria). */
export const keyColumn = (t: BackupTable) => (t === 'delivery_customers' ? 'phone' : 'id')

/**
 * Lee todas las tablas por partes. Va de las hijas a las padres: así, si entra una venta mientras se respalda,
 * ninguna fila copiada queda sin su pedido.
 */
export async function readAll(
  fetchPage: (table: BackupTable, after: string | null, limit: number) => Promise<Row[]>,
  onProgress?: (done: number, total: number) => void,
  pageSize = 500,
): Promise<Record<BackupTable, Row[]>> {
  const data = {} as Record<BackupTable, Row[]>
  const order = [...BACKUP_TABLES].reverse()
  for (let i = 0; i < order.length; i += 1) {
    const t = order[i]
    onProgress?.(i, order.length)
    const rows: Row[] = []
    for (;;) {
      const last = rows.length ? String(rows[rows.length - 1][keyColumn(t)]) : null
      const page = await fetchPage(t, last, pageSize)
      rows.push(...page)
      if (page.length < pageSize) break
    }
    data[t] = rows
  }
  return data
}

// «$» va como $ para que ningún texto guardado pueda cortar el bloque $bk$…$bk$
const literal = (rows: Row[]) => `$bk$${JSON.stringify(rows).replace(/\$/g, '\\u0024')}$bk$::jsonb`

export function buildRestoreSql(data: Record<BackupTable, Row[]>, date = new Date(), chunk = 500): string {
  const out: string[] = []
  out.push(`-- RESPALDO COMPLETO · ${date.toISOString()}
-- Restaurar SOLO en un proyecto de Supabase nuevo (ver LEEME.txt).
begin;
set local session_replication_role = replica;   -- no dispara numeración ni otros automatismos al copiar

do $$ begin
  if exists (select 1 from public.orders) or exists (select 1 from public.payments) or exists (select 1 from public.products)
     or exists (select 1 from public.categories) or exists (select 1 from public.tables) then
    raise exception 'La base de datos NO está vacía: el respaldo solo se restaura en un proyecto nuevo.';
  end if;
end $$;

create function pg_temp.bk_load(p_table text, p_rows jsonb) returns void language plpgsql as $f$
declare v_cols text;
begin
  if p_rows is null or jsonb_array_length(p_rows) = 0 then return; end if;
  select string_agg(quote_ident(column_name), ', ') into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = p_table and is_generated = 'NEVER' and (p_rows -> 0) ? column_name;
  execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)', p_table, v_cols)
    using p_rows;
end $f$;

-- Personal: se empareja por identificador o, en un proyecto nuevo, por correo
create temp table bk_users on commit drop as
  select (u ->> 'id')::uuid as old_id,
         coalesce((select a.id from auth.users a where a.id = (u ->> 'id')::uuid),
                  (select a.id from auth.users a where lower(a.email) = lower(u ->> 'email') limit 1)) as new_id,
         u as row
    from jsonb_array_elements(${literal(data.users)}) u;

delete from public.roles;
delete from public.restaurant_settings;
delete from public.delivery_customers;
delete from public.users where id in (select new_id from bk_users);
`)

  for (const t of BACKUP_TABLES) {
    out.push(`-- ${t}: ${data[t].length} filas`)
    if (t === 'users') {
      out.push(`select pg_temp.bk_load('users', (select jsonb_agg(jsonb_set(row, '{id}', to_jsonb(new_id))) from bk_users where new_id is not null));`)
      continue
    }
    for (let i = 0; i < data[t].length; i += chunk) out.push(`select pg_temp.bk_load('${t}', ${literal(data[t].slice(i, i + chunk))});`)
  }

  const refs = [['orders', 'created_by'], ['orders', 'cancelled_by'], ['payments', 'received_by'], ['payments', 'voided_by'], ['receipts', 'created_by']]
  out.push('', '-- Ventas: apuntar al usuario nuevo (o dejarlo vacío si esa persona ya no existe)')
  for (const [t, c] of refs) out.push(`update public.${t} x set ${c} = b.new_id from bk_users b where x.${c} = b.old_id and b.new_id is distinct from b.old_id;`)
  out.push(`
select setval(pg_get_serial_sequence('public.roles', 'id'), greatest((select coalesce(max(id), 1) from public.roles), 1));
commit;
`)
  return out.join('\n')
}
