-- =====================================================================
--  Eliminar pedidos desde Caja.
--  «Eliminar» saca el pedido de Por cobrar, cocina y seguimiento, pero conserva el registro (queda como
--  cancelado, con quién y cuándo) para auditoría. A diferencia de cancel_order, también funciona con
--  pedidos ya entregados, siempre que NO estén cobrados (un cobro se retorna primero con «Retornar para editar»).
--  Se puede ejecutar más de una vez (create or replace). Permiso requerido: orders.cancel.
-- =====================================================================
create or replace function public.delete_order(p_order_id uuid, p_reason text default null)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_o public.orders;
begin
  if not private.has_perm('orders.cancel') then raise exception 'FORBIDDEN'; end if;
  if p_order_id is null then raise exception 'INVALID_REQUEST'; end if;

  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_o.status = 'cancelled' or v_o.payment_status <> 'unpaid' then raise exception 'ORDER_NOT_DELETABLE'; end if;

  update public.orders
     set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(),
         cancelled_reason = coalesce(nullif(left(btrim(coalesce(p_reason, '')), 200), ''), 'Eliminado desde Caja')
   where id = v_o.id;
  return json_build_object('order_id', v_o.id, 'status', 'cancelled');
end $$;

revoke all on function public.delete_order(uuid, text) from public, anon, authenticated;
grant execute on function public.delete_order(uuid, text) to authenticated;
