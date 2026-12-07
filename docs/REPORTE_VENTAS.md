# Reporte de ventas: categorías, impresión en boletera y Excel

Pantalla **Reportes** (`/reportes`, permiso `reports.view`).

## Qué hay
- **Filtro por categoría** (Todas · Bebidas · Postres…). Cada botón muestra las unidades vendidas del período.
  Al elegir una categoría, los indicadores, «Ventas por día» y «Productos» pasan a mostrar solo esa categoría
  (p. ej. cuántas bebidas se vendieron hoy). «Método de pago» y «Canal» no se filtran: un cobro mezcla varios productos.
- **Ventas por categoría**: unidades, % y total de cada categoría de la carta (las activas salen en 0 si no vendieron).
  Debajo, `Envío de delivery, ajustes de total e impuesto no incluido` hace que todo cuadre con el **Total ventas**.
- **Productos por categoría**: todos los productos vendidos, agrupados por categoría (ya no solo el top 10).
- **Imprimir reporte**: vista previa y impresión del reporte final en la boletera de 80 mm
  (iPad/iPhone: BR RawPrinter; PC/Android: diálogo del navegador con «Rollo 80 mm»).
  Casilla para incluir o no el detalle de cada producto.
- **Exportar Excel**: archivo `.xlsx` real (no CSV) con una hoja por tema y una columna por dato:
  Resumen · Por categoría · Productos · Por día · Categoría por día · Método de pago · Canal.
  Los números son numéricos (se pueden sumar) y cada hoja tiene encabezado fijo y filtros.

## Instalación
Ejecutar en el SQL Editor de Supabase: `supabase/migrations/20261209000000_reporte_por_categoria.sql`
(idempotente; también está al final de `supabase/schema_completo.sql`). Sin la migración, la pantalla sigue funcionando
y muestra un aviso en lugar del desglose por categoría.

## Pruebas
`bash supabase/tests/run_tests.sh` incluye `12_reporte_categoria_tests.sql`.
