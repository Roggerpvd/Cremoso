# Dirección de diseño — «Tinta sobre crema»

## Análisis de partida
CREMOSO no es una página de marketing: es una aplicación de trabajo (Caja, Cocina, Delivery, Personal, Ajustes) con **dos superficies de cara al cliente** (la carta que se abre con el QR y el acceso). El diseño anterior (vidrio, relieves suaves, píldoras, degradados de fondo, tarjetas en todo) funcionaba, pero era intercambiable con cualquier panel genérico y no decía nada de una cafetería.

## Concepto
**La carta impresa de una cafetería.** Papel cálido, tinta casi negra y **un solo acento**, el azul acero, usado como un sello. La jerarquía la hacen la tipografía y los filetes finos, no las cajas ni las sombras. Cada pantalla se lee como una hoja de la casa: títulos en serif, datos en sans, precios alineados como en un ticket.

## Sistema
| Elemento | Decisión |
|---|---|
| Papel | `#f7f2e9` (crema). Cocina conserva fondo blanco, como se pidió. |
| Tinta | `#1d1a15` (negro cálido). Los grises del sistema son neutros cálidos, no azulados. |
| Acento | Azul acero `#386994` solo para acciones, selección y la marca. Los colores de estado (ámbar, verde, celeste) solo aparecen como el punto de fase. |
| Tipografía | **Instrument Serif** para marca, titulares, nombres de la carta y títulos de columna. **Inter** para el trabajo (≥ 16 px de cuerpo, números tabulares). |
| Formas | Radio de 6–8 px, filetes de 1 px. **Sin degradados**, sin vidrio, sin relieve; sombra solo en lo que flota (avisos, diálogos, calendario). |
| Estructura | Se quitaron las cajas anidadas: en Cocina y Delivery las columnas son un título con filete grueso y solo las fichas de pedido van enmarcadas. |
| Movimiento | 150–300 ms, ease-out, solo transform/opacidad. Portada con entrada en secuencia; el subrayado azul del menú se desliza entre pantallas; todo se apaga con *reducir movimiento*. |

## Piezas de marca
- **Marca:** una «C» geométrica (anillo abierto) en azul acero, con el nombre en serif espaciado. Favicon e íconos de la app incluidos.
- **Ilustración** (`public/images/brand/crema.svg`): una taza vista desde arriba, con la crema en espiral en azul acero y un platillo con marcas de medida. Es trazo plano, sin relleno degradado. Aparece en el acceso y en la portada de la carta.
- **Fotografía:** no hay fotos de stock. Si pones tu propia foto en **`public/images/brand/portada.jpg`**, el acceso la usa en lugar del dibujo (recomendado: vertical o cuadrada, ≥ 1200 px, menos de 300 KB). Sin foto, queda el dibujo.

## Dónde está la «portada» (hero)
- **Acceso (`/login`):** titular grande en serif («Cada pedido, en su punto.»), formulario a la izquierda y panel crema con la taza a la derecha. En celular, la taza queda como marca de agua.
- **Carta del cliente (`/m`, `/menu`):** portada con el nombre del local en serif y la taza; categorías como pestañas subrayadas; productos con nombre en serif, **puntos guía hasta el precio** (como una carta impresa) y foto pequeña opcional.

## Cómo cambiarlo
- Colores y neutros: bloque `@theme` de `src/index.css` (`--color-paper`, `--color-ink`, `--color-brand-*`, `--color-slate-*`).
- Tipografías: se importan al inicio de `src/index.css` (`@fontsource/instrument-serif`, `@fontsource-variable/inter`), funcionan sin Internet.
- Textos de portada: `src/pages/Login.tsx` y `src/pages/customer/QrMenu.tsx`.

## Verificación
Contraste medido con axe-core (WCAG AA): 0 textos con poco contraste en todas las pantallas (`AXE=1 python3 tests/ui-smoke/smoke.py`). La prueba de interfaz recorre login, Caja, Cocina, Delivery, Personal, Ajustes, Comprobantes y la carta del cliente.
