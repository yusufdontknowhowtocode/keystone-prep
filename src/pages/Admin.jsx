import React, { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Loader2, Plus, RefreshCw, Pencil, Check, X, Trash2, CreditCard, Link as LinkIcon, Eye, Camera } from 'lucide-react'
import { hasSupabaseConfig, supabase } from '../lib/supabase.js'
import { LoadingCard, ErrorCard } from '../components/PortalUI.jsx'
import PhotoUploader from '../components/PhotoUploader.jsx'
import AdminOverview from '../components/AdminOverview.jsx'
import GoalTracker from '../components/GoalTracker.jsx'
import MarketingTab from '../components/MarketingTab.jsx'
import StorageOverview from '../components/StorageTab.jsx'
import ClientBoard from '../components/ClientBoard.jsx'
import ManagerTab from '../components/ManagerTab.jsx'

/* ============================================================
   RATE SHEET — edit these numbers when pricing changes.
   Rates are only defaults; every line stays editable on the invoice.
   ============================================================ */
const RATE_PRESETS = [
  { label: 'Base prep — under 500/mo', description: 'Base prep (receive, inspect, FNSKU, box prep)', rate: 0.70 },
  { label: 'Base prep — 500–1,000/mo', description: 'Base prep (receive, inspect, FNSKU, box prep)', rate: 0.65 },
  { label: 'Base prep — 1,000–5,000/mo', description: 'Base prep (receive, inspect, FNSKU, box prep)', rate: 0.60 },
  { label: 'Base prep — 5,000+/mo', description: 'Base prep (receive, inspect, FNSKU, box prep)', rate: 0.55 },
  { label: 'Bundling (per unit bundled)', description: 'Bundling — multipack assembly', rate: 0.50 },
  { label: 'Polybagging', description: 'Polybagging', rate: 0.25 },
  { label: 'Bubble wrap', description: 'Bubble wrap', rate: 0.40 },
  { label: 'Storage (per pallet / month)', description: 'Storage — per pallet per month', rate: 25.00 },
  { label: 'DTC pick & pack (per order)', description: 'B2C pick & pack', rate: 2.90 },
  { label: 'DTC single item <1 lb, poly mailer', description: 'B2C pick & pack — single item under 1 lb (poly mailer)', rate: 2.50 },
  { label: 'DTC additional item', description: 'Additional item', rate: 0.50 },
  { label: 'B2B carton', description: 'B2B — per carton shipped', rate: 3.00 },
  { label: 'B2B broken case (per unit)', description: 'B2B — broken case, per unit', rate: 0.25 },
  { label: 'Return processed', description: 'Returns processed', rate: 2.50 },
  { label: 'Free trial credit', description: 'First 100 units free — new client promo', rate: -0.65 },
  { label: 'Custom line…', description: '', rate: 0 },
]

const blankInbound = { client_id: '', ref_code: '', carrier: '', tracking: '', source: '', expected_units: '', received_units: '', eta: '', status: 'in_transit' }
const blankOutbound = { client_id: '', ref_code: '', destination: '', units: '', boxes: '', weight_lb: '', est_cost: '', sku_list: '', tracking: '', ship_date: '', status: 'awaiting_approval' }
const blankDamage = { client_id: '', ref_code: '', sku: '', units: '', note: '', status: 'open' }
const blankSku = { client_id: '', sku: '', fnsku: '', name: '', prep_spec: 'FNSKU only', on_hand: 0, prepped: 0, shipped_lifetime: 0, damaged: 0 }
const blankActivity = { client_id: '', kind: 'note', message: '' }

const emptyRecords = { skus: [], inbound: [], outbound: [], invoices: [] }

const INBOUND_STATUSES = ['in_transit', 'receiving', 'received']
const OUTBOUND_STATUSES = ['staging', 'awaiting_approval', 'approved', 'shipped']

const SKU_COLUMNS = [
  { key: 'name', label: 'Product', type: 'text' },
  { key: 'sku', label: 'SKU', type: 'text', mono: true },
  { key: 'fnsku', label: 'FNSKU', type: 'text', mono: true },
  { key: 'prep_spec', label: 'Prep', type: 'text' },
  { key: 'on_hand', label: 'On hand', type: 'number' },
  { key: 'prepped', label: 'Prepped', type: 'number' },
  { key: 'damaged', label: 'Damaged', type: 'number' },
]

const INBOUND_COLUMNS = [
  { key: 'ref_code', label: 'Ref', type: 'text', mono: true },
  { key: 'carrier', label: 'Carrier', type: 'text' },
  { key: 'tracking', label: 'Tracking', type: 'text', mono: true },
  { key: 'expected_units', label: 'Expected', type: 'number' },
  { key: 'received_units', label: 'Received', type: 'number' },
  { key: 'status', label: 'Status', type: 'select', options: INBOUND_STATUSES },
  { key: 'eta', label: 'ETA', type: 'date' },
]

const OUTBOUND_COLUMNS = [
  { key: 'ref_code', label: 'Ref', type: 'text', mono: true },
  { key: 'destination', label: 'Destination', type: 'text' },
  { key: 'units', label: 'Units', type: 'number' },
  { key: 'boxes', label: 'Boxes', type: 'number' },
  { key: 'weight_lb', label: 'Weight lb', type: 'number' },
  { key: 'est_cost', label: 'Est cost', type: 'number' },
  { key: 'status', label: 'Status', type: 'select', options: OUTBOUND_STATUSES },
  { key: 'tracking', label: 'Tracking', type: 'text', mono: true },
  { key: 'ship_date', label: 'Shipped', type: 'date' },
]

export default function Admin() {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [clients, setClients] = useState([])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(hasSupabaseConfig)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [forms, setForms] = useState({ inbound: blankInbound, outbound: blankOutbound, damage: blankDamage, sku: blankSku, activity: blankActivity })

  const [viewClientId, setViewClientId] = useState('')
  const [records, setRecords] = useState(emptyRecords)
  const [recordsLoading, setRecordsLoading] = useState(false)

  const [tab, setTab] = useState(() => {
    try { const h = window.location.hash.slice(1); return ['manager', 'home', 'clients', 'storage', 'pipeline', 'marketing', 'goal', 'log'].includes(h) ? h : 'manager' } catch { return 'manager' }
  })
  const [clientTab, setClientTab] = useState('inventory')
  const [logForm, setLogForm] = useState('inbound')
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (!hasSupabaseConfig) { setLoading(false); return }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (session?.user?.id) loadAdmin()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id])

  useEffect(() => {
    if (viewClientId) {
      loadRecords(viewClientId)
      setForms(prev => Object.fromEntries(
        Object.entries(prev).map(([k, v]) => [k, { ...v, client_id: viewClientId }])
      ))
    }
    else setRecords(emptyRecords)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewClientId])

  async function login(e) {
    e.preventDefault()
    setBusy(true); setError('')
    const { error: loginError } = await supabase.auth.signInWithPassword({ email, password })
    if (loginError) setError(loginError.message)
    setBusy(false)
  }

  async function loadAdmin() {
    setLoading(true); setError('')
    try {
      const { data: me, error: meError } = await supabase.from('clients').select('*').eq('user_id', session.user.id).single()
      if (meError) throw meError
      setProfile(me)
      if (!me.is_admin) return
      const { data: rows, error: clientsError } = await supabase.from('clients').select('id,name,account_code,email,is_admin,created_at').order('created_at', { ascending: false })
      if (clientsError) throw clientsError
      setClients(rows || [])
      const defaultId = rows?.find(c => c.id !== me.id)?.id || rows?.[0]?.id || ''
      setForms(prev => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, client_id: v.client_id || defaultId }])))
      setViewClientId(prev => prev || defaultId)
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setLoading(false)
    }
  }

  async function loadRecords(clientId) {
    setRecordsLoading(true)
    try {
      const [skus, inbound, outbound, invoices] = await Promise.all([
        supabase.from('skus').select('*').eq('client_id', clientId).order('created_at', { ascending: false }),
        supabase.from('inbound_shipments').select('id,client_id,ref_code,status,carrier,tracking,received_at,photo_urls,received_units,expected_units,eta').eq('client_id', clientId).order('created_at', { ascending: false }),
        supabase.from('outbound_shipments').select('*').eq('client_id', clientId).order('created_at', { ascending: false }),
        supabase.from('invoices').select('*, invoice_lines(*)').eq('client_id', clientId).order('created_at', { ascending: false }),
      ])
      for (const r of [skus, inbound, outbound, invoices]) { if (r.error) throw r.error }
      setRecords({ skus: skus.data || [], inbound: inbound.data || [], outbound: outbound.data || [], invoices: invoices.data || [] })
    } catch (err) {
      setError(err.message || String(err))
      setRecords(emptyRecords)
    } finally {
      setRecordsLoading(false)
    }
  }

  async function insert(table, payload, resetKey, resetValue) {
    setBusy(true); setError(''); setNotice('')
    try {
      const cleaned = cleanPayload(payload)
      const { error: insertError } = await supabase.from(table).insert(cleaned)
      if (insertError) throw insertError
      setNotice(`Saved to ${table}.`)
      setForms(prev => ({ ...prev, [resetKey]: { ...resetValue, client_id: payload.client_id } }))
      if (payload.client_id && payload.client_id === viewClientId) loadRecords(viewClientId)
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setBusy(false)
    }
  }

  async function saveRow(table, row, patch) {
    setError(''); setNotice('')
    const changed = Object.keys(patch).filter(k => String(patch[k] ?? '') !== String(row[k] ?? ''))
    if (changed.length === 0) return true

    if (table === 'inbound_shipments' && patch.status === 'received' && !row.received_at) {
      patch.received_at = new Date().toISOString()
    }

    const { error: updateError } = await supabase.from(table).update(patch).eq('id', row.id)
    if (updateError) { setError(updateError.message); return false }

    const qtyKeys = ['on_hand', 'prepped', 'damaged', 'shipped_lifetime']
    const qtyChanges = changed.filter(k => qtyKeys.includes(k))
    if (table === 'skus' && qtyChanges.length > 0) {
      const detail = qtyChanges.map(k => `${k} ${row[k] ?? 0} → ${patch[k]}`).join(', ')
      await supabase.from('activity_log').insert({
        client_id: row.client_id,
        kind: 'note',
        message: `Inventory corrected on ${row.sku}: ${detail}`,
      })
    }

    setNotice('Row updated.')
    await loadRecords(viewClientId)
    return true
  }

  /* ---------- INVOICES ---------- */

  async function createInvoice({ ref_code, period, stripe_payment_link, lines }) {
    setError(''); setNotice('')
    const clean = lines
      .filter(l => l.description.trim() !== '' && l.qty !== '' && l.rate !== '')
      .map(l => ({ description: l.description.trim(), qty: Number(l.qty), rate: Number(l.rate) }))

    if (clean.length === 0) { setError('Add at least one line item with a description, quantity, and rate.'); return false }

    const { data: invoice, error: invError } = await supabase
      .from('invoices')
      .insert(cleanPayload({ client_id: viewClientId, ref_code, period, stripe_payment_link, status: 'open' }))
      .select()
      .single()
    if (invError) { setError(invError.message); return false }

    const { error: lineError } = await supabase
      .from('invoice_lines')
      .insert(clean.map(l => ({ ...l, invoice_id: invoice.id })))
    if (lineError) { setError(`Invoice created but lines failed: ${lineError.message}`); await loadRecords(viewClientId); return false }

    const total = clean.reduce((s, l) => s + l.qty * l.rate, 0)
    await supabase.from('activity_log').insert({
      client_id: viewClientId,
      kind: 'pay',
      message: `Invoice ${ref_code} issued — ${formatMoney(total)}`,
    })

    setNotice(`Invoice ${ref_code} created — ${formatMoney(total)}.`)
    await loadRecords(viewClientId)
    return true
  }

  async function markPaid(invoice, total) {
    setError(''); setNotice('')
    const { error: payError } = await supabase
      .from('invoices')
      .update({ status: 'paid', paid_at: new Date().toISOString() })
      .eq('id', invoice.id)
    if (payError) { setError(payError.message); return }
    await supabase.from('activity_log').insert({
      client_id: invoice.client_id,
      kind: 'pay',
      message: `Payment received for invoice ${invoice.ref_code} — ${formatMoney(total)}`,
    })
    setNotice('Marked paid.')
    await loadRecords(viewClientId)
  }

  async function attachLink(invoice, url) {
    setError(''); setNotice('')
    const { error: linkError } = await supabase.from('invoices').update({ stripe_payment_link: url || null }).eq('id', invoice.id)
    if (linkError) { setError(linkError.message); return }
    setNotice('Payment link saved.')
    await loadRecords(viewClientId)
  }

  if (!hasSupabaseConfig) return <AdminShell><ErrorCard message="Supabase env vars are not configured. Copy .env.example to .env.local first." /></AdminShell>
  if (loading) return <AdminShell><LoadingCard message="Loading admin…" /></AdminShell>
  if (!session) return <AdminLogin email={email} setEmail={setEmail} password={password} setPassword={setPassword} login={login} busy={busy} error={error} />
  if (profile && !profile.is_admin) return <AdminShell><ErrorCard message="This login is not marked as an admin in the clients table." /></AdminShell>

  const viewedClient = clients.find(c => c.id === viewClientId)

  const realClients = clients.filter(c => !c.is_admin)
  const go = (t) => { setTab(t); try { window.location.hash = t } catch {} }
  const openClient = (id, sub = 'inventory') => { setViewClientId(id); setClientTab(sub); go('clients') }

  return (
    <AdminShell onRefresh={() => { loadAdmin(); if (viewClientId) loadRecords(viewClientId); setRefreshKey(k => k + 1) }}>
      <TabBar
        tabs={[['manager', 'Manager'], ['home', 'Home'], ['clients', 'Clients'], ['storage', 'Storage'], ['pipeline', 'Pipeline'], ['marketing', 'Marketing'], ['goal', 'Goal'], ['log', '+ Log entry']]}
        value={tab}
        onChange={go}
      />

      {error && <ErrorCard message={error} />}
      {notice && <div className="pp-card p-3 text-sm" style={{ borderColor: 'var(--ok)', color: 'var(--ok)' }}>{notice}</div>}

      {tab === 'manager' && <ManagerTab key={'mgr' + refreshKey} />}

      {tab === 'home' && clients.length > 0 && (
        <AdminOverview key={'home' + refreshKey} view="home" clients={clients} onOpenClient={openClient} onGoPipeline={() => go('pipeline')} />
      )}

      {tab === 'pipeline' && (
        <AdminOverview key={'pipe' + refreshKey} view="pipeline" clients={clients} />
      )}

      {tab === 'storage' && <StorageOverview key={'stor' + refreshKey} clients={realClients} />}

      {tab === 'marketing' && <MarketingTab key={'mkt' + refreshKey} />}
      {tab === 'goal' && <GoalTracker key={'goal' + refreshKey} />}

      {/* ---------- CLIENTS ---------- */}
      {tab === 'clients' && (
        <section className="pp-card p-4 space-y-4">
          {!viewClientId && (
            <ClientBoard key={'board' + refreshKey} clients={realClients} selectedId={viewClientId} onSelect={id => { setViewClientId(id); try { window.scrollTo({ top: 0, behavior: 'smooth' }) } catch {} }} />
          )}

          {viewClientId && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <button onClick={() => setViewClientId('')} className="pp-btn-ghost px-2.5 py-1.5 text-sm flex items-center gap-1 shrink-0"><ArrowLeft size={14} /> All clients</button>
                  <div className="font-semibold truncate">{viewedClient?.name}</div>
                </div>
                <a href={`/portal?as=${viewClientId}`} target="_blank" rel="noreferrer" className="pp-btn-ghost px-3 py-1.5 text-sm flex items-center gap-1.5"><Eye size={14} /> View their portal</a>
              </div>
              <div className="flex items-end justify-between gap-3 flex-wrap border-b" style={{ borderColor: 'var(--line)' }}>
                <div className="flex gap-1">
                  {[
                    ['inventory', `Inventory (${records.skus.length})`],
                    ['inbound', `Inbound (${records.inbound.length})`],
                    ['outbound', `Outbound (${records.outbound.length})`],
                    ['invoices', `Invoices (${records.invoices.length})`],
                  ].map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setClientTab(k)}
                      className="px-3 py-2 text-sm -mb-px"
                      style={clientTab === k
                        ? { borderBottom: '2px solid var(--accent)', color: 'var(--ink)', fontWeight: 600 }
                        : { borderBottom: '2px solid transparent', color: 'var(--sub)' }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="text-xs pp-sub pb-2 pp-mono">{viewedClient?.account_code} · {viewedClient?.email}</div>
              </div>

              {recordsLoading && <div className="text-sm pp-sub flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>}

              {!recordsLoading && clientTab === 'inventory' && (
                records.skus.length === 0 ? <Empty text="No SKUs yet." action="Add SKU" onAction={() => { setLogForm('sku'); go('log') }} /> : (
                  <>
                    <EditableTable columns={SKU_COLUMNS} rows={records.skus} onSave={(row, patch) => saveRow('skus', row, patch)} />
                    <div className="text-xs pp-sub">Total on hand: <span className="pp-mono">{records.skus.reduce((n, s) => n + Number(s.on_hand || 0), 0)}</span> across {records.skus.length} SKUs</div>
                  </>
                )
              )}

              {!recordsLoading && clientTab === 'inbound' && (
                records.inbound.length === 0 ? <Empty text="No inbound shipments yet." action="Log inbound" onAction={() => { setLogForm('inbound'); go('log') }} /> : (
                  <>
                    <EditableTable
                      columns={INBOUND_COLUMNS}
                      rows={records.inbound}
                      onSave={(row, patch) => saveRow('inbound_shipments', row, patch)}
                      flagRow={r => r.received_units != null && r.expected_units != null && Number(r.received_units) !== Number(r.expected_units)}
                      flagLabel="count mismatch"
                    />
                    <details className="text-sm">
                      <summary className="cursor-pointer pp-sub">Photos</summary>
                      <div className="mt-3 space-y-2">
                        {records.inbound.map(row => (
                          <div key={row.id} className="flex items-center gap-3">
                            <span className="pp-mono pp-sub" style={{ minWidth: 90 }}>{row.ref_code || '—'}</span>
                            <PhotoUploader table="inbound_shipments" row={row} onSaved={() => loadRecords(viewClientId)} />
                          </div>
                        ))}
                      </div>
                    </details>
                  </>
                )
              )}

              {!recordsLoading && clientTab === 'outbound' && (
                records.outbound.length === 0 ? <Empty text="No outbound shipments yet." action="Stage outbound" onAction={() => { setLogForm('outbound'); go('log') }} /> : (
                  <EditableTable columns={OUTBOUND_COLUMNS} rows={records.outbound} onSave={(row, patch) => saveRow('outbound_shipments', row, patch)} />
                )
              )}

              {!recordsLoading && clientTab === 'invoices' && (
                <div className="space-y-5">
                  <InvoiceList invoices={records.invoices} loading={recordsLoading} onMarkPaid={markPaid} onAttachLink={attachLink} />
                  <details>
                    <summary className="cursor-pointer pp-btn pp-btn-accent px-3 py-2 text-sm inline-flex items-center gap-1"><Plus size={14} /> New invoice</summary>
                    <div className="mt-4">
                      <InvoiceBuilder
                        key={viewClientId + ':' + records.invoices.length}
                        existingCount={records.invoices.length}
                        clientCode={viewedClient?.account_code}
                        onCreate={createInvoice}
                      />
                    </div>
                  </details>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ---------- LOG ENTRY ---------- */}
      {tab === 'log' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[['inbound', 'Inbound'], ['outbound', 'Outbound'], ['sku', 'New SKU'], ['damage', 'Damage'], ['activity', 'Note']].map(([k, label]) => (
              <button
                key={k}
                onClick={() => setLogForm(k)}
                className="px-3 py-1.5 text-sm rounded-full"
                style={logForm === k
                  ? { background: 'var(--accent)', color: '#fff', fontWeight: 600 }
                  : { border: '1px solid var(--line)', color: 'var(--ink)' }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="max-w-xl">
            {logForm === 'sku' && (
              <FormCard title="Add SKU" onSubmit={() => insert('skus', normalizeSku(forms.sku), 'sku', blankSku)} busy={busy}>
                <ClientSelect value={forms.sku.client_id} clients={realClients} onChange={v => update('sku', 'client_id', v)} />
                <Input label="SKU" value={forms.sku.sku} onChange={v => update('sku', 'sku', v)} />
                <Input label="FNSKU" value={forms.sku.fnsku} onChange={v => update('sku', 'fnsku', v)} />
                <Input label="Product name" value={forms.sku.name} onChange={v => update('sku', 'name', v)} />
                <Input label="Prep spec" value={forms.sku.prep_spec} onChange={v => update('sku', 'prep_spec', v)} />
                <Input label="On hand" type="number" value={forms.sku.on_hand} onChange={v => update('sku', 'on_hand', v)} />
              </FormCard>
            )}

            {logForm === 'inbound' && (
              <FormCard title="Log inbound" onSubmit={() => insert('inbound_shipments', normalizeInbound(forms.inbound), 'inbound', blankInbound)} busy={busy}>
                <ClientSelect value={forms.inbound.client_id} clients={realClients} onChange={v => update('inbound', 'client_id', v)} />
                <Input label="Ref code" value={forms.inbound.ref_code} placeholder="IN-0001" onChange={v => update('inbound', 'ref_code', v)} />
                <Input label="Carrier" value={forms.inbound.carrier} onChange={v => update('inbound', 'carrier', v)} />
                <Input label="Tracking" value={forms.inbound.tracking} onChange={v => update('inbound', 'tracking', v)} />
                <Input label="Source" value={forms.inbound.source} onChange={v => update('inbound', 'source', v)} />
                <Input label="Expected units" type="number" value={forms.inbound.expected_units} onChange={v => update('inbound', 'expected_units', v)} />
                <Input label="Received units (count twice)" type="number" value={forms.inbound.received_units} onChange={v => update('inbound', 'received_units', v)} />
                <CountCheck expected={forms.inbound.expected_units} received={forms.inbound.received_units} />
                <label className="block text-sm">
                  <span className="font-semibold">Status</span>
                  <select className="pp-input mt-1" value={forms.inbound.status} onChange={e => update('inbound', 'status', e.target.value)}>
                    {INBOUND_STATUSES.map(s => <option key={s} value={s}>{labelize(s)}</option>)}
                  </select>
                </label>
                <Input label="ETA" type="date" value={forms.inbound.eta} onChange={v => update('inbound', 'eta', v)} />
              </FormCard>
            )}

            {logForm === 'outbound' && (
              <FormCard title="Stage outbound" onSubmit={() => insert('outbound_shipments', normalizeOutbound(forms.outbound), 'outbound', blankOutbound)} busy={busy}>
                <ClientSelect value={forms.outbound.client_id} clients={realClients} onChange={v => update('outbound', 'client_id', v)} />
                <Input label="Ref code" value={forms.outbound.ref_code} placeholder="OUT-0001" onChange={v => update('outbound', 'ref_code', v)} />
                <Input label="Destination" value={forms.outbound.destination} placeholder="Amazon FBA — ABE8" onChange={v => update('outbound', 'destination', v)} />
                <Input label="Units" type="number" value={forms.outbound.units} onChange={v => update('outbound', 'units', v)} />
                <Input label="Boxes" type="number" value={forms.outbound.boxes} onChange={v => update('outbound', 'boxes', v)} />
                <Input label="Weight lb" type="number" value={forms.outbound.weight_lb} onChange={v => update('outbound', 'weight_lb', v)} />
                <Input label="Estimated cost" type="number" value={forms.outbound.est_cost} onChange={v => update('outbound', 'est_cost', v)} />
                <Input label="Tracking" value={forms.outbound.tracking} onChange={v => update('outbound', 'tracking', v)} />
                <Input label="Ship date" type="date" value={forms.outbound.ship_date} onChange={v => update('outbound', 'ship_date', v)} />
                <Input label="SKU list comma-separated" value={forms.outbound.sku_list} onChange={v => update('outbound', 'sku_list', v)} />
              </FormCard>
            )}

            {logForm === 'damage' && (
              <FormCard title="Open damage report" onSubmit={() => insert('damage_reports', normalizeDamage(forms.damage), 'damage', blankDamage)} busy={busy}>
                <ClientSelect value={forms.damage.client_id} clients={realClients} onChange={v => update('damage', 'client_id', v)} />
                <Input label="Ref code" value={forms.damage.ref_code} placeholder="DMG-0001" onChange={v => update('damage', 'ref_code', v)} />
                <Input label="SKU" value={forms.damage.sku} onChange={v => update('damage', 'sku', v)} />
                <Input label="Units" type="number" value={forms.damage.units} onChange={v => update('damage', 'units', v)} />
                <TextArea label="Note" value={forms.damage.note} onChange={v => update('damage', 'note', v)} />
              </FormCard>
            )}

            {logForm === 'activity' && (
              <FormCard title="Add activity note" onSubmit={() => insert('activity_log', forms.activity, 'activity', blankActivity)} busy={busy}>
                <ClientSelect value={forms.activity.client_id} clients={realClients} onChange={v => update('activity', 'client_id', v)} />
                <select className="pp-input" value={forms.activity.kind} onChange={e => update('activity', 'kind', e.target.value)}>
                  <option value="note">Note</option><option value="in">Inbound</option><option value="out">Outbound</option><option value="issue">Issue</option><option value="pay">Payment</option>
                </select>
                <TextArea label="Message" value={forms.activity.message} onChange={v => update('activity', 'message', v)} />
              </FormCard>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  )

  function update(section, key, value) {
    setForms(prev => ({ ...prev, [section]: { ...prev[section], [key]: value } }))
  }
}

/* ============================================================
   INVOICE BUILDER
   ============================================================ */
function InvoiceBuilder({ existingCount, clientCode, onCreate }) {
  const suggestedRef = `INV-${String(existingCount + 1).padStart(4, '0')}`
  const thisMonth = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const [refCode, setRefCode] = useState(suggestedRef)
  const [period, setPeriod] = useState(thisMonth)
  const [link, setLink] = useState('')
  const [lines, setLines] = useState([newLine()])
  const [saving, setSaving] = useState(false)

  function newLine() { return { key: Math.random().toString(36).slice(2), preset: '', description: '', qty: '', rate: '' } }

  const total = useMemo(
    () => lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0),
    [lines]
  )

  function setLine(key, patch) {
    setLines(prev => prev.map(l => l.key === key ? { ...l, ...patch } : l))
  }

  function applyPreset(key, label) {
    const preset = RATE_PRESETS.find(p => p.label === label)
    if (!preset) return setLine(key, { preset: label })
    setLine(key, { preset: label, description: preset.description, rate: preset.rate === 0 ? '' : preset.rate })
  }

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    const ok = await onCreate({ ref_code: refCode, period, stripe_payment_link: link, lines })
    setSaving(false)
    if (ok) { setLines([newLine()]); setLink('') }
  }

  return (
    <form onSubmit={submit} className="pp-card p-4 space-y-3" style={{ borderColor: 'var(--accent)' }}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h3 className="pp-display text-2xl font-bold uppercase">New invoice</h3>
        <div className="text-right">
          <div className="pp-display text-3xl font-bold">{formatMoney(total)}</div>
          <div className="text-xs pp-sub uppercase tracking-wide">running total</div>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <Input label="Ref code" value={refCode} onChange={setRefCode} placeholder="INV-0001" />
        <Input label="Period" value={period} onChange={setPeriod} placeholder="August 2026" />
      </div>

      <div className="space-y-2">
        <div className="text-sm font-semibold">Line items</div>
        {lines.map(l => (
          <div key={l.key} className="grid gap-2 items-end" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1.6fr) 90px 100px 110px 36px' }}>
            <select className="pp-input py-1.5 text-sm" value={l.preset} onChange={e => applyPreset(l.key, e.target.value)}>
              <option value="">Preset…</option>
              {RATE_PRESETS.map(p => <option key={p.label} value={p.label}>{p.label}</option>)}
            </select>
            <input className="pp-input py-1.5 text-sm" placeholder="Description" value={l.description} onChange={e => setLine(l.key, { description: e.target.value })} />
            <input className="pp-input py-1.5 text-sm" type="number" step="any" placeholder="Qty" value={l.qty} onChange={e => setLine(l.key, { qty: e.target.value })} />
            <input className="pp-input py-1.5 text-sm" type="number" step="0.01" placeholder="Rate" value={l.rate} onChange={e => setLine(l.key, { rate: e.target.value })} />
            <div className="pp-mono text-sm text-right pr-1">{formatMoney((Number(l.qty) || 0) * (Number(l.rate) || 0))}</div>
            <button type="button" onClick={() => setLines(prev => prev.length > 1 ? prev.filter(x => x.key !== l.key) : prev)} className="pp-btn-ghost px-2 py-1.5" title="Remove line"><Trash2 size={14} /></button>
          </div>
        ))}
        <button type="button" onClick={() => setLines(prev => [...prev, newLine()])} className="pp-btn-ghost px-3 py-1.5 text-sm flex items-center gap-1"><Plus size={14} /> Add line</button>
      </div>

      <Input label="Stripe Payment Link (optional — can add later)" value={link} onChange={setLink} placeholder="https://buy.stripe.com/…" />

      <button className="pp-btn pp-btn-accent px-4 py-2 text-sm flex items-center gap-1.5" disabled={saving}>
        {saving ? <Loader2 size={15} className="animate-spin" /> : <CreditCard size={15} />} Create invoice — {formatMoney(total)}
      </button>
      <p className="text-xs pp-sub">
        Create the Payment Link in the Stripe dashboard for this exact amount, then paste it here or attach it below. The client sees a live Pay button in their portal.
      </p>
    </form>
  )
}

function InvoiceList({ invoices, loading, onMarkPaid, onAttachLink }) {
  if (loading) return <div className="text-sm pp-sub">Loading…</div>
  if (invoices.length === 0) return <div className="text-sm pp-sub">No invoices for this client yet.</div>

  return (
    <div className="space-y-3">
      {invoices.map(inv => <InvoiceCard key={inv.id} invoice={inv} onMarkPaid={onMarkPaid} onAttachLink={onAttachLink} />)}
    </div>
  )
}

function InvoiceCard({ invoice, onMarkPaid, onAttachLink }) {
  const [editingLink, setEditingLink] = useState(false)
  const [draftLink, setDraftLink] = useState(invoice.stripe_payment_link || '')
  const lines = invoice.invoice_lines || []
  const total = lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0)

  return (
    <div className="pp-card p-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <span className="pp-mono font-semibold">{invoice.ref_code}</span>
          <span className="pp-mono text-xs px-2 py-0.5 rounded-full border" style={{ borderColor: invoice.status === 'paid' ? 'var(--ok)' : 'var(--accent)', color: invoice.status === 'paid' ? 'var(--ok)' : 'var(--accent)' }}>
            {invoice.status === 'paid' ? 'Paid' : 'Open'}
          </span>
          <span className="text-sm pp-sub">{invoice.period}</span>
        </div>
        <div className="pp-display text-2xl font-bold">{formatMoney(total)}</div>
      </div>

      <table className="w-full mt-3 text-sm">
        <tbody>
          {lines.map(l => (
            <tr key={l.id} className="border-t" style={{ borderColor: 'var(--line)' }}>
              <td className="py-1.5">{l.description}</td>
              <td className="py-1.5 pp-mono text-right pp-sub">{Number(l.qty).toLocaleString()} × {formatMoney(l.rate)}</td>
              <td className="py-1.5 pp-mono text-right w-24">{formatMoney(Number(l.qty) * Number(l.rate))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-center gap-2 mt-3 flex-wrap">
        {editingLink ? (
          <>
            <input className="pp-input py-1.5 text-sm flex-1 min-w-48" placeholder="https://buy.stripe.com/…" value={draftLink} onChange={e => setDraftLink(e.target.value)} />
            <button onClick={async () => { await onAttachLink(invoice, draftLink); setEditingLink(false) }} className="pp-btn pp-btn-accent px-3 py-1.5 text-sm flex items-center gap-1"><Check size={14} /> Save</button>
            <button onClick={() => { setDraftLink(invoice.stripe_payment_link || ''); setEditingLink(false) }} className="pp-btn-ghost px-3 py-1.5 text-sm"><X size={14} /></button>
          </>
        ) : (
          <>
            <button onClick={() => setEditingLink(true)} className="pp-btn-ghost px-3 py-1.5 text-sm flex items-center gap-1">
              <LinkIcon size={14} /> {invoice.stripe_payment_link ? 'Edit payment link' : 'Attach payment link'}
            </button>
            {invoice.stripe_payment_link && <a href={invoice.stripe_payment_link} target="_blank" rel="noreferrer" className="text-xs pp-sub underline truncate max-w-64">{invoice.stripe_payment_link}</a>}
            {invoice.status !== 'paid' && (
              <button onClick={() => onMarkPaid(invoice, total)} className="pp-btn px-3 py-1.5 text-sm flex items-center gap-1 ml-auto"><Check size={14} /> Mark paid</button>
            )}
          </>
        )}
      </div>

      {!invoice.stripe_payment_link && invoice.status !== 'paid' && (
        <p className="text-xs mt-2" style={{ color: 'var(--warn)' }}>No payment link attached — the client's Pay button won't work yet.</p>
      )}
    </div>
  )
}

/* ============================================================
   EDITABLE TABLE
   ============================================================ */
function EditableTable({ columns, rows, onSave, flagRow, flagLabel }) {
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState({})
  const [saving, setSaving] = useState(false)

  function startEdit(row) {
    const next = {}
    for (const col of columns) next[col.key] = row[col.key] ?? ''
    setDraft(next)
    setEditingId(row.id)
  }

  function cancel() {
    setEditingId(null)
    setDraft({})
  }

  async function commit(row) {
    setSaving(true)
    const patch = {}
    for (const col of columns) {
      const raw = draft[col.key]
      patch[col.key] = col.type === 'number'
        ? (raw === '' || raw == null ? null : Number(raw))
        : (raw === '' ? null : raw)
    }
    const ok = await onSave(row, patch)
    setSaving(false)
    if (ok) cancel()
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left pp-sub">
            {columns.map(c => <th key={c.key} className="py-2 pr-4 whitespace-nowrap">{c.label}</th>)}
            <th className="py-2 w-20"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            const editing = editingId === row.id
            const flagged = flagRow ? flagRow(row) : false
            return (
              <tr key={row.id} className="border-t align-middle" style={{ borderColor: 'var(--line)' }}>
                {columns.map(col => (
                  <td key={col.key} className={`py-2 pr-4 whitespace-nowrap ${col.mono && !editing ? 'pp-mono' : ''}`}>
                    {editing
                      ? <CellInput col={col} value={draft[col.key]} onChange={v => setDraft(d => ({ ...d, [col.key]: v }))} />
                      : <CellValue col={col} row={row} flagged={flagged} flagLabel={flagLabel} />}
                  </td>
                ))}
                <td className="py-2">
                  {editing ? (
                    <div className="flex items-center gap-1">
                      <button onClick={() => commit(row)} disabled={saving} className="pp-btn pp-btn-accent px-2 py-1 text-xs flex items-center gap-1" title="Save">
                        {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                      </button>
                      <button onClick={cancel} disabled={saving} className="pp-btn-ghost px-2 py-1 text-xs" title="Cancel"><X size={13} /></button>
                    </div>
                  ) : (
                    <button onClick={() => startEdit(row)} className="pp-btn-ghost px-2 py-1 text-xs flex items-center gap-1" title="Edit row"><Pencil size={13} /></button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function CellValue({ col, row, flagged, flagLabel }) {
  const raw = row[col.key]
  if (col.type === 'select') return <StatusPill value={raw} />

  const isMismatchCell = flagged && (col.key === 'received_units' || col.key === 'expected_units')
  const display = raw === null || raw === undefined || raw === '' ? '—' : String(raw)

  return (
    <span style={isMismatchCell ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>
      {display}
      {flagged && col.key === 'received_units' && flagLabel && (
        <span className="text-xs ml-1.5 pp-sub">({flagLabel})</span>
      )}
    </span>
  )
}

function CellInput({ col, value, onChange }) {
  if (col.type === 'select') {
    return (
      <select className="pp-input py-1 text-sm" value={value || ''} onChange={e => onChange(e.target.value)}>
        {col.options.map(o => <option key={o} value={o}>{labelize(o)}</option>)}
      </select>
    )
  }
  return (
    <input
      className="pp-input py-1 text-sm"
      style={{ minWidth: col.type === 'number' ? 80 : 130 }}
      type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
      value={value ?? ''}
      onChange={e => onChange(e.target.value)}
    />
  )
}

function StatusPill({ value }) {
  const tone = {
    received: 'var(--ok)', shipped: 'var(--ok)', approved: 'var(--ok)',
    receiving: 'var(--accent)', awaiting_approval: 'var(--accent)',
    in_transit: 'var(--warn)', staging: 'var(--sub)',
  }[value] || 'var(--sub)'
  return <span className="pp-mono text-xs px-2 py-0.5 rounded-full border" style={{ borderColor: tone, color: tone }}>{labelize(value)}</span>
}

function CountCheck({ expected, received }) {
  if (expected === '' || received === '' || expected == null || received == null) return null
  const e = Number(expected), r = Number(received)
  if (Number.isNaN(e) || Number.isNaN(r)) return null
  if (e === r) return <div className="text-xs" style={{ color: 'var(--ok)' }}>✓ Counts match.</div>
  const diff = r - e
  return (
    <div className="text-xs" style={{ color: 'var(--bad)' }}>
      Discrepancy: {diff > 0 ? `+${diff} over` : `${Math.abs(diff)} short`}. Recount before saving, then note it in the activity log.
    </div>
  )
}

function labelize(v) {
  return String(v || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
}

function formatMoney(n) {
  const value = Number(n || 0)
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

function TabBar({ tabs, value, onChange }) {
  return (
    <nav className="flex gap-1 p-1 rounded-lg overflow-x-auto" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
      {tabs.map(([k, label]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          className="flex-1 px-4 py-2 text-sm rounded-md whitespace-nowrap"
          style={value === k
            ? { background: 'var(--accent)', color: '#fff', fontWeight: 600 }
            : { color: 'var(--sub)' }}
        >
          {label}
        </button>
      ))}
    </nav>
  )
}

function Empty({ text, action, onAction }) {
  return (
    <div className="text-sm pp-sub flex items-center gap-3">
      {text}
      {action && <button onClick={onAction} className="pp-btn-ghost px-3 py-1.5 text-sm flex items-center gap-1"><Plus size={14} /> {action}</button>}
    </div>
  )
}

function AdminShell({ children, onRefresh }) {
  return (
    <div className="pp-root admin-dark min-h-screen">
      <header className="border-b-2" style={{ borderColor: 'var(--ink)', background: 'var(--card)' }}>
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between gap-4">
          <div><a href="/" className="text-xs pp-sub font-semibold uppercase tracking-widest hover:underline flex items-center gap-1"><ArrowLeft size={14}/> Back to site</a><h1 className="pp-display text-3xl font-bold uppercase">Keystone Admin</h1></div>
          <div className="flex items-center gap-2">
          <a href="/pack" className="pp-btn-accent px-3 py-2 text-sm flex items-center gap-1"><Camera size={14}/> Pack camera</a>
          {onRefresh && <button onClick={onRefresh} className="pp-btn-ghost px-3 py-2 text-sm flex items-center gap-1"><RefreshCw size={14}/> Refresh</button>}
          </div>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 py-6 space-y-4">{children}</main>
    </div>
  )
}

function AdminLogin({ email, setEmail, password, setPassword, login, busy, error }) {
  return (
    <AdminShell>
      <form onSubmit={login} className="pp-card p-6 max-w-md mx-auto space-y-3">
        <h2 className="pp-display text-3xl font-bold uppercase">Admin login</h2>
        {error && <ErrorCard message={error} />}
        <input className="pp-input" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
        <input className="pp-input" type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} />
        <button className="pp-btn pp-btn-accent w-full py-3 flex items-center justify-center gap-2" disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Log in</button>
      </form>
    </AdminShell>
  )
}

function FormCard({ title, children, onSubmit, busy }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit() }} className="pp-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-3"><h2 className="pp-display text-2xl font-bold uppercase">{title}</h2><button className="pp-btn pp-btn-accent px-3 py-2 text-sm flex items-center gap-1" disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} Save</button></div>
      {children}
    </form>
  )
}

function ClientSelect({ value, clients, onChange }) {
  return <select className="pp-input" value={value} onChange={e => onChange(e.target.value)} required><option value="">Select client</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name} · {c.account_code}</option>)}</select>
}
function Input({ label, value, onChange, type = 'text', placeholder = '' }) {
  return <label className="block text-sm"><span className="font-semibold">{label}</span><input className="pp-input mt-1" type={type} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} /></label>
}
function TextArea({ label, value, onChange }) {
  return <label className="block text-sm"><span className="font-semibold">{label}</span><textarea className="pp-input mt-1 min-h-24" value={value} onChange={e => onChange(e.target.value)} /></label>
}

function cleanPayload(payload) {
  const out = {}
  for (const [k, v] of Object.entries(payload)) {
    if (v === '') continue
    out[k] = v
  }
  return out
}
function normalizeSku(v) { return { ...v, on_hand: Number(v.on_hand || 0), prepped: Number(v.prepped || 0), shipped_lifetime: Number(v.shipped_lifetime || 0), damaged: Number(v.damaged || 0) } }
function normalizeInbound(v) {
  const out = { ...v, expected_units: numOrNull(v.expected_units), received_units: numOrNull(v.received_units) }
  if (out.status === 'received' && out.received_units != null) out.received_at = new Date().toISOString()
  return out
}
function normalizeOutbound(v) { return { ...v, units: numOrNull(v.units), boxes: numOrNull(v.boxes), weight_lb: numOrNull(v.weight_lb), est_cost: numOrNull(v.est_cost), sku_list: String(v.sku_list || '').split(',').map(s => s.trim()).filter(Boolean) } }
function normalizeDamage(v) { return { ...v, units: numOrNull(v.units), photo_urls: [] } }
function numOrNull(v) { return v === '' || v == null ? null : Number(v) }