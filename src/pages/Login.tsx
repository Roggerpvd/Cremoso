import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { homeFor, useAuth } from '../auth/AuthProvider'
import { errorMessage } from '../lib/errors'
import { useSettings } from '../lib/settings'
import { APP_NAME } from '../lib/brand'
import { Spinner } from '../components/ui'
import { enableStaffInstall } from '../lib/pwa'

/** Portada: si el local sube public/images/brand/portada.jpg se muestra esa foto; si no, la taza dibujada. */
function Portada() {
  const [photo, setPhoto] = useState(false)
  return (
    <>
      {/* Precarga del logo */}
      <img
        src="/images/brand/logonormal.jpg"
        alt=""
        className="hidden"
        onLoad={() => setPhoto(true)}
      />

      {photo ? (
        <img
          src="/images/brand/logonormal.jpg"
          alt="Fotografía de la casa"
          className="absolute inset-0 h-full w-full object-contain p-5"
        />
      ) : (
        <img
          src="/images/brand/logonormal.jpg"
          alt=""
          aria-hidden="true"
          className="turn-in absolute left-1/2 top-1/2 w-[80%] max-w-none -translate-x-1/2 -translate-y-1/2 object-contain"
        />
      )}
    </>
  )
}

const d = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties

export default function Login() {
  const { signIn, session, profile, can } = useAuth()
  const { settings } = useSettings()
  const nav = useNavigate()
  useEffect(() => { enableStaffInstall() }, [])
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  if (session && profile) return <Navigate to={homeFor(can) ?? '/'} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr('')
    try { await signIn(user, password, remember); nav('/', { replace: true }) }
    catch (x) { setErr(errorMessage(x)) }
    finally { setBusy(false) }
  }

  return (
    <div className="relative grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
      <section className="relative flex flex-col justify-between overflow-hidden px-6 py-8 sm:px-12 lg:px-16">
        {/* en pantallas pequeñas la taza queda detrás del titular, como una marca de agua */}
        <img src="/images/brand/logonormal.jpg" alt="" aria-hidden="true" className="turn-in pointer-events-none absolute -right-28 top-20 w-64 opacity-25 sm:-right-16 sm:w-96 sm:opacity-40 lg:hidden" />
        <div className="reveal relative flex items-center justify-center gap-2">
          <img
            src="/images/brand/logonormal.jpg"
            alt="CREMOSO"
            className="h-12 w-12 object-contain"
          />
          <span className="text-2xl font-bold tracking-tight">
            {APP_NAME}
          </span>
        </div>

        <div className="relative my-10 max-w-xl">
          <h1 className="display reveal" style={d(80)}>Cada pedido, en su punto.</h1>
          <p className="reveal mt-6 max-w-md text-lg text-slate-600" style={d(160)}>
            Acceso para el personal de la casa. Cada puesto entra con su usuario y ve solo lo que le corresponde.
          </p>

          <form onSubmit={submit} className="reveal mt-8 max-w-sm space-y-4" style={d(240)}>
            <div>
              <label className="label" htmlFor="user">Usuario</label>
              <input id="user" className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="pw">Contraseña</label>
              <input id="pw" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <label className="flex items-start gap-2.5 text-sm text-slate-600">
              <input type="checkbox" className="mt-1" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <span>Mantener la sesión en este equipo (solo en equipos de un único puesto, como la tableta de cocina).</span>
            </label>
            {err && <p role="alert" className="border-l-2 border-red-700 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
            <button className="btn btn-primary btn-lg w-full" disabled={busy}>{busy ? <Spinner /> : 'Ingresar'}</button>
          </form>
        </div>

        <p className="reveal relative pr-20 text-sm text-slate-600" style={d(320)}>{settings.name && settings.name !== APP_NAME ? settings.name : ''}</p>
      </section>

      <aside className="relative hidden overflow-hidden border-l border-slate-200 lg:block"  aria-hidden="true">
        <Portada />
        <p className="absolute bottom-6 left-8 text-xs tracking-wide text-slate-700"></p>
      </aside>
    </div>
  )
}
