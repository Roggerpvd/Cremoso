// Nombre que se muestra como marca del sistema (cabecera, acceso, pestaña, ícono de la app).
export const APP_NAME = 'CREMOSO'

// Logos de los comprobantes: se leen de public/images/brand/. Para cambiarlos basta con reemplazar el archivo
// (si cambia la extensión, cámbiala también aquí: es el ÚNICO lugar donde se escribe la ruta).
// Ojo: el archivo del local es .jpg. Si la ruta apuntara a un archivo que no existe, el hosting (Cloudflare) devuelve
// la página de inicio en vez de la imagen y el logo no se puede convertir para la impresora.
export const LOGO_SRC = '/images/brand/logonormal.jpg'
export const PHYSIX_SRC = '/images/brand/physix.png'

export const TICKET_LOGO = { src: LOGO_SRC, widthMm: 14 } as const
export const PHYSIX_LOGO = { src: PHYSIX_SRC, widthMm: 25 } as const
