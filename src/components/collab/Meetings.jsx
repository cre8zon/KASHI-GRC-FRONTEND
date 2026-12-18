import { useMemo, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { Calendar, ExternalLink, Users, Plus, X, Video, Phone, Repeat, Globe2, Check, HelpCircle } from 'lucide-react'
import { collabApi, unwrapList, unwrapOne, errMsg } from '../../api/collab.api'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Modal } from '../ui/Modal'
import { cn } from '../../lib/cn'
import toast from 'react-hot-toast'
import { joinMeetingCall, startCall } from './call/callStore'
import { copyInviteLink } from './call/CallControls'
import { RoomsPanel } from './Rooms'
import { PeopleMultiSelect } from './PeopleMultiSelect'
import { GlassSelect } from '../ui/GlassSelect'
import { appZone, allZones, toZonedInput, fromZonedInput, wallParts, zonedMoment, zoneLabel as zoneLabelOf } from '../../lib/timeZone'

/**
 * Collaboration meetings — shared pieces: labels and time helpers, the list
 * row, the schedule / edit form, Call now, and the workspace Meetings tab.
 * Who may schedule, who can be invited and who runs a meeting are decided by
 * the server (CollabMeetingService); the UI shows what it is told.
 *
 * Meetings and calls are different things:
 *   a MEETING is scheduled — Scheduled → Held / Cancelled, with an agenda;
 *   a CALL (kind CALL: Call now, a chat call, a room drop-in) is Live until the
 *   last person leaves, then Ended with a duration. Calls stay out of the
 *   meeting agenda unless someone wrote notes on them.
 */
export const KIND_LABEL = {
  // Nouns, because rows read "10:00 · Status call · Internal" — a bare
  // "Status · Internal" looked like two field labels.
  OPENING: 'Opening meeting', WALKTHROUGH: 'Walkthrough', STATUS: 'Status call',
  CLOSING: 'Closing meeting', INTERNAL: 'Internal meeting', OTHER: 'Meeting', CALL: 'Call',
}
/** Kinds a person can pick in the form — CALL is made by Call now, not chosen. */
const PICKABLE_KINDS = ['OPENING', 'WALKTHROUGH', 'STATUS', 'CLOSING', 'INTERNAL', 'OTHER']
export const PROVIDER_LABEL = { EMBEDDED: 'KashiGuard call', NONE: 'No link', TEAMS: 'Teams', ZOOM: 'Zoom', MEET: 'Google Meet', OTHER: 'Link' }
export const RESPONSE_LABEL = { ACCEPTED: 'Going', TENTATIVE: 'Maybe', DECLINED: 'Not going' }

export const isCall = (m) => m?.kind === 'CALL' || !!m?.isCall

/**
 * "Join" belongs on a row only while the call is on: the SERVER says so
 * (joinable — from 15 minutes before a meeting until two hours after it, or
 * while a call is live). Comparing timestamps here would compare the server's
 * clock with the browser's. The fallback keeps old cached payloads working.
 */
export const callOpen = (m) => (m?.joinable !== undefined
  ? !!m.joinable
  : !!m?.inApp && m?.status !== 'CANCELLED')
/** May the call be entered at all — early included (the meeting page offers "Join early"). */
export const canEnter = (m) => (m?.canJoin !== undefined ? !!m.canJoin : callOpen(m))

/** Whether in-app calls are available here, and whether the caller may start one. */
export function useCallOptions() {
  const { data } = useQuery({ queryKey: ['collab-call-options'], queryFn: () => collabApi.callOptions(), staleTime: 5 * 60e3 })
  return unwrapOne(data) || {}
}
export const MEETING_STATUS = {
  SCHEDULED: { label: 'Scheduled', color: 'blue' },
  HELD:      { label: 'Held',      color: 'green' },
  CANCELLED: { label: 'Cancelled', color: 'gray' },
}

/**
 * The zone the person reads times in — their profile's (lib/timeZone), which
 * is usually the computer's. Sent with every time we save, so the server
 * knows which clock "10:00" was meant on and steps repeats on that clock.
 */
export const localZone = () => appZone()
/** "Kolkata (GMT+5:30)" — the viewer's zone, for labels. */
export const zoneLabel = (z) => zoneLabelOf(z || appZone())

export const fmtDateTime = (s) => {
  if (!s) return '—'
  const d = new Date(s)
  if (isNaN(d)) return s
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
export const fmtTime = (s) => {
  if (!s) return ''
  const d = new Date(s)
  return isNaN(d) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}
/** "in 25 min", "in 3 h", "tomorrow", "in 4 days" — how far off a start is. Null once it has started. */
export const startsIn = (s) => {
  const t = new Date(s).getTime()
  if (isNaN(t)) return null
  const min = Math.round((t - Date.now()) / 60000)
  if (min <= 0) return null
  if (min < 60) return `in ${min} min`
  if (min < 24 * 60) return `in ${Math.round(min / 60)} h`
  const days = Math.round(min / (24 * 60))
  return days === 1 ? 'tomorrow' : `in ${days} days`
}
export const fmtDuration = (min) => {
  if (min == null) return ''
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
}

/**
 * A moment as the "YYYY-MM-DDTHH:MM" a datetime-local input wants — on the
 * chosen clock (the person's zone, or the zone picked for this meeting), not
 * the computer's. And back: what they typed, read on that clock, as an ISO
 * instant for the server.
 */
export const toLocalInput = (d, z) => toZonedInput(d, z || appZone())
const toInput = (s, z) => (s ? toZonedInput(s, z || appZone()) : '')
export const fromInput = (v, z) => fromZonedInput(v, z || appZone())
const SIDE_LABEL = { CLIENT: 'Organisation', FIRM: 'Audit firm' }

const RULE_LABEL = { DAILY: 'Every day', WEEKDAYS: 'Every weekday', WEEKLY: 'Every week' }
/** "Every weekday until 5 Nov" — from seriesRule "WEEKDAYS|2026-11-05"; "Repeats" for older series. */
export function seriesLabel(m) {
  const raw = m?.seriesRule || m?.rule
  if (!m?.repeats && !raw) return ''
  const [rule, until] = String(raw || '').split('|')
  const base = RULE_LABEL[rule] || 'Repeats'
  return until ? `${base} until ${new Date(until + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : base
}
/**
 * A repeating meeting as ONE row: keep its next occurrence (the list must be
 * in date order) and note how many are left. Non-repeating meetings pass through.
 */
export function collapseSeries(list) {
  const left = {}
  list.forEach(m => { if (m.seriesRef) left[m.seriesRef] = (left[m.seriesRef] || 0) + 1 })
  const seen = new Set()
  return list.filter(m => !m.seriesRef || (!seen.has(m.seriesRef) && seen.add(m.seriesRef)))
    .map(m => (m.seriesRef && m.seriesLeft == null ? { ...m, seriesLeft: left[m.seriesRef] } : m))
}

/** Save the meeting as an .ics file ("Add to calendar"). */
export async function downloadIcs(m) {
  try {
    const r = await collabApi.meetingIcs(m.id)
    const blob = r?.data instanceof Blob ? r.data : new Blob([r?.data || ''], { type: 'text/calendar' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${String(m.title || 'meeting').replace(/[^\w\- ]+/g, '').trim() || 'meeting'}.ics`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  } catch (e) {
    toast.error(errMsg(e, 'Could not get the calendar file'))
  }
}

/** "Live · 3 in", or "Ended · 12 min" for a call. */
export function LiveBadge({ m, className }) {
  if (isCall(m) && m.callState === 'MISSED') {
    return <span className={cn('text-[11px] font-medium text-status-fail-fg whitespace-nowrap', className)}>Not answered</span>
  }
  if (isCall(m) && m.callState === 'ENDED') {
    return <span className={cn('text-[11px] text-text-muted whitespace-nowrap', className)}>Ended{m.durationMinutes ? ` · ${fmtDuration(m.durationMinutes)}` : ''}</span>
  }
  const n = m?.liveCount
  if (!callOpen(m) || (!isCall(m) && !n)) return null
  return (
    <span className={cn('inline-flex items-center gap-1 text-[11px] font-medium text-status-pass-fg whitespace-nowrap', className)}>
      <span className="w-1.5 h-1.5 rounded-full bg-status-pass-fg animate-pulse" aria-hidden />
      Live{n ? ` · ${n} in` : ''}
    </span>
  )
}

/** One meeting (or call) in a list. */
export function MeetingRow({ m, onOpen, showWorkspace }) {
  const call = isCall(m)
  const live = callOpen(m)
  const upcoming = m.status === 'SCHEDULED' && !live && new Date(m.endsAt || m.startsAt) >= new Date()
  // A date that has passed is no longer "Scheduled". Nobody joined an in-app
  // one (joining marks it Held); for Teams/Zoom/none we cannot tell, so it is
  // just over.
  const st = m.status === 'SCHEDULED' && !upcoming && !live
    ? (m.inApp ? { label: 'Not held', color: 'gray' } : { label: 'Ended', color: 'gray' })
    : MEETING_STATUS[m.status] || MEETING_STATUS.SCHEDULED
  const series = m.repeats && m.seriesLeft != null
  const soon = upcoming ? startsIn(m.startsAt) : null
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen() }}
      className={cn('w-full text-left px-4 py-2.5 border-b border-border-subtle last:border-0 hover:bg-surface-overlay/50 flex items-center gap-3 cursor-pointer',
        live && 'bg-status-pass-bg/40')}>
      <div className="w-12 shrink-0 text-center">
        {series && <p className="text-[9px] uppercase tracking-wide text-brand-ink font-semibold">Next</p>}
        <p className="text-[10px] uppercase text-text-muted">{new Date(m.startsAt).toLocaleDateString(undefined, { month: 'short' })}</p>
        <p className="text-lg leading-5 font-semibold text-text-primary">{wallParts(m.startsAt).day}</p>
      </div>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm truncate flex items-center gap-1.5', m.status === 'CANCELLED' ? 'line-through text-text-muted' : 'text-text-primary')}>
          {call && <Phone size={12} className="shrink-0 text-text-muted" />}
          {m.repeats && <Repeat size={12} className="shrink-0 text-text-muted" />}
          <span className="truncate">{m.title}</span>
        </p>
        <p className="text-[11px] text-text-muted truncate">
          {fmtTime(m.startsAt)}{m.endsAt && !call ? `–${fmtTime(m.endsAt)}` : ''}
          {!call && ` · ${KIND_LABEL[m.kind] || m.kind}`}
          {showWorkspace ? ` · ${m.workspaceName || 'Internal'}` : ''}
          {m.roomName ? ` · ${m.roomName} room` : ''}
          {m.repeats ? ` · ${seriesLabel(m)}${series ? ` · ${m.seriesLeft} to go` : ''}` : ''}
          {' · '}<Users size={10} className="inline -mt-0.5" /> {(m.attendees || []).length}
          {m.myResponse ? ` · ${RESPONSE_LABEL[m.myResponse]}` : ''}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <LiveBadge m={m} />
        {soon && <span className="text-[11px] text-text-secondary whitespace-nowrap">{soon}</span>}
        {live && (
          <Button size="xs" icon={Video} onClick={e => { e.stopPropagation(); joinMeetingCall(m.id) }}>Join</Button>
        )}
        {!m.inApp && upcoming && m.joinUrl && (
          <a href={m.joinUrl} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-xs text-brand-ink hover:underline">
            <ExternalLink size={12} /> Join
          </a>
        )}
        {!call && !live && (m.status !== 'SCHEDULED' || !soon) && <Badge label={st.label} colorTag={st.color} />}
      </div>
    </div>
  )
}

/** Going / Maybe / Not going, for the person viewing an invitation. */
export function RsvpBar({ m, onChanged }) {
  const { mutate, isPending, variables } = useMutation({
    mutationFn: (response) => collabApi.respond(m.id, response),
    onSuccess: (r, response) => { toast.success(response === 'DECLINED' ? 'Declined — the organiser is told' : 'Answer saved'); onChanged?.(unwrapOne(r)) },
    onError: (e) => toast.error(errMsg(e, 'Could not save your answer')),
  })
  const opts = [['ACCEPTED', 'Going', Check], ['TENTATIVE', 'Maybe', HelpCircle], ['DECLINED', 'Not going', X]]
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs text-text-secondary">Going?</span>
      <div className="inline-flex rounded-ctl border border-border overflow-hidden">
        {opts.map(([k, label, Icon]) => (
          <button key={k} type="button" disabled={isPending} onClick={() => mutate(k)}
            className={cn('h-7 px-2.5 text-xs inline-flex items-center gap-1 border-r border-border last:border-0 transition-colors',
              m.myResponse === k ? 'bg-brand-500 text-brand-on font-medium' : 'text-text-secondary hover:bg-surface-overlay',
              isPending && variables === k && 'opacity-60')}>
            <Icon size={12} /> {label}
          </button>
        ))}
      </div>
    </div>
  )
}

const REPEATS = [['NONE', 'Does not repeat'], ['WEEKDAYS', 'Every weekday (Mon–Fri)'], ['DAILY', 'Every day'], ['WEEKLY', 'Every week']]
const inAMonth = () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return toLocalInput(d).slice(0, 10) }

/**
 * Which clock a meeting's times are on. Not a question every time: it is the
 * person's own zone, shown as a line, with "Change" for the rare meeting
 * planned on someone else's hours (an auditor's office in Dubai). The typed
 * times stay as typed and are read on the new clock — "10:00" means 10:00
 * there. Invitees always see it on their own clocks.
 */
function MeetingZone({ value, onChange }) {
  const [open, setOpen] = useState(false)
  const z = value || appZone()
  const mine = z === appZone()
  const zones = useMemo(() => allZones(), [])
  return (
    <div className="-mt-1">
      <p className="text-[11px] text-text-muted flex items-center gap-1 flex-wrap">
        <Globe2 size={11} /> {mine ? 'Your time zone' : 'Time zone'}: <span className="text-text-secondary">{zoneLabel(z)}</span>
        <button type="button" onClick={() => setOpen(o => !o)} className="text-brand-ink hover:underline ml-1">{open ? 'Done' : 'Change'}</button>
        {!mine && <button type="button" onClick={() => { onChange(appZone()); setOpen(false) }} className="text-brand-ink hover:underline ml-1">Use mine</button>}
        <span className="ml-1">· Invitees see it on their own clocks.</span>
      </p>
      {open && (
        <GlassSelect value={z} onChange={e => onChange(e.target.value)}
          className="mt-1.5 w-full h-8 rounded-ctl border border-border bg-surface-raised px-2 text-xs text-text-primary">
          {zones.map(x => <option key={x} value={x}>{zoneLabel(x)}</option>)}
        </GlassSelect>
      )}
    </div>
  )
}

/**
 * Schedule a meeting, or edit one (meeting = existing record).
 * workspaceId fixes the workspace (from a workspace tab); without it the
 * caller picks a workspace or "Internal" from the options the server returns.
 *
 * Moving the start moves the end with it (the length is kept), times are in
 * the viewer's zone (shown), a new meeting can repeat, link to an engagement
 * and go out as a calendar invitation; editing one date of a repeating
 * meeting can move the later dates too.
 */
export function MeetingFormModal({ open, onClose, meeting, workspaceId, onSaved, initialStart }) {
  const isNew = !meeting?.id
  const calls = useCallOptions()
  const [form, setForm] = useState(null)
  const [key, setKey] = useState(null)
  // initialStart: a slot picked on the week view — the form opens at that time.
  const picked = initialStart ? new Date(initialStart) : null
  const token = open ? (meeting?.id ?? `new-${picked && !isNaN(picked) ? picked.getTime() : ''}`) : null
  if (token !== key) {
    setKey(token)
    // A meeting being edited keeps the zone it was planned in; a new one uses
    // the person's. Default start: tomorrow 10:00 on that clock.
    const zone = (meeting?.id && meeting.timeZone) || appZone()
    const today = wallParts(new Date(), zone)
    const start = picked && !isNaN(picked) ? picked : zonedMoment(today.year, today.month, today.day + 1, 10, 0, zone)
    const end = new Date(start.getTime() + 60 * 60 * 1000)
    setForm(meeting?.id ? {
      timeZone: zone,
      workspaceId: meeting.workspaceId ? String(meeting.workspaceId) : '',
      programmeId: meeting.programmeId ? String(meeting.programmeId) : '',
      engagementId: meeting.engagementId ? String(meeting.engagementId) : '',
      title: meeting.title || '', kind: meeting.kind || 'OTHER',
      startsAt: toInput(meeting.startsAt, zone), endsAt: toInput(meeting.endsAt, zone),
      provider: meeting.provider || 'NONE', joinUrl: meeting.joinUrl || '',
      attendeeUserIds: (meeting.attendees || []).map(a => a.userId),
      applyToFollowing: false, emailInvite: true,
    } : {
      workspaceId: workspaceId ? String(workspaceId) : '',
      programmeId: '', engagementId: '', title: '', kind: workspaceId ? 'STATUS' : 'INTERNAL',
      timeZone: zone,
      startsAt: toLocalInput(start, zone), endsAt: toLocalInput(end, zone), provider: calls.enabled ? 'EMBEDDED' : 'NONE', joinUrl: '', attendeeUserIds: [],
      repeat: 'NONE', repeatUntil: inAMonth(), emailInvite: true,
    })
  }
  const f = form || {}
  const set = (k) => (e) => setForm(x => ({ ...x, [k]: e.target.value }))
  // The end follows the start: moving 10:00 → 14:00 keeps a one-hour meeting one hour.
  const setStart = (e) => {
    const v = e.target.value
    setForm(x => {
      const z = x.timeZone || appZone()
      const oldS = new Date(fromInput(x.startsAt, z)), oldE = new Date(fromInput(x.endsAt, z)), newS = new Date(fromInput(v, z))
      const len = !isNaN(oldS) && !isNaN(oldE) && oldE > oldS ? oldE - oldS : 60 * 60 * 1000
      return { ...x, startsAt: v, endsAt: isNaN(newS) ? x.endsAt : toLocalInput(new Date(newS.getTime() + len), z) }
    })
  }

  const { data: optRaw } = useQuery({
    queryKey: ['collab-meeting-options'],
    queryFn: () => collabApi.meetingOptions(),
    enabled: open,
  })
  const opts = unwrapOne(optRaw) || {}
  const workspaces = Array.isArray(opts.workspaces) ? opts.workspaces : []
  const ws = workspaces.find(w => String(w.id) === String(f.workspaceId))
  const programmes = ws?.programmes || []

  const { data: engRaw } = useQuery({
    queryKey: ['collab-linkable', String(f.workspaceId || '')],
    queryFn: () => collabApi.linkableEngagements(f.workspaceId),
    enabled: open && !!f.workspaceId,
    staleTime: 60e3,
  })
  const engagements = unwrapList(engRaw)

  const { data: peopleRaw, isLoading: loadingPeople } = useQuery({
    queryKey: ['collab-eligible-attendees', f.workspaceId || 'internal', f.programmeId || ''],
    queryFn: () => collabApi.eligibleAttendees(f.workspaceId || null, f.programmeId || null),
    enabled: open && !!form,
  })
  const people = unwrapList(peopleRaw)

  const { mutate, isPending } = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title, kind: f.kind, startsAt: fromInput(f.startsAt, f.timeZone), endsAt: fromInput(f.endsAt, f.timeZone),
        provider: f.provider, joinUrl: f.provider === 'NONE' || f.provider === 'EMBEDDED' ? null : (f.joinUrl || null),
        attendeeUserIds: f.attendeeUserIds, timeZone: f.timeZone || localZone(),
        engagementId: f.workspaceId && f.engagementId ? f.engagementId : null,
      }
      if (isNew) {
        body.workspaceId = f.workspaceId || null
        body.programmeId = f.workspaceId && f.programmeId ? f.programmeId : null
        body.repeat = f.repeat
        body.repeatUntil = f.repeat === 'NONE' ? null : f.repeatUntil
        body.emailInvite = !!f.emailInvite
        return collabApi.createMeeting(body)
      }
      if (meeting.repeats && f.applyToFollowing) body.applyToFollowing = true
      return collabApi.updateMeeting(meeting.id, body)
    },
    onSuccess: (r) => {
      const saved = unwrapOne(r)
      const what = isNew ? (f.repeat !== 'NONE' ? 'Repeating meeting scheduled' : 'Meeting scheduled') : 'Meeting updated'
      if (isNew && f.provider === 'EMBEDDED' && saved?.id) {
        // An in-app meeting: offer its guest link now, so it can go out with
        // the invitation (external auditors, vendors) instead of on the day.
        toast.success((t) => (
          <span className="flex items-center gap-3">
            <span>{what}{f.emailInvite ? ' — invitations emailed' : ''}</span>
            <button type="button" onClick={() => { toast.dismiss(t.id); copyInviteLink(saved.id) }}
              className="shrink-0 px-2 h-7 rounded-ctl text-xs font-medium bg-brand-500 text-brand-on hover:opacity-90">
              Copy guest link
            </button>
          </span>
        ), { duration: 12000 })
      } else {
        toast.success(what)
      }
      onSaved?.(saved); onClose()
    },
    onError: (e) => toast.error(errMsg(e, 'Could not save the meeting'), { duration: 8000 }),
  })

  const input = 'w-full h-9 rounded-ctl border border-border bg-surface-raised px-3 text-sm text-text-primary'
  const kinds = PICKABLE_KINDS.filter(k => !f.workspaceId || k !== 'INTERNAL')
  const bad = f.startsAt && f.endsAt && new Date(f.endsAt) < new Date(f.startsAt)

  return (
    <Modal open={open} onClose={onClose} size="lg" title={isNew ? 'Schedule a meeting' : 'Edit meeting'}
      subtitle={isNew ? 'Invitees are notified in KashiGuard and can get a calendar invitation by email.' : undefined}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isPending}>Cancel</Button>
          <Button size="sm" onClick={() => mutate()} loading={isPending}
            disabled={!f.title?.trim() || !f.startsAt || bad}>{isNew ? 'Schedule' : 'Save'}</Button>
        </div>
      }>
      {form && (
        <div className="space-y-3">
          {isNew && !workspaceId && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-text-secondary">Where</span>
                <GlassSelect value={f.workspaceId} onChange={e => setForm(x => ({ ...x, workspaceId: e.target.value, programmeId: '', engagementId: '', attendeeUserIds: [],
                    kind: e.target.value ? (x.kind === 'INTERNAL' ? 'STATUS' : x.kind) : 'INTERNAL' }))}
                  className={cn(input, 'mt-1')}>
                  {opts.canScheduleInternal && <option value="">Internal — my organisation only</option>}
                  {!opts.canScheduleInternal && <option value="" disabled>Choose a workspace</option>}
                  {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </GlassSelect>
              </label>
              {f.workspaceId && programmes.length > 0 && (
                <label className="block">
                  <span className="text-xs text-text-secondary">Programme</span>
                  <GlassSelect value={f.programmeId} onChange={e => setForm(x => ({ ...x, programmeId: e.target.value, attendeeUserIds: [] }))}
                    className={cn(input, 'mt-1')}>
                    <option value="">Whole workspace</option>
                    {programmes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </GlassSelect>
                </label>
              )}
            </div>
          )}
          {isNew && workspaceId && programmes.length > 0 && (
            <label className="block">
              <span className="text-xs text-text-secondary">Programme</span>
              <GlassSelect value={f.programmeId} onChange={e => setForm(x => ({ ...x, programmeId: e.target.value, attendeeUserIds: [] }))}
                className={cn(input, 'mt-1')}>
                <option value="">Whole workspace</option>
                {programmes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </GlassSelect>
            </label>
          )}
          <div className="grid grid-cols-3 gap-2">
            <input value={f.title} onChange={set('title')} placeholder="Title, e.g. Opening meeting" className={cn(input, 'col-span-2')} />
            <GlassSelect value={f.kind} onChange={set('kind')} className={input}>
              {(f.kind === 'CALL' ? [...kinds, 'CALL'] : kinds).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </GlassSelect>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs text-text-secondary">Starts</span>
              <input type="datetime-local" value={f.startsAt} onChange={setStart} className={cn(input, 'mt-1 px-2')} />
            </label>
            <label className="block">
              <span className="text-xs text-text-secondary">Ends</span>
              <input type="datetime-local" value={f.endsAt} onChange={set('endsAt')} className={cn(input, 'mt-1 px-2', bad && 'border-status-fail-bd')} />
            </label>
          </div>
          <MeetingZone value={f.timeZone} onChange={(z) => setForm(x => ({ ...x, timeZone: z }))} />
          {bad && <p className="text-[11px] text-status-fail-fg -mt-1">The end is before the start.</p>}

          {isNew && (
            <div className="grid grid-cols-2 gap-2">
              <GlassSelect value={f.repeat} onChange={set('repeat')} className={input}>
                {REPEATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </GlassSelect>
              {f.repeat !== 'NONE' && (
                <label className="flex items-center gap-2">
                  <span className="text-xs text-text-secondary whitespace-nowrap">until</span>
                  <input type="date" value={f.repeatUntil} onChange={set('repeatUntil')} className={cn(input, 'px-2')} />
                </label>
              )}
            </div>
          )}
          {!isNew && meeting.repeats && (
            <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
              <input type="checkbox" checked={!!f.applyToFollowing} onChange={e => setForm(x => ({ ...x, applyToFollowing: e.target.checked }))}
                className="h-4 w-4 accent-brand-500" />
              Apply the new time and title to the later dates of this series too
            </label>
          )}

          <div className="grid grid-cols-3 gap-2">
            <GlassSelect value={f.provider} onChange={set('provider')} className={input}>
              {Object.entries(PROVIDER_LABEL).filter(([k]) => k !== 'EMBEDDED' || calls.enabled || f.provider === 'EMBEDDED')
                .map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </GlassSelect>
            {f.provider === 'EMBEDDED' && (
              <p className="col-span-2 self-center text-[11px] text-text-muted">Invitees join from KashiGuard — no outside link needed.</p>
            )}
            {f.provider !== 'NONE' && f.provider !== 'EMBEDDED' && (
              <input value={f.joinUrl} onChange={set('joinUrl')} placeholder="https://…" className={cn(input, 'col-span-2')} />
            )}
          </div>

          {f.workspaceId && engagements.length > 0 && (
            <label className="block">
              <span className="text-xs text-text-secondary">About an engagement (optional)</span>
              <GlassSelect value={f.engagementId} onChange={set('engagementId')} className={cn(input, 'mt-1')}>
                <option value="">Not linked</option>
                {engagements.map(e => <option key={e.id} value={e.id}>{e.ref ? `${e.ref} · ` : ''}{e.name}</option>)}
              </GlassSelect>
            </label>
          )}

          <div>
            <span className="text-xs font-medium text-text-secondary">Invite</span>
            <div className="mt-1">
              <PeopleMultiSelect people={people} loading={loadingPeople} value={f.attendeeUserIds || []}
                onChange={(ids) => setForm(x => ({ ...x, attendeeUserIds: ids }))}
                sideLabel={f.workspaceId ? (s) => SIDE_LABEL[s] || s : undefined}
                placeholder="Search people to invite…" emptyText="Nobody can be invited here." />
            </div>
            {f.workspaceId && f.programmeId && (
              <p className="text-[11px] text-text-muted mt-1">The audit firm's people can be invited when they are on this programme.</p>
            )}
          </div>
          {isNew && (
            <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
              <input type="checkbox" checked={!!f.emailInvite} onChange={e => setForm(x => ({ ...x, emailInvite: e.target.checked }))}
                className="h-4 w-4 accent-brand-500" />
              Email a calendar invitation (.ics) to everyone invited
            </label>
          )}
        </div>
      )}
    </Modal>
  )
}

/** Small chip list of attendees. */
export function AttendeeChips({ attendees = [], onRemove }) {
  return (
    <div className="flex flex-wrap gap-1">
      {attendees.map(a => (
        <span key={a.userId} className="text-[11px] px-1.5 py-0.5 rounded-full bg-surface-overlay text-text-secondary inline-flex items-center gap-1">
          {a.name}
          {onRemove && <button type="button" onClick={() => onRemove(a.userId)} aria-label="Remove"><X size={10} /></button>}
        </span>
      ))}
    </div>
  )
}

/** Workspace › Meetings tab. */
export function WorkspaceMeetingsTab({ workspaceId, archived, onOpen }) {
  const [creating, setCreating] = useState(false)
  const [calling, setCalling] = useState(false)
  const calls = useCallOptions()
  const { data: raw, isLoading, refetch } = useQuery({
    queryKey: ['collab-ws-meetings', String(workspaceId)],
    queryFn: () => collabApi.workspaceMeetings(workspaceId),
    refetchInterval: 60_000,
  })
  const { data: optRaw } = useQuery({ queryKey: ['collab-meeting-options'], queryFn: () => collabApi.meetingOptions() })
  // Per workspace, not global: the options list only the workspaces where the
  // caller may schedule (owner, MEMBER, or the meeting permission).
  const optWorkspaces = unwrapOne(optRaw)?.workspaces
  const canSchedule = !archived && Array.isArray(optWorkspaces)
    && optWorkspaces.some(w => String(w.id) === String(workspaceId) && w.canSchedule !== false)
  const all = unwrapList(raw)
  const now = new Date()
  const liveCalls = all.filter(m => isCall(m) && callOpen(m))
  const meetings = all.filter(m => !isCall(m) || m.hasMinutes)
  const upcoming = collapseSeries(meetings.filter(m => m.status === 'SCHEDULED' && new Date(m.endsAt || m.startsAt) >= now)
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)))
  const upIds = new Set(upcoming.map(m => m.seriesRef || m.id))
  const past = meetings.filter(m => !(m.status === 'SCHEDULED' && new Date(m.endsAt || m.startsAt) >= now) && !(m.seriesRef && upIds.has(m.seriesRef) && m.status === 'SCHEDULED'))
  const recentCalls = all.filter(m => isCall(m) && !callOpen(m) && !m.hasMinutes).slice(0, 8)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-text-muted">Meetings in this workspace, with their agenda, minutes, decisions and follow-ups.</p>
        <div className="flex items-center gap-2">
          {calls.canStart && !archived && <Button variant="secondary" size="sm" icon={Phone} onClick={() => setCalling(true)}>Call now</Button>}
          {canSchedule && <Button size="sm" icon={Plus} onClick={() => setCreating(true)}>Meeting</Button>}
        </div>
      </div>
      {liveCalls.length > 0 && (
        <Section title="Live now" icon={Video}>
          {liveCalls.map(m => <MeetingRow key={m.id} m={m} onOpen={() => onOpen(m.id)} />)}
        </Section>
      )}
      {calls.enabled && <RoomsPanel workspaceId={Number(workspaceId)} archived={archived} compact />}
      {isLoading ? <p className="text-xs text-text-muted">Loading…</p> : (
        <>
          <Section title="Upcoming" empty="Nothing scheduled.">
            {upcoming.map(m => <MeetingRow key={m.id} m={m} onOpen={() => onOpen(m.id)} />)}
          </Section>
          <Section title="Earlier" empty="No earlier meetings.">
            {past.map(m => <MeetingRow key={m.id} m={m} onOpen={() => onOpen(m.id)} />)}
          </Section>
          {recentCalls.length > 0 && (
            <Section title="Recent calls" icon={Phone}>
              {recentCalls.map(m => <MeetingRow key={m.id} m={m} onOpen={() => onOpen(m.id)} />)}
            </Section>
          )}
        </>
      )}
      <MeetingFormModal open={creating} onClose={() => setCreating(false)} workspaceId={workspaceId}
        onSaved={(m) => { refetch(); if (m?.id) onOpen(m.id) }} />
      <CallNowModal open={calling} onClose={() => setCalling(false)} workspaceId={workspaceId} onStarted={() => refetch()} />
    </div>
  )
}

/**
 * Call now — start an in-app call at once. Picking people is optional: they
 * are rung; you can also start alone and add people (or send the link) from
 * inside the call. It is saved as a call record, so notes can be kept.
 */
export function CallNowModal({ open, onClose, workspaceId, onStarted }) {
  const [wsId, setWsId] = useState(workspaceId ? String(workspaceId) : '')
  const [programmeId, setProgrammeId] = useState('')
  const [title, setTitle] = useState('')
  const [picked, setPicked] = useState([])
  const [was, setWas] = useState(false)
  if (open !== was) {
    setWas(open)
    if (open) { setWsId(workspaceId ? String(workspaceId) : ''); setProgrammeId(''); setTitle(''); setPicked([]) }
  }
  const { data: optRaw } = useQuery({ queryKey: ['collab-meeting-options'], queryFn: () => collabApi.meetingOptions(), enabled: open })
  const opts = unwrapOne(optRaw) || {}
  const workspaces = Array.isArray(opts.workspaces) ? opts.workspaces : []
  const programmes = workspaces.find(w => String(w.id) === String(wsId))?.programmes || []
  const { data: peopleRaw, isLoading } = useQuery({
    queryKey: ['collab-eligible-attendees', wsId || 'internal', programmeId || ''],
    queryFn: () => collabApi.eligibleAttendees(wsId || null, programmeId || null),
    enabled: open,
  })
  const people = unwrapList(peopleRaw)
  const { mutate, isPending } = useMutation({
    mutationFn: () => collabApi.callNow({ workspaceId: wsId || null, programmeId: wsId && programmeId ? programmeId : null,
      title: title.trim() || null, attendeeUserIds: picked, timeZone: localZone() }),
    onSuccess: (r) => { const x = unwrapOne(r); startCall(x); onStarted?.(x); onClose() },
    onError: (e) => toast.error(errMsg(e, 'Could not start the call')),
  })
  const input = 'w-full h-9 rounded-ctl border border-border bg-surface-raised px-3 text-sm text-text-primary'
  return (
    <Modal open={open} onClose={onClose} size="md" title="Call now"
      subtitle="The people you pick are rung. You can add more, or send the link, from inside the call."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isPending}>Cancel</Button>
          <Button size="sm" icon={Phone} onClick={() => mutate()} loading={isPending}>
            {picked.length ? `Call ${picked.length}` : 'Start call'}
          </Button>
        </div>
      }>
      <div className="space-y-3">
        {!workspaceId && (
          <GlassSelect value={wsId} onChange={e => { setWsId(e.target.value); setProgrammeId(''); setPicked([]) }} className={input}>
            <option value="">Internal — my organisation only</option>
            {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </GlassSelect>
        )}
        {wsId && programmes.length > 0 && (
          <GlassSelect value={programmeId} onChange={e => { setProgrammeId(e.target.value); setPicked([]) }} className={input}>
            <option value="">Whole workspace</option>
            {programmes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </GlassSelect>
        )}
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="What about? (optional)" className={input} />
        <div>
          <span className="text-xs font-medium text-text-secondary">Who (optional)</span>
          <div className="mt-1">
            <PeopleMultiSelect people={people} loading={isLoading} value={picked} onChange={setPicked}
              sideLabel={wsId ? (s) => SIDE_LABEL[s] || s : undefined}
              placeholder="Search people to call…" emptyText="Nobody to call here." />
          </div>
        </div>
      </div>
    </Modal>
  )
}

export function Section({ title, empty, children, actions, icon: Icon = Calendar }) {
  const has = Array.isArray(children) ? children.length > 0 : !!children
  return (
    <div className="rounded-card border border-border glass-card overflow-hidden">
      <div className="px-4 py-2 border-b border-border-subtle flex items-center justify-between">
        <p className="text-xs font-medium text-text-secondary flex items-center gap-1.5"><Icon size={12} /> {title}</p>
        {actions}
      </div>
      {has ? children : <p className="px-4 py-5 text-xs text-text-muted text-center">{empty}</p>}
    </div>
  )
}
