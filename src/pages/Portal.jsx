import React, { useEffect, useMemo, useState } from 'react'
import {
  Boxes, AlertTriangle, CreditCard, Settings, LayoutDashboard, Check, Search,
  ChevronRight, Bell, ArrowDownToLine, ArrowUpFromLine, X, LogOut, RefreshCw, Package, Eye
} from 'lucide-react'
import { hasSupabaseConfig, supabase } from '../lib/supabase.js'
import {
  DEMO_CLIENT, DEMO_SKUS, DEMO_INBOUND, DEMO_OUTBOUND, DEMO_ISSUES, DEMO_INVOICES, DEMO_ACTIVITY,
} from '../lib/demoData.js'
import { Barcode, Stamp, Photos, Stat, SectionTitle, LoadingCard, ErrorCard, formatDateTime, formatMoney, formatShortDate } from '../components/PortalUI.jsx'

// Invite and password-reset links land here with #...type=invite|recovery in the URL.
// Read it at module load, before supabase-js clears the hash, so we can ask for a password.
// Admins can open /portal?as=<client_id> to see exactly what a client sees (read-only).
const VIEW_AS = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('as') : null

const ARRIVED_TO_SET_PASSWORD = typeof window !== 'undefined' && /type=(invite|recovery)/.test(window.location.hash)

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'inbound', label: 'Inbound', icon: ArrowDownToLine },
  { id: 'outbound', label: 'Outbound', icon: ArrowUpFromLine },
  { id: 'orders', label: 'Orders', icon: Package },
  { id: 'issues', label: 'Issues', icon: AlertTriangle },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'settings', label: 'Settings', icon: Settings },
]

function emptyData() {
  return { client: null, skus: [], inbound: [], outbound: [], issues: [], invoices: [], activity: [], orders: [], orderPhotos: [], storage: [] }
}

function demoData() {
  return {
    client: DEMO_CLIENT,
    skus: DEMO_SKUS,
    inbound: DEMO_INBOUND,
    outbound: DEMO_OUTBOUND,
    issues: DEMO_ISSUES,
    invoices: DEMO_INVOICES,
    activity: DEMO_ACTIVITY,
    orders: [], orderPhotos: [], storage: [],
  }
}

async function fetchPortalData(userId) {
  let q = supabase.from('clients').select('*')
  if (VIEW_AS) {
    const { data: me, error: meErr } = await supabase.from('clients').select('is_admin').eq('user_id', userId).single()
    if (meErr) throw meErr
    if (!me?.is_admin) throw new Error('Only admins can view another client portal.')
    q = q.eq('id', VIEW_AS)
  } else q = q.eq('user_id', userId)
  const { data: client, error: clientError } = await q.single()
  if (clientError) throw clientError

  const [skus, inbound, outbound, issues, invoices, activity] = await Promise.all([
    supabase.from('skus').select('*').eq('client_id', client.id).order('created_at', { ascending: false }),
    supabase.from('inbound_shipments').select('id,ref_code,status,carrier,tracking,received_at,photo_urls,received_units,expected_units,eta').eq('client_id', client.id).order('created_at', { ascending: false }),
    supabase.from('outbound_shipments').select('*').eq('client_id', client.id).order('created_at', { ascending: false }),
    supabase.from('damage_reports').select('*').eq('client_id', client.id).order('created_at', { ascending: false }),
    supabase.from('invoices').select('*, invoice_lines(*)').eq('client_id', client.id).order('created_at', { ascending: false }),
    supabase.from('activity_log').select('*').eq('client_id', client.id).order('created_at', { ascending: false }).limit(25),
  ])
  const [orders, orderPhotos, storage] = await Promise.all([
    supabase.from('fulfilled_orders').select('*').eq('client_id', client.id).order('packed_on', { ascending: false }).order('order_no', { ascending: false }),
    supabase.from('order_photos').select('id,order_no,path,taken_at').eq('client_id', client.id).not('order_no', 'is', null).order('taken_at'),
    supabase.from('storage_lots').select('*').eq('client_id', client.id).is('ended_on', null),
  ])

  for (const result of [skus, inbound, outbound, issues, invoices, activity, orders, orderPhotos, storage]) {
    if (result.error) throw result.error
  }

  return {
    client,
    skus: skus.data || [],
    inbound: inbound.data || [],
    outbound: outbound.data || [],
    issues: issues.data || [],
    invoices: invoices.data || [],
    activity: activity.data || [],
    orders: orders.data || [],
    orderPhotos: orderPhotos.data || [],
    storage: storage.data || [],
  }
}

export default function Portal() {
  const [page, setPage] = useState('dashboard')
  const [session, setSession] = useState(null)
  const [mode, setMode] = useState(hasSupabaseConfig ? 'login' : 'demo')
  const [data, setData] = useState(hasSupabaseConfig ? emptyData() : demoData())
  const [loading, setLoading] = useState(hasSupabaseConfig)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [needsPassword, setNeedsPassword] = useState(ARRIVED_TO_SET_PASSWORD)

  const ping = (msg) => { setToast(msg); window.setTimeout(() => setToast(null), 2600) }

  useEffect(() => {
    if (!hasSupabaseConfig) return
    let mounted = true
    supabase.auth.getSession().then(({ data: sessionData }) => {
      if (!mounted) return
      setSession(sessionData.session)
      setMode(sessionData.session ? 'live' : 'login')
      setLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === 'PASSWORD_RECOVERY') setNeedsPassword(true)
      setSession(newSession)
      setMode(newSession ? 'live' : 'login')
    })
    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (mode !== 'live' || !session?.user?.id) return
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, session?.user?.id])

  async function refresh() {
    if (mode === 'demo') {
      setData(demoData())
      return
    }
    setLoading(true)
    setError('')
    try {
      setData(await fetchPortalData(session.user.id))
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setLoading(false)
    }
  }

  async function approve(id) {
    if (VIEW_AS) return ping('Read-only: you are viewing as this client.')
    if (mode === 'demo') {
      setData(prev => ({
        ...prev,
        outbound: prev.outbound.map(s => s.id === id ? { ...s, status: 'approved', approved_at: new Date().toISOString() } : s),
        activity: [{ id: crypto.randomUUID(), created_at: new Date().toISOString(), message: `Shipment approved — shipping on today's carrier pickup`, kind: 'out' }, ...prev.activity],
      }))
      ping('Demo shipment approved.')
      return
    }
    const { error: rpcError } = await supabase.rpc('approve_outbound_shipment', { shipment_id: id })
    if (rpcError) return ping(rpcError.message)
    await refresh()
    ping('Shipment approved.')
  }

  async function resolveIssue(id, resolution) {
    if (VIEW_AS) return ping('Read-only: you are viewing as this client.')
    if (mode === 'demo') {
      setData(prev => ({
        ...prev,
        issues: prev.issues.map(d => d.id === id ? { ...d, status: 'resolved', resolution, resolved_at: new Date().toISOString() } : d),
        activity: [{ id: crypto.randomUUID(), created_at: new Date().toISOString(), message: `Damage report resolved — ${resolution.toLowerCase()}`, kind: 'issue' }, ...prev.activity],
      }))
      ping(`Demo damage report: ${resolution}.`)
      return
    }
    const { error: rpcError } = await supabase.rpc('resolve_damage_report', { report_id: id, resolution_text: resolution })
    if (rpcError) return ping(rpcError.message)
    await refresh()
    ping('Damage report updated.')
  }

  async function updatePrefs(nextPrefs) {
    if (VIEW_AS) return ping('Read-only: you are viewing as this client.')
    if (mode === 'demo') {
      setData(prev => ({ ...prev, client: { ...prev.client, prefs: nextPrefs } }))
      ping('Demo preferences saved.')
      return
    }
    const { error: rpcError } = await supabase.rpc('update_client_prefs', { next_prefs: nextPrefs })
    if (rpcError) return ping(rpcError.message)
    setData(prev => ({ ...prev, client: { ...prev.client, prefs: nextPrefs } }))
    ping('Preferences saved.')
  }

  async function signOut() {
    if (hasSupabaseConfig) await supabase.auth.signOut()
    setData(emptyData())
    setMode('login')
  }

  if (loading) return <PortalShell client={data.client} mode={mode}><LoadingCard message="Loading portal…" /></PortalShell>
  if (mode === 'login') return <LoginScreen onDemo={() => { setMode('demo'); setData(demoData()) }} />
  if (mode === 'live' && needsPassword) {
    return (
      <PortalShell client={data.client} mode={mode} signOut={signOut}>
        <div className="max-w-md mx-auto py-10">
          <h2 className="pp-display text-2xl font-bold uppercase">Set your password</h2>
          <p className="text-sm pp-sub mt-2">Choose a password so you can sign in to your portal any time.</p>
          <ChangePassword
            title="New password"
            adminId={!VIEW_AS && data.client?.is_admin ? session?.user?.id : null}
            onDone={() => {
              setNeedsPassword(false)
              window.history.replaceState(null, '', window.location.pathname)
              ping('Password set. Welcome to your portal.')
            }}
          />
        </div>
      </PortalShell>
    )
  }

  const client = data.client || DEMO_CLIENT
  const openIssues = data.issues.filter(i => i.status === 'open').length
  const pending = data.outbound.filter(o => o.status === 'awaiting_approval').length
  const badge = { outbound: pending, issues: openIssues }

  return (
    <PortalShell client={client} mode={mode} signOut={signOut} refresh={refresh}>
      {VIEW_AS && (
        <div className="mt-4 pp-card px-4 py-2 text-sm flex items-center justify-between gap-2" style={{ borderColor: 'var(--accent)' }}>
          <span className="flex items-center gap-2"><Eye size={15} /> Viewing as <b>{client.name}</b> · read-only</span>
          <a href="/admin#clients" className="underline text-xs">Back to admin</a>
        </div>
      )}
      {error && <ErrorCard message={error} />}
      <nav className="border-b pp-line sticky top-0 z-10 -mx-4 px-2 mb-6" style={{ background: 'var(--paper)' }}>
        <div className="max-w-5xl mx-auto flex gap-1 overflow-x-auto py-2">
          {NAV.filter(n => n.id !== 'orders' || data.orders.length > 0).map(n => (
            <button key={n.id} onClick={() => setPage(n.id)}
              className={`pp-navbtn px-3 py-1.5 text-sm flex items-center gap-1.5 whitespace-nowrap ${page === n.id ? 'active' : ''}`}>
              <n.icon size={15} />
              {n.label}
              {badge[n.id] > 0 && <span className="pp-mono text-xs px-1.5 rounded-full text-white" style={{ background: 'var(--accent)' }}>{badge[n.id]}</span>}
            </button>
          ))}
        </div>
      </nav>

      <main className="max-w-5xl mx-auto pb-16 space-y-6">
        {page === 'dashboard' && <Dashboard {...data} go={setPage} />}
        {page === 'inventory' && <Inventory skus={data.skus} />}
        {page === 'inbound' && <Inbound inbound={data.inbound} />}
        {page === 'outbound' && <Outbound outbound={data.outbound} approve={approve} />}
        {page === 'orders' && <Orders orders={data.orders} photos={data.orderPhotos} invoices={data.invoices} storage={data.storage} />}
        {page === 'issues' && <Issues issues={data.issues} resolve={resolveIssue} />}
        {page === 'billing' && <Billing invoices={data.invoices} ping={ping} />}
        {page === 'settings' && <Prefs client={client} updatePrefs={updatePrefs} mode={mode} />}
      </main>

      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </PortalShell>
  )
}

function PortalShell({ client, mode, children, signOut, refresh }) {
  return (
    <div className="pp-root">
      <header className="border-b-2" style={{ borderColor: 'var(--ink)', background: 'var(--card)' }}>
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-end justify-between gap-4">
          <div>
            <a href="/" className="text-xs font-semibold uppercase tracking-widest pp-sub hover:underline">← Back to site</a>
            <h1 className="pp-display text-3xl sm:text-4xl font-bold uppercase leading-none mt-1">{client?.name || 'Client Portal'}</h1>
            <div className="text-xs mt-1 pp-sub">{mode === 'demo' ? 'Demo mode' : 'Live Supabase mode'}</div>
          </div>
          <div className="text-right hidden sm:block">
            <Barcode value={client?.account_code || 'PORTAL'} />
            <div className="pp-mono text-xs mt-1 tracking-widest">{client?.account_code || '—'}</div>
          </div>
          <div className="flex items-center gap-2">
            {refresh && <button onClick={refresh} className="pp-btn-ghost px-3 py-2 text-sm flex items-center gap-1"><RefreshCw size={14} /> Refresh</button>}
            {signOut && mode !== 'demo' && <button onClick={signOut} className="pp-btn-ghost px-3 py-2 text-sm flex items-center gap-1"><LogOut size={14} /> Logout</button>}
            <button className="sm:hidden relative" aria-label="Notifications"><Bell size={20} /></button>
          </div>
        </div>
      </header>
      <div className="max-w-5xl mx-auto px-4 py-0">{children}</div>
    </div>
  )
}

function LoginScreen({ onDemo }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!hasSupabaseConfig) return onDemo()
    setBusy(true); setError('')
    const { error: loginError } = await supabase.auth.signInWithPassword({ email, password })
    if (loginError) setError(loginError.message)
    setBusy(false)
  }

  async function forgot() {
    if (!hasSupabaseConfig) return
    setError(''); setNotice('')
    if (!email.trim()) return setError('Enter your email above, then tap "Forgot password?" again.')
    setBusy(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/portal`,
    })
    setBusy(false)
    if (resetError) return setError(resetError.message)
    setNotice('Check your email for a link to set a new password. It can take a minute, and check spam too.')
  }

  return (
    <div className="pp-root min-h-screen flex items-center justify-center px-4">
      <div className="pp-card w-full max-w-md p-6">
        <div className="text-xs font-semibold uppercase tracking-widest pp-sub">Keystone Prep</div>
        <h1 className="pp-display text-4xl font-bold uppercase mt-1">Client Portal</h1>
        <p className="text-sm pp-sub mt-2">Log in with the account we create for your brand. Use demo mode for the Loom/video walkthrough.</p>
        {error && <div className="mt-4 text-sm p-3 rounded" style={{ background: '#FEF2F2', color: 'var(--bad)' }}>{error}</div>}
        <form onSubmit={submit} className="space-y-3 mt-5">
          <input className="pp-input" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
          <input className="pp-input" type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} />
          <button className="pp-btn pp-btn-accent w-full py-3" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        </form>
        {hasSupabaseConfig && (
          <button type="button" onClick={forgot} disabled={busy} className="text-sm pp-sub underline mt-3">Forgot password?</button>
        )}
        {notice && <div className="mt-3 text-sm p-3 rounded" style={{ background: '#F0FDF4', color: 'var(--ok)' }}>{notice}</div>}
        <button onClick={onDemo} className="pp-btn-ghost w-full py-3 mt-3">Open demo portal</button>
        {!hasSupabaseConfig && <p className="text-xs pp-sub mt-3">No Supabase env vars found, so live login is disabled locally.</p>}
      </div>
    </div>
  )
}

function Dashboard({ skus, outbound, invoices, activity, go }) {
  const onHand = skus.reduce((s, x) => s + Number(x.on_hand || 0), 0)
  const pendingApproval = outbound.filter(o => o.status === 'awaiting_approval').length
  const openInv = invoices.find(i => i.status === 'open')
  const balance = openInv ? (openInv.invoice_lines || []).reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0) : 0

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Units in storage" value={onHand.toLocaleString()} sub={`Across ${skus.length} SKUs`} />
        <Stat label="Received this month" value="—" sub="Updates from admin" />
        <Stat label="Awaiting approval" value={pendingApproval} sub="Outbound shipments" accent={pendingApproval > 0} />
        <Stat label="Current balance" value={formatMoney(balance)} sub={openInv ? openInv.period : '—'} />
      </div>

      {pendingApproval > 0 && (
        <button onClick={() => go('outbound')} className="w-full pp-card p-4 flex items-center justify-between text-left" style={{ borderColor: 'var(--accent)', borderWidth: 2 }}>
          <div className="flex items-center gap-3">
            <ArrowUpFromLine className="pp-accent" size={20} />
            <div>
              <div className="font-semibold">{pendingApproval} shipment{pendingApproval > 1 ? 's' : ''} staged and ready</div>
              <div className="text-sm pp-sub">Review box counts and approve to ship</div>
            </div>
          </div>
          <ChevronRight size={18} className="pp-sub" />
        </button>
      )}

      <div>
        <SectionTitle>Activity</SectionTitle>
        <div className="pp-card divide-y" style={{ borderColor: 'var(--line)' }}>
          {activity.map(a => <ActivityRow key={a.id} item={a} />)}
          {activity.length === 0 && <div className="p-8 text-center pp-sub text-sm">No activity yet.</div>}
        </div>
      </div>
    </div>
  )
}

function ActivityRow({ item }) {
  return (
    <div className="p-4 flex gap-3 items-start pp-row" style={{ borderColor: 'var(--line)' }}>
      <div className="mt-0.5">
        {item.kind === 'in' && <ArrowDownToLine size={16} style={{ color: 'var(--ok)' }} />}
        {item.kind === 'out' && <ArrowUpFromLine size={16} className="pp-accent" />}
        {item.kind === 'issue' && <AlertTriangle size={16} style={{ color: 'var(--warn)' }} />}
        {item.kind === 'pay' && <CreditCard size={16} style={{ color: 'var(--ok)' }} />}
      </div>
      <div className="flex-1">
        <div className="text-sm">{item.message}</div>
        <div className="text-xs pp-sub mt-0.5">{formatDateTime(item.created_at)}</div>
      </div>
    </div>
  )
}

function Inventory({ skus }) {
  const [q, setQ] = useState('')
  const rows = skus.filter(s => `${s.sku} ${s.name} ${s.fnsku || ''}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div>
      <SectionTitle right={<div className="flex items-center gap-2 pp-card px-3 py-1.5"><Search size={14} className="pp-sub" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search SKU or name" className="bg-transparent outline-none text-sm w-40" /></div>}>Inventory</SectionTitle>
      <div className="space-y-3">
        {rows.map(s => (
          <div key={s.id} className="pp-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{s.name}</div>
                <div className="pp-mono text-xs pp-sub mt-1">{s.sku} · FNSKU {s.fnsku || '—'}</div>
                <div className="text-xs pp-sub mt-1">Prep: {s.prep_spec}</div>
              </div>
              <Photos count={s.photo_count || 0} />
            </div>
            <div className="grid grid-cols-4 gap-2 mt-4 text-center">
              <div><div className="pp-display text-2xl font-bold">{s.on_hand}</div><div className="text-xs pp-sub uppercase tracking-wide">On hand</div></div>
              <div><div className="pp-display text-2xl font-bold" style={{ color: 'var(--ok)' }}>{s.prepped}</div><div className="text-xs pp-sub uppercase tracking-wide">Prepped</div></div>
              <div><div className="pp-display text-2xl font-bold pp-sub">{Number(s.shipped_lifetime || 0).toLocaleString()}</div><div className="text-xs pp-sub uppercase tracking-wide">Shipped</div></div>
              <div><div className="pp-display text-2xl font-bold" style={{ color: s.damaged ? 'var(--bad)' : 'var(--sub)' }}>{s.damaged}</div><div className="text-xs pp-sub uppercase tracking-wide">Damaged</div></div>
            </div>
          </div>
        ))}
        {rows.length === 0 && <div className="pp-card p-8 text-center pp-sub text-sm">No SKUs match your search.</div>}
      </div>
    </div>
  )
}

function Inbound({ inbound }) {
  const label = { in_transit: ['In transit', 'warn'], receiving: ['Receiving now', 'accent'], received: ['Received', 'ok'] }
  return (
    <div>
      <SectionTitle>Inbound to warehouse</SectionTitle>
      <div className="space-y-3">
        {inbound.map(s => (
          <div key={s.id} className="pp-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-3"><span className="pp-mono font-semibold">{s.ref_code}</span><Stamp tone={label[s.status]?.[1]}>{label[s.status]?.[0] || s.status}</Stamp></div>
              <div className="pp-mono text-xs pp-sub mt-1">{s.carrier || 'Carrier TBD'} · {s.tracking || 'Tracking TBD'}</div>
              {s.received_at && <div className="text-xs mt-1" style={{ color: 'var(--ok)' }}>✓ Checked in {formatDateTime(s.received_at)}</div>}
            </div>
              {s.photo_urls?.length > 0 && (
                <div className="flex gap-2 mt-2">
                  {s.photo_urls.map(url => (
                    <a key={url} href={url} target="_blank" rel="noreferrer">
                      <img src={url} alt="Check-in photo" className="w-16 h-16 rounded border pp-line object-cover" />
                    </a>
                  ))}
                </div>
              )}
            <div className="text-right"><div className="pp-display text-3xl font-bold">{s.received_units || s.expected_units || 0}</div><div className="text-xs pp-sub uppercase tracking-wide">units · ETA {formatShortDate(s.eta)}</div></div>
          </div>
        ))}
      </div>
      <p className="text-xs pp-sub mt-4">Forward supplier tracking numbers and they appear here. Every carton can be photographed at check-in.</p>
    </div>
  )
}

function Outbound({ outbound, approve }) {
  return (
    <div>
      <SectionTitle>Outbound to Amazon</SectionTitle>
      <div className="space-y-3">
        {outbound.map(s => (
          <div key={s.id} className="pp-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-3">
                  <span className="pp-mono font-semibold">{s.ref_code}</span>
                  {s.status === 'awaiting_approval' && <Stamp tone="accent">Awaiting approval</Stamp>}
                  {s.status === 'approved' && <Stamp tone="warn">Approved</Stamp>}
                  {s.status === 'shipped' && <Stamp tone="ok">Shipped {formatShortDate(s.shipped_at)}</Stamp>}
                  {s.status === 'staging' && <Stamp tone="ink">Staging</Stamp>}
                </div>
                <div className="text-sm mt-1">{s.destination}</div>
                <div className="pp-mono text-xs pp-sub mt-1">{s.units || 0} units · {s.boxes || 0} boxes · {s.weight_lb || 0} lb · {(s.sku_list || []).join(', ')}</div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right"><div className="pp-display text-2xl font-bold">{formatMoney(s.est_cost)}</div><div className="text-xs pp-sub uppercase tracking-wide">est. prep + freight</div></div>
                {s.status === 'awaiting_approval' && <button onClick={() => approve(s.id)} className="pp-btn pp-btn-accent px-4 py-2 text-sm flex items-center gap-1.5"><Check size={15} /> Approve</button>}
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs pp-sub mt-4">Nothing leaves the building without approval unless the client has enabled auto-approve.</p>
    </div>
  )
}

function Issues({ issues, resolve }) {
  return (
    <div>
      <SectionTitle>Damage reports</SectionTitle>
      <div className="space-y-3">
        {issues.map(d => (
          <div key={d.id} className="pp-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3"><span className="pp-mono font-semibold">{d.ref_code}</span>{d.status === 'open' ? <Stamp tone="bad">Needs decision</Stamp> : <Stamp tone="ok">{d.resolution}</Stamp>}</div>
                <div className="pp-mono text-xs pp-sub mt-1">{d.sku} · {d.units} units · found {formatShortDate(d.created_at)}</div>
                <p className="text-sm mt-2">{d.note}</p>
                <div className="mt-3"><Photos urls={d.photo_urls} /></div>
              </div>
              {d.status === 'open' && <div className="flex flex-col gap-2"><button onClick={() => resolve(d.id, 'Disposed')} className="pp-btn-ghost px-3 py-1.5 text-sm">Dispose units</button><button onClick={() => resolve(d.id, 'Return to client')} className="pp-btn-ghost px-3 py-1.5 text-sm">Return to me</button></div>}
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs pp-sub mt-4">Damaged units are quarantined and photographed. The client decides what happens next.</p>
    </div>
  )
}

function Billing({ invoices, ping }) {
  return (
    <div>
      <SectionTitle>Billing</SectionTitle>
      <div className="space-y-4">
        {invoices.map(inv => {
          const total = (inv.invoice_lines || []).reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0)
          return (
            <div key={inv.id} className="pp-card p-4">
              <div className="flex items-center justify-between flex-wrap gap-2"><div className="flex items-center gap-3"><span className="pp-mono font-semibold">{inv.ref_code}</span>{inv.status === 'open' ? <Stamp tone="accent">Open</Stamp> : <Stamp tone="ok">Paid {formatShortDate(inv.paid_at)}</Stamp>}</div><div className="text-sm pp-sub">{inv.period}</div></div>
              <table className="w-full mt-3 text-sm"><tbody>
                {(inv.invoice_lines || []).map(l => <tr key={l.id} className="border-t" style={{ borderColor: 'var(--line)' }}><td className="py-2">{l.description}</td><td className="py-2 pp-mono text-right pp-sub">{Number(l.qty).toLocaleString()} × {formatMoney(l.rate)}</td><td className="py-2 pp-mono text-right w-24">{formatMoney(l.qty * l.rate)}</td></tr>)}
                <tr className="border-t-2" style={{ borderColor: 'var(--ink)' }}><td className="py-2 font-semibold">Total</td><td></td><td className="py-2 pp-mono text-right font-bold">{formatMoney(total)}</td></tr>
              </tbody></table>
              {inv.status === 'open' && <button onClick={() => inv.stripe_payment_link ? window.open(inv.stripe_payment_link, '_blank') : ping('No Stripe payment link is attached yet.')} className="pp-btn px-4 py-2 text-sm mt-3 flex items-center gap-1.5"><CreditCard size={15} /> Pay {formatMoney(total)}</button>}
            </div>
          )
        })}
      </div>
      <p className="text-xs pp-sub mt-4">Payment links run through Stripe. Paid status is updated by admin for now.</p>
    </div>
  )
}

function Prefs({ client, updatePrefs, mode }) {
  const prefs = client.prefs || {}
  const setPref = (key) => updatePrefs({ ...prefs, [key]: !prefs[key] })
  const Toggle = ({ k, label, desc }) => (
    <div className="flex items-center justify-between p-4 border-t first:border-t-0" style={{ borderColor: 'var(--line)' }}>
      <div><div className="font-medium text-sm">{label}</div><div className="text-xs pp-sub mt-0.5">{desc}</div></div>
      <button onClick={() => setPref(k)} aria-pressed={Boolean(prefs[k])} className="w-11 h-6 rounded-full relative transition-colors" style={{ background: prefs[k] ? 'var(--ok)' : '#CFCDC6' }}>
        <span className="absolute top-0.5 w-5 h-5 bg-white rounded-full transition-all" style={{ left: prefs[k] ? 22 : 2 }} />
      </button>
    </div>
  )
  return (
    <div>
      <SectionTitle>Prep preferences</SectionTitle>
      <div className="pp-card">
        <Toggle k="polybag" label="Polybag by default" desc="Bag every unit unless the SKU says otherwise" />
        <Toggle k="photos" label="Photo every check-in" desc="Carton photos on receipt, unit photos on damage" />
        <Toggle k="expiry" label="Check expiration dates" desc="Flag anything under Amazon's cutoff" />
        <Toggle k="autoApprove" label="Auto-approve shipments under 100 units" desc="Skip approval for small shipments" />
        <Toggle k="emailDigest" label="Daily email digest" desc="One summary email instead of per-event alerts" />
      </div>
      <div className="pp-card p-4 mt-4"><div className="text-xs font-semibold uppercase tracking-wider pp-sub">Account</div><div className="pp-mono text-sm mt-2">{client.name} · {client.account_code}</div><div className="text-sm pp-sub mt-1">Pilot account</div></div>
      {mode !== 'demo' && <ChangePassword adminId={!VIEW_AS && client.is_admin ? client.user_id : null} />}
    </div>
  )
}

// An email recovery link establishes a first-factor session. Keep the
// password change in this tab and upgrade that same session with TOTP.
async function verifyAdminReset(auth, userId, code) {
  const { data, error } = await auth.getUser()
  if (error || !userId || data?.user?.id !== userId) return 'Your session changed. Open a fresh reset link.'
  const level = await auth.mfa.getAuthenticatorAssuranceLevel()
  if (level.error || !level.data) return 'Could not check your login. Try again.'
  if (level.data.currentLevel === 'aal2') return null
  const factor = data.user.factors?.find(f => f.status === 'verified' && f.factor_type === 'totp')
  if (!factor) return 'Verify your authenticator in Keystone Receiving first.'
  if (!/^[0-9]{6}$/.test(code)) return 'Enter the six-digit Keystone Receiving code from your authenticator.'
  const challenge = await auth.mfa.challengeAndVerify({ factorId: factor.id, code })
  if (challenge.error) return 'Code not accepted. Try the next code from your authenticator.'
  const upgraded = await auth.mfa.getAuthenticatorAssuranceLevel()
  if (upgraded.error || upgraded.data?.currentLevel !== 'aal2') return 'Verification did not finish. Sign in and try again.'
  return null
}

function ChangePassword({ title = 'Change password', onDone, adminId } = {}) {
  const [code, setCode] = useState('')
  const [needsCode, setNeedsCode] = useState(Boolean(adminId))
  useEffect(() => {
    let active = true
    setNeedsCode(Boolean(adminId))
    if (adminId) {
      supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data, error }) => {
        if (active && !error && data?.currentLevel === 'aal2') setNeedsCode(false)
      }).catch(() => {})
    }
    return () => { active = false }
  }, [adminId])
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setMsg(null)
    if (busy) return
    if (adminId && (pw.length < 12 || !/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(pw))) {
      return setMsg({ ok: false, text: 'Use at least 12 characters including a symbol like ! or @.' })
    }
    if (pw.length < 8) return setMsg({ ok: false, text: 'Must be at least 8 characters.' })
    if (pw !== pw2) return setMsg({ ok: false, text: "Passwords don't match." })

    setBusy(true)
    try {
      if (adminId) {
        const issue = await verifyAdminReset(supabase.auth, adminId, code.trim())
        setCode('')
        if (issue) {
          setNeedsCode(true)
          return setMsg({ ok: false, text: issue })
        }
        setNeedsCode(false)
      }
      const { error } = await supabase.auth.updateUser({ password: pw })
      if (error) {
        if (adminId && /aal2/i.test(error.message)) {
          setNeedsCode(true)
          return setMsg({ ok: false, text: 'Enter a fresh authenticator code and try again.' })
        }
        return setMsg({ ok: false, text: error.message })
      }
    } catch {
      return setMsg({ ok: false, text: 'Could not confirm the change. Check your connection and try again.' })
    } finally {
      setBusy(false)
    }
    setPw(''); setPw2('')
    setMsg({ ok: true, text: 'Password updated.' })
    if (onDone) onDone()
  }

  return (
    <div className="pp-card p-4 mt-4">
      <div className="text-xs font-semibold uppercase tracking-wider pp-sub">{title}</div>
      <p className="text-sm pp-sub mt-2">{adminId ? 'Use at least 12 characters, including a symbol like ! or @.' : 'Update the password you use to sign in to this portal.'}</p>
      <form onSubmit={submit} className="space-y-3 mt-4 max-w-sm">
        <input className="pp-input" type="password" placeholder="New password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
        <input className="pp-input" type="password" placeholder="Confirm new password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />
        {adminId && needsCode && (
          <label className="block text-sm font-semibold">
            Keystone Receiving authenticator code
            <input className="pp-input mt-2" type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))} />
          </label>
        )}
        <button className="pp-btn pp-btn-accent px-4 py-2 text-sm" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
      </form>
      {msg && <div className="text-sm mt-3" style={{ color: msg.ok ? 'var(--ok)' : 'var(--bad)' }}>{msg.text}</div>}
    </div>
  )
}

function Toast({ message, onDismiss }) {
  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm text-white shadow-lg" style={{ background: 'var(--ink)' }}>
      <Check size={15} style={{ color: 'var(--ok)' }} /> {message}
      <button onClick={onDismiss} aria-label="Dismiss"><X size={14} className="opacity-60" /></button>
    </div>
  )
}
function Orders({ orders, photos, invoices, storage }) {
  const [q, setQ] = useState('')
  const [urls, setUrls] = useState({})
  const [shown, setShown] = useState(40)

  const photosByOrder = useMemo(() => {
    const m = {}
    for (const p of photos) (m[p.order_no] ||= []).push(p)
    return m
  }, [photos])

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^#/, '')
    if (!t) return orders
    return orders.filter(o => `${o.order_no} ${o.items || ''} ${o.box || ''} ${o.tracking || ''}`.toLowerCase().includes(t))
  }, [orders, q])
  const visible = filtered.slice(0, shown)

  // Photos live in a private bucket: sign URLs for the orders on screen (1 hour).
  useEffect(() => {
    const need = visible.flatMap(o => photosByOrder[o.order_no] || []).map(p => p.path).filter(p => !urls[p])
    if (!need.length) return
    supabase.storage.from('order-photos').createSignedUrls(need, 3600).then(({ data }) => {
      if (data) setUrls(u => ({ ...u, ...Object.fromEntries(data.filter(d => d.signedUrl).map(d => [d.path, d.signedUrl])) }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, photosByOrder])

  const now = new Date()
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const thisMonth = orders.filter(o => (o.packed_on || '').startsWith(monthKey))
  const feesMonth = thisMonth.reduce((s, o) => s + Number(o.fee || 0), 0)
  const invTotal = inv => (inv.invoice_lines || []).reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0)
  const paid = invoices.filter(i => i.status === 'paid').reduce((s, i) => s + invTotal(i), 0)
  const open = invoices.filter(i => i.status === 'open').reduce((s, i) => s + invTotal(i), 0)
  const storageMonthly = storage.reduce((s, l) => s + Number(l.pallet_positions || 0) * Number(l.rate || 0), 0)
  const positions = storage.reduce((s, l) => s + Number(l.pallet_positions || 0), 0)

  return (
    <div className="space-y-6">
      <div>
        <SectionTitle>Your account</SectionTitle>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Orders this month" value={thisMonth.length} sub={`${orders.length} shipped all-time`} />
          <Stat label="Fulfillment this month" value={formatMoney(feesMonth)} sub="pick & pack, est. · postage billed at cost" />
          <Stat label="Storage" value={storageMonthly ? `${formatMoney(storageMonthly)}/mo` : '—'} sub={positions ? `${positions} pallet position${positions === 1 ? '' : 's'}` : 'no storage charges'} />
          {invoices.length > 0
            ? <Stat label="Paid to date" value={formatMoney(paid)} sub={open ? `${formatMoney(open)} open` : 'nothing open'} accent={open > 0} />
            : <Stat label="Billing" value="Weekly" sub="invoiced through Stripe" />}
        </div>
      </div>

      <div>
        <SectionTitle right={
          <div className="relative w-56 max-w-[50vw]"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 pp-sub" />
            <input value={q} onChange={e => { setQ(e.target.value); setShown(40) }} placeholder="Order #, SKU, box…" className="pp-input w-full pl-8 pr-3 py-1.5 text-sm" /></div>
        }>Orders</SectionTitle>
        <div className="space-y-2">
          {visible.map(o => {
            const ps = photosByOrder[o.order_no] || []
            return (
              <div key={o.id} className="pp-card p-3 flex gap-3 items-start">
                <div className="flex gap-1.5 shrink-0">
                  {ps.length === 0 && <div className="w-16 h-16 rounded flex items-center justify-center text-[10px] pp-sub text-center" style={{ border: '1px dashed var(--line)' }}>no photo</div>}
                  {ps.slice(0, 2).map(p => urls[p.path]
                    ? <a key={p.id} href={urls[p.path]} target="_blank" rel="noreferrer"><img src={urls[p.path]} alt={`Order ${o.order_no} packed`} className="w-16 h-16 object-cover rounded" loading="lazy" /></a>
                    : <div key={p.id} className="w-16 h-16 rounded" style={{ background: 'var(--line)' }} />)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2 flex-wrap">
                    <span className="pp-mono font-bold">#{o.order_no.replace('+', ' + #')}</span>
                    <span className="text-xs pp-sub">{formatShortDate(o.packed_on + 'T12:00')} · {o.carrier}</span>
                  </div>
                  <div className="text-sm mt-0.5 break-words">{o.items}</div>
                  <div className="text-xs pp-sub mt-1 flex gap-3 flex-wrap">
                    <span>{o.box}</span><span>{o.scale_weight?.replace(';', ' lb ')} oz</span>
                    {o.tracking && <span className="pp-mono">{o.tracking}</span>}
                    {o.fee != null && <span className="pp-mono">fee {formatMoney(o.fee)}</span>}
                  </div>
                </div>
              </div>
            )
          })}
          {filtered.length === 0 && <div className="pp-card p-4 text-sm pp-sub">No orders match.</div>}
          {filtered.length > shown && <button onClick={() => setShown(n => n + 40)} className="pp-btn-ghost w-full py-2 text-sm">Show more ({filtered.length - shown} left)</button>}
        </div>
        <p className="text-xs pp-sub mt-3">Every box is photographed on the scale before it ships. Fees shown are estimates; your weekly invoice is the final amount.</p>
      </div>
    </div>
  )
}
