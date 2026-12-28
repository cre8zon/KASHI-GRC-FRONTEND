import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Radar, AlertTriangle, X, Layers } from 'lucide-react'
import toast from 'react-hot-toast'
import api from '../../config/axios.config'
import { cn } from '../../lib/cn'
import { formatCalendarDate } from '../../lib/timeZone'

/**
 * Round 5:
 *   EngagementMonitoringPanel  live automated checks and drift on an engagement
 *   DriftBanner                on a control concluded effective whose check later failed
 *   EffectivenessSplit         design vs operating effectiveness on a control
 */

const errMsg = e => e?.response?.data?.message || e?.message || 'Something went wrong'
const RESULT_CLS = {
  PASS: 'bg-status-pass-bg text-status-pass-fg',
  FAIL: 'bg-status-fail-bg text-status-fail-fg',
}

export function EngagementMonitoringPanel({ engagement }) {
  const [showAll, setShowAll] = useState(false)
  const { data } = useQuery({
    queryKey: ['engagement-monitoring', String(engagement?.id)],
    queryFn: () => api.get(`/v1/audit/engagements/${engagement.id}/monitoring`),
    enabled: !!engagement?.id,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
  if (!data || (data.automatedCount === 0 && data.drift?.length === 0)) return null
  const checks = Array.isArray(data.checks) ? data.checks : []
  const failing = checks.filter(c => c.result === 'FAIL')
  const shown = showAll ? checks : failing
  const drift = (Array.isArray(data.drift) ? data.drift : []).filter(d => !d.driftAcknowledgedAt)

  return (
    <div data-testid="engagement-monitoring" className="rounded-card border border-border px-3 py-2.5 flex flex-col gap-2 text-xs">
      <div className="flex items-center gap-2">
        <Radar size={13} className="text-brand-500" />
        <p className="font-medium text-text-primary flex-1">
          Live monitoring
          <span className="font-normal text-text-muted">
            {' '}· {data.passing} passing · <span className={data.failing ? 'text-status-fail-fg' : ''}>{data.failing} failing</span>
            {data.notRun ? ` · ${data.notRun} not run` : ''} of {data.automatedCount} automated checks
          </span>
        </p>
        {checks.length > 0 && (
          <button type="button" onClick={() => setShowAll(s => !s)} className="text-[11px] text-brand-500 hover:underline">
            {showAll ? 'Failing only' : 'All checks'}
          </button>
        )}
      </div>
      {drift.length > 0 && (
        <div className="rounded-ctl border border-status-warn-fg/30 bg-status-warn-bg/40 px-2.5 py-2 flex flex-col gap-1">
          <p className="text-[11px] font-medium text-status-warn-fg flex items-center gap-1">
            <AlertTriangle size={11} /> Drift since conclusion on {drift.length} control{drift.length === 1 ? '' : 's'}
          </p>
          {drift.map(d => (
            <Link key={d.controlInstanceId} to={`/module/audit_control_instance/${d.controlInstanceId}`}
              className="text-[11px] text-text-secondary hover:text-brand-500 truncate">
              <span className="font-mono text-[10px] mr-1.5">{d.controlCode}</span>{d.driftNote}
            </Link>
          ))}
        </div>
      )}
      {shown.length > 0 && (
        <div className="divide-y divide-border/20 -mx-3 border-t border-border/20">
          {shown.map(c => (
            <div key={c.testInstanceId} className="px-3 py-1.5 flex items-center gap-2">
              <span className="font-mono text-[10px] text-text-muted w-20 shrink-0 truncate">{c.testRef}</span>
              <p className="flex-1 min-w-0 truncate text-text-primary">{c.testName}</p>
              <span className="text-[10px] text-text-muted">{c.lastRunAt ? formatCalendarDate(c.lastRunAt) : 'never run'}</span>
              <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium', RESULT_CLS[c.result] || 'bg-surface-overlay text-text-muted')}>
                {c.result || 'NOT RUN'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function DriftBanner({ control, canRecord }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const ack = useMutation({
    mutationFn: () => api.post(`/v1/audit/control-instances/${control.id}/drift/acknowledge`, { notes }),
    onSuccess: () => { toast.success('Drift acknowledged'); setOpen(false); qc.invalidateQueries({ queryKey: ['module-detail'] }) },
    onError: e => toast.error(errMsg(e)),
  })
  if (!control?.driftDetectedAt) return null
  if (control.driftAcknowledgedAt) {
    return (
      <div className="rounded-card border border-border px-3 py-2 text-xs text-text-secondary">
        Drift on {formatCalendarDate(control.driftDetectedAt)} ({control.driftNote}) — conclusion kept: {control.driftAckNote}
      </div>
    )
  }
  return (
    <div data-testid="drift-banner" className="rounded-card border border-status-warn-fg/30 bg-status-warn-bg/40 px-3 py-2.5 text-xs flex flex-col gap-1.5">
      <p className="font-medium text-status-warn-fg flex items-center gap-1.5">
        <AlertTriangle size={12} /> Drift since conclusion · {formatCalendarDate(control.driftDetectedAt)}
      </p>
      <p className="text-text-secondary">{control.driftNote}. The conclusion was not changed — re-conclude the control, or keep it and say why.</p>
      {canRecord && !open && (
        <button type="button" onClick={() => setOpen(true)} className="self-start text-[11px] text-brand-500 hover:underline">Keep the conclusion…</button>
      )}
      {open && (
        <div className="flex items-center gap-1.5">
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Why the conclusion still holds (e.g. failure outside the period, fixed same day)"
            className="h-8 flex-1 rounded-ctl border border-border bg-surface px-2 text-xs text-text-primary" />
          <button type="button" disabled={!notes.trim() || ack.isPending} onClick={() => ack.mutate()}
            className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium disabled:opacity-40">Save</button>
          <button type="button" onClick={() => setOpen(false)} className="h-8 px-2 text-text-muted"><X size={12} /></button>
        </div>
      )}
    </div>
  )
}

const OPTIONS = [
  ['', '—'], ['EFFECTIVE', 'Effective'], ['PARTIALLY_EFFECTIVE', 'Partially effective'],
  ['INEFFECTIVE', 'Ineffective'], ['NOT_APPLICABLE', 'Not applicable'],
]

export function EffectivenessSplit({ control, canRecord }) {
  const qc = useQueryClient()
  const [design, setDesign] = useState(control?.designResult || '')
  const [operating, setOperating] = useState(control?.operatingResult || '')
  const save = useMutation({
    mutationFn: () => api.put(`/v1/audit/control-instances/${control.id}/effectiveness`,
      { designResult: design || null, operatingResult: operating || null }),
    onSuccess: () => { toast.success('Saved'); qc.invalidateQueries({ queryKey: ['module-detail'] }) },
    onError: e => toast.error(errMsg(e)),
  })
  if (!control?.id) return null
  if (!canRecord && !control.designResult && !control.operatingResult) return null
  const dirty = design !== (control.designResult || '') || operating !== (control.operatingResult || '')
  const sel = 'h-8 rounded-ctl border border-border bg-surface px-2 text-xs text-text-primary'
  return (
    <div data-testid="effectiveness-split" className="rounded-card border border-border px-3 py-2.5 text-xs flex flex-col gap-1.5">
      <p className="font-medium text-text-primary flex items-center gap-1.5"><Layers size={12} className="text-text-muted" /> Design and operating effectiveness</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-text-muted">Designed to meet the requirement</span>
          <select className={sel} value={design} disabled={!canRecord} onChange={e => setDesign(e.target.value)}>
            {OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-text-muted">Operated throughout the period</span>
          <select className={sel} value={operating} disabled={!canRecord} onChange={e => setOperating(e.target.value)}>
            {OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        {canRecord && dirty && (
          <button type="button" disabled={save.isPending} onClick={() => save.mutate()}
            className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium disabled:opacity-40">Save</button>
        )}
      </div>
      <p className="text-[10px] text-text-muted">Optional. A Type 1 report needs design only; a Type 2 report both. The overall conclusion above is unchanged.</p>
    </div>
  )
}
