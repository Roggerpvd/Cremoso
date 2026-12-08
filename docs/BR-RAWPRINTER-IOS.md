# Impresión de ticket y pre-cuenta en iPad / iPhone con BR RawPrinter

Esta es la guía vigente. Sigue la «Integración con sistemas POS · BR RawPrinter v1». Solo aplica a **iOS/iPadOS**;
en PC y Android el sistema sigue usando el diálogo de impresión del navegador.

## Cómo funciona

1. El POS arma el recibo una sola vez (`src/lib/receiptDoc.ts`): lo mismo se ve en pantalla, en el navegador y en la térmica.
2. `src/lib/rawPrinterIos.ts` lo convierte a **ESC/POS** (tabla PC437 con tildes y ñ, 42 columnas = 63 mm centradas en el
   rollo de 80 mm, **logo CREMOSO arriba y logo PHYSIX al final** como mapas de bits de 72 mm, corte `GS V 66`).
3. Crea el trabajo y abre BR RawPrinter con el enlace:

```
thermalprinter://print?v=1&job=<Base64URL de { jobId, printerId: "default", copies: 1, format: "escpos", dataBase64 }>
```

4. BR RawPrinter lo valida e imprime en su impresora **predeterminada**.

Pantallas con impresión BR RawPrinter: **Caja → Cobrar → Imprimir ticket**, **Caja → Cobradas → Ticket**, **Pre-cuenta → Imprimir
pre-cuenta**, **Reportes → reporte final** y **Carta → Mesas y QR → Térmico** (QR nativo).

## Por qué el botón es un enlace y no hace `await`

iOS solo deja abrir otra app si el enlace se abre **dentro del mismo toque** del usuario. Por eso:

- Los logos se convierten a imagen de impresora **antes** del toque (`preloadLogos`, al abrir el sistema en iOS).
- Los botones son un `<a>` real (`src/components/ThermalPrintLink.tsx`): en el `onClick` el recibo se arma y se codifica
  de forma **síncrona** y se pone en el `href` justo antes de que Safari siga el enlace. No hay ningún `await` en medio.
- Cada toque usa un **`jobId` nuevo** (UUID): se puede reimprimir. BR RawPrinter rechaza contenido distinto con el mismo `jobId`.
- El enlace pesa unos 28 000 caracteres (≈ 16 KB de ESC/POS, los dos logos incluidos), muy por debajo del límite de 64 KiB
  de la guía. Si algún día un recibo superara el límite (cientos de líneas), se envía sin logos en vez de fallar.

## Qué se corrigió (diciembre 2026)

| Problema | Efecto en el iPad/iPhone | Arreglo |
|---|---|---|
| `src/lib/brand.ts` apuntaba a `/images/brand/logonormal.png`, pero el archivo es **`logonormal.jpg`**. En Cloudflare un archivo que no existe devuelve la página de inicio (HTML), no un error 404 | El botón **Ticket** se quedaba en «Preparando…» para siempre (no imprimía) y la **pre-cuenta salía sin el logo CREMOSO** | Una sola ruta en `brand.ts` (`LOGO_SRC`, `PHYSIX_SRC`) usada por el recibo, la vista previa y la hoja de boleta |
| Si un logo fallaba, el botón se bloqueaba | Sin impresión aunque el texto estuviera bien | Ahora el botón se habilita igual: imprime sin ese logo y avisa con un mensaje rojo |
| Cada botón de Cobradas pedía y convertía los logos por su cuenta y precalculaba su enlace de ~28 000 caracteres | Lentitud en iPad con muchas cuentas | Los logos se convierten una sola vez (se comparte el trabajo) y el enlace se arma solo al tocar |
| Reducción del logo en un solo paso (976 px → 112 px) | Bordes dentados en Safari | Reducción por pasos a la mitad |

## Configuración en cada iPad / iPhone

1. Abre **BR RawPrinter** y confirma que la impresora (ADV-801 1N) está conectada por Bluetooth.
2. Márcala como **predeterminada** (`default`) y haz una impresión de prueba desde BR RawPrinter.
3. Abre el sistema en Safari (o la app instalada en pantalla de inicio) y toca **Imprimir ticket** / **Imprimir pre-cuenta**.
4. La primera vez iOS pregunta «¿Abrir en BR RawPrinter?»: acepta.
5. BR RawPrinter debe estar **activa** al imprimir: se abre sola con el enlace. Cuando termine, vuelve al sistema
   (cambiador de apps). `sent` en BR RawPrinter confirma el envío, no que el papel haya salido.
6. Después de publicar una versión nueva en Cloudflare, cierra y vuelve a abrir el sistema en el iPad para que cargue la nueva.

## Ajustes posibles

- **Tildes**: la ADV-801 1N usa PC437. Si en tu rollo alguna sale mal, pon `ACCENTS = false` en `src/lib/rawPrinterIos.ts` (el recibo irá sin tildes).
- **Tamaño de los logos**: `widthMm` en `src/lib/brand.ts` (CREMOSO 14 mm, PHYSIX 25 mm). Para cambiar la imagen, reemplaza el archivo en
  `public/images/brand/` **conservando el nombre y la extensión** (o cambia la ruta en `brand.ts`).
- **Sin cortador automático**: quita `GS V 66` (`GS, 0x56, 0x42, 0x18`) al final de `buildEscPos`.
- **Ancho del texto**: `PAPER_COLS` en `src/lib/receiptDoc.ts` (42 por defecto; máximo 48).

## Cómo probarlo sin impresora

```
npm run build
python3 tests/ui-smoke/ios_print.py
```

Abre un Chrome real que se hace pasar por iPad, iPhone e iPadOS en «sitio de escritorio», con un Supabase simulado, toca los botones,
captura el enlace `thermalprinter://`, lo decodifica según la guía, verifica que lleva los dos logos, los datos de venta y el corte,
y guarda una vista previa de lo que imprimiría la térmica en `tests/ui-smoke/out/`. **No reemplaza** una venta de prueba con la
impresora real (Bluetooth, papel, corte).
