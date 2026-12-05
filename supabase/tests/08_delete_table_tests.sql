-- =====================================================================
--  Pruebas de la migración 8: eliminar mesas. Se ejecuta DESPUÉS de las anteriores.
-- =====================================================================
\set ON_ERROR_STOP on
set client_min_messages = notice;
\set uA '00000000-0000-0000-0000-00000000000a'
\set uD '00000000-0000-0000-0000-00000000000d'
\set item '[{"product_id":"20000000-0000-0000-0000-0000000000a1","quantity":1}]'

\echo '=== 10. Eliminar mesas'
insert into public.tables (id, number) values
  ('90000000-0000-0000-0000-000000000901', 901), ('90000000-0000-0000-0000-000000000902', 902);
select qr_token as tok from public.tables where number = 902 \gset

begin;
select test.login(:'uD');
select test.raises('select public.delete_table(''90000000-0000-0000-0000-000000000901'')', 'FORBIDDEN', 'un puesto sin permiso no elimina mesas');
commit;
begin;
select test.anon();
select test.raises('select public.delete_table(''90000000-0000-0000-0000-000000000901'')', 'permission denied', 'un cliente anónimo no puede llamar a la función');
commit;
begin;
select test.login(:'uA');
select test.ok(not (public.delete_table('90000000-0000-0000-0000-000000000901') ->> 'kept_history')::boolean, 'una mesa sin ventas se borra');
select (public.create_staff_order('90000000-0000-0000-0000-000000000902', :'item'::jsonb, null, gen_random_uuid()) ->> 'order_id') as o \gset
select test.raises('select public.delete_table(''90000000-0000-0000-0000-000000000902'')', 'TABLE_HAS_OPEN_ORDERS', 'no se elimina una mesa con cuenta abierta');
select public.cancel_order(:'o', 'prueba');
select test.ok((public.delete_table('90000000-0000-0000-0000-000000000902') ->> 'kept_history')::boolean, 'una mesa con historial se oculta sin perderlo');
commit;
select test.ok(not exists (select 1 from public.tables where number = 901), 'la mesa sin ventas ya no existe');
select test.ok((select deleted_at is not null and not is_active and qr_token <> :'tok' from public.tables where id = '90000000-0000-0000-0000-000000000902'), 'queda desactivada y con el QR anterior anulado');
select test.ok((select table_id = '90000000-0000-0000-0000-000000000902' from public.orders where id = :'o'), 'el pedido antiguo conserva su mesa');
insert into public.tables (number) values (902);
select test.ok((select count(*) = 1 from public.tables where number = 902 and deleted_at is null), 'el número queda libre para una mesa nueva');
select test.raises('insert into public.tables (number) values (902)', 'duplicate key', 'no hay dos mesas vigentes con el mismo número');
\echo '=== Mesas OK'
