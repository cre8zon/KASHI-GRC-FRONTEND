import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarRange, Pencil, Activity, Download, RotateCcw, AlertTriangle, Check, X } from 'lucide-react'
import toast from 'react-hot-toast'
import api from '../../config/axios.config'
import { cn } from '../../lib/cn'
import { formatCalendarDate } from '../../lib/timeZone'
import { EngagementReviewToggle } from './TestRunsPanels'

/**
 * Audit period pieces (Round 2):
 *
 *   EngagementPeriodCard   on the engagement page — the kind of audit and its period, editable until the final report
 *   EvidencePeriodPanel    on a control's / test's Evidence tab — each piece of evidence: in, before or after the period
 *   RunHistoryPanel        on an automated test — every run in the period, failing windows, CSV work paper
 *   RetestSection          on a control's Fieldwork tab — retests after a deficiency was fixed
 */

const KIND_LABEL = {
  POINT_IN_TIME: 'Point in time (Type 1)',
  PERIOD:        'Over a period (Type 2)',
  ROLLING:       'Continuous (rolling)',
}

export function describePeriod(p) {
  if (!p?.kind) return null
  const d = v => (v ? formatCalendarDate(v) : '—')
  if (p.kind === 'POINT_IN_TIME') return `As of ${d(p.end)}`
  if (p.kind === 'ROLLING') return p.end ? `${d(p.start)} – ${d(p.end)}` : `From ${d(p.start)}, ongoing`
  return `${d(p.start)} – ${d(p.end)}`
}

const errMsg = e => e?.response?.data?.message || e?.message || 'Something went wrong'

// ── Engagement period card ────────────────────────────────────────────────────

export function EngagementPeriodCard({ engagement, vc = {} }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ auditKind: '', periodStart: '', periodEnd: '' })
  const perms   = vc.permissions || []
  const locked  = ['FINAL_REPORT', 'CLOSED', 'CANCELLED'].includes(String(engagement?.status || '').toUpperCase())
  const canEdit = !locked && perms.includes('audit:control:record-test-result')

  const save = useMutation({
    mutationFn: body => api.patch(`/v1/audit/engagements/${engagement.id}`, body),
    onSuccess: () => {
      toast.success('Audit period saved')
      setEditing(false)
      qc.invalidateQueries()
    },
    onError: e => toast.error(errMsg(e)),
  })

  if (!engagement?.id) return null
  const period = { kind: engagement.auditKind, start: engagement.periodStart, end: engagement.periodEnd }
  const text = describePeriod(period)

  const startEdit = () => {
    setForm({
      auditKind:   engagement.auditKind || '',
      periodStart: engagement.periodStart ? String(engagement.periodStart).slice(0, 10) : '',
      periodEnd:   engagement.periodEnd ? String(engagement.periodEnd).slice(0, 10) : '',
    })
    setEditing(true)
  }

  if (!editing) {
    if (!text && !canEdit) return <EngagementReviewToggle engagement={engagement} canEdit={false} />
    return (
      <div className="flex flex-col gap-1.5">
      <div data-testid="engagement-period" className="rounded-card border border-border bg-surface-overlay/40 px-3 py-2 flex items-center gap-2.5 text-xs">
        <CalendarRange size={14} className="shrink-0 text-text-muted" />
        {text ? (
          <p className="min-w-0 flex-1">
            <span className="font-medium text-text-primary">{KIND_LABEL[period.kind]}</span>
            <span className="text-text-secondary"> · {text}</span>
            {locked && <span className="text-text-muted"> · fixed for the report</span>}
          </p>
        ) : (
          <p className="min-w-0 flex-1 text-text-muted">
            No audit period set — evidence of any date counts. Set one so evidence from before the period is flagged.
          </p>
        )}
        {canEdit && (
          <button type="button" data-testid="engagement-period-edit" onClick={startEdit}
            className="inline-flex items-center gap-1 text-[11px] text-brand-500 hover:underline shrink-0">
            <Pencil size={11} /> {text ? 'Change' : 'Set period'}
          </button>
        )}
      </div>
      <div className="px-3"><EngagementReviewToggle engagement={engagement} canEdit={canEdit} /></div>
      </div>
    )
  }

  const kind = form.auditKind
  const field = 'h-8 rounded-ctl border border-border bg-surface px-2 text-xs text-text-primary'
  return (
    <div data-testid="engagement-period-form" className="rounded-card border border-border bg-surface-overlay/40 px-3 py-2.5 flex flex-col gap-2 text-xs">
      <p className="font-medium text-text-primary flex items-center gap-2">
        <CalendarRange size={14} className="text-text-muted" /> Audit period
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-text-muted">Kind of audit</span>
          <select className={field} value={kind} data-testid="period-kind"
            onChange={e => setForm(f => ({ ...f, auditKind: e.target.value }))}>
            <option value="">No period</option>
            {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        {(kind === 'PERIOD' || kind === 'ROLLING') && (
          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-text-muted">From</span>
            <input type="date" className={field} value={form.periodStart} data-testid="period-start"
              onChange={e => setForm(f => ({ ...f, periodStart: e.target.value }))} />
          </label>
        )}
        {kind && (
          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-text-muted">
              {kind === 'POINT_IN_TIME' ? 'As of' : kind === 'ROLLING' ? 'Until (optional)' : 'To'}
            </span>
            <input type="date" className={field} value={form.periodEnd} data-testid="period-end"
              onChange={e => setForm(f => ({ ...f, periodEnd: e.target.value }))} />
          </label>
        )}
        <div className="flex gap-1.5 ml-auto">
          <button type="button" onClick={() => setEditing(false)}
            className="h-8 px-3 rounded-ctl border border-border text-text-secondary hover:bg-surface-overlay">Cancel</button>
          <button type="button" data-testid="period-save" disabled={save.isPending}
            onClick={() => save.mutate({
              auditKind:   kind || null,
              periodStart: kind === 'PERIOD' || kind === 'ROLLING' ? (form.periodStart || null) : null,
              periodEnd:   kind ? (form.periodEnd || null) : null,
            })}
            className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on font-medium disabled:opacity-50">Save</button>
        </div>
      </div>
      <p className="text-[10px] text-text-muted leading-relaxed">
        Point in time: is the control designed and in place on one date. Over a period: did it operate throughout —
        evidence must come from inside the period. Continuous: the period runs on and integration checks keep testing.
      </p>
    </div>
  )
}

// ── Evidence position in the period ───────────────────────────────────────────

const POS = {
  IN_PERIOD:     { label: 'In period',     cls: 'bg-status-pass-bg text-status-pass-fg' },
  BEFORE_PERIOD: { label: 'Before period', cls: 'bg-status-fail-bg text-status-fail-fg' },
  AFTER_PERIOD:  { label: 'After period',  cls: 'bg-status-warn-bg text-status-warn-fg' },
  UNDATED:       { label: 'No date',       cls: 'bg-status-warn-bg text-status-warn-fg' },
}

export function PeriodBadge({ position }) {
  const p = POS[position]
  if (!p) return null
  return <span className={cn('inline-flex items-center text-[9px] px-1.5 py-0.5 rounded-full font-medium', p.cls)}>{p.label}</span>
}

/**
 * Every evidence link on the control / test with its date and position.
 * Renders nothing when the engagement has no period (evidence of any date counts).
 */
export function EvidencePeriodPanel({ entityType, entityId }) {
  const base = entityType === 'AUDIT_TEST_INSTANCE' ? 'test-instances' : 'control-instances'
  const { data } = useQuery({
    queryKey: ['period-evidence', entityType, String(entityId)],
    queryFn: () => api.get(`/v1/audit/${base}/${entityId}/period-evidence`),
    enabled: !!entityId,
    staleTime: 30_000,
  })
  const { data: linksData } = useQuery({
    queryKey: ['period-evidence-links', entityType, String(entityId)],
    queryFn: () => api.get('/v1/evidence/links', { params: { entityType, entityId } }),
    enabled: !!entityId && !!data?.period?.kind,
    staleTime: 30_000,
  })
  if (!data?.period?.kind) return null

  const positions = data.links || {}
  const links = (Array.isArray(linksData) ? linksData : []).filter(l => positions[String(l.id)])
  const outside = links.filter(l => positions[String(l.id)].position !== 'IN_PERIOD')

  return (
    <div data-testid="evidence-period-panel" className="rounded-card border border-border px-3 py-2.5 flex flex-col gap-2 text-xs">
      <div className="flex items-center gap-2">
        <CalendarRange size={13} className="shrink-0 text-text-muted" />
        <p className="font-medium text-text-primary flex-1">
          Audit period <span className="font-normal text-text-secondary">· {describePeriod(data.period)}</span>
        </p>
        {links.length > 0 && (
          outside.length === 0
            ? <span className="text-[10px] text-status-pass-fg">All evidence is in the period</span>
            : <span className="text-[10px] text-status-warn-fg">{outside.length} of {links.length} outside the period</span>
        )}
      </div>
      {links.length > 0 && (
        <div className="divide-y divide-border/20 -mx-3 -mb-2.5 border-t border-border/20">
          {links.map(l => {
            const p = positions[String(l.id)]
            return (
              <div key={l.id} className="flex items-center gap-2 px-3 py-1.5">
                <p className="flex-1 min-w-0 truncate text-text-primary">{l.evidenceTitle || `Evidence #${l.evidenceRecordId}`}</p>
                <span className="text-[10px] text-text-muted shrink-0">{p.evidenceDate ? formatCalendarDate(p.evidenceDate) : '—'}</span>
                <PeriodBadge position={p.position} />
              </div>
            )
          })}
        </div>
      )}
      {outside.some(l => positions[String(l.id)].position === 'BEFORE_PERIOD') && (
        <p className="text-[10px] text-text-muted leading-relaxed">
          Evidence from before the period does not show the control operating during it. A control can only be
          concluded effective on it with an override reason.
        </p>
      )}
    </div>
  )
}

// ── Automated run history ────────────────────────────────────────────────────

const RUN_CLS = {
  PASS:  'bg-status-pass-fg',
  FAIL:  'bg-status-fail-fg',
  ERROR: 'bg-status-warn-fg',
}

export function RunHistoryPanel({ testInstanceId, test }) {
  const [busy, setBusy] = useState(false)
  const enabled = !!testInstanceId && !!test?.automationKeySnapshot
  const { data } = useQuery({
    queryKey: ['test-runs', String(testInstanceId)],
    queryFn: () => api.get(`/v1/audit/test-instances/${testInstanceId}/runs`),
    enabled,
    staleTime: 60_000,
  })
  if (!enabled || !data) return null

  const runs = Array.isArray(data.runs) ? data.runs : []
  const windows = Array.isArray(data.failureWindows) ? data.failureWindows : []

  const download = async () => {
    setBusy(true)
    try {
      const blob = await api.get(`/v1/audit/test-instances/${testInstanceId}/runs.csv`, { responseType: 'blob' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `runs-${test?.testRefSnapshot || testInstanceId}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      toast.error(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-testid="run-history" className="border border-brand-500/25 rounded-card overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-surface-overlay/30">
        <Activity size={12} className="text-brand-500" />
        <p className="text-xs font-medium text-text-primary flex-1">
          Check history
          <span className="font-normal text-text-muted"> · {formatCalendarDate(data.from)} – {formatCalendarDate(data.to)}</span>
        </p>
        <button type="button" data-testid="run-history-csv" onClick={download} disabled={busy || runs.length === 0}
          className="inline-flex items-center gap-1 text-[11px] text-brand-500 hover:underline disabled:opacity-40">
          <Download size={11} /> CSV
        </button>
      </div>
      <div className="px-3 py-2.5 flex flex-col gap-2 text-xs">
        {runs.length === 0 ? (
          <p className="text-text-muted">The check has not run in this period.</p>
        ) : (
          <>
            <p className="text-text-secondary">
              {data.runCount} runs — <span className="text-status-pass-fg font-medium">{data.passCount} passed</span>,{' '}
              <span className="text-status-fail-fg font-medium">{data.failCount} failed</span>
              {data.errorCount > 0 && <>, <span className="text-status-warn-fg font-medium">{data.errorCount} errored</span></>}
            </p>
            {/* One tick per run, oldest first. */}
            <div className="flex items-end gap-px h-5" aria-label="Run results over the period">
              {runs.slice(-120).map(r => (
                <span key={r.id} title={`${formatCalendarDate(r.runAt)} · ${r.result}${r.summary ? ` · ${r.summary}` : ''}`}
                  className={cn('flex-1 min-w-[2px] max-w-[6px] h-full rounded-full', RUN_CLS[r.result] || 'bg-border')} />
              ))}
            </div>
            {windows.length > 0 ? (
              <div className="flex flex-col gap-1">
                <p className="text-[10px] font-medium text-status-fail-fg flex items-center gap-1">
                  <AlertTriangle size={11} /> Failing {windows.length === 1 ? 'once' : `${windows.length} times`} in the period
                </p>
                {windows.map((w, i) => (
                  <p key={i} className="text-[10px] text-text-secondary">
                    {formatCalendarDate(w.from)} – {w.open ? 'still failing' : formatCalendarDate(w.to)}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-[10px] text-status-pass-fg">Passed on every run in the period.</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ── Retests ───────────────────────────────────────────────────────────────────

export function RetestSection({ control, canRecord }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState('EFFECTIVE')
  const [notes, setNotes] = useState('')
  const id = control?.id
  const deficient = ['INEFFECTIVE', 'PARTIALLY_EFFECTIVE'].includes(String(control?.testResult || '').toUpperCase())

  const { data } = useQuery({
    queryKey: ['control-retests', String(id)],
    queryFn: () => api.get(`/v1/audit/control-instances/${id}/retests`),
    enabled: !!id,
    staleTime: 30_000,
  })
  const add = useMutation({
    mutationFn: body => api.post(`/v1/audit/control-instances/${id}/retests`, body),
    onSuccess: () => {
      toast.success('Retest recorded')
      setOpen(false); setNotes('')
      qc.invalidateQueries({ queryKey: ['control-retests', String(id)] })
    },
    onError: e => toast.error(errMsg(e)),
  })

  const list = Array.isArray(data) ? data : []
  if (!id || (!deficient && list.length === 0)) return null

  return (
    <div data-testid="retests" className="rounded-card border border-border px-3 py-2.5 flex flex-col gap-2 text-xs">
      <div className="flex items-center gap-2">
        <RotateCcw size={13} className="text-text-muted" />
        <p className="font-medium text-text-primary flex-1">Retests</p>
        {deficient && canRecord && !open && (
          <button type="button" data-testid="retest-add" onClick={() => setOpen(true)}
            className="text-[11px] text-brand-500 hover:underline">Record a retest</button>
        )}
      </div>
      <p className="text-[10px] text-text-muted leading-relaxed -mt-1">
        After the deficiency is fixed, retest and record the outcome here. The original conclusion stays as it was —
        the report shows both: the control was not effective during the period, and when it was remediated.
      </p>
      {open && (
        <div className="flex flex-col gap-2 rounded-ctl border border-border/60 p-2.5">
          <div className="flex gap-1.5">
            {[['EFFECTIVE', 'Now effective', Check], ['INEFFECTIVE', 'Still not effective', X]].map(([v, l, Icon]) => (
              <button key={v} type="button" data-testid={`retest-result-${v}`} onClick={() => setResult(v)}
                className={cn('h-7 px-2.5 rounded-ctl border text-[11px] inline-flex items-center gap-1',
                  result === v
                    ? (v === 'EFFECTIVE' ? 'border-status-pass-fg/40 bg-status-pass-bg text-status-pass-fg' : 'border-status-fail-fg/40 bg-status-fail-bg text-status-fail-fg')
                    : 'border-border text-text-secondary')}>
                <Icon size={11} /> {l}
              </button>
            ))}
          </div>
          <textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} data-testid="retest-notes"
            placeholder="What was retested, how, and on what sample — the report quotes this"
            className="rounded-ctl border border-border bg-surface px-2 py-1.5 text-xs text-text-primary" />
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={() => setOpen(false)}
              className="h-7 px-3 rounded-ctl border border-border text-text-secondary text-[11px]">Cancel</button>
            <button type="button" data-testid="retest-save" disabled={!notes.trim() || add.isPending}
              onClick={() => add.mutate({ result, notes: notes.trim() })}
              className="h-7 px-3 rounded-ctl bg-brand-500 text-brand-on text-[11px] font-medium disabled:opacity-50">Save retest</button>
          </div>
        </div>
      )}
      {list.length > 0 && (
        <div className="divide-y divide-border/20">
          {list.map(r => (
            <div key={r.id} className="py-1.5 flex flex-col gap-0.5">
              <p className="flex items-center gap-2">
                <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium',
                  r.result === 'EFFECTIVE' ? 'bg-status-pass-bg text-status-pass-fg' : 'bg-status-fail-bg text-status-fail-fg')}>
                  {r.result === 'EFFECTIVE' ? 'Now effective' : 'Still not effective'}
                </span>
                <span className="text-[10px] text-text-muted">
                  {formatCalendarDate(r.retestedAt)}{r.retestedByName ? ` · ${r.retestedByName}` : ''}
                </span>
              </p>
              <p className="text-text-secondary whitespace-pre-wrap">{r.notes}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
