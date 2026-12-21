import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Video, Plus, Users, Archive, DoorOpen, CalendarClock } from 'lucide-react'
import { collabApi, unwrapList, unwrapOne, errMsg } from '../../api/collab.api'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { cn } from '../../lib/cn'
import { relativeDay } from '../../lib/timeZone'
import { joinRoomCall } from './call/callStore'
import { PeopleMultiSelect } from './PeopleMultiSelect'
import toast from 'react-hot-toast'
import { GlassSelect } from '../ui/GlassSelect'

/**
 * Standing call rooms — always there, join any time ("Audit team daily",
 * "ISO war room"). Only members can join; whoever created a room (or a
 * workspace owner) changes its members or archives it.
 *
 * A room card shows what matters at a glance: who is in it now (live, first),
 * when it next meets, and one Join button.
 *
 * workspaceId: only that workspace's rooms (and create rooms there).
 * rail: a slim vertical list (the Meetings page's side column).
 */

/** People in the room now — {userId, name} (older servers sent bare names). */
export const livePeople = (r) => (Array.isArray(r?.live) ? r.live.map(p => (typeof p === 'string' ? { userId: p, name: p } : p)) : null)
export const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

export function Avatars({ people = [], max = 4, size = 'sm' }) {
  const dim = size === 'sm' ? 'w-6 h-6 text-[10px]' : 'w-8 h-8 text-xs'
  return (
    <div className="flex items-center">
      {people.slice(0, max).map((p, i) => (
        <span key={p.userId ?? i} title={p.name}
          className={cn(dim, 'rounded-full bg-brand-500/20 text-brand-ink font-semibold flex items-center justify-center ring-2 ring-surface-raised', i > 0 && '-ml-1.5')}>
          {initials(p.name)}
        </span>
      ))}
      {people.length > max && (
        <span className={cn(dim, '-ml-1.5 rounded-full bg-surface-overlay text-text-secondary font-semibold flex items-center justify-center ring-2 ring-surface-raised')}>
          +{people.length - max}
        </span>
      )}
    </div>
  )
}

const nextLabel = (n) => {
  if (!n?.startsAt) return null
  const d = new Date(n.startsAt)
  const rel = relativeDay(d)
  const day = rel === 'Today' || rel === 'Tomorrow' ? rel
    : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
}

/** One room as a card. */
export function RoomCard({ r, showWorkspace, onOpen, onJoined, slim }) {
  const live = livePeople(r)
  const on = !!live?.length
  const next = nextLabel(r.next)
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen() }}
      className={cn('rounded-card border px-3.5 py-3 flex flex-col gap-2 cursor-pointer transition-colors',
        on ? 'border-status-pass-bd bg-status-pass-bg/60 hover:bg-status-pass-bg' : 'border-border glass-card hover:shadow-hover')}>
      <div className="flex items-start gap-2">
        <span className={cn('mt-0.5 w-7 h-7 rounded-ctl flex items-center justify-center shrink-0',
          on ? 'bg-status-pass-fg/15 text-status-pass-fg' : 'bg-brand-500/15 text-brand-ink')}>
          <DoorOpen size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-text-primary truncate">{r.name}</p>
          <p className="text-[11px] text-text-muted truncate">
            {showWorkspace ? `${r.workspaceName || 'Internal'} · ` : ''}<Users size={10} className="inline -mt-0.5" /> {(r.members || []).length}
          </p>
        </div>
      </div>
      {!slim && r.description && <p className="text-xs text-text-secondary line-clamp-2">{r.description}</p>}
      <div className="flex items-center justify-between gap-2 mt-auto">
        {on ? (
          <span className="flex items-center gap-1.5 min-w-0">
            <Avatars people={live} max={3} />
            <span className="text-[11px] font-medium text-status-pass-fg truncate">{live.length} in now</span>
          </span>
        ) : (
          <span className="text-[11px] text-text-muted truncate inline-flex items-center gap-1">
            {next ? <><CalendarClock size={11} /> {next}</> : live == null ? '' : 'Nobody in it'}
          </span>
        )}
        <Button size="xs" variant={on ? 'primary' : 'secondary'} icon={Video}
          onClick={(e) => { e.stopPropagation(); joinRoomCall(r.id).then(onJoined) }}>Join</Button>
      </div>
    </div>
  )
}

export function RoomsPanel({ workspaceId, archived, compact, rail }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const { data: raw, isLoading } = useQuery({
    queryKey: ['collab-rooms'],
    queryFn: () => collabApi.rooms(),
    refetchInterval: 30_000,          // keep "who is in it" fresh
  })
  const data = unwrapOne(raw) || {}
  const rooms = (Array.isArray(data.rooms) ? data.rooms : [])
    .filter(r => workspaceId == null || String(r.workspaceId) === String(workspaceId))
    .sort((a, b) => (livePeople(b)?.length || 0) - (livePeople(a)?.length || 0))
  // Inside a workspace: only its owner and MEMBERS (or holders of the meeting
  // permission) may open a room there — the server lists those in canCreateIn.
  const canCreate = !archived && (workspaceId == null
    ? !!data.canCreate
    : (Array.isArray(data.canCreateIn) && data.canCreateIn.some(x => String(x) === String(workspaceId))))
  const refresh = () => qc.invalidateQueries({ queryKey: ['collab-rooms'] })
  const open = (id) => navigate(`/collaboration/rooms/${id}`)

  if (!data.enabled && !isLoading) {
    return compact ? null : (
      <p className="text-xs text-text-muted">In-app calls are not set up on this server yet.</p>
    )
  }
  if (compact && rooms.length === 0 && !canCreate) return null

  return (
    <div className={cn(!rail && 'rounded-card border border-border glass-card overflow-hidden')}>
      <div className={cn('flex items-center justify-between', rail ? 'pb-2' : 'px-4 py-2 border-b border-border-subtle')}>
        <p className="text-xs font-medium text-text-secondary flex items-center gap-1.5"><DoorOpen size={12} /> Rooms</p>
        {canCreate && <Button variant="ghost" size="xs" icon={Plus} onClick={() => setCreating(true)}>New room</Button>}
      </div>
      {isLoading ? <p className={cn('text-xs text-text-muted', rail ? 'py-2' : 'px-4 py-4')}>Loading…</p>
        : rooms.length === 0 ? (
          <div className={cn('text-center', rail ? 'py-6' : 'px-4 py-6')}>
            <p className="text-xs text-text-secondary">A room is a call that is always there — a team's daily stand-up, a project's war room.</p>
            {canCreate && <Button className="mt-3" size="sm" variant="secondary" icon={Plus} onClick={() => setCreating(true)}>Create a room</Button>}
          </div>
        ) : (
          <div className={cn('grid gap-2.5', rail ? 'grid-cols-1' : 'p-3 sm:grid-cols-2 xl:grid-cols-3')}>
            {rooms.map(r => (
              <RoomCard key={r.id} r={r} slim={rail} showWorkspace={workspaceId == null} onOpen={() => open(r.id)} onJoined={refresh} />
            ))}
          </div>
        )}
      <RoomModal room={creating ? {} : null} workspaceId={workspaceId} onClose={() => setCreating(false)}
        onDone={(saved) => {
          // The room shows at once, and you land in it.
          if (saved?.id) {
            qc.setQueryData(['collab-rooms'], (old) => {
              const d = unwrapOne(old)
              if (!d || !Array.isArray(d.rooms) || d.rooms.some(x => x.id === saved.id)) return old
              return { data: { ...d, rooms: [...d.rooms, saved] } }
            })
            open(saved.id)
          }
          refresh()
        }} />
    </div>
  )
}

/** Create a room, or change one (name, purpose, members) — and archive it. */
export function RoomModal({ room, workspaceId, onClose, onDone }) {
  const isNew = room && !room.id
  const [form, setForm] = useState(null)
  const [key, setKey] = useState(null)
  const token = room ? (room.id ?? 'new') : null
  if (token !== key) {
    setKey(token)
    setForm(room ? {
      name: room.name || '', description: room.description || '',
      workspaceId: room.id ? (room.workspaceId ?? '') : (workspaceId ?? ''),
      memberUserIds: (room.members || []).map(m => m.userId),
    } : null)
  }
  const [confirmArchive, setConfirmArchive] = useState(false)
  const f = form || {}
  const { data: optRaw } = useQuery({ queryKey: ['collab-meeting-options'], queryFn: () => collabApi.meetingOptions(), enabled: !!room })
  const opts = unwrapOne(optRaw) || {}
  const workspaces = Array.isArray(opts.workspaces) ? opts.workspaces : []
  const { data: peopleRaw, isLoading } = useQuery({
    queryKey: ['collab-eligible-attendees', f.workspaceId ? String(f.workspaceId) : 'internal', ''],
    queryFn: () => collabApi.eligibleAttendees(f.workspaceId || null, null),
    enabled: !!room && !!form,
  })
  const people = unwrapList(peopleRaw)
  const save = useMutation({
    mutationFn: (extra = {}) => isNew
      ? collabApi.createRoom({ name: f.name, description: f.description, workspaceId: f.workspaceId || null, memberUserIds: f.memberUserIds })
      : collabApi.updateRoom(room.id, { name: f.name, description: f.description, memberUserIds: f.memberUserIds, ...extra }),
    onSuccess: (r, extra) => {
      toast.success(extra?.archived ? 'Room archived' : isNew ? 'Room created' : 'Room updated')
      setConfirmArchive(false)
      onDone?.(unwrapOne(r), extra); onClose()
    },
    onError: (e) => toast.error(errMsg(e, 'Could not save the room')),
  })
  if (!room || !form) return null
  const input = 'w-full h-9 rounded-ctl border border-border bg-surface-raised px-3 text-sm text-text-primary'
  return (
    <Modal open={!!room} onClose={onClose} size="md" title={isNew ? 'New room' : 'Room settings'}
      subtitle="A call that is always there. Only its members can join; colleagues can be sent its link."
      footer={
        <div className="flex justify-between gap-2">
          <div>
            {!isNew && (confirmArchive ? (
              <span className="flex items-center gap-1.5 text-xs">
                <span className="text-text-secondary">Archive it? Its history stays.</span>
                <Button variant="ghost" size="sm" onClick={() => setConfirmArchive(false)}>No</Button>
                <Button variant="danger" size="sm" onClick={() => save.mutate({ archived: true })} loading={save.isPending}>Archive</Button>
              </span>
            ) : (
              <Button variant="ghost" size="sm" icon={Archive} onClick={() => setConfirmArchive(true)} disabled={save.isPending}>Archive</Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button size="sm" onClick={() => save.mutate({})} loading={save.isPending} disabled={!f.name.trim()}>{isNew ? 'Create room' : 'Save'}</Button>
          </div>
        </div>
      }>
      <div className="space-y-3">
        {isNew && workspaceId == null && (
          <label className="block">
            <span className="text-xs text-text-secondary">Where</span>
            <GlassSelect value={f.workspaceId} onChange={e => setForm(x => ({ ...x, workspaceId: e.target.value, memberUserIds: [] }))} className={cn(input, 'mt-1')}>
              {opts.canScheduleInternal && <option value="">Internal — my organisation only</option>}
              {!opts.canScheduleInternal && <option value="" disabled>Choose a workspace</option>}
              {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </GlassSelect>
          </label>
        )}
        <label className="block">
          <span className="text-xs text-text-secondary">Name</span>
          <input value={f.name} onChange={e => setForm(x => ({ ...x, name: e.target.value }))} placeholder="Audit team daily" className={cn(input, 'mt-1')} />
        </label>
        <label className="block">
          <span className="text-xs text-text-secondary">What it is for (optional)</span>
          <input value={f.description} onChange={e => setForm(x => ({ ...x, description: e.target.value }))} placeholder="Daily stand-up for the ISO 27001 audit" className={cn(input, 'mt-1')} />
        </label>
        <div>
          <span className="text-xs font-medium text-text-secondary">Members</span>
          <div className="mt-1">
            <PeopleMultiSelect people={people} loading={isLoading} value={f.memberUserIds}
              onChange={(ids) => setForm(x => ({ ...x, memberUserIds: ids }))}
              placeholder="Search people to add…" />
          </div>
          {isNew && <p className="text-[11px] text-text-muted mt-1">You are always a member of rooms you create. Set its schedule from the room once it exists.</p>}
        </div>
      </div>
    </Modal>
  )
}
