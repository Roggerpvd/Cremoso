import type { CSSProperties } from 'react'

const bulbs = Array.from({ length: 28 }, (_, i) => i)

export function ChristmasLights() {
  return (
    <div className="christmas-lights" aria-hidden="true">
      <span className="christmas-wire" />
      {bulbs.map((i) => <i key={i} className={`christmas-bulb bulb-${i % 4}`} style={{ '--delay': `${(i % 7) * 0.19}s` } as CSSProperties} />)}
    </div>
  )
}

export function ChristmasTree({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`christmas-tree ${compact ? 'christmas-tree-compact' : ''}`} role="img" aria-label="Árbol de Navidad iluminado">
      <svg viewBox="0 0 150 190" aria-hidden="true">
        <path d="M75 8 67 25 72 25 55 47 63 47 42 73 54 73 29 103 58 103 48 119 65 119 65 157 85 157 85 119 102 119 92 103 121 103 96 73 108 73 87 47 95 47 78 25 83 25Z" fill="#17613e" stroke="#10472e" strokeWidth="2" strokeLinejoin="round" />
        <path d="M75 157v22M62 179h26" stroke="#80502c" strokeWidth="9" strokeLinecap="round" />
        <path d="m75 4 3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1Z" fill="#e8bd55" stroke="#c89632" strokeWidth="1" />
        <path d="M51 69q24 15 48 0M40 98q35 19 70 0M56 125q19 12 38 0" fill="none" stroke="#d9bd78" strokeWidth="2" strokeLinecap="round" opacity=".9" />
        {[[63,53],[86,60],[49,86],[76,91],[101,86],[59,112],[87,116],[74,139],[94,136],[43,104]].map(([x,y],i) => (
          <circle key={i} className={`tree-light tree-light-${i % 4}`} cx={x} cy={y} r="3.5" style={{ '--delay': `${i * .17}s` } as CSSProperties} />
        ))}
        <circle cx="52" cy="61" r="2" fill="#fff2c4" opacity=".9" />
        <circle cx="104" cy="109" r="2" fill="#fff2c4" opacity=".9" />
      </svg>
    </div>
  )
}
