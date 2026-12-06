# Caja: eliminar pedidos, agregar productos al editar e impresión

## 1. Eliminar un pedido
- En **Caja → Por cobrar**, cada pedido tiene el botón **Eliminar** (antes «Cancelar», que no aparecía en pedidos entregados).
  También está dentro de **Editar** como **Eliminar pedido #N**.
- Pide confirmación y quita el pedido de la cuenta, de cocina y del seguimiento.
- El registro **no se borra**: queda como *cancelado* (quién, cuándo y motivo) para auditoría, y los reportes lo cuentan como cancelado, no como venta.
- Funciona con pedidos pendientes, en preparación, listos o **entregados**, siempre que **no estén cobrados**.
  Si ya se cobró: **Cobradas → Retornar para editar** y luego eliminar.
- Requiere el permiso `orders.cancel` (Caja y Administrador lo tienen).
- **Base de datos:** ejecuta `supabase/migrations/20261207000000_delete_order.sql` en el SQL Editor de Supabase (se puede repetir sin problema).
  Mientras no la ejecutes, el botón usa la función anterior (`cancel_order`), que no permite eliminar pedidos ya entregados.

## 2. Agregar un producto al editar un pedido
Al pulsar **Editar**:
- Aparece el buscador **Agregar un producto**: escribe parte del nombre, toca el producto (o Enter para el primero) y se suma.
- Tocar un producto de la carta también lo suma.
- Los productos agregados se marcan como **nuevo** hasta guardar.
- Si cocina ya tiene el pedido (en preparación, listo o entregado) se muestra un aviso: el producto agregado **no** vuelve a cocina.
  Para que cocina lo prepare, créalo como un pedido nuevo de la misma mesa.

## 3. Pre-cuenta e impresión
- **Pre-cuenta** abre la **vista previa** (con **Editar pedido #N**) y desde ahí se imprime.
- Al imprimir (pre-cuenta o ticket) sale **solo el recibo**, pegado a la **esquina superior izquierda** del papel.
- Selector **Papel** (se recuerda en cada equipo):
  - **Hoja** (por defecto): se imprime en la hoja que elijas en el diálogo (A4, carta…), con 6 mm de margen para que la impresora no recorte.
  - **Rollo 80 mm**: página de 80 mm con el largo exacto del ticket (térmica, sin papel en blanco).
- Antes el sistema fijaba siempre 80 mm de ancho; en una hoja A4 el navegador centraba ese recuadro en medio de la hoja (o la sacaba en blanco).
- En iPad/iPhone con BR RawPrinter no cambia nada (usa el envío directo a la térmica).

## 4. Cobradas: método de pago y eliminar
- **Método de pago:** el diálogo se abría dentro de la columna de cuentas y quedaba tapado por la carta. Ahora se abre al frente,
  muestra «El cliente pagó con: …» y deja marcado (con ✓) el método real del cobro, con su referencia.
- **Eliminar cobrada:** botón **Eliminar** en cada cobro de **Cobradas**. Anula el pago y elimina sus pedidos: la venta deja de contarse en los reportes.
  El registro se conserva (pagos anulados y pedidos cancelados con quién, cuándo y motivo).
  No se puede si la boleta ya fue **emitida en SUNAT**; una boleta solo preparada se descarta. Requiere permisos `payments.register` y `orders.cancel`.
- **Base de datos:** ejecuta `supabase/migrations/20261207010000_delete_paid_group.sql` (requiere haber ejecutado antes la `20261206000000`). Se puede repetir.
  Sin ella, el botón hace lo mismo en dos pasos (retornar + eliminar), pero no funciona con pedidos ya entregados.

## Pruebas
`bash supabase/tests/run_tests.sh` incluye `09_delete_order_tests.sql` (`delete_order`) y `10_delete_paid_group_tests.sql` (`delete_paid_group`).
