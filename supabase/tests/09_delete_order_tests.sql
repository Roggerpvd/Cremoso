-- =====================================================================
--  Pruebas de la migración 20261207000000_delete_order.sql (eliminar pedidos). Se ejecuta DESPUÉS de las anteriores.
-- =====================================================================
\set ON_ERROR_STOP on
set client_min_messages = notice;
\set uA '00000000-0000-0000-0000-00000000000a'
\set uD '00000000-0000-0000-0000-00000000000d'
\set item '[{"product_id":"20000000-0000-0000-0000-0000000000a1","quantity":1}]'

\echo '=== 11. Eliminar pedidos'
insert into public.tables (id, number) values ('90000000-0000-0000-0000-000000000951', 951);

begin;
select test.login(:'uA');
select (public.create_staff_order('90000000-0000-0000-0000-000000000951', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o1 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000951', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o2 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000951', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o3 \gset
commit;

begin;
select test.login(:'uD');
select test.raises(format('select public.delete_order(%L)', :'o1'), 'FORBIDDEN', 'un puesto sin permiso no elimina pedidos');
commit;
begin;
select test.anon();
select test.raises(format('select public.delete_order(%L)', :'o1'), 'permission denied', 'un cliente anónimo no puede llamar a la función');
commit;

begin;
select test.login(:'uA');
select test.ok((public.delete_order(:'o1') ->> 'status') = 'cancelled', 'se elimina un pedido pendiente');
-- pedido entregado: cancel_order lo rechaza, delete_order no
select public.set_order_status(:'o2', 'preparing');
select public.set_order_status(:'o2', 'ready');
select public.set_order_status(:'o2', 'delivered');
select test.raises(format('select public.cancel_order(%L)', :'o2'), 'ORDER_NOT_CANCELLABLE', 'cancel_order sigue rechazando un pedido entregado');
select test.ok((public.delete_order(:'o2', 'se pidió por error') ->> 'status') = 'cancelled', 'se elimina un pedido ya entregado');
select test.raises(format('select public.delete_order(%L)', :'o1'), 'ORDER_NOT_DELETABLE', 'no se elimina dos veces');
select test.raises('select public.delete_order(gen_random_uuid())', 'ORDER_NOT_FOUND', 'pedido inexistente');
select public.register_payment(array[:'o3'::uuid], 'cash');
select test.raises(format('select public.delete_order(%L)', :'o3'), 'ORDER_NOT_DELETABLE', 'un pedido cobrado no se elimina (primero se retorna el cobro)');
commit;

select test.ok((select status = 'cancelled' and cancelled_at is not null and cancelled_by is not null and cancelled_reason = 'Eliminado desde Caja' from public.orders where id = :'o1'), 'queda registrado como cancelado (quién, cuándo y motivo por defecto)');
select test.ok((select cancelled_reason = 'se pidió por error' from public.orders where id = :'o2'), 'guarda el motivo indicado');
select test.ok((select count(*) = 1 from public.order_items where order_id = :'o1'), 'conserva los productos del pedido para auditoría');
select test.ok((select payment_status = 'paid' and status <> 'cancelled' from public.orders where id = :'o3'), 'el pedido cobrado sigue intacto');
\echo '=== Eliminar pedidos OK'
