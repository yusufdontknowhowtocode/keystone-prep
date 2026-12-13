import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Check, X, Send, AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { SectionTitle, formatDateTime } from './PortalUI.jsx'

/* Manager page: what needs Yusuf, what the agents did, and a box to ask the manager.
   Reads the admin-only tables the worker writes: open_items, agent_runs, email_log,
   manager_questions. Nothing here sends an email or moves money. */

// How often each agent should run, in minutes. Twice this with no run = silent.
const AGENTS = {
  heartbeat: { label: 'Heartbeat', every: 30, does: 'Worker and database reachable' },
  order_log_sync: { label: 'Order Log sync', every: 15, does: 'Order Log sheet into fulfilled orders' },
  record_keeper: { label: 'Record keeper', every: 10, does: 'Inbox into the ledger, reply drafts; closes items your sent mail finished' },
  sent_check: { label: 'Sent check', every: 15, does: 'Flags a sent email with an unresolved note' },
  manager: { label: 'Manager', every: null, does: 'Answers the ask box' },
}

const KIND_LABEL = {
  promise: 'Promise', money_owed: 'Money', lead_reply: 'Lead reply', task: 'Task',
  hold: 'Hold', decision: 'Decision', waiting_on: 'Waiting on',
}

function minutesAgo(ts) {
  if (!ts) return null
  return Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000))
}

function agoLabel(ts) {
  const m = minutesAgo(ts)
  if (m === null) return 'never'
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  return `${Math.round(m / 1440)} d ago`
}

function localDay(date) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

function dueLabel(d) {
  if (!d) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const due = new Date(d + 'T00:00:00')
  const days = Math.round((due - today) / 86400000)
  const text = due.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  if (days < 0) return { text: `${text} · ${-days}d late`, tone: 'var(--bad)' }
  if (days === 0) return { text: `${text} · today`, tone: 'var(--bad)' }
  if (days === 1) return { text: `${text} · tomorrow`, tone: 'var(--warn)' }
  return { text, tone: 'var(--sub)' }
}

export default function ManagerTab() {
  const [items, setItems] = useState([])
  const [runs, setRuns] = useState([])
  const [emails, setEmails] = useState([])
  const [questions, setQuestions] = useState([])
  const [agentClosed, setAgentClosed] = useState([])
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState('')
  const [loadedAt, setLoadedAt] = useState(null)

  useEffect(() => {
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])

  async function load() {
    const since = new Date(Date.now() - 3 * 86400000).toISOString()
    const [a, b, c, d, e] = await Promise.all([
      supabase.from('open_items').select('*').in('status', ['open', 'waiting']).order('priority').order('due_date', { nullsFirst: false }),
      supabase.from('agent_runs').select('id,agent,status,summary,started_at,finished_at,items_written').gte('started_at', since).order('started_at', { ascending: false }).limit(400),
      supabase.from('email_log').select('*').neq('category', 'noise').order('received_at', { ascending: false }).limit(20),
      supabase.from('manager_questions').select('*').order('asked_at', { ascending: false }).limit(8),
      supabase.from('open_items').select('*').eq('closed_by', 'record_keeper').gte('closed_at', since).order('closed_at', { ascending: false }).limit(30),
    ])
    const err = a.error || b.error || c.error || d.error || e.error
    if (err) {
      if (/(does not exist|schema cache)/i.test(err.message)) setMissing(true)
      else setError(err.message)
    } else {
      setError('')
      setItems(a.data || []); setRuns(b.data || []); setEmails(c.data || []); setQuestions(d.data || []); setAgentClosed(e.data || [])
      setLoadedAt(new Date())
    }
    setLoading(false)
  }

  async function closeItem(item, status) {
    setItems(list => list.filter(i => i.id !== item.id))
    const now = new Date().toISOString()
    const { error: err } = await supabase.from('open_items').update({ status, closed_at: now, updated_at: now, closed_by: 'yusuf' }).eq('id', item.id)
    if (err) { setError(err.message); load() }
  }

  async function reopen(item) {
    setAgentClosed(list => list.filter(i => i.id !== item.id))
    const { error: err } = await supabase.from('open_items').update({ status: 'open', closed_at: null, closed_by: null, updated_at: new Date().toISOString() }).eq('id', item.id)
    if (err) setError(err.message)
    load()
  }

  const needsYou = useMemo(() => items.filter(i => i.status === 'open' && i.owner === 'yusuf' && i.priority === 1), [items])
  // "Now" = urgent and undated, due today, or overdue. Later days fold away until they arrive.
  const groups = useMemo(() => {
    const today = localDay(new Date())
    const now = [], byDay = {}
    for (const i of needsYou) {
      if (!i.due_date || i.due_date <= today) now.push(i)
      else (byDay[i.due_date] ||= []).push(i)
    }
    now.sort((a, b) => (a.due_date || '9999') < (b.due_date || '9999') ? -1 : 1)
    return { now, days: Object.entries(byDay).sort(([a], [b]) => (a < b ? -1 : 1)) }
  }, [needsYou])
  const waiting = useMemo(() => items.filter(i => i.status === 'waiting' || i.owner !== 'yusuf'), [items])
  const rest = useMemo(() => items.filter(i => i.status === 'open' && i.owner === 'yusuf' && i.priority > 1), [items])

  if (missing) return <div className="text-sm pp-sub">The agent tables are not in this database yet (<span className="pp-mono">open_items</span>, <span className="pp-mono">agent_runs</span>).</div>
  if (loading) return <div className="text-sm pp-sub flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading the manager page…</div>

  return (
    <div className="space-y-6">
      {error && <div className="text-sm" style={{ color: 'var(--bad)' }}>{error}</div>}

      <section className="pp-card p-5">
        <SectionTitle right={<span className="text-xs pp-sub">updated {loadedAt ? loadedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}</span>}>
          Needs you now · {groups.now.length}
        </SectionTitle>
        {groups.now.length === 0
          ? <div className="text-sm pp-sub">Nothing is waiting on you right now.</div>
          : groups.now.map(i => <ItemRow key={i.id} item={i} onClose={closeItem} />)}
        {groups.days.map(([day, list]) => (
          <DayFold key={day} day={day} count={list.length}>
            {list.map(i => <ItemRow key={i.id} item={i} onClose={closeItem} />)}
          </DayFold>
        ))}
      </section>

      <AskBox questions={questions} onAsked={load} />

      <section className="pp-card p-5">
        <SectionTitle>Agents</SectionTitle>
        <AgentStatus runs={runs} />
      </section>

      <section className="pp-card p-5">
        <SectionTitle>Inbox, as the record keeper read it</SectionTitle>
        {emails.length === 0
          ? <div className="text-sm pp-sub">No business email logged yet.</div>
          : emails.map(e => <EmailRow key={e.id} email={e} />)}
      </section>

      <Fold title={`Closed by the agents, last 3 days · ${agentClosed.length}`}>
        <div className="text-xs pp-sub mb-1">The record keeper closed these because it saw the email that did them. Reopen one if it got it wrong.</div>
        {agentClosed.map(i => (
          <div key={i.id} className="py-2.5 border-t flex items-start gap-2" style={{ borderColor: 'var(--line)' }}>
            <div className="flex-1 min-w-0">
              <div className="font-medium">{i.title}</div>
              <div className="text-xs pp-sub mt-0.5">{i.party ? `${i.party} · ` : ''}closed {agoLabel(i.closed_at)}</div>
              {i.detail && <div className="text-xs pp-sub mt-1 whitespace-pre-wrap">{i.detail.split('\n').filter(l => l.startsWith('[closed by')).join('\n')}</div>}
            </div>
            <button onClick={() => reopen(i)} className="pp-btn-ghost px-2.5 py-1 text-xs">Reopen</button>
          </div>
        ))}
      </Fold>
      <Fold title={`Waiting on someone else · ${waiting.length}`}>
        {waiting.map(i => <ItemRow key={i.id} item={i} onClose={closeItem} />)}
      </Fold>
      <Fold title={`Everything else open · ${rest.length}`}>
        {rest.map(i => <ItemRow key={i.id} item={i} onClose={closeItem} />)}
      </Fold>
    </div>
  )
}

function ItemRow({ item: i, onClose }) {
  const [open, setOpen] = useState(false)
  const due = dueLabel(i.due_date)
  return (
    <div className="py-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
      <div className="flex items-start gap-2">
        <button onClick={() => setOpen(o => !o)} className="flex-1 min-w-0 text-left">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'rgba(160,165,172,.18)', color: 'var(--ink)' }}>{KIND_LABEL[i.kind] || i.kind}</span>
            <span className="font-medium">{i.title}</span>
            {i.needs_approval && <span className="text-xs" style={{ color: 'var(--warn)' }}>needs your yes</span>}
          </div>
          <div className="text-xs pp-sub mt-0.5 flex flex-wrap gap-x-3">
            {i.party && <span>{i.party}</span>}
            {due && <span style={{ color: due.tone }}>{due.text}</span>}
            <span>from {i.source === 'sent_check' ? 'sent check' : i.source}</span>
          </div>
          {open && i.detail && <div className="text-sm mt-1.5 whitespace-pre-wrap" style={{ color: 'var(--ink)', opacity: 0.85 }}>{i.detail}</div>}
        </button>
        <button onClick={() => onClose(i, 'done')} className="pp-btn-ghost p-1.5" title="Done"><Check size={14} /></button>
        <button onClick={() => onClose(i, 'dropped')} className="pp-btn-ghost p-1.5" title="Drop"><X size={14} /></button>
      </div>
    </div>
  )
}

function AgentStatus({ runs }) {
  const byAgent = useMemo(() => {
    const m = {}
    for (const r of runs) (m[r.agent] ||= []).push(r)
    return m
  }, [runs])
  const names = [...new Set([...Object.keys(AGENTS), ...Object.keys(byAgent)])]
  return (
    <div>
      {names.map(name => {
        const meta = AGENTS[name] || { label: name, every: null, does: '' }
        const list = byAgent[name] || []
        // A run still marked "running" long after it started was cut off by a restart.
        const last = list.find(r => r.status !== 'running' || minutesAgo(r.started_at) < 10) || list[0]
        const lastGood = list.find(r => r.status === 'ok' || r.status === 'nothing_found')
        const failed24 = list.filter(r => r.status === 'failed' && minutesAgo(r.started_at) < 1440).length
        const silent = meta.every && (!last || minutesAgo(last.started_at) > meta.every * 2 + 5)
        const bad = silent || last?.status === 'failed'
        const tone = bad ? 'var(--bad)' : failed24 ? 'var(--warn)' : 'var(--ok)'
        const word = !last ? 'never ran' : silent ? 'silent' : last.status === 'failed' ? 'failed' : 'running fine'
        return (
          <div key={name} className="py-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center gap-2 flex-wrap">
              {bad && <AlertTriangle size={14} style={{ color: tone }} />}
              <span className="font-medium">{meta.label}</span>
              <span className="text-xs px-2 py-0.5 rounded-full" style={{ color: tone, border: `1px solid ${tone}` }}>{word}</span>
              <span className="text-xs pp-sub">last run {agoLabel(last?.started_at)}{meta.every ? ` · every ${meta.every} min` : ''}</span>
              {failed24 > 0 && <span className="text-xs" style={{ color: 'var(--warn)' }}>{failed24} failed in 24 h</span>}
            </div>
            <div className="text-xs pp-sub mt-0.5">{meta.does}</div>
            {last?.summary && <div className="text-sm mt-1" style={{ color: 'var(--ink)', opacity: 0.85 }}>{last.summary}</div>}
            {last?.status === 'failed' && lastGood && <div className="text-xs pp-sub mt-0.5">last good run {agoLabel(lastGood.started_at)}</div>}
          </div>
        )
      })}
    </div>
  )
}

function EmailRow({ email: e }) {
  return (
    <div className="py-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-medium">{e.party || e.from_addr}</span>
        <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'rgba(160,165,172,.18)', color: 'var(--ink)' }}>{e.category}</span>
        {e.needs_yusuf && <span className="text-xs" style={{ color: 'var(--bad)' }}>needs you</span>}
        {e.draft_created && <span className="text-xs" style={{ color: 'var(--ok)' }}>draft saved in Gmail</span>}
        <span className="text-xs pp-sub">{formatDateTime(e.received_at)}</span>
      </div>
      <div className="text-xs pp-sub mt-0.5">{e.subject}</div>
      {e.summary && <div className="text-sm mt-1" style={{ color: 'var(--ink)', opacity: 0.85 }}>{e.summary}</div>}
    </div>
  )
}

function AskBox({ questions, onAsked }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const poll = useRef(null)
  const pending = questions.some(q => q.status === 'pending')

  // While a question is waiting, check for the answer every few seconds.
  useEffect(() => {
    if (pending && !poll.current) poll.current = setInterval(onAsked, 4000)
    if (!pending && poll.current) { clearInterval(poll.current); poll.current = null }
    return () => { if (poll.current) { clearInterval(poll.current); poll.current = null } }
  }, [pending])

  async function ask(q) {
    const question = (q ?? text).trim()
    if (!question || busy) return
    setBusy(true); setError('')
    const { error: err } = await supabase.from('manager_questions').insert({ question })
    if (err) setError(err.message)
    else { setText(''); await onAsked() }
    setBusy(false)
  }

  return (
    <section className="pp-card p-5">
      <SectionTitle>Ask the manager</SectionTitle>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {['What happened since last night, and what is mine today?', 'Who is waiting on a reply from me?', 'What money is owed to us?'].map(q => (
          <button key={q} onClick={() => ask(q)} disabled={busy || pending} className="pp-btn-ghost px-2.5 py-1 text-xs">{q}</button>
        ))}
      </div>
      <div className="flex gap-2 items-end">
        <textarea
          className="pp-input py-2 text-sm flex-1" rows={2} value={text}
          placeholder="Ask about clients, leads, orders, open items or the agents"
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }}
        />
        <button onClick={() => ask()} disabled={busy || pending || !text.trim()} className="pp-btn pp-btn-accent px-3 py-2 text-sm inline-flex items-center gap-1">
          {busy || pending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Ask
        </button>
      </div>
      {error && <div className="text-sm mt-2" style={{ color: 'var(--bad)' }}>{error}</div>}
      <div className="text-xs pp-sub mt-1.5">Answers come from the database only, usually within a minute. It cannot send, buy or change anything.</div>

      {questions.map(q => (
        <div key={q.id} className="py-3 border-t mt-3" style={{ borderColor: 'var(--line)' }}>
          <div className="text-sm font-medium">{q.question}</div>
          <div className="text-xs pp-sub mt-0.5">{formatDateTime(q.asked_at)}</div>
          {q.status === 'pending' && <div className="text-sm pp-sub mt-1.5 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Thinking…</div>}
          {q.status === 'failed' && <div className="text-sm mt-1.5" style={{ color: 'var(--bad)' }}>{q.answer || 'The manager could not answer. Check the Agents block.'}</div>}
          {q.status === 'answered' && <div className="text-sm mt-1.5 whitespace-pre-wrap" style={{ color: 'var(--ink)' }}>{q.answer}</div>}
        </div>
      ))}
    </section>
  )
}

function DayFold({ day, count, children }) {
  const [open, setOpen] = useState(false)
  const due = dueLabel(day)
  return (
    <div className="border-t mt-1" style={{ borderColor: 'var(--line)' }}>
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-2 text-left py-2.5">
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span className="text-sm font-medium">{due.text}</span>
        <span className="text-xs pp-sub">{count} {count === 1 ? 'item' : 'items'}</span>
      </button>
      {open && <div className="pl-5">{children}</div>}
    </div>
  )
}

function Fold({ title, children }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="pp-card p-5">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-2 text-left">
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span className="pp-display text-xl font-bold uppercase tracking-wide">{title}</span>
      </button>
      {open && <div className="mt-3">{children}</div>}
    </section>
  )
}
