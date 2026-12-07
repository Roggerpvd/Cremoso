-- =====================================================================
--  Reporte de ventas por categoría (Bebidas, Postres, etc.)
--  Amplía public.sales_report con:
--    · by_category      → unidades y total por categoría de la carta (incluye las que no vendieron: 0)
--    · by_category_day  → unidades y total por día y categoría (para filtrar el dashboard)
--    · by_product       → TODOS los productos vendidos con su categoría (top_products sigue igual)
--  Idempotente: se puede ejecutar más de una vez.
-- =====================================================================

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
                       group by 1 order by 3 desc limit 10) t),

    -- Categorías de la carta: las activas (aunque no hayan vendido, salen en 0) y las inactivas que sí vendieron.
    'by_category', (select coalesce(json_agg(x order by x.sort_order, x.category), '[]'::json) from (
                      select c.id as category_id, c.name as category, c.sort_order,
                             coalesce(s.quantity, 0)::int as quantity, coalesce(s.total, 0) as total
                      from public.categories c
                      left join (
                        select p.category_id, sum(oi.quantity) as quantity, sum(oi.line_total) as total
                        from public.order_items oi
                        join public.orders o   on o.id = oi.order_id
                        join public.products p on p.id = oi.product_id
                        where o.business_date between p_from and p_to and o.payment_status = 'paid' and o.status <> 'cancelled'
                        group by p.category_id) s on s.category_id = c.id
                      where c.is_active or s.category_id is not null) x),
    'by_category_day', (select coalesce(json_agg(x order by x.date, x.category_id), '[]'::json) from (
                          select o.business_date as date, p.category_id,
                                 sum(oi.quantity)::int as quantity, sum(oi.line_total) as total
                          from public.order_items oi
                          join public.orders o   on o.id = oi.order_id
                          join public.products p on p.id = oi.product_id
                          where o.business_date between p_from and p_to and o.payment_status = 'paid' and o.status <> 'cancelled'
                          group by 1, 2) x),
    'by_product', (select coalesce(json_agg(x order by x.total desc), '[]'::json) from (
                     select p.category_id, oi.product_name as name,
                            sum(oi.quantity)::int as quantity, sum(oi.line_total) as total
                     from public.order_items oi
                     join public.orders o   on o.id = oi.order_id
                     join public.products p on p.id = oi.product_id
                     where o.business_date between p_from and p_to and o.payment_status = 'paid' and o.status <> 'cancelled'
                     group by 1, 2) x)
  );
end $$;

revoke all on function public.sales_report(date,date) from public,anon,authenticated;
grant execute on function public.sales_report(date,date) to authenticated;
