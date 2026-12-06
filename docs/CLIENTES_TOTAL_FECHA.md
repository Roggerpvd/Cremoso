# Clientes de delivery, total editable y edición de cobradas

## 1. Base de datos (una sola vez)
En **Supabase → SQL Editor** ejecuta `supabase/migrations/20261208000000_clientes_delivery_total_fecha.sql`
(va después de `20261207010000_delete_paid_group.sql`; se puede repetir). Si instalas desde cero basta `schema_completo.sql`.

## 2. Delivery: recordar clientes
- Al escribir el **celular** (desde 3 dígitos) o el **nombre** (desde 2 letras) en *Nuevo pedido → Delivery* aparece la lista de clientes que ya pidieron. Al elegir uno se completan nombre, celular, dirección y referencia.
- Si escribes el celular completo y solo hay un cliente con ese número, sus datos se completan solos.
- La ficha del cliente se crea y actualiza sola con cada delivery (y con cada edición de sus datos). Los clientes de pedidos anteriores se cargan al ejecutar la migración.
- Al **editar** un delivery pendiente ahora también se pueden cambiar cliente, teléfono, dirección y referencia.
- Quien lo usa: puestos con `orders.create` u `orders.edit` (Cocina no ve la lista).

## 3. Cobradas: editar cobro (fecha y datos)
En **Caja → Cobradas**, botón **Editar cobro** (permisos `payments.register` y `orders.edit`):
- **Fecha y hora del cobro.** Si cambia el día, el pedido pasa a esa fecha en los reportes y toma un número libre de ese día (la numeración reinicia a diario). No se permiten fechas futuras ni de hace más de 2 años.
- **Total** (ver punto 4).
- **Datos del cliente (delivery) y nota** de cada pedido.
- Con una boleta **emitida en SUNAT** no se puede cambiar fecha ni total (sí los datos del cliente y la nota). Una boleta solo preparada se descarta al cambiar el total.
- Para cambiar **productos** sigue siendo «Retornar para editar».

## 4. Editar el total de una pre-cuenta o de un ticket
- **Pre-cuenta / cuenta por cobrar:** botón **Editar total** (junto a «Cobrar» y dentro de la vista previa de la pre-cuenta).
- **Ticket cobrado:** campo *Total* en **Editar cobro**. Cambia el monto cobrado y los reportes.
- La diferencia se guarda como ajuste y sale en el recibo como «Descuento adicional» o «Ajuste». «Original» devuelve el total calculado con los productos.
- Si luego cambias los productos de un pedido sin cobrar, el ajuste se mantiene.
- Se puede dejar en 0 (cortesía). Con varios pedidos, la diferencia se aplica empezando por el último.

## Pruebas
`bash supabase/tests/run_tests.sh` incluye `11_clientes_total_fecha_tests.sql`.
