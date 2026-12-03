-- Permite editar únicamente el costo de envío de un delivery pendiente y aún no cobrado.
create or replace function public.update_delivery_fee(p_order_id uuid, p_delivery_fee numeric)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_o public.orders;
 v_s public.restaurant_settings;
 v_delta numeric;
begin
  if not private.has_perm('orders.edit') then raise exception 'FORBIDDEN'; end if;
  if p_delivery_fee is null or p_delivery_fee < 0 or p_delivery_fee > 200 then raise exception 'INVALID_DELIVERY_FEE'; end if;
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_o.order_kind <> 'delivery' or v_o.status <> 'pending' or v_o.payment_status <> 'unpaid' then raise exception 'ORDER_NOT_EDITABLE'; end if;
  v_delta := p_delivery_fee - coalesce(v_o.delivery_fee, 0);
  update public.orders set delivery_fee = p_delivery_fee, total = total + v_delta where id = p_order_id;
  return json_build_object('order_id', p_order_id, 'delivery_fee', p_delivery_fee, 'total', v_o.total + v_delta);
end $$;
grant execute on function public.update_delivery_fee(uuid, numeric) to authenticated;
