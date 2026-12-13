import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Check, X, Send, ChevronDown, ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase.js'

/* Manager page, kept simple on purpose:
     1. Needs you now   the few things that are yours today
     2. Agents          one small card each: is it running, what it last did
     3. Log             one feed of what happened, newest first
     4. Ask             one box to ask the manager
   Reads the admin-only tables the worker writes. Nothing here sends or pays. */

const AGENTS = {
  record_keeper: { label: 'Record keeper', every: 10, does: 'reads email, answers or drafts, tracks every lead, nudges once' },
  sent_check: { label: 'Sent check', every: 15, does: 'catches a sent email with a note left in it' },
  manager: { label: 'Manager', every: null, does: 'answers your questions below' },
  heartbeat: { label: 'Heartbeat', every: 30, does: 'checks the worker is alive' },
}
const agentLabel = a => AGENTS[a]?.label || a

const mins = ts => (ts ? Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)) : null)
function ago(ts) {
  const m = mins(ts)
  if (m === null) return 'never'
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  if (m < 1440) return `${Math.round(m / 60)}h ago`
  return `${Math.round(m / 1440)}d ago`
}
const clock = ts => new Date(ts).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
function localDay(date) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}
const dayName = d => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

export default function ManagerTab() {
  const [items, setItems] = useState([])
  const [runs, setRuns] = useState([])
  const [emails, setEmails] = useState([])
  const [questions, setQuestions] = useState([])
  const [recent, setRecent] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])

  async function load() {
    const since = new Date(Date.now() - 2 * 86400000).toISOString()
    const [a, b, c, d, e] = await Promise.all([
      supabase.from('open_items').select('*').in('status', ['open', 'waiting']).order('priority').order('due_date', { nullsFirst: false }),
      supabase.from('agent_runs').select('id,agent,status,summary,started_at,items_written').gte('started_at', since).order('started_at', { ascending: false }).limit(500),
      supabase.from('email_log').select('*').neq('category', 'noise').gte('created_at', since).order('created_at', { ascending: false }).limit(30),
      supabase.from('manager_questions').select('*').order('asked_at', { ascending: false }).limit(6),
      supabase.from('open_items').select('id,title,party,source,status,closed_by,closed_at,created_at').or(`created_at.gte.${since},closed_at.gte.${since}`).limit(200),
    ])
    const err = a.error || b.error || c.error || d.error || e.error
    if (err) setError(err.message)
    else {
      setError('')
      setItems(a.data || []); setRuns(b.data || []); setEmails(c.data || []); setQuestions(d.data || []); setRecent(e.data || [])
    }
    setLoading(false)
  }

  async function closeItem(item, status) {
    setItems(list => list.filter(i => i.id !== item.id))
    const now = new Date().toISOString()
    const { error: err } = await supabase.from('open_items').update({ status, closed_at: now, updated_at: now, closed_by: 'yusuf' }).eq('id', item.id)
    if (err) setError(err.message)
    load()
  }

  async function reopen(id) {
    const { error: err } = await supabase.from('open_items').update({ status: 'open', closed_at: null, closed_by: null, updated_at: new Date().toISOString() }).eq('id', id)
    if (err) setError(err.message)
    load()
  }

  // Yours, urgent, and either undated, due today or overdue. Later days fold away.
  const { now, later, other } = useMemo(() => {
    const today = localDay(new Date())
    const mine = items.filter(i => i.status === 'open' && i.owner === 'yusuf' && i.priority === 1)
    const byDay = {}
    const nowList = []
    for (const i of mine) {
      if (!i.due_date || i.due_date <= today) nowList.push(i)
      else (byDay[i.due_date] ||= []).push(i)
    }
    return {
      now: nowList,
      later: Object.entries(byDay).sort(([x], [y]) => (x < y ? -1 : 1)),
      other: items.filter(i => !mine.includes(i)),
    }
  }, [items])

  const log = useMemo(() => buildLog(runs, emails, recent, questions), [runs, emails, recent, questions])

  if (loading) return <div className="text-sm pp-sub flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>

  return (
    <div className="space-y-4">
      {error && <div className="text-sm" style={{ color: 'var(--bad)' }}>{error}</div>}

      <AskBox questions={questions} onAsked={load} />

      <section className="pp-card p-4">
        <Heading>Needs you now · {now.length}</Heading>
        {now.length === 0 && <div className="text-sm pp-sub">Nothing right now.</div>}
        {now.map(i => <ItemRow key={i.id} item={i} onClose={closeItem} />)}
        {later.map(([day, list]) => (
          <Fold key={day} title={`${dayName(day)} · ${list.length}`}>
            {list.map(i => <ItemRow key={i.id} item={i} onClose={closeItem} />)}
          </Fold>
        ))}
        <Fold title={`Everything else open · ${other.length}`}>
          {other.map(i => <ItemRow key={i.id} item={i} onClose={closeItem} showState />)}
        </Fold>
      </section>

      <section className="pp-card p-4">
        <Heading>Agents</Heading>
        <AutoSendSwitch />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {Object.keys(AGENTS).map(name => <AgentCard key={name} name={name} runs={runs.filter(r => r.agent === name)} />)}
        </div>
      </section>

      <section className="pp-card p-4">
        <Heading>Log</Heading>
        {log.length === 0 && <div className="text-sm pp-sub">Nothing has happened yet.</div>}
        {log.map(l => (
          <div key={l.key} className="flex items-baseline gap-2 py-1 text-sm">
            <span className="pp-mono text-xs pp-sub shrink-0" style={{ width: 92 }}>{clock(l.at)}</span>
            <span className="text-xs shrink-0" style={{ width: 96, color: l.bad ? 'var(--bad)' : 'var(--sub)' }}>{l.who}</span>
            <span className="min-w-0 flex-1" style={l.bad ? { color: 'var(--bad)' } : undefined}>{l.text}</span>
            {l.reopenId && <button onClick={() => reopen(l.reopenId)} className="pp-btn-ghost px-2 py-0.5 text-xs shrink-0">Reopen</button>}
          </div>
        ))}
      </section>

    </div>
  )
}

/* One feed from four tables. Routine runs that found nothing are left out. */
function buildLog(runs, emails, recent, questions) {
  const out = []
  for (const r of runs) {
    if (r.status === 'failed') out.push({ key: 'r' + r.id, at: r.started_at, who: agentLabel(r.agent), text: `failed: ${r.summary || 'no detail'}`, bad: true })
  }
  for (const e of emails) {
    out.push({
      key: 'e' + e.id, at: e.created_at, who: agentLabel('record_keeper'),
      text: e.event === 'auto_reply' || e.event === 'auto_nudge'
        ? `emailed ${e.party || e.from_addr} on its own: ${(e.summary || e.subject).replace('Automatic reply sent: ', '')}`
        : e.direction === 'out'
        ? `saw you email ${e.party || e.from_addr}: ${e.summary || e.subject}`
        : `read email from ${e.party || e.from_addr}: ${e.summary || e.subject}${e.draft_created ? ' Draft saved in Gmail.' : ''}`,
    })
  }
  for (const i of recent) {
    if (i.source === 'email' || i.source === 'sent_check') {
      out.push({ key: 'n' + i.id, at: i.created_at, who: agentLabel(i.source === 'sent_check' ? 'sent_check' : 'record_keeper'), text: `added: ${i.title}`, bad: i.source === 'sent_check' })
    }
    if (i.closed_at && i.closed_by === 'record_keeper') out.push({ key: 'c' + i.id, at: i.closed_at, who: agentLabel('record_keeper'), text: `closed, saw your email: ${i.title}`, reopenId: i.id })
    if (i.closed_at && i.closed_by === 'yusuf') out.push({ key: 'y' + i.id, at: i.closed_at, who: 'You', text: `${i.status === 'dropped' ? 'dropped' : 'done'}: ${i.title}` })
  }
  for (const q of questions) {
    if (q.status !== 'pending' && q.answered_at) out.push({ key: 'q' + q.id, at: q.answered_at, who: agentLabel('manager'), text: `answered: ${q.question}`, bad: q.status === 'failed' })
  }
  return out.filter(l => l.at).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 40)
}

function Heading({ children }) {
  return <h2 className="pp-display text-xl font-bold uppercase tracking-wide mb-2">{children}</h2>
}

function ItemRow({ item: i, onClose, showState }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="py-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
      <div className="flex items-center gap-2">
        <button onClick={() => setOpen(o => !o)} className="flex-1 min-w-0 text-left text-sm">
          <span className="font-medium">{i.title}</span>
          {i.party && <span className="pp-sub"> · {i.party}</span>}
          {i.needs_approval && <span style={{ color: 'var(--warn)' }}> · needs your yes</span>}
          {showState && i.status === 'waiting' && <span className="pp-sub"> · waiting on them</span>}
        </button>
        <button onClick={() => onClose(i, 'done')} className="pp-btn-ghost p-1" title="Done"><Check size={14} /></button>
        <button onClick={() => onClose(i, 'dropped')} className="pp-btn-ghost p-1" title="Drop"><X size={14} /></button>
      </div>
      {open && i.detail && <div className="text-sm mt-1 mb-1 whitespace-pre-wrap pp-sub">{i.detail}</div>}
    </div>
  )
}

/* The one switch that lets the record keeper send email on its own.
   Off: every reply is a draft. On: complete replies to small leads and clients go out;
   high volume, change requests and anything it is unsure of still come to Yusuf. */
function AutoSendSwitch() {
  const [conf, setConf] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    supabase.from('agent_state').select('value').eq('key', 'settings.auto_send').maybeSingle()
      .then(({ data }) => setConf(data?.value || { on: false, daily_cap: 8 }))
  }, [])
  if (!conf) return null
  async function flip() {
    const next = { ...conf, on: !conf.on }
    setBusy(true)
    const { error } = await supabase.from('agent_state').upsert({ key: 'settings.auto_send', value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' })
    if (!error) setConf(next)
    setBusy(false)
  }
  return (
    <div className="flex items-center gap-3 flex-wrap mb-3 p-3 rounded-lg" style={{ border: `1px solid ${conf.on ? 'var(--ok)' : 'var(--line)'}` }}>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium">Automatic replies are {conf.on ? 'ON' : 'OFF'}</div>
        <div className="text-xs pp-sub">
          {conf.on
            ? `The record keeper answers small leads and clients itself, up to ${conf.daily_cap} emails a day, and sends one follow-up after 4 quiet days. High volume, change requests and anything it is unsure of come to you.`
            : 'Every reply is saved as a draft in Gmail for you to send.'}
        </div>
      </div>
      <button onClick={flip} disabled={busy} className={conf.on ? 'pp-btn-ghost px-3 py-2 text-sm' : 'pp-btn pp-btn-accent px-3 py-2 text-sm'}>
        {conf.on ? 'Turn off' : 'Turn on'}
      </button>
    </div>
  )
}

function AgentCard({ name, runs }) {
  const meta = AGENTS[name]
  // A run still "running" long after it started was cut off by a restart: skip it.
  const last = runs.find(r => r.status !== 'running' || mins(r.started_at) < 10)
  const lastWork = runs.find(r => r.status === 'ok') || last
  const silent = meta.every && (!last || mins(last.started_at) > meta.every * 2 + 5)
  const bad = silent || last?.status === 'failed'
  const tone = bad ? 'var(--bad)' : 'var(--ok)'
  const state = !last ? (meta.every ? 'never ran' : 'ready') : silent ? 'silent' : last.status === 'failed' ? 'failed' : 'ok'
  return (
    <div className="rounded-lg p-3" style={{ border: `1px solid ${bad ? 'var(--bad)' : 'var(--line)'}` }}>
      <div className="flex items-center gap-1.5">
        <span style={{ width: 8, height: 8, borderRadius: 8, background: tone, display: 'inline-block' }} />
        <span className="text-sm font-medium">{meta.label}</span>
      </div>
      <div className="text-xs mt-0.5" style={{ color: tone }}>{state}{last ? ` · ${ago(last.started_at)}` : ''}</div>
      <div className="text-xs pp-sub mt-1">{meta.does}</div>
      {lastWork?.summary && <div className="text-xs mt-1" style={{ color: 'var(--ink)', opacity: 0.8 }}>{lastWork.summary.split('. ')[0].slice(0, 90)}</div>}
    </div>
  )
}

function AskBox({ questions, onAsked }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const poll = useRef(null)
  const pending = questions.some(q => q.status === 'pending')
  const [latest, ...older] = questions

  // While a question is waiting, look for the answer every few seconds.
  useEffect(() => {
    if (pending && !poll.current) poll.current = setInterval(onAsked, 1500)
    if (!pending && poll.current) { clearInterval(poll.current); poll.current = null }
    return () => { if (poll.current) { clearInterval(poll.current); poll.current = null } }
  }, [pending])

  async function ask(preset) {
    const question = (typeof preset === 'string' ? preset : text).trim()
    if (!question || busy) return
    setBusy(true); setError('')
    const { error: err } = await supabase.from('manager_questions').insert({ question })
    if (err) setError(err.message)
    else { setText(''); await onAsked() }
    setBusy(false)
  }

  return (
    <section className="pp-card p-4">
      <Heading>Ask the manager</Heading>
      <div className="flex flex-wrap gap-2 mb-2">
        <button onClick={() => ask("what's next for me today?")} disabled={busy || pending} className="pp-btn pp-btn-accent px-3 py-2 text-sm">What's next today?</button>
        <button onClick={() => ask('what happened overnight?')} disabled={busy || pending} className="pp-btn-ghost px-3 py-2 text-sm">What happened overnight?</button>
      </div>
      <div className="flex gap-2">
        <input
          className="pp-input py-2 text-sm flex-1" value={text}
          placeholder="or ask anything: who owes us money? what is arriving this week?"
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') ask() }}
        />
        <button onClick={() => ask()} disabled={busy || pending || !text.trim()} className="pp-btn-ghost px-3 py-2 text-sm inline-flex items-center gap-1">
          {busy || pending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Ask
        </button>
      </div>
      {error && <div className="text-sm mt-2" style={{ color: 'var(--bad)' }}>{error}</div>}
      {latest && <Answer q={latest} />}
      {older.length > 0 && (
        <Fold title={`Earlier answers · ${older.length}`}>
          {older.map(q => <Answer key={q.id} q={q} />)}
        </Fold>
      )}
    </section>
  )
}

function Answer({ q }) {
  return (
    <div className="mt-3">
      <div className="text-sm font-medium">{q.question}</div>
      {q.status === 'pending' && <div className="text-sm pp-sub mt-1 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Reading the records… usually 10 to 15 seconds.</div>}
      {q.status === 'failed' && <div className="text-sm mt-1" style={{ color: 'var(--bad)' }}>{q.answer || 'The manager could not answer.'}</div>}
      {q.status === 'answered' && <div className="text-sm mt-1 whitespace-pre-wrap">{q.answer}</div>}
    </div>
  )
}

function Fold({ title, children }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="border-t mt-1" style={{ borderColor: 'var(--line)' }}>
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-1.5 text-left py-2 text-sm pp-sub">
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {title}
      </button>
      {open && <div className="pb-1">{children}</div>}
    </div>
  )
}
