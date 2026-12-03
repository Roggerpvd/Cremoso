# Ajuste del espacio superior del ticket térmico

Se ajustó el generador ESC/POS utilizado por BR RawPrinter en iOS:

- Se eliminan espacios y saltos de línea al inicio del texto del ticket.
- Se envía `ESC @` para inicializar la impresora.
- Se envía `ESC 3 0` para fijar el interlineado mínimo.
- Se fija la alineación inicial a la izquierda con `ESC a 0`.
- No se envían comandos de avance de papel antes del primer dato.
- Se redujo el avance al final a dos líneas antes del corte.

Si después de esta modificación persiste un espacio físico cercano a 3 cm antes del primer dato, ese margen probablemente proviene de la configuración interna/firmware de la impresora o de cómo BR RawPrinter entrega el trabajo al controlador Bluetooth. En ese caso debe revisarse la configuración de margen superior/avance inicial de la impresora; no se debe compensar agregando comandos de impresión negativos.
