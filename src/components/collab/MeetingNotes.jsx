import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, X, ExternalLink, Loader2, MessageSquare, Download, Search } from 'lucide-react'
import toast from 'react-hot-toast'
import { collabApi, unwrapOne, errMsg } from '../../api/collab.api'
import { Card, CardHeader, CardBody } from '../ui/Card'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'

/**
 * A meeting's notes — agenda, minutes, decisions — as cards. Used on the
 * meeting page and, compact, in the side panel inside a call, so the agenda is
 * in front of everyone while they talk.
 *
 * Saves carry the meeting's updatedAt: if someone else saved in between, the
 * server refuses (409) instead of silently overwriting their points, and the
 * notes are refreshed.
 */

/** Patch a meeting with the conflict check; refreshes on a conflict. */
export function useMeetingPatch(meetingId, m, { onSaved } = {}) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => collabApi.updateMeeting(meetingId, { ...body, expectedUpdatedAt: m?.updatedAt || null }),
    onSuccess: (r) => {
      qc.setQueryData(['collab-meeting', String(meetingId)], r)
      qc.invalidateQueries({ queryKey: ['collab-my-meetings'] })
      if (m?.workspaceId) qc.invalidateQueries({ queryKey: ['collab-ws-meetings', String(m.workspaceId)] })
      onSaved?.(unwrapOne(r))
    },
    onError: (e) => {
      if (e?.response?.status === 409) qc.invalidateQueries({ queryKey: ['collab-meeting', String(meetingId)] })
      toast.error(errMsg(e, 'Could not save'), { duration: 7000 })
    },
  })
}

/** A short list of points (agenda, decisions) edited in place. */
export function ListEditor({ title, items, canEdit, placeholder, onSave, saving, checkable, compact }) {
  const list = (Array.isArray(items) ? items : []).map(x => (typeof x === 'string' ? { text: x } : x || {}))
  const [draft, setDraft] = useState('')
  const save = (next) => onSave(next)
  const body = (
    <div className="space-y-1.5">
      {list.length === 0 && !canEdit && <p className="text-xs text-text-muted">Nothing recorded.</p>}
      {list.map((x, i) => (
        <div key={`${i}-${x.text}`} className="flex items-start gap-2 group">
          {checkable ? (
            <input type="checkbox" className="mt-1 accent-brand-500" checked={!!x.done} disabled={!canEdit || saving}
              onChange={e => save(list.map((y, j) => j === i ? { ...y, done: e.target.checked } : y))} />
          ) : <span className="text-text-muted text-sm leading-6">•</span>}
          <p className={cn('text-sm flex-1 whitespace-pre-wrap', x.done ? 'line-through text-text-muted' : 'text-text-primary')}>{x.text || x.title}</p>
          {canEdit && (
            <button type="button" className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-text-muted hover:text-status-fail-fg"
              onClick={() => save(list.filter((_, j) => j !== i))} aria-label="Remove" disabled={saving}>
              <X size={13} />
            </button>
          )}
        </div>
      ))}
      {canEdit && (
        <form className="flex gap-2 pt-1" onSubmit={e => {
          e.preventDefault()
          if (!draft.trim()) return
          save([...list, { text: draft.trim() }]); setDraft('')
        }}>
          <input value={draft} onChange={e => setDraft(e.target.value)} placeholder={placeholder}
            className="flex-1 min-w-0 h-8 rounded-ctl border border-border glass-field px-3 text-sm text-text-primary" />
          <Button type="submit" size="sm" variant="secondary" icon={Plus} disabled={!draft.trim() || saving}>Add</Button>
        </form>
      )}
    </div>
  )
  if (compact) {
    return (
      <section>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">{title}</p>
        {body}
      </section>
    )
  }
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody>{body}</CardBody>
    </Card>
  )
}

export function MinutesCard({ minutes, canEdit, onSave, saving, compact }) {
  const [text, setText] = useState(null)   // null = not editing
  const editor = text !== null ? (
    <div className="space-y-2">
      <textarea value={text} onChange={e => setText(e.target.value)} rows={compact ? 8 : 10} autoFocus
        className="w-full rounded-ctl border border-border glass-field px-3 py-2 text-sm text-text-primary" />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setText(null)} disabled={saving}>Cancel</Button>
        <Button size="sm" loading={saving} onClick={() => onSave(text, () => setText(null))}>Save</Button>
      </div>
    </div>
  ) : minutes
    ? <p className="text-sm text-text-primary whitespace-pre-wrap">{minutes}</p>
    : <p className="text-xs text-text-muted">No minutes yet.</p>
  const action = canEdit && text === null && (
    <Button variant="ghost" size="xs" icon={Pencil} onClick={() => setText(minutes || '')}>{minutes ? 'Edit' : 'Write'}</Button>
  )
  if (compact) {
    return (
      <section>
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Minutes</p>
          {action}
        </div>
        {editor}
      </section>
    )
  }
  return (
    <Card>
      <CardHeader title="Minutes" actions={action} />
      <CardBody>{editor}</CardBody>
    </Card>
  )
}

/**
 * The notes of the call you are in, beside the call: agenda (tick points
 * off as you go), minutes, decisions. Whoever runs the meeting edits; others
 * read. "Open the meeting page" goes to the full record (follow-ups, files).
 */
export function MeetingNotesPanel({ meetingId, onOpenPage }) {
  const { data, isLoading } = useQuery({
    queryKey: ['collab-meeting', String(meetingId)],
    queryFn: () => collabApi.meeting(meetingId),
    enabled: !!meetingId,
    refetchInterval: 20_000,
  })
  const m = unwrapOne(data)
  const patch = useMeetingPatch(meetingId, m)
  if (isLoading || !m?.id) {
    return <p className="p-4 text-xs text-text-muted flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading notes…</p>
  }
  const canRun = !!m.canRun
  return (
    <div className="p-4 space-y-5">
      <ListEditor compact title="Agenda" items={m.agenda} canEdit={canRun} placeholder="Add an agenda point"
        saving={patch.isPending} onSave={(agenda) => patch.mutate({ agenda })} checkable />
      <MinutesCard compact minutes={m.minutes} canEdit={canRun} saving={patch.isPending}
        onSave={(minutes, done) => patch.mutate({ minutes }, { onSuccess: () => { toast.success('Minutes saved'); done() } })} />
      <ListEditor compact title="Decisions" items={m.decisions} canEdit={canRun} placeholder="Record a decision"
        saving={patch.isPending} onSave={(decisions) => patch.mutate({ decisions })} />
      {!canRun && <p className="text-[11px] text-text-muted">Only whoever runs the meeting edits its notes.</p>}
      {onOpenPage && (
        <button type="button" onClick={onOpenPage}
          className="text-xs text-brand-ink hover:underline inline-flex items-center gap-1">
          <ExternalLink size={12} /> Open the meeting page — follow-ups, attendance, files
        </button>
      )}
    </div>
  )
}

const chatTime = (s) => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) }
const LINK_RE = /(https?:\/\/[^\s]+)/g

/** Message text with its links clickable. */
function Linkified({ text }) {
  const parts = String(text || '').split(LINK_RE)
  return parts.map((p, i) => (i % 2 === 1
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 break-all">{p}</a>
    : <span key={i}>{p}</span>))
}

/**
 * The call's chat, as kept on the meeting: what was typed in the call, who
 * typed it, when. Bubbles are grouped by sender (yours on the right); links
 * open; a transcript can be downloaded. live: refreshes every few seconds
 * (in the call's side panel) and follows the newest message.
 */
export function CallChatLog({ meetingId, title, live, compact }) {
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const end = useRef(null)
  const { data, isLoading } = useQuery({
    queryKey: ['collab-meeting-chat', String(meetingId)],
    queryFn: () => collabApi.meetingChat(meetingId),
    enabled: !!meetingId,
    refetchInterval: live ? 5000 : false,
  })
  const raw = unwrapOne(data)
  const msgs = Array.isArray(raw) ? raw : []
  const term = q.trim().toLowerCase()
  const found = term ? msgs.filter(m => `${m.senderName} ${m.body}`.toLowerCase().includes(term)) : msgs
  const LIMIT = compact ? 200 : 60
  const shown = all || term || found.length <= LIMIT ? found : found.slice(-LIMIT)
  useEffect(() => { if (live) end.current?.scrollIntoView({ block: 'end' }) }, [live, msgs.length])

  const download = () => {
    const lines = msgs.map(m => `[${new Date(m.sentAt).toLocaleString()}] ${m.senderName}: ${m.body}`)
    const blob = new Blob([`${title || 'Call'} — chat\n\n${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `${String(title || 'call').replace(/[^\w\- ]+/g, '').trim() || 'call'}-chat.txt`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const body = isLoading ? (
    <p className="text-xs text-text-muted flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading the chat…</p>
  ) : msgs.length === 0 ? (
    <div className="text-center py-6">
      <span className="mx-auto w-9 h-9 rounded-full bg-brand-500/10 text-brand-ink flex items-center justify-center"><MessageSquare size={16} /></span>
      <p className="mt-2 text-xs text-text-secondary">{live ? 'Messages typed in the call appear here and stay on the meeting.' : 'Nothing was typed in this call’s chat.'}</p>
    </div>
  ) : (
    <div className="space-y-3">
      {msgs.length > 15 && (
        <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-ctl border border-border glass-field">
          <Search size={12} className="text-text-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search the chat"
            className="flex-1 min-w-0 bg-transparent text-xs text-text-primary focus:outline-none placeholder:text-text-faint" />
        </div>
      )}
      {shown.length < found.length && (
        <button type="button" onClick={() => setAll(true)} className="w-full text-[11px] text-brand-ink hover:underline">
          Show {found.length - shown.length} earlier message{found.length - shown.length === 1 ? '' : 's'}
        </button>
      )}
      <div className={cn('space-y-1', compact ? '' : 'max-h-[440px] overflow-y-auto pr-1')}>
        {shown.map((m, i) => {
          const prev = shown[i - 1]
          const first = !prev || prev.senderName !== m.senderName || new Date(m.sentAt) - new Date(prev.sentAt) > 5 * 60e3
          return (
            <div key={m.clientId || m.id} className={cn('flex flex-col', m.mine ? 'items-end' : 'items-start', first && i > 0 && 'pt-2')}>
              {first && (
                <p className="text-[10px] text-text-muted mb-0.5 px-1">
                  <span className={cn('font-semibold', m.guest ? 'text-status-warn-fg' : 'text-text-secondary')}>{m.mine ? 'You' : m.senderName}</span>
                  {' · '}{chatTime(m.sentAt)}
                </p>
              )}
              <div className={cn('max-w-[85%] px-3 py-1.5 text-sm whitespace-pre-wrap break-words rounded-card',
                m.mine ? 'bg-brand-500 text-brand-on rounded-br-badge' : 'bg-surface-overlay text-text-primary rounded-bl-badge')}>
                <Linkified text={m.body} />
              </div>
            </div>
          )
        })}
        <div ref={end} />
      </div>
      {term && found.length === 0 && <p className="text-xs text-text-muted text-center">No message matches.</p>}
    </div>
  )

  const action = msgs.length > 0 && (
    <Button variant="ghost" size="xs" icon={Download} onClick={download}>Transcript</Button>
  )
  if (compact) {
    return (
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Chat, kept on the meeting</p>
          {action}
        </div>
        {body}
      </div>
    )
  }
  return (
    <Card>
      <CardHeader title="Call chat" subtitle={msgs.length ? `${msgs.length} message${msgs.length === 1 ? '' : 's'} typed in the call` : 'What was typed in the call'} actions={action} />
      <CardBody>{body}</CardBody>
    </Card>
  )
}
