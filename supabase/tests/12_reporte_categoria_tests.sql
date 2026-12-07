-- =====================================================================
--  Pruebas de 20261209000000_reporte_por_categoria.sql:
--  sales_report con ventas por categoría, por día y categoría, y por producto.
--  Se ejecuta DESPUÉS de las anteriores (usa sus usuarios y productos).
-- =====================================================================
\set ON_ERROR_STOP on
set client_min_messages = notice;
\set uA '00000000-0000-0000-0000-00000000000a'
\set uB '00000000-0000-0000-0000-00000000000b'
\set uC '00000000-0000-0000-0000-00000000000c'
\set cPostres '10000000-0000-0000-0000-0000000000e1'
\set cVacia   '10000000-0000-0000-0000-0000000000e2'
\set pFlan    '20000000-0000-0000-0000-0000000000e7'
\set gs       '20000000-0000-0000-0000-000000000003'
\set items1 '[{"product_id":"20000000-0000-0000-0000-0000000000e7","quantity":3},{"product_id":"20000000-0000-0000-0000-000000000003","quantity":2}]'
\set items2 '[{"product_id":"20000000-0000-0000-0000-0000000000e7","quantity":1}]'
\set items3 '[{"product_id":"20000000-0000-0000-0000-0000000000e7","quantity":5}]'
\set items4 '[{"product_id":"20000000-0000-0000-0000-0000000000e7","quantity":7}]'

\echo '=== 14. Reporte por categoría'
insert into public.tables (id, number) values ('90000000-0000-0000-0000-000000000981', 981);
begin;
select test.login(:'uA');
insert into public.categories (id, name, sort_order, is_active) values
  (:'cPostres', 'Postres', 9, true),
  (:'cVacia',   'Vacía',   10, true);
insert into public.products (id, category_id, name, price) values (:'pFlan', :'cPostres', 'Flan', 8.00);
select (public.create_staff_order('90000000-0000-0000-0000-000000000981', :'items1'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o1 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000981', :'items2'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o2 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000981', :'items3'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o3 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000981', :'items4'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o4 \gset
select public.register_payment(array[:'o1'::uuid], 'cash');
select public.register_payment(array[:'o2'::uuid], 'card');
select public.cancel_order(:'o3');          -- cancelado: no cuenta
commit;                                      -- o4 queda sin cobrar: no cuenta

begin;
select test.login(:'uC');
select test.raises($$select public.sales_report(current_date, current_date)$$, 'FORBIDDEN', 'el mozo sigue sin ver reportes');
commit;
begin;
select test.login(:'uB');
select public.sales_report(current_date, current_date)::jsonb as r \gset
commit;

select test.ok(jsonb_typeof(:'r'::jsonb -> 'by_category') = 'array' and jsonb_typeof(:'r'::jsonb -> 'by_category_day') = 'array' and jsonb_typeof(:'r'::jsonb -> 'by_product') = 'array', 'el reporte trae by_category, by_category_day y by_product');
select test.ok((select (x ->> 'quantity')::int = 4 and (x ->> 'total')::numeric = 32.00 from jsonb_array_elements(:'r'::jsonb -> 'by_category') x where x ->> 'category' = 'Postres'), 'Postres: 4 unidades por 32.00 (cobradas; sin cancelados ni pendientes)');
select test.ok((select (x ->> 'quantity')::int = 0 and (x ->> 'total')::numeric = 0 from jsonb_array_elements(:'r'::jsonb -> 'by_category') x where x ->> 'category' = 'Vacía'), 'una categoría activa sin ventas sale en 0');
select test.ok((select (x ->> 'quantity')::int >= 2 from jsonb_array_elements(:'r'::jsonb -> 'by_category') x where x ->> 'category' = 'Bebidas'), 'Bebidas incluye las 2 gaseosas de esta prueba');
select test.ok(not exists (select 1 from jsonb_array_elements(:'r'::jsonb -> 'by_category') x join public.categories c on c.id = (x ->> 'category_id')::uuid where not c.is_active and (x ->> 'quantity')::int = 0), 'una categoría inactiva sin ventas no aparece');
select test.ok((select (x ->> 'quantity')::int = 4 and (x ->> 'total')::numeric = 32.00 and x ->> 'category_id' = :'cPostres' from jsonb_array_elements(:'r'::jsonb -> 'by_product') x where x ->> 'name' = 'Flan'), 'by_product: Flan ×4 con su categoría');
select test.ok((select (x ->> 'quantity')::int = 4 from jsonb_array_elements(:'r'::jsonb -> 'by_category_day') x where x ->> 'category_id' = :'cPostres' and (x ->> 'date')::date = current_date), 'by_category_day: Postres de hoy ×4');

-- Coherencia: las tres vistas suman lo mismo, y es lo que dicen los pedidos cobrados.
select test.ok(
  (select sum((x ->> 'quantity')::int) from jsonb_array_elements(:'r'::jsonb -> 'by_category') x)
  = (select sum((x ->> 'quantity')::int) from jsonb_array_elements(:'r'::jsonb -> 'by_product') x)
  and (select sum((x ->> 'quantity')::int) from jsonb_array_elements(:'r'::jsonb -> 'by_category') x)
  = (select sum((x ->> 'quantity')::int) from jsonb_array_elements(:'r'::jsonb -> 'by_category_day') x),
  'unidades: por categoría = por producto = por día y categoría');
select test.ok(
  (select sum((x ->> 'total')::numeric) from jsonb_array_elements(:'r'::jsonb -> 'by_category') x)
  = (select coalesce(sum(oi.line_total), 0) from public.order_items oi join public.orders o on o.id = oi.order_id
     where o.business_date = current_date and o.payment_status = 'paid' and o.status <> 'cancelled'),
  'total por categoría = suma de las líneas de los pedidos cobrados');
select test.ok((:'r'::jsonb #>> '{top_products,0,name}') is not null, 'top_products se conserva');
\echo '=== Reporte por categoría OK'
