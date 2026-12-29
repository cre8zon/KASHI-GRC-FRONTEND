/**
 * Vendors that need an assessment started: due or overdue for re-assessment
 * (last completed assessment + the tier's frequency), and vendors registered
 * but never assessed (bulk import). Tick and start — nothing goes to a vendor
 * without someone choosing it here or on the vendor's page.
 *
 * Lives above the vendor list. Collapsed to one line of counts by default.
 */
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { CalendarClock, ChevronDown, ChevronRight, PlayCircle, UserX } from 'lucide-react'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'
import { formatCalendarDate } from '../../lib/timeZone'
import { StartResult } from './VendorImportModal'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.message || fallback

export function ReassessmentPanel({ canManage, className }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [view, setView] = useState('due')
  const [picked, setPicked] = useState(() => new Set())
  const [starting, setStarting] = useState(false)
  const [result, setResult] = useState(null)

  const { data } = useQuery({
    queryKey: ['vendor-reassessments', 30],
    queryFn: () => vendorsApi.reassessments(30),
    staleTime: 60_000,
  })

  const due = data?.due || []
  const notStarted = data?.notStarted || []
  const overdue = due.filter(d => d.status === 'OVERDUE').length
  const list = view === 'due' ? due : notStarted
  const startable = useMemo(() => list.filter(r => r.hasContact), [list])

  if (!data || (due.length === 0 && notStarted.length === 0)) return null

  const toggle = (id) => setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })
  const allPicked = startable.length > 0 && startable.every(r => picked.has(r.vendorId))
  const pickAll = () => setPicked(allPicked ? new Set() : new Set(startable.map(r => r.vendorId)))

  const start = async () => {
    const ids = [...picked]
    if (!ids.length) return
    setStarting(true)
    try {
      const r = await vendorsApi.startAssessments(ids)
      setResult(r)
      setPicked(new Set())
      qc.invalidateQueries({ queryKey: ['vendor-reassessments'] })
      qc.invalidateQueries({ queryKey: ['vendors'] })
      qc.invalidateQueries({ queryKey: ['module-list'] })
      qc.invalidateQueries({ queryKey: ['vendor-overview'] })
    } catch (e) {
      toast.error(errText(e, 'Could not start the assessments'))
    } finally { setStarting(false) }
  }

  return (
    <div className={cn('rounded-card border border-border glass-card', className ?? 'mb-4')}>
      <button type="button" onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-4 py-3 text-left">
        <CalendarClock size={15} className="text-brand-ink shrink-0" />
        <span className="text-sm font-medium text-text-primary">Assessments to start</span>
        <span className="text-xs text-text-muted flex-1">
          {[
            due.length > 0 && `${due.length} due in the next 30 days${overdue ? ` (${overdue} overdue)` : ''}`,
            notStarted.length > 0 && `${notStarted.length} never assessed`,
          ].filter(Boolean).join(' · ')}
        </span>
        {open ? <ChevronDown size={14} className="text-text-muted" /> : <ChevronRight size={14} className="text-text-muted" />}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3">
          <div className="flex items-center gap-2 text-xs">
            {[['due', `Re-assessment due (${due.length})`], ['notStarted', `Not yet assessed (${notStarted.length})`]].map(([k, label]) => (
              <button key={k} type="button" onClick={() => { setView(k); setPicked(new Set()); setResult(null) }}
                className={cn('px-2.5 py-1 rounded-badge border transition-colors',
                  view === k ? 'border-brand-500/40 bg-brand-500/10 text-brand-ink font-medium' : 'border-border text-text-muted hover:text-text-secondary')}>
                {label}
              </button>
            ))}
            {canManage && startable.length > 0 && (
              <button type="button" onClick={pickAll} className="ml-auto text-text-muted hover:text-text-secondary">
                {allPicked ? 'Clear selection' : 'Select all with a contact'}
              </button>
            )}
          </div>

          <div className="rounded-card border border-border divide-y divide-border max-h-80 overflow-y-auto">
            {list.length === 0 && <p className="px-3 py-5 text-center text-xs text-text-muted">Nothing here.</p>}
            {list.map(r => (
              <div key={r.vendorId} className="flex items-center gap-3 px-3 py-2 text-xs">
                {canManage && (
                  <input type="checkbox" className="accent-brand-500" disabled={!r.hasContact}
                    checked={picked.has(r.vendorId)} onChange={() => toggle(r.vendorId)}
                    title={r.hasContact ? 'Select' : 'Add a vendor contact first'} />
                )}
                <button type="button" onClick={() => navigate(`/module/vendor/${r.vendorId}`)}
                  className="font-medium text-text-primary hover:text-brand-ink truncate text-left flex-1 min-w-0">
                  {r.name}
                </button>
                {r.tierName && <span className="text-text-muted hidden sm:inline shrink-0">{r.tierName}</span>}
                {view === 'due' ? (
                  <span className={cn('shrink-0 px-1.5 py-0.5 rounded-badge border text-[10px] font-medium',
                    r.status === 'OVERDUE' ? 'bg-status-fail-bg border-status-fail-bd text-status-fail-fg'
                      : r.status === 'DUE_TODAY' ? 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg'
                      : 'border-border text-text-secondary')}>
                    {r.status === 'OVERDUE' ? `Overdue ${-r.daysUntilDue}d` : r.status === 'DUE_TODAY' ? 'Due today' : `Due ${formatCalendarDate(r.dueOn, { day: 'numeric', month: 'short' })}`}
                  </span>
                ) : (
                  <span className="shrink-0 text-text-muted">Score {r.riskScore ?? '—'}</span>
                )}
                {!r.hasContact && (
                  <span className="shrink-0 inline-flex items-center gap-1 text-status-warn-fg" title="Add the vendor's contact on its page">
                    <UserX size={11} /> No contact
                  </span>
                )}
              </div>
            ))}
          </div>

          {canManage && (
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-text-muted">
                Starting sends the questionnaire to the vendor's contact (and their invitation, if they were never invited).
              </p>
              <Button size="sm" icon={PlayCircle} disabled={picked.size === 0} loading={starting} onClick={start}>
                Start {picked.size || ''} assessment{picked.size === 1 ? '' : 's'}
              </Button>
            </div>
          )}
          {result && <StartResult result={result} />}
        </div>
      )}
    </div>
  )
}

export default ReassessmentPanel
