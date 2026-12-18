import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Video, Settings2, CalendarClock, Users, Plus, X, Repeat, Trash2, AlertTriangle, Check, Loader2, StickyNote, Globe2, UserPlus, FileText, DoorOpen, Link2 } from 'lucide-react'
import { collabApi, unwrapOne, errMsg } from '../../api/collab.api'
import { PageLayout } from '../../components/layout/PageLayout'
import { Card, CardHeader, CardBody } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Modal, ConfirmDialog } from '../../components/ui/Modal'
import { Skeleton } from '../../components/ui/EmptyState'
import { MeetingRow, Section, seriesLabel, fmtTime, fmtDuration, localZone, zoneLabel, isCall } from '../../components/collab/Meetings'
import { RoomModal, Avatars, livePeople } from '../../components/collab/Rooms'
import { InviteLinkButton } from '../../components/collab/call/CallControls'
import { joinRoomCall } from '../../components/collab/call/callStore'
import { cn } from '../../lib/cn'
import { addDaysZoned, dayKey, fromZonedDateTime, relativeDay, toZonedInput, wallParts } from '../../lib/timeZone'
import toast from 'react-hot-toast'
import { GlassSelect } from '../../components/ui/GlassSelect'

/**
 * Collaboration › Room — a place you drop into, not a list of records:
 *   the live stage (who is in, for how long, one Join),
 *   the room's notes (open items that carry over between sessions),
 *   its ONE standing schedule (edited in place — saving replaces it),
 *   one-off meetings coming up, and past sessions as a short history,
 *   members with who is in the room now.
 * Every call here leaves a record (a scheduled meeting, or the day's drop-in
 * session) with its own minutes, decisions, attendance and follow-ups.
 */
export default function RoomPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [settings, setSettings] = useState(false)
  const [scheduling, setScheduling] = useState(null)      // null | 'schedule' | 'oneoff'
  const [removing, setRemoving] = useState(false)

  const { data: raw, isLoading, isError, refetch } = useQuery({
    queryKey: ['collab-room', id], queryFn: () => collabApi.room(id), refetchInterval: 20_000,
  })
  const r = unwrapOne(raw)
  const refresh = () => { refetch(); qc.invalidateQueries({ queryKey: ['collab-rooms'] }) }
  const open = (mid) => navigate(`/collaboration/meetings/${mid}`)
  const remove = useMutation({
    mutationFn: () => collabApi.removeRoomSchedule(id),
    onSuccess: (x) => { toast.success(`Schedule removed — ${unwrapOne(x)?.removed ?? 0} upcoming date(s) taken off`); setRemoving(false); refresh() },
    onError: (e) => toast.error(errMsg(e, 'Could not remove the schedule')),
  })

  if (isLoading) return <PageLayout title="Room"><div className="px-6 space-y-3"><Skeleton className="h-28" /><Skeleton className="h-64" /></div></PageLayout>
  if (isError || !r?.id) {
    return (
      <PageLayout title="Room" onBack={() => navigate('/collaboration/meetings')}>
        <p className="px-6 text-sm text-text-muted">This room does not exist or you are not a member of it.</p>
      </PageLayout>
    )
  }
  const live = livePeople(r)
  const on = !!live?.length
  const liveIds = new Set((live || []).map(p => String(p.userId)))
  const schedule = r.schedule
  const upcoming = (Array.isArray(r.upcoming) ? r.upcoming : []).filter(m => !m.repeats)
  const past = Array.isArray(r.past) ? r.past : []
  const members = Array.isArray(r.members) ? r.members : []
  const canJoin = r.enabled && !r.archived
  const join = () => joinRoomCall(r.id).then(refresh)
  // How long the session now on has run — the page refetches every 20 s.
  const liveMin = on && r.liveSince ? Math.max(0, Math.round((Date.now() - new Date(r.liveSince).getTime()) / 60000)) : null
  const liveFor = liveMin == null || isNaN(liveMin) ? '' : liveMin < 1 ? 'just started' : fmtDuration(liveMin)
  // The room's call link hangs off any of its meetings (it is the same link for all of them).
  const anchorMeetingId = schedule?.nextId || upcoming[0]?.id || past[0]?.id || null

  return (
    <PageLayout title={r.name}
      subtitle={`${r.workspaceName || 'Internal room'} · ${members.length} member${members.length === 1 ? '' : 's'}${schedule ? ` · ${seriesLabel({ repeats: true, seriesRule: schedule.rule })}` : ''}`}
      onBack={() => navigate('/collaboration/meetings')}
      actions={r.canManage
        ? <Button variant="secondary" size="sm" icon={Settings2} onClick={() => setSettings(true)}>Room settings</Button>
        : null}>
      {/* The page scrolls as one; the right column stays in view beside it. */}
      <div className="px-6 pt-1 pb-6">
        <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4 min-w-0">
            {/* The stage: who is in the room right now — or when it next fills. */}
            <div className={cn('rounded-card border px-5 py-4',
              on ? 'border-status-pass-bd bg-status-pass-bg' : 'border-border glass-card')}>
              {on ? (
                <>
                  <p className="text-xs font-semibold text-status-pass-fg inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-status-pass-fg animate-pulse" aria-hidden /> Live now{liveFor ? ` · ${liveFor}` : ''}
                  </p>
                  <div className="mt-3 flex items-center gap-3 flex-wrap">
                    <Avatars people={live} max={6} size="md" />
                    <p className="text-sm text-status-pass-fg flex-1 min-w-[160px]">
                      {live.slice(0, 3).map(p => p.name).join(', ')}{live.length > 3 ? ` and ${live.length - 3} other${live.length - 3 === 1 ? '' : 's'}` : ''} {live.length === 1 ? 'is' : 'are'} in the room
                    </p>
                    {canJoin && <Button size="sm" icon={Video} onClick={join}>Join</Button>}
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-4 flex-wrap">
                  <span className="w-10 h-10 rounded-full bg-brand-500/10 text-brand-ink flex items-center justify-center shrink-0"><DoorOpen size={18} /></span>
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-sm font-semibold text-text-primary">{r.archived ? 'This room is archived' : 'Nobody is in the room'}</p>
                    <p className="text-xs text-text-muted mt-0.5">
                      {r.archived ? 'Sessions and notes stay readable.'
                        : r.next ? `Next: ${new Date(r.next.startsAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                          : 'Drop in any time — the first person in starts today’s session.'}
                    </p>
                  </div>
                  {canJoin && <Button size="sm" icon={Video} onClick={join}>Start a session</Button>}
                </div>
              )}
            </div>

            <RoomNotes room={r} onSaved={() => qc.invalidateQueries({ queryKey: ['collab-room', id] })} />

            {/* One-off meetings only — the regular slot is on the right. */}
            {upcoming.length > 0 && (
              <Section title="Coming up" icon={CalendarClock}>
                {upcoming.map(m => <MeetingRow key={m.id} m={m} onOpen={() => open(m.id)} />)}
              </Section>
            )}

            <Section title="Sessions" icon={Users} empty="No sessions yet. Joining the room starts one, with its own notes.">
              {past.map(m => <SessionRow key={m.id} m={m} roomName={r.name} onOpen={() => open(m.id)} />)}
            </Section>
          </div>

          <div className="space-y-4 min-w-0 lg:sticky lg:top-0">
            {/* Next — the room's one regular slot. */}
            <Card>
              <CardBody className="space-y-3">
                {schedule ? (
                  <>
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-text-muted">Next · {seriesLabel({ repeats: true, seriesRule: schedule.rule })}</p>
                      <p className="mt-1 text-base font-semibold text-text-primary">
                        {new Date(schedule.nextStartsAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                        {' · '}{fmtTime(schedule.nextStartsAt)}{schedule.nextEndsAt ? `–${fmtTime(schedule.nextEndsAt)}` : ''}
                      </p>
                      <p className="text-xs text-text-muted truncate">{schedule.title} · {schedule.remaining} to go</p>
                    </div>
                    {schedule.overlapping > 1 && (
                      <p className="text-[11px] text-status-warn-fg flex items-start gap-1.5">
                        <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                        {schedule.overlapping} schedules overlap, so some days have duplicate meetings. Saving the schedule once replaces them all.
                      </p>
                    )}
                    {r.canSchedule && !r.archived && (
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" icon={Repeat} className="flex-1" onClick={() => setScheduling('schedule')}>Edit schedule</Button>
                        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setRemoving(true)} aria-label="Remove schedule" />
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-text-muted">Schedule</p>
                      <p className="mt-1 text-xs text-text-secondary">No regular slot. Give the room a weekday stand-up or a weekly status call — members are invited once.</p>
                    </div>
                    {r.canSchedule && !r.archived && (
                      <Button size="sm" variant="secondary" icon={Repeat} className="w-full" onClick={() => setScheduling('schedule')}>Set a schedule</Button>
                    )}
                  </>
                )}
                {r.canSchedule && !r.archived && (
                  <button type="button" onClick={() => setScheduling('oneoff')}
                    className="text-xs text-brand-ink hover:underline inline-flex items-center gap-1"><Plus size={12} /> Plan a one-off meeting</button>
                )}
              </CardBody>
            </Card>

            <Members members={members} liveIds={liveIds}
              onAdd={r.canManage && !r.archived ? () => setSettings(true) : null} />

            {canJoin && (
              <div className="rounded-card bg-surface-overlay/60 px-4 py-2.5 flex items-center gap-2">
                <Link2 size={13} className="text-text-muted shrink-0" />
                <p className="min-w-0 flex-1 text-xs text-text-secondary truncate">
                  {anchorMeetingId ? 'Room link · guests ask to join' : 'Room link — after the first session or schedule'}
                </p>
                {anchorMeetingId && <InviteLinkButton meetingId={anchorMeetingId} title={r.name} />}
              </div>
            )}
          </div>
        </div>
      </div>

      <RoomModal room={settings ? r : null} onClose={() => setSettings(false)}
        onDone={(_saved, extra) => { if (extra?.archived) navigate('/collaboration/meetings'); else refresh() }} />
      <ScheduleModal mode={scheduling} room={r} onClose={() => setScheduling(null)}
        onDone={(x) => { refresh(); if (scheduling === 'oneoff' && x?.firstMeetingId) open(x.firstMeetingId) }} />
      <ConfirmDialog open={removing} onClose={() => setRemoving(false)} onCancel={() => setRemoving(false)}
        onConfirm={() => remove.mutate()} loading={remove.isPending}
        title="Remove the room's schedule?"
        message="Its upcoming dates are taken off and members are told. Past sessions and their notes stay." confirmLabel="Remove schedule" />
    </PageLayout>
  )
}

/**
 * One past session on one line: when · what · how long · who came — and
 * whether anything was written down. The meeting page has the rest.
 */
/**
 * Members as a short list — who is in the room first, a green dot for them,
 * a hollow one for everyone else. Six show; the rest are one click away.
 */
function Members({ members, liveIds, onAdd }) {
  const [all, setAll] = useState(false)
  const sorted = [...members].sort((a, b) => Number(liveIds.has(String(b.userId))) - Number(liveIds.has(String(a.userId)))
    || String(a.name || '').localeCompare(String(b.name || '')))
  const shown = all ? sorted : sorted.slice(0, 6)
  const inNow = sorted.filter(p => liveIds.has(String(p.userId))).length
  return (
    <Card>
      <div className="px-4 pt-3 pb-1 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">Members</h3>
          <p className="text-[11px] text-text-muted">{inNow ? `${inNow} in the room · ${members.length} in all` : `${members.length} can join`}</p>
        </div>
        {onAdd && <Button variant="ghost" size="xs" icon={UserPlus} aria-label="Add members" onClick={onAdd} />}
      </div>
      <ul className="px-4 pb-3 pt-1 space-y-1">
        {shown.map(p => {
          const here = liveIds.has(String(p.userId))
          return (
            <li key={p.userId} className="flex items-center gap-2 text-sm min-w-0">
              <span className={cn('w-2 h-2 rounded-full shrink-0', here ? 'bg-status-pass-fg' : 'border border-text-muted')} aria-hidden />
              <span className={cn('truncate', here ? 'text-text-primary font-medium' : 'text-text-secondary')}>{p.name}</span>
              {here && <span className="text-[11px] text-status-pass-fg shrink-0">in room</span>}
            </li>
          )
        })}
        {sorted.length > 6 && (
          <li>
            <button type="button" onClick={() => setAll(v => !v)} className="text-xs text-brand-ink hover:underline">
              {all ? 'Show fewer' : `${sorted.length - 6} more`}
            </button>
          </li>
        )}
      </ul>
    </Card>
  )
}

function SessionRow({ m, roomName, onOpen }) {
  const d = new Date(m.startsAt)
  const rel = relativeDay(d)
  const when = rel === 'Today' || rel === 'Yesterday' ? rel
    : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', ...(wallParts(d).year !== wallParts(new Date()).year ? { month: 'short', year: 'numeric' } : { month: 'short' }) })
  // ends_at = starts_at means the length was never measured: show none.
  const measured = m.endsAt && new Date(m.endsAt) > d
  const minutes = !measured ? null : m.durationMinutes != null ? m.durationMinutes : Math.round((new Date(m.endsAt) - d) / 60000)
  // A drop-in is titled "<room> · <date>" — on the room's own page both are
  // already said, so it is just a drop-in. A scheduled title stays.
  const name = isCall(m) || (roomName && String(m.title || '').startsWith(`${roomName} · `)) ? 'Drop-in' : m.title
  const came = (m.attendees || []).filter(a => a.attended).length
  const actions = Number(m.actionCount || 0)
  const parts = [name, minutes ? fmtDuration(minutes) : null, came ? `${came} ${came === 1 ? 'person' : 'people'}` : null].filter(Boolean)
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen() }}
      className="px-4 py-2.5 border-b border-border-subtle last:border-0 hover:bg-surface-overlay/50 flex items-center gap-3 cursor-pointer">
      <span className="w-20 shrink-0 text-xs text-text-muted">{when}</span>
      <span className="min-w-0 flex-1 text-sm text-text-primary truncate">{parts.join(' · ')}</span>
      {m.hasMinutes || actions ? (
        <span className="shrink-0 text-xs text-brand-ink inline-flex items-center gap-1">
          <FileText size={12} />
          {[m.hasMinutes ? 'Minutes' : null, actions ? `${actions} action${actions === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')}
        </span>
      ) : <span className="shrink-0 text-xs text-text-faint">No notes</span>}
    </div>
  )
}

/** The room's running notes — saved as you type (and when you leave the box). */
function RoomNotes({ room, onSaved }) {
  const [text, setText] = useState(room.notes || '')
  const [state, setState] = useState('idle')     // idle | dirty | saving | saved | error
  const last = useRef(room.notes || '')
  const timer = useRef(null)
  // Someone else changed them (and you are not typing): show theirs.
  useEffect(() => {
    if (state === 'idle' || state === 'saved') {
      if ((room.notes || '') !== last.current) { setText(room.notes || ''); last.current = room.notes || '' }
    }
  }, [room.notes]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (value) => {
    if (value === last.current) { setState('saved'); return }
    setState('saving')
    try {
      await collabApi.saveRoomNotes(room.id, value)
      last.current = value
      setState('saved')
      onSaved?.()
    } catch (e) {
      setState('error')
      toast.error(errMsg(e, 'Could not save the notes'))
    }
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const change = (v) => {
    setText(v); setState('dirty')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => save(v), 1200)
  }
  const canEdit = !!room.canEditNotes
  return (
    <Card>
      <CardHeader title="Room notes" subtitle="Open items that carry over between sessions"
        actions={(
          <span className="text-[11px] text-text-muted inline-flex items-center gap-1">
            {state === 'saving' && <><Loader2 size={11} className="animate-spin" /> Saving</>}
            {state === 'saved' && <><Check size={11} /> Saved</>}
            {state === 'idle' && room.canEditNotes && 'Shared · saves as you type'}
            {state === 'dirty' && 'Editing…'}
            {state === 'error' && <span className="text-status-fail-fg">Not saved</span>}
          </span>
        )} />
      <CardBody>
        {canEdit ? (
          <textarea value={text} onChange={e => change(e.target.value)} onBlur={() => { if (state === 'dirty') { clearTimeout(timer.current); save(text) } }}
            rows={Math.min(12, Math.max(3, text.split('\n').length + 1))}
            placeholder="Open items, owners, links — e.g. A.8.2 evidence from IT by Friday (Rahul)"
            className="w-full resize-y rounded-ctl border border-border glass-field px-3 py-2 text-sm text-text-primary leading-relaxed placeholder:text-text-faint" />
        ) : text ? <p className="text-sm text-text-primary whitespace-pre-wrap">{text}</p>
          : <p className="text-xs text-text-muted flex items-center gap-1.5"><StickyNote size={12} /> No notes.</p>}
      </CardBody>
    </Card>
  )
}

const REPEATS = [['WEEKDAYS', 'Every weekday (Mon–Fri)'], ['DAILY', 'Every day'], ['WEEKLY', 'Every week']]
// The form's date and times are on the person's clock (lib/timeZone), not the
// computer's — and that zone goes to the server with them.
const dateOf = (d) => dayKey(d)
const timeOf = (d) => toZonedInput(d).slice(11, 16)
/** Date + time typed on the person's clock → the exact moment, as ISO. */
const iso = (date, time) => fromZonedDateTime(date, time)

/**
 * Set or change the room's regular schedule (mode 'schedule'), or plan a
 * one-off meeting in it ('oneoff'). Saving a schedule REPLACES the current
 * one from today on — that is what keeps a room to one stand-up a day.
 */
function ScheduleModal({ mode, room, onClose, onDone }) {
  const open = !!mode
  const s = room?.schedule
  const blank = () => {
    const tmr = addDaysZoned(new Date(), 1)
    const inMonth = addDaysZoned(new Date(), 91)
    if (mode === 'schedule' && s?.nextStartsAt) {
      const st = new Date(s.nextStartsAt), en = s.nextEndsAt ? new Date(s.nextEndsAt) : null
      const [rule, until] = String(s.rule || '').split('|')
      return { title: s.title || room.name, date: dateOf(st), start: timeOf(st), end: en ? timeOf(en) : '', repeat: rule || 'WEEKDAYS',
        until: until || dateOf(inMonth), agenda: [], point: '', emailInvite: true }
    }
    return { title: mode === 'oneoff' ? '' : room?.name || '', date: dateOf(tmr), start: '10:00', end: mode === 'oneoff' ? '11:00' : '10:15',
      repeat: 'WEEKDAYS', until: dateOf(inMonth), agenda: [], point: '', emailInvite: true }
  }
  const [f, setF] = useState(blank)
  const [was, setWas] = useState(null)
  if (mode !== was) { setWas(mode); if (mode) setF(blank()) }
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))

  const save = useMutation({
    mutationFn: () => collabApi.scheduleInRoom(room.id, {
      title: f.title || room.name, startsAt: iso(f.date, f.start), endsAt: f.end ? iso(f.date, f.end) : null,
      repeat: mode === 'schedule' ? f.repeat : 'NONE', repeatUntil: mode === 'schedule' ? f.until : null,
      agenda: f.agenda.map(text => ({ text })), timeZone: localZone(), emailInvite: !!f.emailInvite,
    }),
    onSuccess: (r) => {
      const x = unwrapOne(r)
      toast.success(mode === 'oneoff' ? 'Meeting scheduled'
        : x?.replaced ? `Schedule updated — ${x.created} dates, the old ones replaced` : `Schedule set — ${x?.created} dates`)
      onDone(x); onClose()
    },
    onError: (e) => toast.error(errMsg(e, 'Could not schedule'), { duration: 8000 }),
  })
  const input = 'w-full h-9 rounded-ctl border border-border bg-surface-raised px-3 text-sm text-text-primary'
  const addPoint = () => { if (f.point.trim()) setF(x => ({ ...x, agenda: [...x.agenda, x.point.trim()], point: '' })) }
  const badTimes = f.end && f.start && f.end < f.start

  return (
    <Modal open={open} onClose={onClose} size="md"
      title={mode === 'oneoff' ? `One-off meeting in ${room?.name || 'the room'}` : s ? 'Edit the room’s schedule' : 'Set the room’s schedule'}
      subtitle={mode === 'oneoff' ? 'Runs on the room’s call. All members are invited.' : 'One regular slot for the room. Members are invited once; each date gets its own notes.'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" onClick={() => save.mutate()} loading={save.isPending} disabled={!f.date || !f.start || badTimes}>
            {mode === 'oneoff' ? 'Schedule' : s ? 'Save schedule' : 'Set schedule'}
          </Button>
        </div>
      }>
      {open && (
        <div className="space-y-3">
          {mode === 'schedule' && s && (
            <p className="text-[11px] text-status-warn-fg bg-status-warn-bg rounded-ctl px-3 py-2 flex items-start gap-1.5">
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              Saving replaces the current schedule from today on. Past sessions, and their notes, stay.
            </p>
          )}
          <input value={f.title} onChange={set('title')} placeholder={mode === 'oneoff' ? 'Title, e.g. Evidence walkthrough' : 'Title, e.g. Daily stand-up'} className={input} />
          <div className="grid grid-cols-3 gap-2">
            <label className="block"><span className="text-xs text-text-secondary">{mode === 'schedule' ? 'Starting' : 'Date'}</span>
              <input type="date" value={f.date} onChange={set('date')} className={cn(input, 'mt-1 px-2')} /></label>
            <label className="block"><span className="text-xs text-text-secondary">From</span>
              <input type="time" value={f.start} onChange={set('start')} className={cn(input, 'mt-1 px-2')} /></label>
            <label className="block"><span className="text-xs text-text-secondary">To</span>
              <input type="time" value={f.end} onChange={set('end')} className={cn(input, 'mt-1 px-2', badTimes && 'border-status-fail-bd')} /></label>
          </div>
          <p className="text-[11px] text-text-muted flex items-center gap-1 -mt-1"><Globe2 size={11} /> Your time zone: {zoneLabel()}. Members see it on their own clocks.</p>
          {mode === 'schedule' && (
            <div className="grid grid-cols-2 gap-2">
              <GlassSelect value={f.repeat} onChange={set('repeat')} className={input}>
                {REPEATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </GlassSelect>
              <label className="flex items-center gap-2"><span className="text-xs text-text-secondary whitespace-nowrap">until</span>
                <input type="date" value={f.until} onChange={set('until')} className={cn(input, 'px-2')} /></label>
            </div>
          )}
          <div>
            <span className="text-xs font-medium text-text-secondary">Agenda{mode === 'schedule' ? ' (copied into every date)' : ''}</span>
            <div className="mt-1 space-y-1">
              {f.agenda.map((a, i) => (
                <div key={`${i}-${a}`} className="flex items-center gap-2 text-sm text-text-primary">
                  <span className="text-text-muted">•</span><span className="flex-1">{a}</span>
                  <button type="button" onClick={() => setF(x => ({ ...x, agenda: x.agenda.filter((_, j) => j !== i) }))} className="text-text-muted hover:text-status-fail-fg" aria-label="Remove"><X size={12} /></button>
                </div>
              ))}
              <div className="flex gap-2">
                <input value={f.point} onChange={set('point')} placeholder={mode === 'schedule' ? 'Yesterday · Today · Blockers' : 'A point to cover'}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addPoint() } }} className={cn(input, 'h-8')} />
                <Button variant="secondary" size="sm" icon={Plus} onClick={addPoint} disabled={!f.point.trim()}>Add</Button>
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
            <input type="checkbox" checked={!!f.emailInvite} onChange={e => setF(x => ({ ...x, emailInvite: e.target.checked }))} className="h-4 w-4 accent-brand-500" />
            Email members a calendar invitation (.ics)
          </label>
        </div>
      )}
    </Modal>
  )
}
