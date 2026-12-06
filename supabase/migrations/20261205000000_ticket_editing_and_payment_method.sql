-- Edición y retorno de tickets cobrados (mantiene auditoría de pagos)
alter table public.payments add column if not exists voided_at timestamptz, add column if not exists voided_by uuid references public.users(id) on delete set null;

create or replace function public.update_payment_method(p_group_id uuid, p_method public.payment_method, p_reference text default null)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
begin
  if not private.has_perm('payments.register') then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.payments where group_id = p_group_id and voided_at is null for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if exists (select 1 from public.receipts where group_id = p_group_id and status = 'issued') then raise exception 'RECEIPT_ALREADY_ISSUED'; end if;
  update public.payments set method = p_method, reference = nullif(left(btrim(coalesce(p_reference,'')),100),'') where group_id = p_group_id and voided_at is null;
  return json_build_object('group_id',p_group_id,'method',p_method);
end $$;

create or replace function public.reopen_paid_group(p_group_id uuid)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_count integer;
begin
  if not private.has_perm('payments.register') or not private.has_perm('orders.edit') then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.payments where group_id = p_group_id and voided_at is null order by order_id for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if exists (select 1 from public.receipts where group_id = p_group_id and status <> 'void') then raise exception 'RECEIPT_EXISTS'; end if;
  update public.payments set voided_at = now(), voided_by = auth.uid() where group_id = p_group_id and voided_at is null;
  update public.orders o set payment_status = 'unpaid', paid_at = null, status = 'pending', dispatched_at = null
   where o.id in (select p.order_id from public.payments p where p.group_id = p_group_id and p.voided_at is not null);
  get diagnostics v_count = row_count;
  return json_build_object('group_id',p_group_id,'orders',v_count);
end $$;

-- Tras retornar, el pedido puede editarse aunque ya hubiera avanzado en cocina/entrega.
create or replace function public.replace_order_items(p_order_id uuid, p_items jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_o public.orders; v_s public.restaurant_settings; v_lines jsonb; v_list numeric; v_final numeric; v_tax numeric; v_total numeric;
begin
 if not private.has_perm('orders.edit') then raise exception 'FORBIDDEN'; end if;
 select * into v_o from public.orders where id=p_order_id for update;
 if not found then raise exception 'ORDER_NOT_FOUND'; end if;
 if v_o.payment_status <> 'unpaid' or v_o.status = 'cancelled' then raise exception 'ORDER_NOT_EDITABLE'; end if;
 select * into v_s from public.restaurant_settings where id=1;
 select jsonb_agg(to_jsonb(l)) into v_lines from private.price_items(p_items) l;
 select coalesce(sum(x.list_price*x.quantity),0),coalesce(sum(x.unit_price*x.quantity),0) into v_list,v_final
 from jsonb_to_recordset(v_lines) as x(line_no int,product_id uuid,product_name text,list_price numeric,unit_price numeric,quantity int,notes text);
 if v_s.prices_include_tax then v_tax:=round(v_final-v_final/(1+v_s.tax_rate),2); v_total:=v_final;
 else v_tax:=round(v_final*v_s.tax_rate,2); v_total:=v_final+v_tax; end if;
 if v_o.order_kind='delivery' and v_o.delivery_fee>0 then
  if v_s.prices_include_tax then v_tax:=v_tax+round(v_o.delivery_fee-v_o.delivery_fee/(1+v_s.tax_rate),2); v_total:=v_total+v_o.delivery_fee;
  else v_tax:=v_tax+round(v_o.delivery_fee*v_s.tax_rate,2); v_total:=v_total+v_o.delivery_fee+round(v_o.delivery_fee*v_s.tax_rate,2); end if;
 end if;
 delete from public.order_items where order_id=v_o.id;
 insert into public.order_items(order_id,product_id,line_no,product_name,list_price,unit_price,quantity,notes)
 select v_o.id,x.product_id,x.line_no,x.product_name,x.list_price,x.unit_price,x.quantity,x.notes from jsonb_to_recordset(v_lines) as x(line_no int,product_id uuid,product_name text,list_price numeric,unit_price numeric,quantity int,notes text);
 update public.orders set subtotal=v_list,discount_total=v_list-v_final,tax_amount=v_tax,total=v_total,customer_note=nullif(btrim(coalesce(left(p_note,300),v_o.customer_note)),'') where id=v_o.id;
 return json_build_object('order_id',v_o.id,'order_number',v_o.order_number,'total',v_total);
end $$;

revoke all on function public.update_payment_method(uuid,public.payment_method,text) from public,anon,authenticated;
grant execute on function public.update_payment_method(uuid,public.payment_method,text) to authenticated;
revoke all on function public.reopen_paid_group(uuid) from public,anon,authenticated;
grant execute on function public.reopen_paid_group(uuid) to authenticated;
revoke all on function public.replace_order_items(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.replace_order_items(uuid,jsonb,text) to authenticated;
