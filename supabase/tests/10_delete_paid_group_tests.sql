-- =====================================================================
--  Pruebas de 20261207010000_delete_paid_group.sql (eliminar cobradas). Se ejecuta DESPUÉS de las anteriores
--  y de las migraciones 20261205 y 20261206 (columna payments.voided_at).
-- =====================================================================
\set ON_ERROR_STOP on
set client_min_messages = notice;
\set uA '00000000-0000-0000-0000-00000000000a'
\set uD '00000000-0000-0000-0000-00000000000d'
\set item '[{"product_id":"20000000-0000-0000-0000-0000000000a1","quantity":1}]'

\echo '=== 12. Eliminar cobradas'
insert into public.tables (id, number) values ('90000000-0000-0000-0000-000000000961', 961);

begin;
select test.login(:'uA');
select (public.create_staff_order('90000000-0000-0000-0000-000000000961', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o1 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000961', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o2 \gset
select (public.create_staff_order('90000000-0000-0000-0000-000000000961', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o3 \gset
select (public.register_payment(array[:'o1'::uuid, :'o2'::uuid], 'card', 'OP-1') ->> 'group_id') as g1 \gset
select (public.register_payment(array[:'o3'::uuid], 'cash') ->> 'group_id') as g2 \gset
commit;

-- boletas de prueba (se insertan como administrador de la base): g2 emitida en SUNAT, g1 solo preparada
insert into public.receipts (group_id, customer_name, items, total, status, sunat_ref, issued_at)
  values (:'g2', 'Cliente de prueba', '[]'::jsonb, 10, 'issued', 'B001-99', now());
insert into public.receipts (group_id, customer_name, items, total, status)
  values (:'g1', 'Cliente de prueba', '[]'::jsonb, 10, 'prepared');

begin;
select test.login(:'uD');
select test.raises(format('select public.delete_paid_group(%L)', :'g1'), 'FORBIDDEN', 'un puesto sin permiso no elimina cobradas');
commit;
begin;
select test.anon();
select test.raises(format('select public.delete_paid_group(%L)', :'g1'), 'permission denied', 'un cliente anónimo no puede llamar a la función');
commit;

begin;
select test.login(:'uA');
select test.raises('select public.delete_paid_group(gen_random_uuid())', 'PAYMENT_NOT_FOUND', 'cobro inexistente');
select test.raises(format('select public.delete_paid_group(%L)', :'g2'), 'RECEIPT_ISSUED', 'con boleta emitida en SUNAT no se elimina');
select test.ok((public.delete_paid_group(:'g1', 'cobro duplicado') ->> 'orders')::int = 2, 'se elimina un cobro de 2 pedidos');
select test.raises(format('select public.delete_paid_group(%L)', :'g1'), 'PAYMENT_NOT_FOUND', 'no se elimina dos veces');
commit;

select test.ok((select count(*) = 2 and bool_and(voided_at is not null and voided_by is not null) from public.payments where group_id = :'g1'), 'los pagos quedan anulados (historial)');
select test.ok((select bool_and(status = 'cancelled' and payment_status = 'unpaid' and paid_at is null and cancelled_reason = 'cobro duplicado' and cancelled_at is not null and cancelled_by is not null) from public.orders where id in (:'o1', :'o2')), 'los pedidos quedan cancelados con el motivo');
select test.ok((select status = 'void' from public.receipts where group_id = :'g1'), 'la boleta preparada se descarta');
select test.ok((select status = 'issued' from public.receipts where group_id = :'g2'), 'la boleta emitida no se toca');
select test.ok((select payment_status = 'paid' and status <> 'cancelled' from public.orders where id = :'o3'), 'el otro cobro sigue intacto');
\echo '=== Eliminar cobradas OK'
