// Nombre que se muestra como marca del sistema (cabecera, acceso, pestaña, ícono de la app).
export const APP_NAME = 'CREMOSO'

// Logos de los comprobantes: se leen de public/images/brand/. Para cambiarlos basta con reemplazar el archivo.
export const TICKET_LOGO = { src: '/images/brand/logonormal.png', widthMm: 10 } as const
export const PHYSIX_LOGO = { src: '/images/brand/physix.png', widthMm: 25 } as const

// Decoración navideña (luces y árbol). Pasada la temporada, cambia a false y vuelve a publicar.
export const NAVIDAD: boolean = true
