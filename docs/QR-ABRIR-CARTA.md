# QR que abre directamente la carta

El QR general de la carta codifica una URL HTTPS absoluta con la ruta `/menu`. Los QR individuales de mesa codifican `/m/<token>` para conservar la identificación de la mesa y permitir pedidos.

## Configuración
1. En RestoPOS entra a Ajustes → URL pública.
2. Escribe únicamente el dominio público del sistema, por ejemplo `https://tu-dominio.com` (sin `/login`, `/caja` ni otra ruta).
3. Guarda los ajustes.
4. En Carta → Mesas y QR descarga o imprime nuevamente el QR de la carta.

## Importante sobre el escaneo
Un código QR estándar solo contiene una dirección web; no puede obligar a la aplicación lectora a abrirla automáticamente. En iPhone, escanéalo con la aplicación Cámara y toca la notificación/enlace que aparece para abrir Safari. Algunas aplicaciones lectoras muestran primero acciones como «Copiar enlace»; en ese caso hay que elegir «Abrir enlace» o usar Cámara.

El QR general abre `/menu` (carta pública, solo consulta). Los QR de mesa abren `/m/<token>` y conservan la función de pedidos por mesa.
