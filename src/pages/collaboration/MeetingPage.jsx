import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useSelector } from 'react-redux'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ExternalLink, Pencil, CheckCircle2, X, Plus, RotateCcw, Users, Video, MoreHorizontal, CalendarPlus,
  DoorOpen, Repeat, Clock, Phone, Link2, Briefcase,
} from 'lucide-react'
import { collabApi, unwrapList, unwrapOne, errMsg } from '../../api/collab.api'
import { PageLayout } from '../../components/layout/PageLayout'
import { Card, CardHeader, CardBody } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Modal, ConfirmDialog } from '../../components/ui/Modal'
import { Skeleton } from '../../components/ui/EmptyState'
import EvidenceUploader from '../../components/ui/EvidenceUploader'
import {
  MeetingFormModal, KIND_LABEL, PROVIDER_LABEL, MEETING_STATUS, RESPONSE_LABEL, fmtDateTime, fmtTime, fmtDuration,
  callOpen, canEnter, isCall, seriesLabel, startsIn, downloadIcs, RsvpBar, LiveBadge,
} from '../../components/collab/Meetings'
import { ListEditor, MinutesCard, useMeetingPatch, CallChatLog } from '../../components/collab/MeetingNotes'
import { joinMeetingCall } from '../../components/collab/call/callStore'
import { CallSharePanel } from '../../components/collab/call/CallControls'
import { REQUEST_STATUS, fmtDue } from '../../components/collab/WorkspaceRequestsTab'
import { cn } from '../../lib/cn'
import { wallParts } from '../../lib/timeZone'
import toast from 'react-hot-toast'
import { GlassSelect } from '../../components/ui/GlassSelect'

/**
 * Collaboration › Meeting — one meeting's record, in three moments:
 *   before  — when, who is coming (and your own answer), the agenda, the invite;
 *   during  — "Live now" with who is in the call and one Join button;
 *   after   — minutes, decisions, attendance, follow-ups and files.
 * The header carries ONE primary action for the moment (Join / Write minutes)
 * and everything else in a "More" menu. Whoever runs the meeting (canRun from
 * the server) edits; everyone who can see it reads.
 */
const SIDE_LABEL = { CLIENT: 'Organisation', FIRM: 'Audit firm' }

export default function MeetingPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [search, setSearch] = useSearchParams()
  const myUserId = useSelector(s => s.auth.userId)
  const autoJoined = useRef(false)
  const minutesRef = useRef(null)
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [stopSeries, setStopSeries] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [who, setWho] = useState('')
  const [followUp, setFollowUp] = useState(false)

  const { data: raw, isLoading, isError } = useQuery({
    queryKey: ['collab-meeting', id],
    queryFn: () => collabApi.meeting(id),
    refetchInterval: 30_000,
  })
  const m = unwrapOne(raw)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['collab-meeting', id] })
    qc.invalidateQueries({ queryKey: ['collab-my-meetings'] })
    if (m?.workspaceId) qc.invalidateQueries({ queryKey: ['collab-ws-meetings', String(m.workspaceId)] })
  }
  const patch = useMeetingPatch(id, m)
  const status = useMutation({
    mutationFn: (s) => collabApi.updateMeeting(id, { status: s }),
    onSuccess: (r) => { qc.setQueryData(['collab-meeting', id], r); refresh() },
    onError: (e) => toast.error(errMsg(e, 'Could not save')),
  })

  const { data: engRaw } = useQuery({
    queryKey: ['collab-linkable', String(m?.workspaceId || '')],
    queryFn: () => collabApi.linkableEngagements(m.workspaceId),
    enabled: !!m?.workspaceId && !!m?.engagementId,
    staleTime: 5 * 60e3,
  })
  const engagement = unwrapList(engRaw).find(e => String(e.id) === String(m?.engagementId))

  // ?join=1 (from a "join now" notification, an invitation email or Call now): open the call once.
  useEffect(() => {
    if (autoJoined.current || !m?.id || search.get('join') !== '1') return
    autoJoined.current = true
    const next = new URLSearchParams(search); next.delete('join'); setSearch(next, { replace: true })
    if (canEnter(m)) joinMeetingCall(m.id).then(() => qc.invalidateQueries({ queryKey: ['collab-meeting', id] }))
    else if (m.status === 'CANCELLED') toast.error('This meeting was cancelled')
    else if (!m.inApp) toast('This meeting uses an outside link — open it below')
    else toast('This call has ended')
  }, [m, search, setSearch, id, qc])

  const back = () => m?.workspaceId
    ? navigate(`/collaboration/workspaces/${m.workspaceId}?tab=meetings`)
    : navigate('/collaboration/meetings')

  if (isLoading) {
    return <PageLayout title="Meeting"><div className="px-6 space-y-3"><Skeleton className="h-24" /><Skeleton className="h-64" /></div></PageLayout>
  }
  if (isError || !m?.id) {
    return (
      <PageLayout title="Meeting" onBack={() => navigate('/collaboration/meetings')}>
        <p className="px-6 text-sm text-text-muted">This meeting does not exist or you are not invited to it.</p>
      </PageLayout>
    )
  }

  // A passed date that nobody marked or joined is not "Scheduled" any more.
  const lapsed = m.status === 'SCHEDULED' && !callOpen(m) && new Date(m.endsAt || m.startsAt) < new Date()
  const st = lapsed ? (m.inApp ? { label: 'Not held', color: 'gray' } : { label: 'Ended', color: 'gray' })
    : MEETING_STATUS[m.status] || MEETING_STATUS.SCHEDULED
  const canRun = !!m.canRun
  const call = isCall(m)
  const attendees = Array.isArray(m.attendees) ? m.attendees : []
  const followUps = Array.isArray(m.followUps) ? m.followUps : []
  const amInvited = attendees.some(a => String(a.userId) === String(myUserId))
  const amOrganiser = String(m.organizerId) === String(myUserId)
  const live = callOpen(m)
  const soon = m.status === 'SCHEDULED' && !live ? startsIn(m.startsAt) : null
  const over = !live && (m.status === 'HELD' || (call && m.callState === 'ENDED') || new Date(m.endsAt || m.startsAt) < new Date())
  const join = () => joinMeetingCall(m.id).then(() => qc.invalidateQueries({ queryKey: ['collab-meeting', id] }))
  const counts = attendees.reduce((a, x) => { if (x.response) a[x.response] = (a[x.response] || 0) + 1; return a }, {})

  // One primary action for the moment; the rest in More.
  let primary = null
  if (live && m.inApp) primary = <Button size="sm" icon={Video} onClick={join}>Join call</Button>
  else if (!m.inApp && m.joinUrl && m.status === 'SCHEDULED') {
    primary = (
      <a href={m.joinUrl} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 h-7 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium hover:bg-brand-600">
        <ExternalLink size={13} /> Join{m.provider && m.provider !== 'OTHER' ? ` on ${PROVIDER_LABEL[m.provider]}` : ''}
      </a>
    )
  } else if (over && canRun && !m.minutes && m.status !== 'CANCELLED') {
    primary = <Button size="sm" icon={Pencil} onClick={() => minutesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>Write minutes</Button>
  }
  const menu = [
    canEnter(m) && !live && m.inApp && { label: 'Join early', icon: Video, onClick: join },
    m.inApp && m.status !== 'CANCELLED' && (canRun || amInvited) && { label: 'Invite people and share the link', icon: Link2, onClick: () => setSharing(true) },
    !call && m.status !== 'CANCELLED' && { label: 'Add to calendar (.ics)', icon: CalendarPlus, onClick: () => downloadIcs(m) },
    canRun && m.status !== 'CANCELLED' && { label: 'Edit', icon: Pencil, onClick: () => setEditing(true) },
    m.roomId && { label: 'Open the room', icon: DoorOpen, onClick: () => navigate(`/collaboration/rooms/${m.roomId}`) },
    canRun && m.status === 'SCHEDULED' && !call && { label: 'Mark held', icon: CheckCircle2, onClick: () => status.mutate('HELD') },
    canRun && m.status !== 'SCHEDULED' && !call && { label: 'Reopen', icon: RotateCcw, onClick: () => status.mutate('SCHEDULED') },
    canRun && m.repeats && m.status === 'SCHEDULED' && { label: 'End the series after this date', icon: Repeat, onClick: () => setStopSeries(true) },
    canRun && m.status === 'SCHEDULED' && !call && { label: 'Cancel this meeting', icon: X, danger: true, onClick: () => setCancelling(true) },
  ].filter(Boolean)

  return (
    <PageLayout
      title={m.title}
      subtitle={`${call ? 'Call' : KIND_LABEL[m.kind] || m.kind} · ${m.workspaceName || 'Internal'}${m.roomName ? ` · ${m.roomName} room` : ''}${m.repeats ? ` · ${seriesLabel(m)}` : ''} · organised by ${m.organizerName}`}
      onBack={back}
      actions={
        <div className="flex items-center gap-2">
          {primary}
          {menu.length > 0 && <MoreMenu items={menu} />}
        </div>
      }
    >
      <div className="px-6 pb-6 overflow-y-auto grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-4">
          {/* Where this meeting stands, in one line. */}
          <div className={cn('rounded-card border px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2',
            live ? 'border-status-pass-bd bg-status-pass-bg' : 'border-border glass-card')}>
            {live ? <LiveBadge m={m} className="text-sm" /> : call
              ? <span className="text-sm text-text-secondary inline-flex items-center gap-1.5"><Phone size={13} /> {m.callState === 'ENDED' ? `Call ended${m.durationMinutes ? ` · ${fmtDuration(m.durationMinutes)}` : ''}` : 'Call'}</span>
              : <Badge label={st.label} colorTag={st.color} />}
            <span className="text-sm text-text-primary inline-flex items-center gap-1.5">
              <Clock size={13} className="text-text-muted" />
              {fmtDateTime(m.startsAt)}{m.endsAt && !call ? ` – ${fmtTime(m.endsAt)}` : ''}
            </span>
            {soon && <span className="text-xs font-medium text-brand-ink">Starts {soon}</span>}
            <span className="text-xs text-text-muted">{m.provider === 'NONE' || !m.provider ? 'No call link' : PROVIDER_LABEL[m.provider] || m.provider}</span>
            {engagement && (
              <span className="text-xs text-text-secondary inline-flex items-center gap-1"><Briefcase size={12} /> {engagement.ref ? `${engagement.ref} · ` : ''}{engagement.name}</span>
            )}
            {amInvited && !amOrganiser && !call && m.status === 'SCHEDULED' && !over && (
              <div className="w-full pt-1"><RsvpBar m={m} onChanged={(x) => { if (x?.id) qc.setQueryData(['collab-meeting', id], { data: x }); refresh() }} /></div>
            )}
          </div>

          {Array.isArray(m.series) && m.series.length > 1 && (
            <Card>
              <CardHeader title={seriesLabel(m)} subtitle={`${m.series.length} dates — each has its own notes and attendance`} />
              <CardBody>
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {m.series.map(x => {
                    const d = new Date(x.startsAt)
                    const here = x.id === m.id
                    return (
                      <button key={x.id} type="button" onClick={() => !here && navigate(`/collaboration/meetings/${x.id}`)}
                        title={x.status === 'CANCELLED' ? 'Cancelled' : x.hasMinutes ? 'Has minutes' : ''}
                        className={cn('shrink-0 w-12 rounded-ctl border px-1 py-1 text-center',
                          here ? 'border-brand-500 bg-brand-500/15' : 'border-border hover:bg-surface-overlay',
                          x.status === 'CANCELLED' && 'opacity-50 line-through')}>
                        <span className="block text-[9px] uppercase text-text-muted">{d.toLocaleDateString(undefined, { month: 'short' })}</span>
                        <span className="block text-sm font-semibold text-text-primary leading-4">{wallParts(d).day}</span>
                        <span className={cn('mx-auto mt-0.5 block w-1 h-1 rounded-full', x.hasMinutes ? 'bg-brand-500' : 'bg-transparent')} />
                      </button>
                    )
                  })}
                </div>
              </CardBody>
            </Card>
          )}

          <ListEditor title="Agenda" items={m.agenda} canEdit={canRun} placeholder="Add an agenda point"
            saving={patch.isPending} onSave={(agenda) => patch.mutate({ agenda })} checkable />

          <div ref={minutesRef}>
            <MinutesCard minutes={m.minutes} canEdit={canRun} saving={patch.isPending}
              onSave={(minutes, done) => patch.mutate({ minutes }, { onSuccess: () => { toast.success('Minutes saved'); done() } })} />
          </div>

          <ListEditor title="Decisions" items={m.decisions} canEdit={canRun} placeholder="Record a decision"
            saving={patch.isPending} onSave={(decisions) => patch.mutate({ decisions })} />

          {m.inApp && <CallChatLog meetingId={m.id} title={m.title} live={live} />}

          <Card>
            <CardHeader title="Follow-ups" subtitle="Each one lands in the assignee's inbox"
              actions={canRun && <Button size="xs" icon={Plus} onClick={() => setFollowUp(true)}>Follow-up</Button>} />
            <CardBody className="p-0">
              {followUps.length === 0 ? <p className="px-4 py-5 text-xs text-text-muted text-center">No follow-ups.</p>
                : followUps.map(f => {
                  const fs = REQUEST_STATUS[f.status] || { label: f.status, color: 'gray' }
                  return (
                    <div key={f.id} className="px-4 py-2 border-b border-border-subtle last:border-0 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-text-primary truncate">{f.title}</p>
                        <p className="text-[11px] text-text-muted truncate">{f.assigneeName}{f.dueAt ? ` · due ${fmtDue(f.dueAt)}` : ''}</p>
                      </div>
                      <Badge label={f.status === 'RESOLVED' ? 'Done' : fs.label} colorTag={fs.color} />
                    </div>
                  )
                })}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={over ? 'Attendance' : 'Invited'}
              subtitle={over
                ? `${attendees.filter(a => a.attended).length} of ${attendees.length} attended${canRun && !call ? ' — tick who came' : ''}`
                : `${attendees.length} invited${counts.ACCEPTED ? ` · ${counts.ACCEPTED} going` : ''}${counts.TENTATIVE ? ` · ${counts.TENTATIVE} maybe` : ''}${counts.DECLINED ? ` · ${counts.DECLINED} not going` : ''}`} />
            {attendees.length > 8 && (
              <div className="px-4 pt-2">
                <input value={who} onChange={e => setWho(e.target.value)} placeholder="Find someone"
                  className="w-full h-8 rounded-ctl border border-border glass-field px-2.5 text-xs text-text-primary" />
              </div>
            )}
            {/* Fixed height: a meeting with thirty invitees scrolls inside the card, not the page. */}
            <CardBody className="p-0 max-h-[360px] overflow-y-auto">
              {attendees.filter(a => !who.trim() || a.name.toLowerCase().includes(who.trim().toLowerCase())).map(a => (
                <label key={a.userId} className="px-4 py-2 flex items-center gap-2 border-b border-border-subtle last:border-0">
                  {canRun && over && m.status !== 'CANCELLED' ? (
                    <input type="checkbox" className="accent-brand-500" checked={!!a.attended} disabled={patch.isPending}
                      onChange={e => patch.mutate({ attended: { [a.userId]: e.target.checked } })} />
                  ) : (
                    <Users size={12} className="text-text-muted" />
                  )}
                  <span className="text-sm text-text-primary flex-1 truncate">
                    {a.name}{String(a.userId) === String(m.organizerId) ? <span className="text-[10px] text-text-muted"> · organiser</span> : null}
                  </span>
                  {m.workspaceId && <span className="text-[10px] text-text-muted">{SIDE_LABEL[a.side] || a.side}</span>}
                  {!over && a.response && (
                    <span className={cn('text-[10px] font-medium',
                      a.response === 'ACCEPTED' ? 'text-status-pass-fg' : a.response === 'DECLINED' ? 'text-status-fail-fg' : 'text-status-warn-fg')}>
                      {RESPONSE_LABEL[a.response]}
                    </span>
                  )}
                  {over && a.attended && !canRun && <CheckCircle2 size={12} className="text-status-pass-fg" />}
                </label>
              ))}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Files" subtitle="Slides, sign-in sheets, anything shared in the meeting" />
            <CardBody>
              <EvidenceUploader entityType="COLLAB_MEETING" entityId={m.id} documentType="EVIDENCE"
                canUpload={m.status !== 'CANCELLED'} canRemove={canRun} compact emptyLabel="No files yet" />
            </CardBody>
          </Card>
        </div>
      </div>

      <Modal open={sharing} onClose={() => setSharing(false)} size="md" title="Invite people" subtitle="Ring colleagues, email a guest, or send the link in a chat.">
        {sharing && <CallSharePanel meetingId={m.id} title={m.title} onClose={() => setSharing(false)} embedded />}
      </Modal>
      <MeetingFormModal open={editing} onClose={() => setEditing(false)} meeting={m}
        onSaved={(r) => { if (r?.id) qc.setQueryData(['collab-meeting', id], { data: r }); refresh() }} />
      <FollowUpModal open={followUp} onClose={() => setFollowUp(false)} meeting={m}
        onDone={(r) => { qc.setQueryData(['collab-meeting', id], r); refresh() }} />
      <ConfirmDialog open={stopSeries} onClose={() => setStopSeries(false)} onCancel={() => setStopSeries(false)}
        onConfirm={() => collabApi.cancelSeries(m.id).then((r) => {
          toast.success(`${unwrapOne(r)?.cancelled ?? 0} later date(s) cancelled`); setStopSeries(false); refresh()
        }).catch(e => toast.error(errMsg(e, 'Could not end the series')))}
        title="End this series after this date?"
        message="Every later date is cancelled and invitees are told. This date, and earlier ones with their notes, stay." confirmLabel="End series" />
      <ConfirmDialog open={cancelling} onClose={() => setCancelling(false)} onCancel={() => setCancelling(false)}
        onConfirm={() => status.mutate('CANCELLED', { onSuccess: () => setCancelling(false) })}
        loading={status.isPending} title="Cancel this meeting?"
        message="Everyone invited is told it is cancelled. The record stays." confirmLabel="Cancel meeting" />
    </PageLayout>
  )
}

/** The header's "More" menu. */
function MoreMenu({ items }) {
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
    <div ref={box} className="relative">
      <Button variant="secondary" size="sm" icon={MoreHorizontal} onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label="More actions">More</Button>
      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 min-w-[240px] glass-overlay rounded-card shadow-overlay py-1">
          {items.map(it => (
            <button key={it.label} type="button" onClick={() => { setOpen(false); it.onClick() }}
              className={cn('w-full text-left px-3 py-2 text-sm inline-flex items-center gap-2 hover:bg-surface-overlay',
                it.danger ? 'text-status-fail-fg' : 'text-text-primary')}>
              <it.icon size={14} className={it.danger ? '' : 'text-text-muted'} /> {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function FollowUpModal({ open, onClose, meeting, onDone }) {
  const blank = { title: '', description: '', assigneeUserId: '', dueDate: '' }
  const [form, setForm] = useState(blank)
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))
  const { data: raw } = useQuery({
    queryKey: ['collab-eligible-attendees', meeting.workspaceId ? String(meeting.workspaceId) : 'internal', meeting.programmeId ? String(meeting.programmeId) : ''],
    queryFn: () => collabApi.eligibleAttendees(meeting.workspaceId || null, meeting.programmeId || null),
    enabled: open,
  })
  const people = unwrapList(raw)
  const { mutate, isPending } = useMutation({
    mutationFn: () => collabApi.addFollowUp(meeting.id, { ...form, dueDate: form.dueDate || null }),
    onSuccess: (r) => { toast.success('Follow-up added'); setForm(blank); onDone(r); onClose() },
    onError: (e) => toast.error(errMsg(e, 'Could not add the follow-up')),
  })
  const input = 'w-full h-9 rounded-ctl border border-border bg-surface-raised px-3 text-sm text-text-primary'
  return (
    <Modal open={open} onClose={onClose} size="md" title="Add a follow-up"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isPending}>Cancel</Button>
          <Button size="sm" onClick={() => mutate()} loading={isPending} disabled={!form.title.trim() || !form.assigneeUserId}>Add</Button>
        </div>
      }>
      <div className="space-y-3">
        <input value={form.title} onChange={set('title')} placeholder="What needs doing" className={input} />
        <textarea value={form.description} onChange={set('description')} rows={2} placeholder="Details (optional)"
          className="w-full rounded-ctl border border-border glass-field px-3 py-2 text-sm text-text-primary" />
        <div className="grid grid-cols-2 gap-2">
          <GlassSelect value={form.assigneeUserId} onChange={set('assigneeUserId')} className={input}>
            <option value="">Who</option>
            {people.map(p => <option key={p.userId} value={p.userId}>{p.name}</option>)}
          </GlassSelect>
          <input type="date" value={form.dueDate} onChange={set('dueDate')} className={input} />
        </div>
      </div>
    </Modal>
  )
}
