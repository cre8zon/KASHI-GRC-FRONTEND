import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  Copy, Check, Link2, Send, UserPlus, UserMinus, RefreshCw, Search, X, Users, Loader2, Phone, Mail, MessageSquare, Hash, User,
} from 'lucide-react'
import { collabApi, unwrapOne, unwrapList, errMsg } from '../../../api/collab.api'
import { chatApi, list as chatList, one as chatOne } from '../../../api/chat.api'
import { cn } from '../../../lib/cn'

/**
 * Inviting people to a call, and the lobby, for the people in it.
 *
 *   useCallLobby(meetingId)   guests waiting / in the call (polled every 4 s)
 *   <LobbyWatcher>            a toast with Admit / Deny when someone knocks —
 *                             wherever you are in the app, card hidden or not
 *   <LobbyBadge>              "2 waiting" on the corner card
 *   <CallSharePanel>          Add people (search colleagues → they are rung),
 *                             Email a guest, Send in a chat (people and
 *                             conversations), the link itself, guest settings,
 *                             and who is waiting or in as a guest
 *   <InviteLinkButton>        the same panel ahead of the meeting
 */
const LOBBY_KEY = (id) => ['collab-call-lobby', String(id)]
const EMAIL_RE = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{2,40}$/

export function useCallLobby(meetingId) {
  const { data } = useQuery({
    queryKey: LOBBY_KEY(meetingId),
    queryFn: () => collabApi.callLobby(meetingId),
    enabled: !!meetingId,
    refetchInterval: 4000,
    refetchIntervalInBackground: true,     // knocks arrive while you present from another window
    retry: false,
  })
  const d = unwrapOne(data) || {}
  return {
    canAdmit: !!d.canAdmit,
    waiting: Array.isArray(d.waiting) ? d.waiting : [],
    guests: Array.isArray(d.guests) ? d.guests : [],
  }
}

function useDecide(meetingId) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action }) => collabApi.decideGuest(id, action, meetingId),
    onSuccess: (_r, { action, name }) => {
      toast.success(action === 'admit' ? `${name} is joining` : action === 'deny' ? `${name} was turned away` : `${name} was removed`)
      qc.invalidateQueries({ queryKey: LOBBY_KEY(meetingId) })
    },
    onError: (e) => toast.error(errMsg(e, 'That did not work')),
  })
}

/** Pops a toast for each new knock; clears it once someone answers. */
export function LobbyWatcher({ meetingId }) {
  const { canAdmit, waiting } = useCallLobby(meetingId)
  const decide = useDecide(meetingId)
  const shown = useRef(new Set())
  useEffect(() => {
    if (!canAdmit) return
    const now = new Set(waiting.map(g => g.id))
    for (const g of waiting) {
      if (shown.current.has(g.id)) continue
      shown.current.add(g.id)
      toast((t) => (
        <div className="flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary truncate">{g.name} wants to join</p>
            <p className="text-[11px] text-text-muted truncate">{g.email || 'Guest — not signed in'}</p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button type="button" onClick={() => { toast.dismiss(t.id); decide.mutate({ id: g.id, action: 'deny', name: g.name }) }}
              className="px-2 h-7 rounded-ctl text-xs text-text-secondary hover:bg-surface-overlay">Deny</button>
            <button type="button" onClick={() => { toast.dismiss(t.id); decide.mutate({ id: g.id, action: 'admit', name: g.name }) }}
              className="px-2.5 h-7 rounded-ctl text-xs font-medium bg-brand-500 text-brand-on hover:opacity-90">Admit</button>
          </div>
        </div>
      ), { id: `call-guest-${g.id}`, duration: Infinity, icon: '🚪' })
    }
    for (const id of shown.current) {
      if (!now.has(id)) { toast.dismiss(`call-guest-${id}`); shown.current.delete(id) }
    }
  }, [waiting, canAdmit]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const id of shown.current) toast.dismiss(`call-guest-${id}`) }, [])
  return null
}

export function LobbyBadge({ meetingId, onClick }) {
  const { canAdmit, waiting } = useCallLobby(meetingId)
  if (!canAdmit || waiting.length === 0) return null
  return (
    <button type="button" onClick={onClick} title="People waiting to join"
      className="count-badge-alert mr-1">{waiting.length} waiting</button>
  )
}

const TABS = [['people', 'People', UserPlus], ['email', 'Email', Mail], ['chat', 'Chat', MessageSquare]]

/**
 * The invite / people panel. embedded: no own frame or close button (inside
 * a modal); otherwise a floating card.
 */
export function CallSharePanel({ meetingId, title, onClose, embedded }) {
  const qc = useQueryClient()
  const [tab, setTab] = useState('people')
  const [copied, setCopied] = useState(false)
  const [confirmNew, setConfirmNew] = useState(false)
  const { canAdmit, waiting, guests } = useCallLobby(meetingId)
  const decide = useDecide(meetingId)

  const { data: linkRaw, isLoading, isError, error } = useQuery({
    queryKey: ['collab-call-link', String(meetingId)],
    queryFn: () => collabApi.callLink(meetingId),
    enabled: !!meetingId,
    staleTime: 60_000,
    retry: false,
  })
  const link = unwrapOne(linkRaw) || {}
  const url = link.path ? `${window.location.origin}${link.path}` : ''

  const update = useMutation({
    mutationFn: (body) => collabApi.updateCallLink(meetingId, body),
    onSuccess: (r, body) => {
      qc.setQueryData(['collab-call-link', String(meetingId)], r)
      qc.invalidateQueries({ queryKey: LOBBY_KEY(meetingId) })
      setConfirmNew(false)
      toast.success(body.regenerate ? 'New link ready — the old one no longer works'
        : body.allowGuests ? 'Guests can ask to join' : 'Guests can no longer ask to join')
    },
    onError: (e) => toast.error(errMsg(e, 'Could not change the link')),
  })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error('Could not copy — select the link and copy it')
    }
  }

  return (
    <div className={cn('text-text-primary', embedded ? 'w-full' : 'w-[380px] max-w-[calc(100vw-24px)] glass-overlay rounded-card shadow-overlay')}>
      {!embedded && (
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <p className="text-sm font-semibold flex items-center gap-1.5"><UserPlus size={14} className="text-brand-ink" /> Invite people</p>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded-ctl hover:bg-surface-overlay text-text-muted"><X size={14} /></button>
        </div>
      )}

      <div className={cn('space-y-3', embedded ? '' : 'px-4 pb-3')}>
        <div className="inline-flex w-full rounded-ctl border border-border overflow-hidden" role="tablist">
          {TABS.map(([k, label, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={cn('flex-1 h-8 text-xs inline-flex items-center justify-center gap-1.5 border-r border-border last:border-0',
                tab === k ? 'bg-brand-500 text-brand-on font-medium' : 'text-text-secondary hover:bg-surface-overlay')}>
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {tab === 'people' && <PeopleInvite meetingId={meetingId} />}
        {tab === 'email' && <EmailInvite meetingId={meetingId} guestsOff={link.allowGuests === false} />}
        {tab === 'chat' && (url ? <ChatPicker title={title} url={url} />
          : <p className="text-xs text-text-muted">{isLoading ? 'Getting the link…' : 'No link for this call.'}</p>)}

        <div className="pt-3 border-t border-border-subtle space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Call link</p>
          {isLoading ? (
            <p className="text-xs text-text-muted flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Getting the link…</p>
          ) : isError ? (
            <p className="text-xs text-status-fail-fg">{errMsg(error, 'Could not get a link for this call')}</p>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Call link"
                  className="glass-field flex-1 min-w-0 h-8 px-2.5 rounded-ctl text-xs font-mono text-text-primary" />
                <button type="button" onClick={copy}
                  className="h-8 px-2.5 rounded-ctl border border-border text-xs font-medium inline-flex items-center gap-1 hover:bg-surface-overlay">
                  {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-[11px] text-text-muted leading-snug">
                Colleagues who can see this call join straight away.
                {link.allowGuests
                  ? ' Anyone else asks to join, and someone in the call lets them in.'
                  : ' Guests are off: only people who can already see this call can use the link.'}
                {link.target === 'ROOM' && ' This is the room’s link — the same for every call in the room.'}
              </p>
              {link.canManage && (
                <div className="space-y-2">
                  <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span>
                      <span className="font-medium">Let guests ask to join</span>
                      <span className="block text-[11px] text-text-muted">People without an account, or from another organisation</span>
                    </span>
                    <input type="checkbox" checked={!!link.allowGuests} disabled={update.isPending}
                      onChange={(e) => update.mutate({ allowGuests: e.target.checked })}
                      className="h-4 w-4 accent-brand-500" />
                  </label>
                  {confirmNew ? (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-text-secondary">The current link will stop working.</span>
                      <span className="flex gap-1 shrink-0">
                        <button type="button" onClick={() => setConfirmNew(false)} className="px-2 h-7 rounded-ctl hover:bg-surface-overlay">Cancel</button>
                        <button type="button" onClick={() => update.mutate({ regenerate: true })}
                          className="px-2 h-7 rounded-ctl bg-status-fail-fg text-text-inverse font-medium">New link</button>
                      </span>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setConfirmNew(true)}
                      className="text-[11px] text-text-secondary hover:text-text-primary inline-flex items-center gap-1">
                      <RefreshCw size={11} /> Replace the link (the old one stops working)
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {canAdmit && (waiting.length > 0 || guests.length > 0) && (
        <div className={cn('border-t border-border-subtle py-3 space-y-3 max-h-64 overflow-y-auto', embedded ? 'mt-3' : 'px-4')}>
          {waiting.length > 0 && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">Waiting to join</p>
              {waiting.map(g => (
                <div key={g.id} className="flex items-center justify-between gap-2 py-1">
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate">{g.name}</p>
                    <p className="text-[11px] text-text-muted truncate">{g.email || 'Not signed in'}</p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button type="button" onClick={() => decide.mutate({ id: g.id, action: 'deny', name: g.name })}
                      className="px-2 h-7 rounded-ctl text-xs text-text-secondary hover:bg-surface-overlay">Deny</button>
                    <button type="button" onClick={() => decide.mutate({ id: g.id, action: 'admit', name: g.name })}
                      className="px-2.5 h-7 rounded-ctl text-xs font-medium bg-brand-500 text-brand-on inline-flex items-center gap-1 hover:opacity-90">
                      <UserPlus size={12} /> Admit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {guests.length > 0 && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">Guests let in</p>
              {guests.map(g => (
                <div key={g.id} className="flex items-center justify-between gap-2 py-1">
                  <p className="text-xs truncate">{g.name} <span className="text-text-muted">(guest)</span></p>
                  <button type="button" onClick={() => decide.mutate({ id: g.id, action: 'remove', name: g.name })}
                    title="Put them out of the call — they cannot come back with this request"
                    className="px-2 h-7 rounded-ctl text-xs text-status-fail-fg hover:bg-status-fail-bg inline-flex items-center gap-1">
                    <UserMinus size={12} /> Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Search the people who can be in this call (colleagues; in a workspace, its
 * members) and add them: while the call is on they are rung, before it they
 * are told they are invited. People already invited can be rung again.
 */
function PeopleInvite({ meetingId }) {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState([])
  const { data: mRaw } = useQuery({
    queryKey: ['collab-meeting', String(meetingId)],
    queryFn: () => collabApi.meeting(meetingId),
    enabled: !!meetingId,
    staleTime: 15_000,
  })
  const m = unwrapOne(mRaw)
  const { data: peopleRaw, isLoading } = useQuery({
    queryKey: ['collab-eligible-attendees', m?.workspaceId ? String(m.workspaceId) : 'internal', m?.programmeId ? String(m.programmeId) : ''],
    queryFn: () => collabApi.eligibleAttendees(m?.workspaceId || null, m?.programmeId || null),
    enabled: !!m?.id,
    staleTime: 60_000,
  })
  const invited = new Set((m?.attendees || []).map(a => String(a.userId)))
  const people = unwrapList(peopleRaw)
  const term = q.trim().toLowerCase()
  const shown = people.filter(p => !term || `${p.name} ${p.email || ''}`.toLowerCase().includes(term)).slice(0, 50)
  const live = !!m?.joinable
  const send = useMutation({
    mutationFn: () => collabApi.invitePeople(meetingId, { userIds: picked }),
    onSuccess: (r) => {
      const x = unwrapOne(r) || {}
      toast.success(live ? `Ringing ${x.notified || picked.length} ${x.notified === 1 ? 'person' : 'people'}` : `${x.notified || picked.length} invited`)
      if (x.notAllowed) toast(`${x.notAllowed} could not be added to this call`, { icon: 'ℹ️' })
      setPicked([])
      qc.invalidateQueries({ queryKey: ['collab-meeting', String(meetingId)] })
    },
    onError: (e) => toast.error(errMsg(e, 'Could not add them')),
  })
  const toggle = (id) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-2 h-8 rounded-ctl border border-border glass-field">
        <Search size={12} className="text-text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people by name or email"
          className="flex-1 min-w-0 bg-transparent text-xs focus:outline-none placeholder:text-text-faint" />
      </div>
      <div className="max-h-52 overflow-y-auto rounded-ctl border border-border-subtle">
        {(isLoading || !m) && <p className="px-3 py-2 text-[11px] text-text-muted">Loading people…</p>}
        {m && !isLoading && shown.length === 0 && <p className="px-3 py-2 text-[11px] text-text-muted">Nobody found.</p>}
        {shown.map(p => {
          const on = picked.includes(p.userId)
          return (
            <label key={p.userId} className="flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-surface-overlay cursor-pointer border-b border-border-subtle last:border-0">
              <input type="checkbox" checked={on} onChange={() => toggle(p.userId)} className="h-3.5 w-3.5 accent-brand-500" />
              <span className="flex-1 min-w-0">
                <span className="block truncate text-text-primary">{p.name}</span>
                {p.email && <span className="block truncate text-[10px] text-text-muted">{p.email}</span>}
              </span>
              {invited.has(String(p.userId)) && <span className="text-[10px] text-text-muted shrink-0">invited</span>}
            </label>
          )
        })}
      </div>
      <button type="button" disabled={!picked.length || send.isPending} onClick={() => send.mutate()}
        className="w-full h-8 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50">
        {send.isPending ? <Loader2 size={13} className="animate-spin" /> : live ? <Phone size={13} /> : <UserPlus size={13} />}
        {picked.length ? (live ? `Ring ${picked.length}` : `Invite ${picked.length}`) : (live ? 'Pick people to ring' : 'Pick people to invite')}
      </button>
    </div>
  )
}

/** Email the call's link to people without an account (auditors, vendors). */
function EmailInvite({ meetingId, guestsOff }) {
  const [text, setText] = useState('')
  const emails = text.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)
  const bad = emails.filter(e => !EMAIL_RE.test(e))
  const send = useMutation({
    mutationFn: () => collabApi.invitePeople(meetingId, { emails }),
    onSuccess: (r) => {
      const x = unwrapOne(r) || {}
      toast.success(`Link emailed to ${x.emailed || 0} ${x.emailed === 1 ? 'person' : 'people'}`)
      if (x.guestsOff) toast('Guests are off for this call — turn them on below, or they cannot get in', { icon: '⚠️', duration: 8000 })
      setText('')
    },
    onError: (e) => toast.error(errMsg(e, 'Could not send the emails')),
  })
  return (
    <div className="space-y-2">
      <textarea value={text} onChange={e => setText(e.target.value)} rows={2}
        placeholder="name@auditfirm.com, other@vendor.com"
        className="w-full rounded-ctl border border-border glass-field px-3 py-2 text-xs text-text-primary" />
      <p className="text-[11px] text-text-muted leading-snug">
        They get the link by email, enter their name, and someone in the call lets them in. Up to 10 at a time.
        {guestsOff && <span className="text-status-warn-fg"> Guests are off for this call — turn them on below first.</span>}
      </p>
      {bad.length > 0 && <p className="text-[11px] text-status-fail-fg">Not an email address: {bad.slice(0, 3).join(', ')}</p>}
      <button type="button" disabled={!emails.length || bad.length > 0 || send.isPending} onClick={() => send.mutate()}
        className="w-full h-8 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50">
        {send.isPending ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />} Email the link
      </button>
    </div>
  )
}

/**
 * Post the link in a chat — to a person (opens or reuses your direct chat with
 * them) or to a group or channel you are in.
 */
function ChatPicker({ title, url, onSent }) {
  const [q, setQ] = useState('')
  const { data: convRaw, isLoading: loadingConvs } = useQuery({ queryKey: ['call-share-chats'], queryFn: () => chatApi.conversations(), staleTime: 30_000, retry: false })
  const { data: peopleRaw, isLoading: loadingPeople } = useQuery({ queryKey: ['chat-people'], queryFn: () => chatApi.people(), staleTime: 60_000, retry: false })
  const convs = useMemo(() => chatList(convRaw).filter(c => !c.archived && c.kind !== 'DIRECT'), [convRaw])
  const people = useMemo(() => chatList(peopleRaw), [peopleRaw])
  const term = q.trim().toLowerCase()
  const shownConvs = convs.filter(c => !term || String(c.name || '').toLowerCase().includes(term)).slice(0, 20)
  const shownPeople = people.filter(p => !term || `${p.name} ${p.email || ''}`.toLowerCase().includes(term)).slice(0, 30)
  const text = `Join the call "${title || 'Call'}": ${url}`
  const send = useMutation({
    mutationFn: async (target) => {
      let convId = target.convId
      if (!convId) convId = chatOne(await chatApi.create({ kind: 'DIRECT', userId: target.userId }))?.id
      if (!convId) throw new Error('No conversation')
      return chatApi.send(convId, text, [])
    },
    onSuccess: (_r, target) => { toast.success(`Link sent to ${target.name}`); onSent?.() },
    onError: (e) => toast.error(errMsg(e, 'Could not send the link')),
  })
  const loading = loadingConvs || loadingPeople
  const row = (key, Icon, name, sub, target) => (
    <button key={key} type="button" disabled={send.isPending} onClick={() => send.mutate(target)}
      className="w-full text-left px-3 py-1.5 text-xs hover:bg-surface-overlay flex items-center gap-2 disabled:opacity-60">
      <Icon size={12} className="text-text-muted shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block truncate">{name}</span>
        {sub && <span className="block truncate text-[10px] text-text-muted">{sub}</span>}
      </span>
      {send.isPending && send.variables?.name === name ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} className="text-text-muted" />}
    </button>
  )
  return (
    <div className="rounded-ctl border border-border overflow-hidden">
      <div className="flex items-center gap-1.5 px-2 h-8 border-b border-border-subtle">
        <Search size={12} className="text-text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person or a chat"
          className="flex-1 min-w-0 bg-transparent text-xs focus:outline-none placeholder:text-text-faint" />
      </div>
      <div className="max-h-56 overflow-y-auto py-1">
        {loading && <p className="px-3 py-2 text-[11px] text-text-muted">Loading…</p>}
        {!loading && shownConvs.length === 0 && shownPeople.length === 0 && <p className="px-3 py-2 text-[11px] text-text-muted">Nobody found</p>}
        {shownPeople.length > 0 && <p className="px-3 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted">People</p>}
        {shownPeople.map(p => row(`p${p.userId}`, User, p.name, p.email, { userId: p.userId, name: p.name }))}
        {shownConvs.length > 0 && <p className="px-3 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted">Groups and channels</p>}
        {shownConvs.map(c => row(`c${c.id}`, c.kind === 'CHANNEL' ? Hash : Users, c.name, null, { convId: c.id, name: c.name }))}
      </div>
    </div>
  )
}

/**
 * "Invite" for a meeting that has not started yet: the same panel as Invite
 * inside the call, so people and the link can go out days ahead.
 */
export function InviteLinkButton({ meetingId, title, className }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div ref={box} className={cn('relative', className)}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        title="Invite people to this meeting's call"
        className="glass-button inline-flex items-center gap-1.5 h-7 px-3 rounded-ctl text-xs font-medium text-text-primary hover:shadow-hover">
        <Link2 size={13} /> Invite
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 z-50">
          <CallSharePanel meetingId={meetingId} title={title} onClose={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}

/**
 * One click: fetch (or create) the meeting's link and put it on the clipboard.
 * If the browser refuses the copy, the link is shown so it can be copied by hand.
 */
export async function copyInviteLink(meetingId) {
  let url = ''
  try {
    const l = unwrapOne(await collabApi.callLink(meetingId))
    url = `${window.location.origin}${l.path}`
    await navigator.clipboard.writeText(url)
    toast.success('Guest link copied — paste it into your email or chat', { id: `invite-${meetingId}` })
  } catch (e) {
    if (url) toast(`Copy this link: ${url}`, { id: `invite-${meetingId}`, duration: 15000, icon: '🔗' })
    else toast.error(errMsg(e, 'Could not get a link for this meeting'))
  }
}
