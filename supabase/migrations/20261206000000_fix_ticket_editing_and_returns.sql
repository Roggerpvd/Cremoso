-- =====================================================================
--  Corrección: edición de pedidos en cualquier estado, método de pago editable y
--  retorno de cobros. Se puede ejecutar más de una vez (create or replace).
--  Ejecutar DESPUÉS de 20261205000000_ticket_editing_and_payment_method.sql
--  (si no la ejecutaste antes, esta migración también agrega la columna voided_at).
-- =====================================================================
alter table public.payments
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.users(id) on delete set null;
create index if not exists payments_active_group_idx on public.payments (group_id) where voided_at is null;

-- 1. Editar el método de pago de un cobro (también con boleta emitida: la boleta no lleva el método)
create or replace function public.update_payment_method(p_group_id uuid, p_method public.payment_method, p_reference text default null)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
begin
  if not private.has_perm('payments.register') then raise exception 'FORBIDDEN'; end if;
  if p_group_id is null or p_method is null then raise exception 'INVALID_REQUEST'; end if;
  perform 1 from public.payments where group_id = p_group_id and voided_at is null for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  update public.payments
     set method = p_method,
         reference = case when p_method = 'cash' then null else nullif(left(btrim(coalesce(p_reference,'')),100),'') end
   where group_id = p_group_id and voided_at is null;
  return json_build_object('group_id', p_group_id, 'method', p_method);
end $$;

-- 2. Retornar un cobro a «Por cobrar» para modificarlo.
--    El cobro anterior queda como historial anulado; el estado de cocina/entrega NO cambia.
--    Una boleta solo preparada se descarta; una boleta ya emitida en SUNAT impide el retorno.
create or replace function public.reopen_paid_group(p_group_id uuid)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_ids uuid[]; v_count integer;
begin
  if not private.has_perm('payments.register') or not private.has_perm('orders.edit') then raise exception 'FORBIDDEN'; end if;
  if p_group_id is null then raise exception 'INVALID_REQUEST'; end if;
  select array_agg(order_id) into v_ids from (
    select order_id from public.payments where group_id = p_group_id and voided_at is null order by order_id for update) s;
  if v_ids is null then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if exists (select 1 from public.receipts where group_id = p_group_id and status = 'issued') then raise exception 'RECEIPT_ISSUED'; end if;
  update public.receipts set status = 'void' where group_id = p_group_id and status = 'prepared';
  update public.payments set voided_at = now(), voided_by = auth.uid() where group_id = p_group_id and voided_at is null;
  update public.orders set payment_status = 'unpaid', paid_at = null where id = any (v_ids);
  get diagnostics v_count = row_count;
  return json_build_object('group_id', p_group_id, 'orders', v_count);
end $$;

-- 3. Costo de delivery editable mientras el pedido siga sin pagar (en cualquier estado salvo cancelado)
create or replace function public.update_delivery_fee(p_order_id uuid, p_delivery_fee numeric)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_o public.orders; v_s public.restaurant_settings; v_new numeric; v_delta numeric; v_total numeric;
begin
  if not private.has_perm('orders.edit') then raise exception 'FORBIDDEN'; end if;
  if p_delivery_fee is null or p_delivery_fee < 0 or p_delivery_fee > 200 then raise exception 'INVALID_FEE'; end if;
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_o.order_kind <> 'delivery' or v_o.status = 'cancelled' or v_o.payment_status <> 'unpaid' then raise exception 'ORDER_NOT_EDITABLE'; end if;
  select * into v_s from public.restaurant_settings where id = 1;
  -- El total incluye el envío (con IGV si los precios no lo incluyen): se recalcula la diferencia.
  v_delta := round(p_delivery_fee - coalesce(v_o.delivery_fee, 0), 2);
  v_new := v_o.total + v_delta;
  if not v_s.prices_include_tax then v_new := v_o.total + round(p_delivery_fee*(1+v_s.tax_rate),2) - round(coalesce(v_o.delivery_fee,0)*(1+v_s.tax_rate),2); end if;
  v_total := greatest(0, v_new);
  update public.orders
     set delivery_fee = p_delivery_fee, total = v_total,
         tax_amount = case when v_s.prices_include_tax
                           then tax_amount + round(p_delivery_fee - p_delivery_fee/(1+v_s.tax_rate),2) - round(coalesce(v_o.delivery_fee,0) - coalesce(v_o.delivery_fee,0)/(1+v_s.tax_rate),2)
                           else tax_amount + round(p_delivery_fee*v_s.tax_rate,2) - round(coalesce(v_o.delivery_fee,0)*v_s.tax_rate,2) end
   where id = p_order_id;
  return json_build_object('order_id', p_order_id, 'delivery_fee', p_delivery_fee, 'total', v_total);
end $$;

-- 4. Las boletas y el reporte ignoran cobros anulados
create or replace function public.register_boleta(
  p_group_id uuid, p_customer_name text, p_doc_type text, p_doc_number text, p_items jsonb)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_total  numeric;
  v_name   text := btrim(coalesce(p_customer_name, ''));
  v_type   text := nullif(upper(btrim(coalesce(p_doc_type, ''))), '');
  v_num    text := nullif(upper(btrim(coalesce(p_doc_number, ''))), '');
  v_it     jsonb;
  v_sum    numeric := 0;
  v_clean  jsonb := '[]'::jsonb;
  v_prod   text;
  v_qty    numeric;
  v_amt    numeric;
  v_id     uuid;
begin
  if not private.has_perm('payments.register') then raise exception 'FORBIDDEN'; end if;
  if p_group_id is null then raise exception 'INVALID_REQUEST'; end if;

  select sum(amount) into v_total from public.payments where group_id = p_group_id and voided_at is null;
  if v_total is null or v_total <= 0 then raise exception 'PAYMENT_NOT_FOUND'; end if;

  if char_length(v_name) not between 2 and 150 then raise exception 'INVALID_CUSTOMER_NAME'; end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'INVALID_ITEMS';
  end if;
  for v_it in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_it) <> 'object'
       or jsonb_typeof(v_it -> 'product') <> 'string'
       or jsonb_typeof(v_it -> 'quantity') <> 'number'
       or jsonb_typeof(v_it -> 'amount') <> 'number' then
      raise exception 'INVALID_ITEMS';
    end if;
    v_prod := btrim(v_it ->> 'product');
    v_qty  := (v_it ->> 'quantity')::numeric;
    v_amt  := round((v_it ->> 'amount')::numeric, 2);
    if char_length(v_prod) not between 1 and 150 or v_qty <= 0 or v_qty > 9999 or v_amt < 0 or v_amt > 9999999 then
      raise exception 'INVALID_ITEMS';
    end if;
    v_sum   := v_sum + v_amt;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object('product', v_prod, 'quantity', v_qty, 'amount', v_amt));
  end loop;
  if v_sum <> round(v_total, 2) then raise exception 'AMOUNT_MISMATCH'; end if;

  -- Documento del cliente
  if (v_type is null) <> (v_num is null) then raise exception 'INVALID_DOCUMENT'; end if;
  if v_total > 700 and v_type is null then raise exception 'DOCUMENT_REQUIRED'; end if;
  if v_type is not null then
    if v_type = 'DNI'        and v_num !~ '^[0-9]{8}$'          then raise exception 'INVALID_DOCUMENT'; end if;
    if v_type = 'CE'         and v_num !~ '^[A-Z0-9]{9,12}$'    then raise exception 'INVALID_DOCUMENT'; end if;
    if v_type = 'PASAPORTE'  and v_num !~ '^[A-Z0-9]{6,12}$'    then raise exception 'INVALID_DOCUMENT'; end if;
    if v_type not in ('DNI', 'CE', 'PASAPORTE')                  then raise exception 'INVALID_DOCUMENT'; end if;
  end if;

  begin
    insert into public.receipts (group_id, customer_name, doc_type, doc_number, items, total, created_by)
    values (p_group_id, v_name, v_type, v_num, v_clean, round(v_total, 2), auth.uid())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'RECEIPT_ALREADY_EXISTS';
  end;
  return json_build_object('receipt_id', v_id, 'total', round(v_total, 2), 'status', 'prepared');
end $$;

create or replace function public.sales_report(p_from date, p_to date)
returns json language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  if not private.has_perm('reports.view') then raise exception 'FORBIDDEN'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'INVALID_RANGE'; end if;

  return json_build_object(
    'summary', (select json_build_object(
                  'orders', count(*), 'total', coalesce(sum(total), 0), 'tax', coalesce(sum(tax_amount), 0),
                  'discounts', coalesce(sum(discount_total), 0), 'avg_ticket', coalesce(round(avg(total), 2), 0))
                from public.orders
                where business_date between p_from and p_to and payment_status = 'paid' and status <> 'cancelled'),
    'cancelled', (select count(*) from public.orders
                  where business_date between p_from and p_to and status = 'cancelled'),
    'by_day', (select coalesce(json_agg(d order by d.date), '[]'::json) from (
                 select business_date as date, count(*) as orders, sum(total) as total
                 from public.orders
                 where business_date between p_from and p_to and payment_status = 'paid' and status <> 'cancelled'
                 group by 1) d),
    'by_method', (select coalesce(json_agg(m order by m.total desc), '[]'::json) from (
                    select p.method, count(*) as payments, sum(p.amount) as total
                    from public.payments p join public.orders o on o.id = p.order_id
                    where o.business_date between p_from and p_to and o.status <> 'cancelled' and p.voided_at is null
                    group by 1) m),
    'by_channel', (select coalesce(json_agg(c order by c.total desc), '[]'::json) from (
                     select channel, count(*) as orders, sum(total) as total
                     from public.orders
                     where business_date between p_from and p_to and payment_status = 'paid' and status <> 'cancelled'
                     group by 1) c),
    'top_products', (select coalesce(json_agg(t order by t.total desc), '[]'::json) from (
                       select oi.product_name as name, sum(oi.quantity) as quantity, sum(oi.line_total) as total
                       from public.order_items oi join public.orders o on o.id = oi.order_id
                       where o.business_date between p_from and p_to and o.payment_status = 'paid' and o.status <> 'cancelled'
                       group by 1 order by 3 desc limit 10) t)
  );
end $$;

revoke all on function public.update_payment_method(uuid,public.payment_method,text) from public,anon,authenticated;
grant execute on function public.update_payment_method(uuid,public.payment_method,text) to authenticated;
revoke all on function public.reopen_paid_group(uuid) from public,anon,authenticated;
grant execute on function public.reopen_paid_group(uuid) to authenticated;
revoke all on function public.update_delivery_fee(uuid,numeric) from public,anon,authenticated;
grant execute on function public.update_delivery_fee(uuid,numeric) to authenticated;
revoke execute on function public.register_boleta(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant  execute on function public.register_boleta(uuid, text, text, text, jsonb) to authenticated;
revoke all on function public.sales_report(date,date) from public,anon,authenticated;
grant execute on function public.sales_report(date,date) to authenticated;
