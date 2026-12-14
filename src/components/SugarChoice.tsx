import { Modal } from './ui'
import { SUGAR_OPTIONS, type Sugar } from '../lib/sugar'

/** Pregunta obligatoria al agregar una bebida. Cerrar la ventana no agrega nada. */
export function SugarDialog({ name, onPick, onClose }: { name: string; onPick: (s: Sugar) => void; onClose: () => void }) {
  return (
    <Modal title={name} onClose={onClose}>
      <p className="mb-3 text-center font-semibold">¿Cómo lo quiere de azúcar?</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {SUGAR_OPTIONS.map((o) => <button key={o} type="button" className="btn btn-secondary btn-lg" onClick={() => onPick(o)}>{o}</button>)}
      </div>
    </Modal>
  )
}

/** Botones para ver o cambiar la elección en una línea ya agregada. */
export function SugarToggle({ value, onChange }: { value: Sugar | null; onChange: (s: Sugar) => void }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {SUGAR_OPTIONS.map((o) => (
        <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}
          className={`chip ${value === o ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`}>{o}</button>
      ))}
      {!value && <span className="text-xs font-semibold text-red-700">Falta preguntar</span>}
    </div>
  )
}
