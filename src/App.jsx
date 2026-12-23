import React, { useMemo } from 'react'
import { hasSupabaseConfig, supabase } from './lib/supabase.js'
import Landing from './pages/Landing.jsx'
import Portal from './pages/Portal.jsx'
import Admin from './pages/Admin.jsx'
import PackCam from './pages/PackCam.jsx'
import FbaPrepPennsylvania from './pages/FbaPrepPennsylvania.jsx'
import ContainerReceiving from './pages/ContainerReceiving.jsx'
import ShopifyFulfillmentPennsylvania from './pages/ShopifyFulfillmentPennsylvania.jsx'
import FbaRemovalProcessing from './pages/FbaRemovalProcessing.jsx'
import SwitchOffer from './pages/SwitchOffer.jsx'

export default function App() {
  const path = useMemo(() => window.location.pathname.replace(/\/$/, '') || '/', [])
  if (path === '/portal' && new URLSearchParams(window.location.search).get('as')) return <StaffAccess><Portal /></StaffAccess>
  if (path === '/portal') return <Portal />
  if (path === '/admin') return <StaffAccess><Admin /></StaffAccess>
  if (path === '/pack') return <StaffAccess><PackCam /></StaffAccess>
  if (path === '/fba-prep-pennsylvania') return <FbaPrepPennsylvania />
  if (path === '/container-receiving') return <ContainerReceiving />
  if (path === '/shopify-fulfillment-pennsylvania') return <ShopifyFulfillmentPennsylvania />
  if (path === '/fba-removal-processing') return <FbaRemovalProcessing />
  if (path === '/switch') return <SwitchOffer />
  return <Landing />
}

// Only staff pages and an explicit admin preview use this gate.
// The database checks the same permission on every privileged operation.
async function staffAccess(db, session) {
  if (!session) return { state: 'login' }
  const { data: row, error } = await db.from('clients').select('is_admin')
    .eq('user_id', session.user.id).single()
  if (error) return { state: 'error' }
  if (!row?.is_admin) return { state: 'denied' }
  const { data: level, error: failed } = await db.auth.mfa.getAuthenticatorAssuranceLevel()
  if (failed || !level) return { state: 'error' }
  if (level.currentLevel !== 'aal2') {
    const factors = await db.auth.mfa.listFactors()
    if (factors.error) return { state: 'error' }
    const id = factors.data?.totp?.[0]?.id
    return id ? { state: 'code', id } : { state: 'setup' }
  }
  const permission = await db.rpc('is_admin')
  if (permission.error) return { state: 'error' }
  return permission.data === true ? { state: 'ready' } : { state: 'security' }
}

function StaffAccess({ children }) {
  const [gate, setGate] = React.useState({ state: 'checking' })
  const [code, setCode] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState('')
  React.useEffect(() => {
    if (!hasSupabaseConfig) return
    let version = 0
    let timer
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const attempt = ++version
      clearTimeout(timer)
      if (!session) {
        setGate({ state: 'login' })
        setCode('')
        setProblem('')
        return
      }
      setGate(prev => prev.state === 'ready' && prev.user === session.user.id
        ? prev : { state: 'checking' })
      // Start auth calls after Supabase releases the auth event lock.
      timer = setTimeout(async () => {
        try {
          const result = await staffAccess(supabase, session)
          if (attempt === version) setGate({ ...result, user: session.user.id })
        } catch {
          if (attempt === version) setGate({ state: 'error' })
        }
      }, 0)
    })
    return () => { version++; clearTimeout(timer); data.subscription.unsubscribe() }
  }, [])
  if (!hasSupabaseConfig || gate.state === 'ready' || gate.state === 'login') return children

  async function verify(e) {
    e.preventDefault()
    if (busy || !gate.id || !/^[0-9]{6}$/.test(code)) return
    setBusy(true)
    setProblem('')
    setCode('')
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: gate.id, code })
      if (error) setProblem('Code not accepted. Try the next code.')
      else window.location.reload()
    } catch {
      setProblem('Could not verify. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="pp-root min-h-screen px-5 py-12">
      <section className="pp-card mx-auto max-w-md space-y-4 p-6">
        <div className="text-xs font-bold uppercase tracking-widest">Keystone · Warehouse admin</div>
        {gate.state === 'checking' && <p role="status">Checking admin access…</p>}
        {gate.state === 'code' && <form className="space-y-4" onSubmit={verify}>
          <h1 className="text-2xl font-semibold">Verify your sign-in</h1>
          <label className="block">Enter your Keystone Receiving authenticator code
            <input className="pp-input mt-2" inputMode="numeric" autoComplete="one-time-code"
              placeholder="6-digit code" maxLength={6} required pattern="[0-9]{6}" value={code}
              onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))} />
          </label>
          <button className="pp-btn pp-btn-accent w-full py-3" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify code'}</button>
          {problem && <p role="alert">{problem}</p>}
        </form>}
        {gate.state === 'denied' && <p>This account does not have warehouse admin access. <a className="underline" href="/portal">Go to client portal</a></p>}
        {gate.state === 'error' && <p>Access could not be checked. <button className="underline" onClick={() => window.location.reload()}>Try again</button></p>}
        {['setup', 'security'].includes(gate.state) && <p>{gate.state === 'setup' ? 'Connect an authenticator to continue.' : 'Check your admin password deadline and sign in again.'} <a className="underline" href="/receive/#security">Open account security</a></p>}
        {gate.state !== 'checking' && <button className="underline text-sm" disabled={busy} onClick={async () => {
          await supabase.auth.signOut({ scope: 'local' })
          window.location.replace('/admin')
        }}>Sign out</button>}
      </section>
    </main>
  )
}
