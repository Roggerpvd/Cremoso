-- =====================================================================
--  1) Clientes de delivery recordados (búsqueda por celular o nombre)
--  2) Total editable de pre-cuenta y de ticket (ajuste manual)
--  3) Cobradas: cambiar fecha y editar datos del cliente / nota
--  Se puede ejecutar más de una vez. Ejecutar DESPUÉS de 20261207010000_delete_paid_group.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Clientes de delivery
-- ---------------------------------------------------------------------
create table if not exists public.delivery_customers (
  phone         text        primary key check (phone ~ '^[0-9]{6,12}$'),
  name          text        not null,
  address       text        not null,
  reference     text,
  orders_count  integer     not null default 1,
  last_order_at timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index if not exists delivery_customers_name_idx on public.delivery_customers (lower(name));
create index if not exists delivery_customers_last_idx on public.delivery_customers (last_order_at desc);

-- Solo se lee con find_delivery_customers(): sin políticas ni permisos directos sobre la tabla.
alter table public.delivery_customers enable row level security;
revoke all on public.delivery_customers from public, anon, authenticated;

-- Cada delivery (nuevo o editado) actualiza la ficha del cliente: así nunca hay que llevar un registro aparte.
create or replace function private.orders_remember_customer()
returns trigger language plpgsql security definer set search_path = public, private, pg_temp as $$
begin
  if new.order_kind = 'delivery' and new.status <> 'cancelled' and new.delivery_phone ~ '^[0-9]{6,12}$' then
    insert into public.delivery_customers (phone, name, address, reference, orders_count, last_order_at)
    values (new.delivery_phone, new.delivery_name, new.delivery_address, new.delivery_reference, 1, now())
    on conflict (phone) do update
      set name = excluded.name, address = excluded.address, reference = excluded.reference,
          last_order_at = now(),
          orders_count = public.delivery_customers.orders_count + case when old.order_kind = 'delivery' then 0 else 1 end;
  end if;
  return null;
end $$;

drop trigger if exists trg_orders_remember_customer on public.orders;
create trigger trg_orders_remember_customer
  after update of order_kind, delivery_name, delivery_phone, delivery_address, delivery_reference on public.orders
  for each row when (new.order_kind = 'delivery')
  execute function private.orders_remember_customer();

-- Clientes que ya existían en pedidos anteriores
insert into public.delivery_customers (phone, name, address, reference, orders_count, last_order_at)
select l.delivery_phone, l.delivery_name, l.delivery_address, l.delivery_reference, c.n, l.created_at
from (select distinct on (delivery_phone) delivery_phone, delivery_name, delivery_address, delivery_reference, created_at
        from public.orders
       where order_kind = 'delivery' and status <> 'cancelled' and delivery_phone ~ '^[0-9]{6,12}$'
       order by delivery_phone, created_at desc) l
join (select delivery_phone, count(*)::int as n
        from public.orders
       where order_kind = 'delivery' and status <> 'cancelled' and delivery_phone ~ '^[0-9]{6,12}$'
       group by delivery_phone) c on c.delivery_phone = l.delivery_phone
on conflict (phone) do nothing;

-- Busca por celular (desde 3 dígitos) o por nombre (desde 2 letras). Máximo 8, los más recientes primero.
create or replace function public.find_delivery_customers(p_query text)
returns json language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare
  v_q      text := btrim(coalesce(p_query, ''));
  v_digits text := regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g');
  v_like   text;
begin
  if not (private.has_perm('orders.create') or private.has_perm('orders.edit')) then raise exception 'FORBIDDEN'; end if;
  if length(v_digits) = 11 and left(v_digits, 2) = '51' then v_digits := substr(v_digits, 3); end if;   -- quita el +51
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  return coalesce((
    select json_agg(c) from (
      select phone, name, address, reference, orders_count, last_order_at
        from public.delivery_customers
       where (length(v_digits) >= 3 and phone like v_digits || '%')
          or (v_q ~ '[[:alpha:]]' and char_length(v_q) >= 2 and name ilike '%' || v_like || '%')
       order by last_order_at desc
       limit 8) c), '[]'::json);
end $$;

-- ---------------------------------------------------------------------
-- 2. Ajuste manual del total
-- ---------------------------------------------------------------------
-- total_adjustment = diferencia entre el total editado y el calculado con los productos (+ envío).
alter table public.orders add column if not exists total_adjustment numeric(12,2) not null default 0;

-- Cambiar productos conserva el ajuste manual (p. ej. un descuento de S/ 5 sigue aplicándose).
create or replace function public.replace_order_items(p_order_id uuid, p_items jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_o public.orders; v_s public.restaurant_settings; v_lines jsonb; v_list numeric; v_final numeric; v_tax numeric; v_total numeric; v_calc numeric;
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
 v_calc := v_total;
 if v_o.total_adjustment <> 0 then
  v_total := greatest(0, v_calc + v_o.total_adjustment);
  v_tax := round(v_total - v_total/(1+v_s.tax_rate),2);
 end if;
 delete from public.order_items where order_id=v_o.id;
 insert into public.order_items(order_id,product_id,line_no,product_name,list_price,unit_price,quantity,notes)
 select v_o.id,x.product_id,x.line_no,x.product_name,x.list_price,x.unit_price,x.quantity,x.notes from jsonb_to_recordset(v_lines) as x(line_no int,product_id uuid,product_name text,list_price numeric,unit_price numeric,quantity int,notes text);
 update public.orders set subtotal=v_list,discount_total=v_list-v_final,tax_amount=v_tax,total=v_total,total_adjustment=v_total-v_calc,
        customer_note=nullif(btrim(coalesce(left(p_note,300),v_o.customer_note)),'') where id=v_o.id;
 return json_build_object('order_id',v_o.id,'order_number',v_o.order_number,'total',v_total);
end $$;

-- Fija el total de una cuenta (pre-cuenta) o de un cobro (ticket): uno o varios pedidos del mismo estado.
-- La diferencia se aplica empezando por el último pedido. Si es un cobro, también cambia el monto cobrado
-- (el pago anterior se actualiza, los reportes lo reflejan) y una boleta solo preparada se descarta.
create or replace function public.adjust_orders_total(p_order_ids uuid[], p_total numeric)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_ids     uuid[];
  v_s       public.restaurant_settings;
  v_paid    boolean;
  v_group   uuid;
  v_groups  int;
  v_pays    int;
  v_current numeric;
  v_delta   numeric;
  v_rest    numeric;
  v_apply   numeric;
  v_new     numeric;
  r         record;
begin
  if not private.has_perm('orders.edit') then raise exception 'FORBIDDEN'; end if;
  if p_order_ids is null or cardinality(p_order_ids) not between 1 and 50 then raise exception 'INVALID_REQUEST'; end if;
  if p_total is null or p_total < 0 or p_total > 1000000 then raise exception 'INVALID_TOTAL'; end if;
  p_total := round(p_total, 2);

  select array_agg(distinct x) into v_ids from unnest(p_order_ids) x;
  perform 1 from public.orders where id = any (v_ids) order by id for update;
  if (select count(*) from public.orders where id = any (v_ids)) <> cardinality(v_ids) then raise exception 'ORDER_NOT_FOUND'; end if;
  if exists (select 1 from public.orders where id = any (v_ids) and status = 'cancelled') then raise exception 'ORDER_CANCELLED'; end if;

  select bool_and(payment_status = 'paid') into v_paid from public.orders where id = any (v_ids);
  if v_paid is false and exists (select 1 from public.orders where id = any (v_ids) and payment_status = 'paid') then
    raise exception 'MIXED_PAYMENT_STATE';
  end if;

  if v_paid then
    if not private.has_perm('payments.register') then raise exception 'FORBIDDEN'; end if;
    select count(distinct group_id), count(*), min(group_id::text)::uuid into v_groups, v_pays, v_group
      from public.payments where order_id = any (v_ids) and voided_at is null;
    if v_groups <> 1 or v_pays <> cardinality(v_ids)
       or (select count(*) from public.payments where group_id = v_group and voided_at is null) <> v_pays then
      raise exception 'INVALID_REQUEST';   -- hay que pasar todos los pedidos de ese cobro
    end if;
    if exists (select 1 from public.receipts where group_id = v_group and status = 'issued') then raise exception 'RECEIPT_ISSUED'; end if;
  end if;

  select * into v_s from public.restaurant_settings where id = 1;
  select sum(total) into v_current from public.orders where id = any (v_ids);
  v_delta := round(p_total - v_current, 2);
  if v_delta = 0 then
    return json_build_object('total', p_total, 'changed', false);
  end if;

  v_rest := v_delta;
  for r in select id, total from public.orders where id = any (v_ids) order by order_number desc, id loop
    exit when v_rest = 0;
    if v_rest > 0 then v_apply := v_rest; else v_apply := - least(-v_rest, r.total); end if;
    v_new := r.total + v_apply;
    update public.orders
       set total = v_new, total_adjustment = total_adjustment + v_apply,
           tax_amount = round(v_new - v_new / (1 + v_s.tax_rate), 2)
     where id = r.id;
    if v_paid then update public.payments set amount = v_new where order_id = r.id and voided_at is null; end if;
    v_rest := round(v_rest - v_apply, 2);
  end loop;

  if v_paid then update public.receipts set status = 'void' where group_id = v_group and status = 'prepared'; end if;
  return json_build_object('total', p_total, 'changed', true, 'paid', v_paid);
end $$;

-- ---------------------------------------------------------------------
-- 3. Cobradas (y pendientes): datos del cliente y nota de cualquier pedido no cancelado
-- ---------------------------------------------------------------------
create or replace function public.update_order_customer(
  p_order_id uuid, p_name text, p_phone text, p_address text,
  p_reference text default null, p_change_for numeric default null, p_note text default null)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_o     public.orders;
  v_name  text := btrim(coalesce(p_name, ''));
  v_phone text;
  v_addr  text := btrim(coalesce(p_address, ''));
  v_ref   text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  if not private.has_perm('orders.edit') then raise exception 'FORBIDDEN'; end if;
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_o.status = 'cancelled' then raise exception 'ORDER_NOT_EDITABLE'; end if;

  if v_o.order_kind = 'delivery' then
    if char_length(v_name) not between 2 and 80 then raise exception 'INVALID_CUSTOMER_NAME'; end if;
    v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
    if length(v_phone) = 11 and left(v_phone, 2) = '51' then v_phone := substr(v_phone, 3); end if;
    if v_phone !~ '^[0-9]{6,12}$' then raise exception 'INVALID_PHONE'; end if;
    if char_length(v_addr) not between 5 and 200 or char_length(coalesce(v_ref, '')) > 200 then raise exception 'INVALID_ADDRESS'; end if;
    update public.orders
       set delivery_name = v_name, delivery_phone = v_phone, delivery_address = v_addr, delivery_reference = v_ref,
           delivery_change_for = case when p_change_for is null then delivery_change_for      -- null = no cambiar
                                      when p_change_for <= 0 then null else round(p_change_for, 2) end
     where id = v_o.id;
  end if;

  update public.orders set customer_note = nullif(left(btrim(coalesce(p_note, '')), 300), '') where id = v_o.id;
  return json_build_object('order_id', v_o.id);
end $$;

-- Cambia la fecha y hora de cobro. También mueve el pedido a esa fecha en los reportes
-- (con un número libre de ese día, porque la numeración reinicia cada día).
create or replace function public.update_paid_date(p_group_id uuid, p_paid_at timestamptz)
returns json language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_ids      uuid[];
  v_s        public.restaurant_settings;
  v_old      timestamptz;
  v_old_date date;
  v_date     date;
  v_num      integer;
  r          record;
begin
  if not (private.has_perm('payments.register') and private.has_perm('orders.edit')) then raise exception 'FORBIDDEN'; end if;
  if p_group_id is null or p_paid_at is null then raise exception 'INVALID_REQUEST'; end if;
  if p_paid_at > now() + interval '5 minutes' then raise exception 'FUTURE_DATE'; end if;
  if p_paid_at < now() - interval '2 years' then raise exception 'INVALID_DATE'; end if;

  select array_agg(order_id), min(paid_at) into v_ids, v_old from (
    select order_id, paid_at from public.payments where group_id = p_group_id and voided_at is null order by order_id for update) s;
  if v_ids is null then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if exists (select 1 from public.receipts where group_id = p_group_id and status = 'issued') then raise exception 'RECEIPT_ISSUED'; end if;
  perform 1 from public.orders where id = any (v_ids) order by id for update;

  select * into v_s from public.restaurant_settings where id = 1;
  v_date     := (p_paid_at at time zone coalesce(v_s.timezone, 'UTC'))::date;
  v_old_date := (v_old     at time zone coalesce(v_s.timezone, 'UTC'))::date;

  update public.payments set paid_at = p_paid_at where group_id = p_group_id and voided_at is null;
  update public.orders   set paid_at = p_paid_at where id = any (v_ids);

  if v_date <> v_old_date then
    perform pg_advisory_xact_lock(hashtext('orders_number:' || v_date::text));
    for r in select id from public.orders where id = any (v_ids) order by order_number loop
      select coalesce(max(order_number), 0) + 1 into v_num from public.orders where business_date = v_date;
      update public.orders set business_date = v_date, order_number = v_num where id = r.id;
    end loop;
  end if;
  return json_build_object('group_id', p_group_id, 'paid_at', p_paid_at, 'business_date', v_date, 'moved', v_date <> v_old_date);
end $$;

revoke all on function public.find_delivery_customers(text)                                          from public, anon, authenticated;
grant execute on function public.find_delivery_customers(text)                                       to authenticated;
revoke all on function public.replace_order_items(uuid, jsonb, text)                                 from public, anon, authenticated;
grant execute on function public.replace_order_items(uuid, jsonb, text)                              to authenticated;
revoke all on function public.adjust_orders_total(uuid[], numeric)                                   from public, anon, authenticated;
grant execute on function public.adjust_orders_total(uuid[], numeric)                                to authenticated;
revoke all on function public.update_order_customer(uuid, text, text, text, text, numeric, text)     from public, anon, authenticated;
grant execute on function public.update_order_customer(uuid, text, text, text, text, numeric, text)  to authenticated;
revoke all on function public.update_paid_date(uuid, timestamptz)                                    from public, anon, authenticated;
grant execute on function public.update_paid_date(uuid, timestamptz)                                 to authenticated;
