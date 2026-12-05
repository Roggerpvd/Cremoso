# Impresión de tickets en iOS con BR RawPrinter

## Estado de la integración

RestoPOS genera el ticket de consumo desde los datos del cobro (`PaidGroup`, pedidos y comprobante asociado) y, cuando detecta un dispositivo iOS/iPadOS, abre BR RawPrinter mediante el esquema `thermalprinter://print`.

El trabajo POS v1 utiliza:

- `jobId`: UUID único por intento de impresión.
- `printerId`: `default`.
- `copies`: número de copias solicitado (por defecto 1).
- `format`: `escpos`.
- `dataBase64`: bytes ESC/POS codificados en Base64. Incluye inicialización `ESC @`, texto UTF-8 y avance de papel.

En dispositivos no iOS se conserva la impresión del navegador mediante `window.print()`.

## Configuración en el iPad

1. Instalar BR RawPrinter desde el canal de distribución indicado por su proveedor.
2. Emparejar/conectar la ADV-801 1N al iPad según el manual de la impresora y el método de conexión que admita el modelo.
3. Abrir BR RawPrinter y seleccionar la ADV-801 1N como impresora predeterminada.
4. Mantener BR RawPrinter activa al imprimir desde RestoPOS.
5. Abrir RestoPOS en Safari y realizar una venta de prueba de bajo importe.
6. Pulsar **Imprimir ticket** y aceptar la apertura de BR RawPrinter si iOS lo solicita.

## Limitaciones y validación pendiente

- La documentación BR RawPrinter indica que en iOS la impresión requiere que la app esté activa. El navegador abre la app mediante un enlace; el usuario puede tener que volver a RestoPOS para continuar.
- `sent` solo confirma aceptación del transporte, no confirma que el papel haya salido físicamente.
- Si un envío termina con estado `unknown`, no debe reintentarse automáticamente.
- El protocolo admite ESC/POS y texto UTF-8, pero el PDF no certifica expresamente el modelo ADV-801 1N. Debe validarse con la impresora real: conexión, ancho de papel, caracteres acentuados, corte/avance y copias.
- El código no agrega comandos de corte automático porque no se ha confirmado que el modelo y su configuración lo soporten.

## Flujo en RestoPOS

`Caja → Cobrar → Imprimir ticket → BR RawPrinter → ADV-801 1N`

La integración usa el ticket de venta ya generado por RestoPOS; no duplica ni altera el registro del cobro.


## Formato del ticket térmico de 80 mm

La impresión iOS mediante BR RawPrinter utiliza ESC/POS (no una página A4 ni el diálogo de impresión del navegador). Para la ADVANCE ADV-8011N se configura el ancho imprimible de 72 mm sobre rollo de 80 mm, con fuente A de 48 caracteres por línea. El trabajo inicializa la impresora, alinea a la izquierda, alimenta el papel al terminar y envía el comando de corte.

La impresión convencional del navegador también utiliza página de 80 mm y contenido de 72 mm. La escala final debe permanecer en 100 % / tamaño real; desactivar opciones como «Ajustar a página» si el diálogo de impresión las muestra.

Nota: confirmar con una impresión física el ancho de rollo instalado (58 u 80 mm). Esta configuración está preparada para rollo de 80 mm.

## Pre-cuenta y logos
- **Caja → cuenta → Pre-cuenta** abre una vista previa. **Imprimir pre-cuenta** envía ESC/POS a BR RawPrinter en iPad/iPhone; en PC o Android abre el diálogo de impresión del navegador. En iOS queda además el botón **AirPrint**.
- Los logos se leen de `public/images/brand/logonormal.png` (10 mm, arriba) y `physix.png` (25 mm, al final) y se convierten a mapa de bits al imprimir.
- El texto térmico se envía sin tildes (ASCII) para evitar símbolos raros.
- El corte usa `GS V 66`, que avanza hasta la cuchilla antes de cortar.
