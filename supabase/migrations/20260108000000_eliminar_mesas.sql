-- Eliminar mesas (con sus QR) sin perder el historial de ventas. Se puede ejecutar más de una vez.
alter table public.tables add column if not exists deleted_at timestamptz;

-- El número de una mesa eliminada queda libre para una mesa nueva.
alter table public.tables drop constraint if exists tables_number_key;
create unique index if not exists tables_number_vigente_key on public.tables (number) where deleted_at is null;

-- Una mesa eliminada no puede volver a recibir pedidos.
alter table public.tables drop constraint if exists tables_deleted_inactive;
alter table public.tables add constraint tables_deleted_inactive check (deleted_at is null or not is_active);

create or replace function public.delete_table(p_table_id uuid)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_t public.tables;
  v_history boolean;
begin
  if not private.has_perm('tables.manage') then raise exception 'FORBIDDEN'; end if;
  select * into v_t from public.tables where id = p_table_id and deleted_at is null for update;
  if not found then raise exception 'INVALID_TABLE'; end if;
  if exists (select 1 from public.orders where table_id = p_table_id and payment_status = 'unpaid' and status <> 'cancelled') then
    raise exception 'TABLE_HAS_OPEN_ORDERS';
  end if;
  v_history := exists (select 1 from public.orders where table_id = p_table_id);
  if v_history then
    -- Con ventas registradas: se oculta y su QR deja de funcionar; los tickets antiguos conservan la mesa.
    update public.tables
       set deleted_at = now(), is_active = false, qr_token = substr(replace(gen_random_uuid()::text, '-', ''), 1, 20)
     where id = p_table_id;
    update public.table_sessions set closed_at = now() where table_id = p_table_id and closed_at is null;
  else
    delete from public.tables where id = p_table_id;
  end if;
  return json_build_object('number', v_t.number, 'kept_history', v_history);
end $$;
revoke execute on function public.delete_table(uuid) from public, anon, authenticated;
grant  execute on function public.delete_table(uuid) to authenticated;

notify pgrst, 'reload schema';
