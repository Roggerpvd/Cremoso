# Cambios: edición delivery, QR térmico y flujo de cocina

## Edición del delivery
- Al editar un delivery pendiente desde Caja se puede cambiar el costo de envío.
- Se requiere aplicar `supabase/migrations/20260107000000_edit_delivery_fee.sql` en Supabase SQL Editor.
- Por seguridad, la función solo permite editar deliveries no cobrados en estado `pending` y valida el rango 0–200.

## QR para impresora térmica
- En Carta > Mesas y QR se agregan acciones `Imprimir térmico` para la carta y `Térmico` para cada mesa.
- Envía un QR nativo ESC/POS modelo 2 a la impresora predeterminada de BR RawPrinter mediante el protocolo POS v1.
- Requiere impresora compatible con comandos QR ESC/POS y BR RawPrinter configurada con la impresora predeterminada.

## Delivery en Cocina
- La vista Delivery muestra únicamente `En cocina` y `Listos para salir`.
- Los pedidos en cocina pueden marcarse como listos; desaparecen las columnas `En camino` y `Entregados` de esta vista.
- El despacho/entrega no se ejecuta desde el tablero de Cocina.
