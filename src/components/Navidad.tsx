import type { CSSProperties } from 'react'
import { NAVIDAD } from '../lib/brand'

/* Adornos solo visuales: no reciben clics, no los leen los lectores de pantalla y no se imprimen. */

const COLORS = ['#dc2626', '#f59e0b', '#16a34a', '#2563eb']

/** Guirnalda de luces que cuelga del borde superior de su contenedor (que debe ser «relative» o «sticky»). */
export function ChristmasLights() {
  if (!NAVIDAD) return null
  return (
    <div className="xmas-lights" aria-hidden="true">
      {Array.from({ length: 80 }, (_, i) => (
        <span key={i} className="xmas-bulb" style={{ '--c': COLORS[i % COLORS.length], animationDelay: `${(i % 4) * -0.45}s` } as CSSProperties} />
      ))}
    </div>
  )
}

const BAUBLES = [[50, 34], [40, 52], [63, 58], [32, 76], [53, 74], [71, 82], [24, 99], [45, 96], [62, 102], [79, 104]] as const

export function ChristmasTree({ className = '' }: { className?: string }) {
  if (!NAVIDAD) return null
  return (
    <svg className={`xmas-tree ${className}`} viewBox="0 0 100 135" aria-hidden="true">
      <rect x="43" y="108" width="14" height="18" rx="2" fill="#7c4a21" />
      <path d="M50 16 L74 52 H62 L83 83 H69 L93 114 H7 L31 83 H17 L38 52 H26 Z" fill="#15803d" stroke="#166534" strokeWidth="3" strokeLinejoin="round" />
      <path d="M34 61 Q50 72 68 66 M25 91 Q50 106 76 93" fill="none" stroke="#fcd34d" strokeWidth="2" strokeLinecap="round" />
      {BAUBLES.map(([x, y], i) => (
        <circle key={i} className="xmas-bauble" cx={x} cy={y} r="3.8" fill={COLORS[i % 2 ? 1 : i % 4 ? 3 : 0]} style={{ animationDelay: `${(i % 5) * -0.5}s` }} />
      ))}
      <path className="xmas-star" d="M50 2 L53.8 11 L63.5 11.8 L56.2 18.2 L58.4 27.7 L50 22.6 L41.6 27.7 L43.8 18.2 L36.5 11.8 L46.2 11 Z" fill="#fbbf24" stroke="#d97706" strokeWidth="1" />
      <rect x="15" y="116" width="21" height="16" rx="1.5" fill="#dc2626" />
      <rect x="23.5" y="116" width="4" height="16" fill="#fde68a" />
      <rect x="64" y="120" width="19" height="12" rx="1.5" fill="#2563eb" />
      <rect x="71.5" y="120" width="4" height="12" fill="#fde68a" />
    </svg>
  )
}
