# Actualización: edición de tickets, método de pago, retorno e impresión térmica

## 1. Base de datos (una sola vez)

En **Supabase → SQL Editor** ejecuta, en este orden (se pueden repetir sin problema):

1. `supabase/migrations/20261205000000_ticket_editing_and_payment_method.sql`
2. `supabase/migrations/20261206000000_fix_ticket_editing_and_returns.sql`

Si instalas desde cero basta `supabase/schema_completo.sql` (ya los incluye).

## 2. Qué cambió

- **Editar antes, durante y después de cobrar.** Cualquier pedido sin pagar (pendiente, en preparación, listo o entregado) se edita con el botón *Editar* de Caja, también desde la vista previa de la pre-cuenta. Un cobro ya hecho se edita con **Retornar para editar** (pestaña *Cobradas*): vuelve a *Por cobrar* sin cambiar su estado de cocina/entrega, se modifica y se cobra de nuevo.
  - El cobro anterior no se borra: queda anulado (`voided_at`) como historial y los reportes lo ignoran.
  - Una boleta solo *preparada* se descarta sola al retornar; una boleta **ya emitida en SUNAT** impide el retorno (anúlala o corrígela en SUNAT).
- **Editar método de pago** en cada cuenta cobrada (botón *Método de pago*, y también en el diálogo «Cobro registrado»). Cambia método y referencia sin tocar montos; el ticket y el reporte por método se actualizan.
- **Pre-cuenta y ticket con el mismo formato** (foto de referencia): nombre → RUC → logo → «TICKET DE CONSUMO» → pedido(s) → totales → «Pagado con» → «Comprobante» → pie PHYSIX → «Contáctanos». La pre-cuenta usa el mismo diseño con «PRE-CUENTA / NO ES COMPROBANTE DE PAGO» y «TOTAL A PAGAR». No se imprime nada más.
- **Impresión en iPad/iPhone corregida.** «Imprimir pre-cuenta» es ahora un enlace real a BR RawPrinter (iOS solo permite abrir la app dentro del mismo toque; antes el envío esperaba a convertir los logos y el toque se perdía). Cada toque usa un `jobId` nuevo, así se puede reimprimir.

## 3. Papel y tamaño (rollo térmico directo de 80 mm / 79,5 mm)

El recibo se arma una sola vez (`src/lib/receiptDoc.ts`) y se dibuja igual en pantalla, en la impresión del navegador y en ESC/POS: **42 columnas (Font A, 12 puntos = 1,5 mm) = 63 mm**, centradas en los 72 mm imprimibles. Todo va centrado con la alineación de la propia impresora (sin comandos de margen que algunas ignoran). Nombre del local en doble tamaño, «TOTAL» en doble alto, logo del local de 14 mm y PHYSIX de 25 mm.

Si en tu rollo sobra papel a los lados, sube `PAPER_COLS` en `src/lib/receiptDoc.ts` (máx. 48) y ajusta `font-size` de `.receipt` en `src/index.css` (`1,5 mm × columnas`).

## 4. Configuración en cada iPad / iPhone

1. Instalar BR RawPrinter y dejar la ADV-801 1N como impresora predeterminada.
2. Abrir el sistema en Safari (o la app instalada en pantalla de inicio) y tocar **Imprimir pre-cuenta** o **Ticket**; aceptar «Abrir en BR RawPrinter».
3. BR RawPrinter debe estar activa al imprimir; `sent` confirma el envío, no que haya salido el papel.

## 5. Caracteres y espaciado en la térmica

La ADV-801 1N imprime con la tabla PC437 (por eso antes «·» y «ó» salían como `┬` y `|n`: se enviaba UTF-8). Ahora se envían los bytes de esa tabla, se desactiva el modo de caracteres chinos y las líneas tienen más aire (las de doble alto, más aún). Si en tu impresora alguna tilde saliera mal, cambia `ACCENTS` a `false` en `src/lib/rawPrinterIos.ts`: el recibo irá sin tildes.
