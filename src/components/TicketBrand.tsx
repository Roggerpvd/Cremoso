import { APP_NAME, PHYSIX_LOGO, TICKET_LOGO } from '../lib/brand'

/** Logo del local: va en la parte superior del ticket y de la pre-cuenta. */
export const TicketLogo = () => (
  <img src={TICKET_LOGO.src} alt={`Logo ${APP_NAME}`} style={{ display: 'block', width: '10mm', margin: '0 auto 2px' }} />
)

/** Pie PHYSIX: cierra el ticket y la pre-cuenta. */
export const PhysixFooter = () => (
  <>
    <img src={PHYSIX_LOGO.src} alt="Logo PHYSIX" style={{ display: 'block', width: '25mm', margin: '0 auto 2px' }} />
    <div className="c">¿Necesitas un sistema personalizado para tu negocio?</div>
    <div className="c"><b>Contáctanos: 930 561 385</b></div>
  </>
)
