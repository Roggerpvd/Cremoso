-- =====================================================================
--  Pruebas de 20261208000000_clientes_delivery_total_fecha.sql:
--  clientes de delivery recordados, total editable, datos y fecha de cobradas.
--  Se ejecuta DESPUÉS de las anteriores (usa sus usuarios y el producto de 04_notable_roles_tests.sql).
-- =====================================================================
\set ON_ERROR_STOP on
set client_min_messages = notice;
\set uA '00000000-0000-0000-0000-00000000000a'
\set uB '00000000-0000-0000-0000-00000000000b'
\set uD '00000000-0000-0000-0000-00000000000d'
\set item '[{"product_id":"20000000-0000-0000-0000-0000000000a1","quantity":2}]'
\set item1 '[{"product_id":"20000000-0000-0000-0000-0000000000a1","quantity":1}]'

\echo '=== 13. Clientes de delivery recordados'
update public.restaurant_settings set delivery_enabled = true, delivery_fee_default = 0, delivery_min_order = 0 where id = 1;
begin;
select test.login(:'uB');
select (public.create_delivery_order(:'item'::jsonb, 'Rosa Quispe', '+51 955-111-222', 'Calle Moquegua 100, Ilo', 'Casa azul', 0, null, null, gen_random_uuid()) ->> 'order_id') as c1 \gset
commit;
select test.ok((select name = 'Rosa Quispe' and address = 'Calle Moquegua 100, Ilo' and reference = 'Casa azul' and orders_count = 1 from public.delivery_customers where phone = '955111222'), 'un delivery nuevo crea la ficha del cliente (teléfono limpio)');
begin;
select test.login(:'uB');
select (public.create_delivery_order(:'item'::jsonb, 'Rosa Quispe R.', '955111222', 'Jr. Tacna 55, Ilo', null, 0, null, null, gen_random_uuid()) ->> 'order_id') as c2 \gset
commit;
select test.ok((select orders_count = 2 and name = 'Rosa Quispe R.' and address = 'Jr. Tacna 55, Ilo' and reference is null from public.delivery_customers where phone = '955111222'), 'el segundo pedido actualiza datos y cuenta 2 pedidos');
select test.ok((select count(*) = 1 from public.delivery_customers where phone = '955111222'), 'no se duplica el cliente');
begin;
select test.login(:'uB');
select test.ok(json_array_length(public.find_delivery_customers('9551')) = 1, 'busca por los primeros dígitos del celular');
select test.ok(json_array_length(public.find_delivery_customers('+51 955 111 222')) = 1, 'busca por celular completo con +51');
select test.ok(json_array_length(public.find_delivery_customers('QUISPE')) = 1, 'busca por nombre (sin importar mayúsculas)');
select test.ok(json_array_length(public.find_delivery_customers('zzzz')) = 0, 'sin coincidencias devuelve lista vacía');
select test.ok(json_array_length(public.find_delivery_customers('9')) = 0 and json_array_length(public.find_delivery_customers('')) = 0, 'consultas demasiado cortas no devuelven nada');
select test.ok(json_array_length(public.find_delivery_customers('%')) = 0, 'el comodín % no lista a todos los clientes');
commit;
begin;
select test.login(:'uD');
select test.raises($$select public.find_delivery_customers('rosa')$$, 'FORBIDDEN', 'cocina no consulta la lista de clientes');
commit;
begin;
select test.anon();
select test.raises($$select public.find_delivery_customers('rosa')$$, 'permission denied', 'un anónimo no puede consultar clientes');
commit;
begin;
select test.login(:'uB');
select test.raises($$select * from public.delivery_customers$$, 'permission denied', 'la tabla de clientes no se lee directamente');
commit;

-- editar los datos de un delivery (cobrado o no)
begin;
select test.login(:'uB');
select public.update_order_customer(:'c1', 'Rosa Q.', '51955000111', 'Av. Grau 10, Ilo', 'Portón negro', null, 'sin ají');
select test.ok((select delivery_name = 'Rosa Q.' and delivery_phone = '955000111' and delivery_address = 'Av. Grau 10, Ilo' and delivery_reference = 'Portón negro' and customer_note = 'sin ají' from public.orders where id = :'c1'), 'edita nombre, teléfono, dirección, referencia y nota de un delivery');
select test.raises(format('select public.update_order_customer(%L, ''X'', ''955000111'', ''Av. Grau 10'')', :'c1'), 'INVALID_CUSTOMER_NAME', 'valida el nombre');
select test.raises(format('select public.update_order_customer(%L, ''Rosa'', ''12'', ''Av. Grau 10'')', :'c1'), 'INVALID_PHONE', 'valida el teléfono');
select test.raises(format('select public.update_order_customer(%L, ''Rosa'', ''955000111'', ''ab'')', :'c1'), 'INVALID_ADDRESS', 'valida la dirección');
commit;
select test.ok(exists (select 1 from public.delivery_customers where phone = '955000111' and name = 'Rosa Q.'), 'el cambio también se recuerda como cliente');
begin;
select test.login(:'uD');
select test.raises(format('select public.update_order_customer(%L, ''Rosa'', ''955000111'', ''Av. Grau 10, Ilo'')', :'c1'), 'FORBIDDEN', 'cocina no edita datos del cliente');
commit;
\echo '=== Clientes de delivery OK'

\echo '=== 14. Total editable (pre-cuenta y ticket)'
insert into public.tables (id, number) values ('90000000-0000-0000-0000-000000000971', 971);
begin;
select test.login(:'uB');
select (public.create_staff_order('90000000-0000-0000-0000-000000000971', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as t1 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000971', :'item1'::jsonb, null, gen_random_uuid()) ->> 'order_id') as t2 \gset
select (sum(total))::numeric as orig_total from public.orders where id in (:'t1', :'t2') \gset
select test.raises(format('select public.adjust_orders_total(array[%L::uuid], -1)', :'t1'), 'INVALID_TOTAL', 'no acepta totales negativos');
select test.raises(format('select public.adjust_orders_total(array[%L::uuid], null)', :'t1'), 'INVALID_TOTAL', 'el total es obligatorio');
select test.raises('select public.adjust_orders_total(array[gen_random_uuid()], 5)', 'ORDER_NOT_FOUND', 'pedido inexistente');
-- bajar el total de la pre-cuenta (descuento)
select test.ok((public.adjust_orders_total(array[:'t1'::uuid, :'t2'::uuid], :'orig_total'::numeric - 1) ->> 'changed')::boolean, 'baja el total de una pre-cuenta de 2 pedidos');
select test.ok((select sum(total) = :'orig_total'::numeric - 1 from public.orders where id in (:'t1', :'t2')), 'la suma de los pedidos es el nuevo total');
select test.ok((select sum(total_adjustment) = -1 from public.orders where id in (:'t1', :'t2')), 'se guarda el ajuste (−1)');
select test.ok((select bool_and(tax_amount = round(total - total / (1 + (select tax_rate from public.restaurant_settings where id = 1)), 2)) from public.orders where id in (:'t1', :'t2')), 'el IGV se recalcula con el nuevo total');
-- subir y bajar a cero: reparte desde el último pedido sin dejar totales negativos
select test.ok((public.adjust_orders_total(array[:'t1'::uuid, :'t2'::uuid], 0) ->> 'changed')::boolean, 'se puede dejar la cuenta en 0 (cortesía)');
select test.ok((select bool_and(total = 0) from public.orders where id in (:'t1', :'t2')), 'ningún pedido queda con total negativo');
select test.ok(not (public.adjust_orders_total(array[:'t1'::uuid, :'t2'::uuid], 0) ->> 'changed')::boolean, 'mismo total: no cambia nada');
select public.adjust_orders_total(array[:'t1'::uuid, :'t2'::uuid], :'orig_total'::numeric + 4);
select test.ok((select sum(total) = :'orig_total'::numeric + 4 from public.orders where id in (:'t1', :'t2')), 'también se puede subir el total');
-- cambiar productos conserva el ajuste manual
select public.adjust_orders_total(array[:'t2'::uuid], (select total from public.orders where id = :'t2') - 0.5);
select (select total from public.orders where id = :'t2') as t2_before \gset
select (select total_adjustment from public.orders where id = :'t2') as t2_adj \gset
select public.replace_order_items(:'t2', :'item'::jsonb, null);
select test.ok((select total_adjustment = :'t2_adj'::numeric and total > :'t2_before'::numeric from public.orders where id = :'t2'), 'al cambiar productos se mantiene el ajuste manual');
commit;
begin;
select test.login(:'uD');
select test.raises(format('select public.adjust_orders_total(array[%L::uuid], 1)', :'t1'), 'FORBIDDEN', 'un puesto sin permiso no cambia totales');
commit;

-- cobrar y ajustar el ticket
begin;
select test.login(:'uA');
select (public.register_payment(array[:'t1'::uuid, :'t2'::uuid], 'cash') ->> 'group_id') as g \gset
select (select sum(total) from public.orders where id in (:'t1', :'t2')) as paid_total \gset
select test.raises(format('select public.adjust_orders_total(array[%L::uuid], 1)', :'t1'), 'INVALID_REQUEST', 'un cobro se ajusta con todos sus pedidos');
select test.raises(format('select public.adjust_orders_total(array[%L::uuid, %L::uuid, %L::uuid], 1)', :'t1', :'t2', :'c1'), 'MIXED_PAYMENT_STATE', 'no mezcla pedidos cobrados con pendientes');
commit;
insert into public.receipts (group_id, customer_name, items, total, status) values (:'g', 'Cliente', '[]'::jsonb, 1, 'prepared');
begin;
select test.login(:'uA');
select test.ok((public.adjust_orders_total(array[:'t1'::uuid, :'t2'::uuid], 20) ->> 'paid')::boolean, 'ajusta el total de un ticket ya cobrado');
select test.ok((select sum(amount) = 20 from public.payments where group_id = :'g' and voided_at is null), 'el monto cobrado cambia con el ticket');
select test.ok((select sum(total) = 20 from public.orders where id in (:'t1', :'t2')), 'los pedidos reflejan el nuevo total (reportes)');
select test.ok((select status = 'void' from public.receipts where group_id = :'g'), 'una boleta solo preparada se descarta (ya no coincide)');
commit;
insert into public.receipts (group_id, customer_name, items, total, status, sunat_ref, issued_at) values (:'g', 'Cliente', '[]'::jsonb, 20, 'issued', 'B001-77', now());
begin;
select test.login(:'uA');
select test.raises(format('select public.adjust_orders_total(array[%L::uuid, %L::uuid], 30)', :'t1', :'t2'), 'RECEIPT_ISSUED', 'con boleta emitida en SUNAT no se cambia el total');
commit;
\echo '=== Total editable OK'

\echo '=== 15. Cobradas: cambiar fecha'
begin;
select test.login(:'uA');
select (public.create_staff_order(null, :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as f1 \gset
select (public.register_payment(array[:'f1'::uuid], 'card', 'OP-9') ->> 'group_id') as fg \gset
select (select order_number from public.orders where id = :'f1') as num_before \gset
select test.raises(format('select public.update_paid_date(%L, now() + interval ''2 days'')', :'fg'), 'FUTURE_DATE', 'no permite fechas futuras');
select test.raises(format('select public.update_paid_date(%L, now() - interval ''5 years'')', :'fg'), 'INVALID_DATE', 'no permite fechas de hace más de 2 años');
select test.raises('select public.update_paid_date(gen_random_uuid(), now())', 'PAYMENT_NOT_FOUND', 'cobro inexistente');
-- misma fecha, otra hora: no mueve el pedido de día
select test.ok(not (public.update_paid_date(:'fg', now() - interval '10 minutes') ->> 'moved')::boolean, 'cambiar solo la hora no mueve el pedido de día');
select test.ok((select order_number = :'num_before'::int from public.orders where id = :'f1'), 'y conserva su número');
-- otro día
select test.ok((public.update_paid_date(:'fg', now() - interval '3 days') ->> 'moved')::boolean, 'cambiar el día mueve el pedido a esa fecha');
select test.ok((select p.paid_at = o.paid_at and p.paid_at < now() - interval '2 days' from public.payments p join public.orders o on o.id = p.order_id where p.group_id = :'fg' and p.voided_at is null), 'el cobro y el pedido tienen la nueva fecha');
select test.ok((select business_date = ((now() - interval '3 days') at time zone (select timezone from public.restaurant_settings where id = 1))::date from public.orders where id = :'f1'), 'la fecha de negocio (reportes) es la nueva');
select test.ok((select count(*) = 1 from public.orders where business_date = (select business_date from public.orders where id = :'f1') and order_number = (select order_number from public.orders where id = :'f1')), 'el número no choca con otro pedido de ese día');
commit;
insert into public.receipts (group_id, customer_name, items, total, status, sunat_ref, issued_at) values (:'fg', 'Cliente', '[]'::jsonb, 1, 'issued', 'B001-88', now());
begin;
select test.login(:'uA');
select test.raises(format('select public.update_paid_date(%L, now() - interval ''1 day'')', :'fg'), 'RECEIPT_ISSUED', 'con boleta emitida no se cambia la fecha');
commit;
begin;
select test.login(:'uD');
select test.raises(format('select public.update_paid_date(%L, now() - interval ''1 day'')', :'fg'), 'FORBIDDEN', 'un puesto sin permiso no cambia fechas');
commit;
\echo '=== Cambiar fecha OK'
