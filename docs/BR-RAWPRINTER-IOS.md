# Impresión de tickets con BR RawPrinter en iOS

## Configuración inicial

1. En el iPad, abre BR RawPrinter.
2. Confirma que la ADVANCE ADV-8011N aparece conectada por Bluetooth.
3. Selecciona esa impresora como predeterminada (`default`) dentro de BR RawPrinter.
4. Ejecuta la impresión de imagen de prueba desde BR RawPrinter. RestoPOS no configura el emparejamiento Bluetooth: utiliza la impresora predeterminada que la app ya tiene configurada.
5. Abre RestoPOS desde Safari. La primera vez, iOS puede pedir permiso para abrir BR RawPrinter; acepta.

## Flujo desde RestoPOS

Al pulsar **Imprimir ticket** en el panel de cobros, RestoPOS crea un trabajo POS v1 con:

- `jobId`: UUID único por trabajo.
- `printerId`: `default`.
- `copies`: cantidad solicitada (limitada a 1–20).
- `format`: `escpos`.
- `dataBase64`: bytes ESC/POS codificados en Base64.

Después abre `thermalprinter://print?v=1&job=<Base64URL JSON>` para que BR RawPrinter lo reciba. El ticket se genera para rollo de 80 mm, con un ancho de texto de 63 mm centrado (42 columnas, con margen de seguridad en el rollo de 80 mm).

## Consideraciones

- BR RawPrinter debe estar instalada y la impresora debe estar seleccionada como predeterminada en ella.
- En iOS, la documentación de BR RawPrinter indica que la app debe estar activa para imprimir. Mantén BR RawPrinter abierta o vuelve a ella si el sistema la suspende.
- El estado `sent` confirma aceptación del transporte, no que el papel haya salido físicamente.
- El corte automático usa el comando ESC/POS `GS V 0`. Si la variante concreta de la impresora no tiene cortador automático, retirar ese comando del payload.
- La impresión de prueba desde BR RawPrinter valida el vínculo Bluetooth de la impresora con la app; aun así, debe hacerse una venta de prueba desde RestoPOS para validar el formato y el flujo completo.


## Preparación de logos y centrado

Los botones de ticket y pre-cuenta preparan los logos antes de habilitar la impresión. En iOS, el enlace `thermalprinter://` se abre directamente dentro del toque del usuario; no se intenta abrir BR RawPrinter después de un `await`, porque Safari puede bloquear la apertura del esquema externo.

Los logos se convierten en imágenes ESC/POS de mapa de bits con el ancho imprimible completo (72 mm). El logo se coloca en el centro del bitmap, no depende del comando de centrado del firmware. Esto mantiene el logo del negocio y el logo PHYSIX alineados con el centro del texto.
