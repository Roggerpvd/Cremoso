-- =====================================================================
--  Eliminar cobradas (Caja → Cobradas → Eliminar).
--  Anula el cobro y elimina sus pedidos: la venta deja de contarse en los reportes. El registro NO se borra:
--  los pagos quedan anulados (voided_at / voided_by) y los pedidos como cancelados (quién, cuándo y motivo).
--  No se puede si la boleta ya fue emitida en SUNAT (anúlala o corrígela allá primero); una boleta solo preparada se descarta.
--  Permisos requeridos: payments.register y orders.cancel. Se puede ejecutar más de una vez.
--  Requiere haber ejecutado antes 20261206000000_fix_ticket_editing_and_returns.sql (columna payments.voided_at).
-- =====================================================================
create or replace function public.delete_paid_group(p_group_id uuid, p_reason text default null)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_ids   uuid[];
  v_count integer;
begin
  if not private.has_perm('payments.register') or not private.has_perm('orders.cancel') then raise exception 'FORBIDDEN'; end if;
  if p_group_id is null then raise exception 'INVALID_REQUEST'; end if;

  select array_agg(order_id) into v_ids from (
    select order_id from public.payments where group_id = p_group_id and voided_at is null order by order_id for update) s;
  if v_ids is null then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if exists (select 1 from public.receipts where group_id = p_group_id and status = 'issued') then raise exception 'RECEIPT_ISSUED'; end if;

  update public.receipts set status = 'void' where group_id = p_group_id and status = 'prepared';
  update public.payments set voided_at = now(), voided_by = auth.uid() where group_id = p_group_id and voided_at is null;
  update public.orders
     set status = 'cancelled', payment_status = 'unpaid', paid_at = null,
         cancelled_by = auth.uid(), cancelled_at = now(),
         cancelled_reason = coalesce(nullif(left(btrim(coalesce(p_reason, '')), 200), ''), 'Cobro eliminado desde Caja')
   where id = any (v_ids);
  get diagnostics v_count = row_count;
  return json_build_object('group_id', p_group_id, 'orders', v_count);
end $$;

revoke all on function public.delete_paid_group(uuid, text) from public, anon, authenticated;
grant execute on function public.delete_paid_group(uuid, text) to authenticated;
