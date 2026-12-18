import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import {
  Plus, RefreshCw, Phone, Video, Search, DoorOpen, CalendarDays, History, CalendarRange, ChevronLeft, ChevronRight,
  Clock, X, ArrowRight, CalendarPlus,
} from 'lucide-react'
import { collabApi, unwrapList, unwrapOne } from '../../api/collab.api'
import { PageLayout } from '../../components/layout/PageLayout'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/EmptyState'
import {
  MeetingFormModal, MeetingRow, CallNowModal, useCallOptions, collapseSeries, callOpen, isCall, LiveBadge,
  startsIn, fmtTime, KIND_LABEL,
} from '../../components/collab/Meetings'
import { RoomsPanel, livePeople, Avatars } from '../../components/collab/Rooms'
import { WeekView, mondayOf } from '../../components/collab/WeekView'
import { joinMeetingCall, joinRoomCall } from '../../components/collab/call/callStore'
import { useUrlState } from '../../hooks/useUrlState'
import { GlassSelect } from '../../components/ui/GlassSelect'
import { cn } from '../../lib/cn'
import { addDaysZoned, dayKey, fromDayKey, relativeDay, wallParts } from '../../lib/timeZone'

/**
 * Collaboration › Meetings — your agenda.
 *
 *   Now       what is live (meetings, calls, rooms with people in them), or
 *             what is next, one click from joining;
 *   views     Upcoming (by day) · Calendar (a week grid; click a free slot to
 *             schedule there) · Past · Calls (ad-hoc calls: live or ended,
 *             with how long they ran) · Rooms (every room, full size);
 *   Rooms     also a side rail beside the lists — quick to join, always there.
 *
 * "Calendar", not "Week": Collaboration also has "My work" (plan items,
 * milestones, requests), and two things called "week" side by side read as
 * one thing twice.
 *
 * Search, workspace, meetings-vs-calls and dates are filtered by the SERVER
 * (in the database), so long histories stay quick.
 */
const VIEWS = [
  ['upcoming', 'Upcoming', CalendarDays],
  ['week', 'Calendar', CalendarRange],
  ['past', 'Past', History],
  ['calls', 'Calls', Phone],
  ['rooms', 'Rooms', DoorOpen],
]
// Days are on the person's clock (lib/timeZone), not the computer's — the
// server reads these dates on the same clock (CollabMeetingService.startOfDay).
const day = (d) => dayKey(d)
const addDays = (d, n) => addDaysZoned(d, n)

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

export default function MeetingsPage() {
  const navigate = useNavigate()
  const [view, setView] = useUrlState('view', 'upcoming')
  const [ws, setWs] = useUrlState('ws', '')
  const [weekParam, setWeekParam] = useUrlState('week', '')
  const [q, setQ] = useState('')
  const query = useDebounced(q.trim())
  const [creating, setCreating] = useState(null)        // null | { at?: Date }
  const [calling, setCalling] = useState(false)
  const calls = useCallOptions()

  const today = new Date()
  const weekStart = useMemo(() => {
    const d = weekParam ? fromDayKey(weekParam) : new Date()
    return mondayOf(d && !isNaN(d) ? d : new Date())
  }, [weekParam])
  const thisWeek = day(mondayOf(today)) === day(weekStart)

  // What is on now and next: yesterday → a week ahead, everything (calls
  // included). Up to tomorrow only, "Up next" vanished whenever the next
  // meeting was two days off — a Saturday showed nothing for Monday.
  const { data: nowRaw, refetch: refetchNow } = useQuery({
    queryKey: ['collab-my-meetings', 'now'],
    queryFn: () => collabApi.myMeetings(day(addDays(today, -1)), day(addDays(today, 7))),
    refetchInterval: 30_000,
  })
  // The list for the chosen view — filtered in the database.
  const filters = { workspace: ws || undefined, q: query || undefined }
  const listArgs = view === 'week'
    ? [day(weekStart), day(addDays(weekStart, 6)), { ...filters, view: 'MEETINGS' }]
    : view === 'past'
      ? [day(addDays(today, -90)), day(today), { ...filters, view: 'MEETINGS', order: 'desc', limit: 300 }]
      : view === 'calls'
        ? [day(addDays(today, -90)), null, { ...filters, view: 'CALLS', order: 'desc', limit: 300 }]
        : [day(today), null, { ...filters, view: 'MEETINGS', limit: 300 }]
  const { data: listRaw, isLoading, isFetching, refetch: refetchList } = useQuery({
    queryKey: ['collab-my-meetings', view, listArgs[0], listArgs[1], JSON.stringify(listArgs[2])],
    queryFn: () => collabApi.myMeetings(...listArgs),
    enabled: view !== 'rooms',
    placeholderData: keepPreviousData,
    refetchInterval: view === 'upcoming' || view === 'week' ? 60_000 : false,
  })
  const { data: optRaw } = useQuery({ queryKey: ['collab-meeting-options'], queryFn: () => collabApi.meetingOptions() })
  const opts = unwrapOne(optRaw) || {}
  const canSchedule = !!opts.canSchedule
  const workspaces = Array.isArray(opts.workspaces) ? opts.workspaces : []
  const { data: roomsRaw } = useQuery({ queryKey: ['collab-rooms'], queryFn: () => collabApi.rooms(), refetchInterval: 30_000 })
  const liveRooms = (unwrapOne(roomsRaw)?.rooms || []).filter(r => livePeople(r)?.length)
  const refetch = () => { refetchNow(); refetchList() }

  const now = new Date()
  const nowList = unwrapList(nowRaw)
  const live = nowList.filter(m => callOpen(m) && m.status !== 'CANCELLED' && (isCall(m) || m.liveCount || new Date(m.startsAt) <= now))
  const liveIds = new Set(live.map(m => m.id))
  const next = nowList.filter(m => !isCall(m) && m.status === 'SCHEDULED' && !liveIds.has(m.id) && new Date(m.startsAt) > now)
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))[0]
  const todayLeft = nowList.filter(m => !isCall(m) && m.status === 'SCHEDULED' && dayKey(m.startsAt) === dayKey(now)
    && new Date(m.endsAt || m.startsAt) >= now).length

  const raw = unwrapList(listRaw)
  const list = view === 'calls' ? raw
    : view === 'past' ? raw.filter(m => new Date(m.endsAt || m.startsAt) < now || m.status !== 'SCHEDULED')
    : view === 'upcoming' ? collapseSeries(raw.filter(m => m.status !== 'CANCELLED' && !liveIds.has(m.id) && new Date(m.endsAt || m.startsAt) >= now))
    : raw

  // Group by day: Today, Tomorrow, then the date.
  const days = []
  for (const m of list) {
    const d = new Date(m.startsAt)
    const key = dayKey(d)
    const rel = relativeDay(d)
    const label = rel === 'Today' || rel === 'Tomorrow' ? rel
      : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(wallParts(d).year !== wallParts(now).year ? { year: 'numeric' } : {}) })
    const last = days[days.length - 1]
    if (last && last.key === key) last.items.push(m)
    else days.push({ key, label, items: [m] })
  }
  const open = (id) => navigate(`/collaboration/meetings/${id}`)
  const filtered = !!(query || ws)
  const end = addDays(weekStart, 6)
  const weekLabel = `${weekStart.toLocaleDateString(undefined, { day: 'numeric', ...(wallParts(weekStart).month === wallParts(end).month ? {} : { month: 'short' }) })} – ${end.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`

  return (
    <PageLayout title="Meetings"
      subtitle={todayLeft ? `${todayLeft} more meeting${todayLeft === 1 ? '' : 's'} today` : 'Your meetings and calls — with audit firms and internal'}
      actions={
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" icon={RefreshCw} onClick={refetch} aria-label="Refresh" className={cn(isFetching && '[&_svg]:animate-spin')} />
          {calls.canStart && <Button variant="secondary" size="sm" icon={Phone} onClick={() => setCalling(true)}>Call now</Button>}
          {canSchedule && <Button size="sm" icon={Plus} onClick={() => setCreating({})}>New meeting</Button>}
        </div>
      }>
      <div className="px-6 pb-6 overflow-y-auto space-y-4">
        {/* Now: what's live — or, if nothing is, what's next. */}
        {(live.length > 0 || liveRooms.length > 0) ? (
          <div className="rounded-card border border-status-pass-bd bg-status-pass-bg/70 px-4 py-3">
            <p className="text-xs font-semibold text-status-pass-fg inline-flex items-center gap-1.5 mb-2">
              <span className="relative flex w-2 h-2">
                <span className="absolute inset-0 rounded-full bg-status-pass-fg animate-ping opacity-60" />
                <span className="relative w-2 h-2 rounded-full bg-status-pass-fg" />
              </span>
              Live now
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {live.map(m => (
                <div key={`m${m.id}`} className="shrink-0 w-72 rounded-ctl border border-border glass-card px-3 py-2.5 flex items-center gap-3 hover:shadow-hover transition-shadow">
                  <button type="button" onClick={() => open(m.id)} className="min-w-0 flex-1 text-left">
                    <p className="text-sm font-medium text-text-primary truncate inline-flex items-center gap-1.5 max-w-full">
                      {isCall(m) ? <Phone size={12} className="text-text-muted shrink-0" /> : <Video size={12} className="text-text-muted shrink-0" />}
                      <span className="truncate">{m.title}</span>
                    </p>
                    <span className="flex items-center gap-2 mt-0.5">
                      <LiveBadge m={m} />
                      <span className="text-[11px] text-text-muted truncate">{m.workspaceName || 'Internal'}</span>
                    </span>
                  </button>
                  <Button size="xs" icon={Video} onClick={() => joinMeetingCall(m.id)}>Join</Button>
                </div>
              ))}
              {liveRooms.map(r => (
                <div key={`r${r.id}`} className="shrink-0 w-72 rounded-ctl border border-border glass-card px-3 py-2.5 flex items-center gap-3 hover:shadow-hover transition-shadow">
                  <button type="button" onClick={() => navigate(`/collaboration/rooms/${r.id}`)} className="min-w-0 flex-1 text-left">
                    <p className="text-sm font-medium text-text-primary truncate inline-flex items-center gap-1.5 max-w-full">
                      <DoorOpen size={12} className="text-text-muted shrink-0" /> <span className="truncate">{r.name}</span>
                    </p>
                    <span className="flex items-center gap-1.5 mt-1"><Avatars people={livePeople(r)} max={3} /><span className="text-[11px] font-medium text-status-pass-fg">{livePeople(r).length} in the room</span></span>
                  </button>
                  <Button size="xs" icon={Video} onClick={() => joinRoomCall(r.id)}>Join</Button>
                </div>
              ))}
            </div>
          </div>
        ) : next && (
          <div role="button" tabIndex={0} onClick={() => open(next.id)} onKeyDown={e => { if (e.key === 'Enter') open(next.id) }}
            className="w-full text-left rounded-card border border-border glass-card px-4 py-3 flex items-center gap-4 hover:shadow-hover transition-shadow group cursor-pointer">
            <span className="w-11 h-11 rounded-card bg-brand-500/15 text-brand-ink flex flex-col items-center justify-center shrink-0">
              <span className="text-[9px] uppercase font-semibold leading-none">{new Date(next.startsAt).toLocaleDateString(undefined, { month: 'short' })}</span>
              <span className="text-base font-bold leading-tight">{wallParts(next.startsAt).day}</span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-ink">Up next · {startsIn(next.startsAt) || 'now'}</p>
              <p className="text-sm font-medium text-text-primary truncate">{next.title}</p>
              <p className="text-[11px] text-text-muted truncate">
                <Clock size={10} className="inline -mt-0.5" /> {fmtTime(next.startsAt)}{next.endsAt ? `–${fmtTime(next.endsAt)}` : ''}
                {' · '}{KIND_LABEL[next.kind] || next.kind} · {next.workspaceName || 'Internal'} · {(next.attendees || []).length} invited
              </p>
            </div>
            {callOpen(next) && next.inApp
              ? <Button size="sm" icon={Video} onClick={(e) => { e.stopPropagation(); joinMeetingCall(next.id) }}>Join</Button>
              : <ArrowRight size={16} className="text-text-muted group-hover:text-text-primary group-hover:translate-x-0.5 transition-transform" />}
          </div>
        )}

        <div className={cn('grid gap-4 items-start', view !== 'week' && view !== 'rooms' && 'xl:grid-cols-[minmax(0,1fr)_320px]')}>
          <div className="space-y-3 min-w-0">
            {/* Toolbar */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-ctl bg-surface-overlay/60 p-0.5" role="tablist">
                {VIEWS.map(([k, label, Icon]) => (
                  <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}
                    className={cn('h-7 px-3 rounded-ctl text-xs inline-flex items-center gap-1.5 transition-all',
                      view === k ? 'bg-surface-raised text-text-primary font-medium shadow-elevated' : 'text-text-secondary hover:text-text-primary')}>
                    <Icon size={13} /> {label}
                  </button>
                ))}
              </div>
              {view === 'week' && (
                <div className="inline-flex items-center gap-1">
                  <Button variant="ghost" size="sm" icon={ChevronLeft} aria-label="Previous week" onClick={() => setWeekParam(day(addDays(weekStart, -7)))} />
                  <Button variant={thisWeek ? 'ghost' : 'secondary'} size="sm" onClick={() => setWeekParam('')} disabled={thisWeek}>This week</Button>
                  <Button variant="ghost" size="sm" icon={ChevronRight} aria-label="Next week" onClick={() => setWeekParam(day(addDays(weekStart, 7)))} />
                  <span className="text-sm font-medium text-text-primary ml-1 whitespace-nowrap">{weekLabel}</span>
                </div>
              )}
              {view !== 'rooms' && <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-ctl border border-border glass-field flex-1 min-w-[180px] max-w-xs ml-auto">
                <Search size={13} className="text-text-muted" />
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by title"
                  className="flex-1 min-w-0 bg-transparent text-xs text-text-primary focus:outline-none placeholder:text-text-faint" />
                {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="text-text-muted hover:text-text-primary"><X size={12} /></button>}
              </div>}
              {view !== 'rooms' && workspaces.length > 0 && (
                <GlassSelect value={ws} onChange={e => setWs(e.target.value)} className="h-8 rounded-ctl border border-border bg-surface-raised px-2 text-xs text-text-primary max-w-[200px]">
                  <option value="">All workspaces</option>
                  <option value="internal">Internal only</option>
                  {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </GlassSelect>
              )}
            </div>

            {view === 'rooms' ? (
              <RoomsPanel />
            ) : view === 'week' ? (
              <>
                <WeekView weekStart={weekStart} meetings={raw} loading={isFetching} onOpen={open}
                  onPickSlot={canSchedule ? (at) => setCreating({ at }) : null} />
                <p className="text-[11px] text-text-muted flex items-center gap-1.5">
                  {canSchedule && <><CalendarPlus size={11} /> Click a free slot to schedule a meeting there.</>}
                  {raw.length === 0 && !isLoading && <span>{filtered ? 'Nothing matches this week.' : 'No meetings this week.'}</span>}
                </p>
              </>
            ) : isLoading ? (
              <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
            ) : days.length === 0 ? (
              <EmptyAgenda view={view} filtered={filtered} canSchedule={canSchedule} canCall={calls.canStart}
                onClear={() => { setQ(''); setWs('') }} onSchedule={() => setCreating({})} onCall={() => setCalling(true)} />
            ) : (
              <div className={cn('space-y-3 transition-opacity', isFetching && !isLoading && 'opacity-70')}>
                {days.map(d => (
                  <section key={d.key} className="rounded-card border border-border glass-card overflow-hidden">
                    <header className="px-4 py-2 border-b border-border-subtle flex items-center justify-between">
                      <p className={cn('text-xs font-semibold', d.label === 'Today' ? 'text-brand-ink' : 'text-text-secondary')}>{d.label}</p>
                      <span className="text-[11px] text-text-muted">{d.items.length} {view === 'calls' ? 'call' : 'meeting'}{d.items.length === 1 ? '' : 's'}</span>
                    </header>
                    {d.items.map(m => <MeetingRow key={m.id} m={m} showWorkspace onOpen={() => open(m.id)} />)}
                  </section>
                ))}
                {raw.length >= 300 && <p className="text-[11px] text-text-muted text-center">Showing the first 300 — search or pick a workspace to narrow it down.</p>}
              </div>
            )}
          </div>

          {view !== 'week' && view !== 'rooms' && (
            <aside className="min-w-0 xl:sticky xl:top-0">
              <RoomsPanel rail />
            </aside>
          )}
        </div>
      </div>
      <CallNowModal open={calling} onClose={() => setCalling(false)} onStarted={() => refetchNow()} />
      <MeetingFormModal open={!!creating} initialStart={creating?.at} onClose={() => setCreating(null)}
        onSaved={(m) => { refetch(); if (m?.id) open(m.id) }} />
    </PageLayout>
  )
}

/** An empty view that says what to do next instead of just "nothing". */
function EmptyAgenda({ view, filtered, canSchedule, canCall, onClear, onSchedule, onCall }) {
  const Icon = view === 'calls' ? Phone : view === 'past' ? History : CalendarDays
  const title = filtered ? 'Nothing matches'
    : view === 'calls' ? 'No calls in the last 90 days'
    : view === 'past' ? 'No meetings in the last 90 days'
    : 'Nothing on your calendar'
  const body = filtered ? 'Try other words, or show every workspace.'
    : view === 'calls' ? 'Calls started from Meetings, a workspace, a room or a chat show here, with how long they ran.'
    : view === 'past' ? 'Meetings you held — with their minutes, decisions and follow-ups — show here.'
    : 'Schedule an opening meeting, a walkthrough or a status call. Invitees get it in their calendar too.'
  return (
    <div className="rounded-card border border-dashed border-border glass-card px-6 py-10 text-center">
      <span className="mx-auto w-11 h-11 rounded-full bg-brand-500/10 text-brand-ink flex items-center justify-center"><Icon size={18} /></span>
      <p className="mt-3 text-sm font-semibold text-text-primary">{title}</p>
      <p className="mt-1 text-xs text-text-secondary max-w-sm mx-auto">{body}</p>
      <div className="mt-4 flex justify-center gap-2">
        {filtered && <Button size="sm" variant="secondary" icon={X} onClick={onClear}>Clear filters</Button>}
        {!filtered && view === 'upcoming' && canSchedule && <Button size="sm" icon={Plus} onClick={onSchedule}>New meeting</Button>}
        {!filtered && view === 'calls' && canCall && <Button size="sm" icon={Phone} onClick={onCall}>Call now</Button>}
      </div>
    </div>
  )
}
